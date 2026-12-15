import Link from "next/link";
import { StatusChamado, TipoChamado } from "@prisma/client";
import { AcessoRestrito } from "@/app/admin/_components/acesso-restrito";
import { ErroMensagem } from "@/app/_components/erro-mensagem";
import { BotaoEnviar } from "@/app/_components/botao-enviar";
import { getFinanceiroUsuario } from "@/lib/admin/guard";
import { formatarDataHora } from "@/lib/format";
import {
  listarChamados,
  STATUS_CHAMADO_LEGIVEL,
  TIPO_CHAMADO_LEGIVEL,
} from "@/lib/chamados";
import { responderChamadoAction } from "../actions";

// Log de chamados (só Financeiro): todos os chamados, abertos primeiro, com
// o botão de responder — a resposta vai por e-mail para quem abriu.
export default async function LogChamadosPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; tipo?: string; erro?: string }>;
}) {
  if (!(await getFinanceiroUsuario())) {
    return <AcessoRestrito />;
  }

  const params = await searchParams;
  const status = Object.values(StatusChamado).includes(params.status as StatusChamado)
    ? (params.status as StatusChamado)
    : undefined;
  const tipo = Object.values(TipoChamado).includes(params.tipo as TipoChamado)
    ? (params.tipo as TipoChamado)
    : undefined;
  const chamados = await listarChamados({ status, tipo });
  const abertos = chamados.filter((c) => c.status === StatusChamado.ABERTO).length;

  return (
    <main className="shell">
      <div className="shell-inner flex flex-col gap-4" style={{ maxWidth: "56rem" }}>
        <div>
          <h1 className="page-title">Log de chamados</h1>
          <p className="muted">
            Pedidos de melhoria e problemas informados pelos usuários. Ao responder, quem abriu
            recebe a resposta por e-mail.
          </p>
        </div>

        <ErroMensagem erro={params.erro} />

        <form
          method="GET"
          className="panel"
          style={{ display: "flex", flexWrap: "wrap", gap: "0.85rem", alignItems: "flex-end" }}
        >
          <label className="field" style={{ minWidth: "10rem" }}>
            Status
            <select name="status" defaultValue={status ?? ""} className="input-field">
              <option value="">Todos</option>
              {Object.values(StatusChamado).map((s) => (
                <option key={s} value={s}>
                  {STATUS_CHAMADO_LEGIVEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ minWidth: "10rem" }}>
            Tipo
            <select name="tipo" defaultValue={tipo ?? ""} className="input-field">
              <option value="">Todos</option>
              {Object.values(TipoChamado).map((t) => (
                <option key={t} value={t}>
                  {TIPO_CHAMADO_LEGIVEL[t]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn-primary">
            Filtrar
          </button>
        </form>

        <p className="muted">
          {chamados.length} {chamados.length === 1 ? "chamado" : "chamados"}
          {abertos > 0 ? ` · ${abertos} ${abertos === 1 ? "aberto" : "abertos"}` : ""}
        </p>

        {chamados.map((c) => (
          <article key={c.id} id={c.id} className="card-block flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-title" style={{ margin: 0 }}>
                #{c.numero} · {c.titulo}
              </h2>
              <span
                className="muted-xs"
                style={{ fontWeight: c.status === StatusChamado.ABERTO ? 600 : undefined }}
              >
                {TIPO_CHAMADO_LEGIVEL[c.tipo]} · {STATUS_CHAMADO_LEGIVEL[c.status]}
              </span>
            </div>
            <p className="muted-xs">
              {c.solicitante.nome} ({c.solicitante.email}) · {formatarDataHora(c.criadoEm)}
              {c.pagina ? ` · tela ${c.pagina}` : ""}
            </p>
            <p style={{ whiteSpace: "pre-wrap" }}>{c.descricao}</p>

            <form action={responderChamadoAction.bind(null, c.id)} className="flex flex-col gap-2">
              <label className="field">
                {c.resposta ? "Resposta enviada (editar e reenviar)" : "Resposta ao solicitante"}
                <textarea
                  name="resposta"
                  required
                  maxLength={5000}
                  rows={3}
                  defaultValue={c.resposta ?? ""}
                  placeholder="Ex.: Corrigido — agora o anexo aceita arquivos de até 10 MB."
                  className="input-field"
                />
              </label>
              {c.respondidoEm && (
                <p className="muted-xs">
                  Respondido por {c.respondidoPor?.nome ?? "—"} em {formatarDataHora(c.respondidoEm)}
                </p>
              )}
              <div>
                <BotaoEnviar
                  labelPendente="Enviando…"
                  className={c.resposta ? "btn-secondary" : "btn-primary"}
                >
                  {c.resposta ? "Reenviar resposta" : "Responder"}
                </BotaoEnviar>
              </div>
            </form>
          </article>
        ))}

        <Link href="/" className="link">
          &larr; Voltar
        </Link>
      </div>
    </main>
  );
}
