import { StatusSolicitacao } from "@prisma/client";
import { getDb } from "@/lib/db";
import { ehDiaUtilBrasilia } from "@/lib/dias-uteis";
import { getEmailSender } from "@/lib/email";
import { formatarData, formatarReais } from "@/lib/format";

// Alerta diário de aprovação pendente (dez/2026): solicitação parada há 3
// dias corridos ou mais esperando o responsável (nível 1) ou o diretor
// (nível 2) gera um e-mail ao aprovador — um resumo com todas as dele — e
// uma cópia a cada solicitante. Repete todo dia útil até a decisão. Roda
// pela rota /api/cron/alertas-aprovacao, chamada pelo agendamento do Vercel
// (vercel.json).
export const DIAS_ALERTA_APROVACAO = 3;
const DIA_MS = 86_400_000;

// De quando conta a espera: a chegada na fila do aprovador atual. Um
// reenvio depois de rejeição zera a contagem (é uma solicitação "nova" para
// o responsável); a edição antes da aprovação não, porque continua na mesma
// fila.
const EVENTOS_CHEGADA: Record<string, string[]> = {
  [StatusSolicitacao.ENVIADO]: ["enviado", "reenviado"],
  [StatusSolicitacao.AGUARDANDO_NIVEL2]: ["aguardando_nivel2"],
};

export function aguardandoDesde(solicitacao: {
  status: StatusSolicitacao;
  criadoEm: Date;
  historico: { evento: string; criadoEm: Date }[];
}): Date {
  const eventos = EVENTOS_CHEGADA[solicitacao.status] ?? [];
  const ultimo = solicitacao.historico
    .filter((h) => eventos.includes(h.evento))
    .reduce<Date | null>((maisRecente, h) => (!maisRecente || h.criadoEm > maisRecente ? h.criadoEm : maisRecente), null);
  return ultimo ?? solicitacao.criadoEm;
}

export function estaAtrasada(desde: Date, agora: Date): boolean {
  return agora.getTime() - desde.getTime() >= DIAS_ALERTA_APROVACAO * DIA_MS;
}

function linkSolicitacao(id: string): string {
  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    throw new Error("APP_URL precisa estar definido para montar links nos e-mails.");
  }
  return `${appUrl}/solicitacoes/${id}`;
}

function diasParada(desde: Date, agora: Date): number {
  return Math.floor((agora.getTime() - desde.getTime()) / DIA_MS);
}

export type ResultadoAlertas = {
  diaUtil: boolean;
  solicitacoes: number;
  aprovadores: number;
};

export async function enviarAlertasAprovacao(agora: Date = new Date()): Promise<ResultadoAlertas> {
  if (!ehDiaUtilBrasilia(agora)) {
    return { diaUtil: false, solicitacoes: 0, aprovadores: 0 };
  }

  const pendentes = await getDb().solicitacao.findMany({
    where: { status: { in: [StatusSolicitacao.ENVIADO, StatusSolicitacao.AGUARDANDO_NIVEL2] } },
    include: {
      solicitante: true,
      departamento: { include: { responsavel: true, diretor: true } },
      historico: { select: { evento: true, criadoEm: true } },
    },
    orderBy: { criadoEm: "asc" },
  });

  const atrasadas = pendentes
    .map((s) => ({
      solicitacao: s,
      desde: aguardandoDesde(s),
      aprovador:
        s.status === StatusSolicitacao.ENVIADO ? s.departamento.responsavel : s.departamento.diretor,
      nivel: s.status === StatusSolicitacao.ENVIADO ? "nível 1 (responsável)" : "nível 2 (diretor)",
    }))
    .filter((item) => estaAtrasada(item.desde, agora));

  const porAprovador = new Map<string, typeof atrasadas>();
  for (const item of atrasadas) {
    const lista = porAprovador.get(item.aprovador.id) ?? [];
    lista.push(item);
    porAprovador.set(item.aprovador.id, lista);
  }

  // Um e-mail por destinatário; uma falha não impede os demais (o próximo
  // dia útil tenta de novo de qualquer forma).
  const envios: Promise<void>[] = [];

  for (const itens of porAprovador.values()) {
    const aprovador = itens[0].aprovador;
    const linhas = itens
      .map(
        ({ solicitacao, desde, nivel }) =>
          `<li><a href="${linkSolicitacao(solicitacao.id)}">${solicitacao.descricao}</a> — ` +
          `${formatarReais(solicitacao.valor)} — ${solicitacao.solicitante.nome} ` +
          `(${solicitacao.departamento.nome}, ${nivel}) — aguardando desde ` +
          `${formatarData(desde)}, há ${diasParada(desde, agora)} dias</li>`
      )
      .join("");
    envios.push(
      getEmailSender().send({
        to: aprovador.email,
        subject:
          itens.length === 1
            ? "Lembrete: 1 solicitação aguardando sua aprovação"
            : `Lembrete: ${itens.length} solicitações aguardando sua aprovação`,
        html:
          `<p>Olá, ${aprovador.nome}.</p>` +
          `<p>Estas solicitações estão aguardando sua aprovação há ${DIAS_ALERTA_APROVACAO} dias ` +
          "ou mais:</p>" +
          `<ul>${linhas}</ul>` +
          "<p>Você vai receber este lembrete a cada dia útil até aprovar ou rejeitar.</p>",
      })
    );
  }

  for (const { solicitacao, desde, aprovador } of atrasadas) {
    envios.push(
      getEmailSender().send({
        to: solicitacao.solicitante.email,
        subject: "Sua solicitação ainda aguarda aprovação",
        html:
          `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
          `<p>Sua solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
          `aguarda a aprovação de ${aprovador.nome} há ${diasParada(desde, agora)} dias. ` +
          "Enviamos hoje um lembrete ao aprovador.</p>" +
          `<p><a href="${linkSolicitacao(solicitacao.id)}">Acessar a solicitação no sistema</a></p>`,
      })
    );
  }

  const resultados = await Promise.allSettled(envios);
  const falhas = resultados.filter((r) => r.status === "rejected");
  if (falhas.length > 0) {
    console.error(`Alertas de aprovação: ${falhas.length} e-mail(s) falharam.`, falhas);
  }

  return { diaUtil: true, solicitacoes: atrasadas.length, aprovadores: porAprovador.size };
}
