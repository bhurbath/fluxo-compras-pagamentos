import { StatusChamado, TipoChamado, type Usuario } from "@prisma/client";
import { getDb } from "@/lib/db";
import { getEmailSender } from "@/lib/email";

// Chamados de melhoria/problema do próprio sistema (/chamados).
//
// - Qualquer usuário logado abre um chamado pelo botão fixo no canto da tela
//   (ver BotaoChamado). O TI recebe um e-mail na hora.
// - Cada um acompanha os seus em /chamados.
// - O Financeiro vê todos em /chamados/log e responde com a mudança feita;
//   a resposta vai por e-mail para quem abriu e o chamado fica RESPONDIDO.

// Quem recebe o aviso de chamado novo. EMAIL_CHAMADOS permite trocar sem
// mexer no código (Vercel > Environment Variables).
const EMAIL_CHAMADOS_PADRAO = "ti@aromarketing.com.br";
export function destinatarioChamados(): string {
  return process.env.EMAIL_CHAMADOS?.trim() || EMAIL_CHAMADOS_PADRAO;
}

export const TIPO_CHAMADO_LEGIVEL: Record<TipoChamado, string> = {
  MELHORIA: "Melhoria",
  PROBLEMA: "Problema / erro",
};

export const STATUS_CHAMADO_LEGIVEL: Record<StatusChamado, string> = {
  ABERTO: "Aberto",
  RESPONDIDO: "Respondido",
};

const LIMITE_TITULO = 150;
const LIMITE_TEXTO = 5000;

// O texto dos chamados é digitado livremente — escapa antes de entrar no
// HTML do e-mail, para ninguém conseguir montar links ou formatação ali.
export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function paragrafos(texto: string): string {
  return escaparHtml(texto)
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function link(caminho: string, rotulo: string): string {
  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    throw new Error("APP_URL precisa estar definido para montar links nos e-mails.");
  }
  return `<p><a href="${appUrl}${caminho}">${rotulo}</a></p>`;
}

// Só caminhos internos do próprio sistema ("/algo"), sem domínio nem query
// — vem da URL do navegador de quem abriu, então não confia no formato.
function normalizarPagina(pagina: string | null | undefined): string | null {
  const texto = pagina?.trim() ?? "";
  if (!texto.startsWith("/") || texto.startsWith("//")) return null;
  return texto.split(/[?#]/)[0].slice(0, 300) || null;
}

export type AbrirChamadoInput = {
  tipo: string;
  titulo: string;
  descricao: string;
  pagina?: string | null;
};

export async function abrirChamado(input: AbrirChamadoInput, usuario: Usuario) {
  if (!Object.values(TipoChamado).includes(input.tipo as TipoChamado)) {
    throw new Error("Escolha se é uma melhoria ou um problema.");
  }
  const titulo = input.titulo.trim();
  const descricao = input.descricao.trim();
  if (!titulo) throw new Error("O título é obrigatório.");
  if (!descricao) throw new Error("Descreva a melhoria ou o problema.");
  if (titulo.length > LIMITE_TITULO) {
    throw new Error(`O título pode ter no máximo ${LIMITE_TITULO} caracteres.`);
  }
  if (descricao.length > LIMITE_TEXTO) {
    throw new Error(`A descrição pode ter no máximo ${LIMITE_TEXTO} caracteres.`);
  }

  const chamado = await getDb().chamado.create({
    data: {
      tipo: input.tipo as TipoChamado,
      titulo,
      descricao,
      pagina: normalizarPagina(input.pagina),
      solicitanteId: usuario.id,
    },
  });

  await getEmailSender().send({
    to: destinatarioChamados(),
    subject: `Chamado #${chamado.numero} — ${TIPO_CHAMADO_LEGIVEL[chamado.tipo]}: ${titulo}`,
    html:
      "<p>Olá.</p>" +
      `<p>${escaparHtml(usuario.nome)} (${escaparHtml(usuario.email)}) abriu o chamado ` +
      `<strong>#${chamado.numero}</strong> — ${TIPO_CHAMADO_LEGIVEL[chamado.tipo]}.</p>` +
      `<p><strong>${escaparHtml(titulo)}</strong></p>` +
      paragrafos(descricao) +
      (chamado.pagina ? `<p>Tela: ${escaparHtml(chamado.pagina)}</p>` : "") +
      link("/chamados/log", "Ver no log de chamados"),
  });

  return chamado;
}

export async function responderChamado(id: string, resposta: string, ator: Usuario) {
  if (!ator.flagFinanceiro) {
    throw new Error("Só o Financeiro pode responder chamados.");
  }
  const texto = resposta.trim();
  if (!texto) throw new Error("Escreva a resposta (a mudança feita ou o retorno).");
  if (texto.length > LIMITE_TEXTO) {
    throw new Error(`A resposta pode ter no máximo ${LIMITE_TEXTO} caracteres.`);
  }

  const chamado = await getDb().chamado.findUnique({
    where: { id },
    include: { solicitante: true },
  });
  if (!chamado) throw new Error("Chamado não encontrado.");

  // Responder de novo um chamado já respondido substitui a resposta e avisa
  // o solicitante outra vez — serve para complementar ou corrigir o retorno.
  const atualizado = await getDb().chamado.update({
    where: { id },
    data: {
      status: StatusChamado.RESPONDIDO,
      resposta: texto,
      respondidoPorId: ator.id,
      respondidoEm: new Date(),
    },
  });

  await getEmailSender().send({
    to: chamado.solicitante.email,
    subject: `Chamado #${chamado.numero} respondido: ${chamado.titulo}`,
    html:
      `<p>Olá, ${escaparHtml(chamado.solicitante.nome)}.</p>` +
      `<p>Seu chamado <strong>#${chamado.numero}</strong> ` +
      `(${TIPO_CHAMADO_LEGIVEL[chamado.tipo]}: ${escaparHtml(chamado.titulo)}) foi respondido:</p>` +
      paragrafos(texto) +
      link("/chamados", "Ver meus chamados"),
  });

  return atualizado;
}

export async function listarMeusChamados(usuarioId: string) {
  return getDb().chamado.findMany({
    where: { solicitanteId: usuarioId },
    include: { respondidoPor: true },
    orderBy: { criadoEm: "desc" },
  });
}

export async function listarChamados(filtro: { status?: StatusChamado; tipo?: TipoChamado } = {}) {
  return getDb().chamado.findMany({
    where: { status: filtro.status, tipo: filtro.tipo },
    include: { solicitante: true, respondidoPor: true },
    // Abertos primeiro (os que pedem ação), depois os mais recentes.
    orderBy: [{ status: "asc" }, { criadoEm: "desc" }],
  });
}
