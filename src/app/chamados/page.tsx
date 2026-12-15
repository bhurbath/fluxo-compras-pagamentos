import Link from "next/link";
import { redirect } from "next/navigation";
import { getUsuarioAutenticado } from "@/lib/require-usuario";
import { formatarDataHora } from "@/lib/format";
import {
  listarMeusChamados,
  STATUS_CHAMADO_LEGIVEL,
  TIPO_CHAMADO_LEGIVEL,
} from "@/lib/chamados";

export default async function MeusChamadosPage({
  searchParams,
}: {
  searchParams: Promise<{ aberto?: string }>;
}) {
  const usuario = await getUsuarioAutenticado();
  if (!usuario) {
    redirect("/");
  }
  const { aberto } = await searchParams;
  const chamados = await listarMeusChamados(usuario.id);

  return (
    <main className="shell">
      <div className="shell-inner flex flex-col gap-4" style={{ maxWidth: "46rem" }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="page-title">Meus chamados</h1>
          <div className="flex items-center gap-3">
            {usuario.flagFinanceiro && (
              <Link href="/chamados/log" className="link">
                Log de chamados
              </Link>
            )}
            <Link href="/chamados/novo" className="btn-primary">
              Abrir chamado
            </Link>
          </div>
        </div>

        {aberto && (
          <p className="panel" style={{ padding: "0.85rem 1.1rem" }}>
            Chamado <strong>#{aberto}</strong> aberto. O TI já foi avisado, e você recebe um e-mail
            quando houver retorno.
          </p>
        )}

        {chamados.length === 0 ? (
          <p className="muted">Você ainda não abriu nenhum chamado.</p>
        ) : (
          chamados.map((c) => (
            <article key={c.id} className="card-block flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="section-title" style={{ margin: 0 }}>
                  #{c.numero} · {c.titulo}
                </h2>
                <span className="muted-xs">
                  {TIPO_CHAMADO_LEGIVEL[c.tipo]} · {STATUS_CHAMADO_LEGIVEL[c.status]}
                </span>
              </div>
              <p className="muted-xs">Aberto em {formatarDataHora(c.criadoEm)}</p>
              <p style={{ whiteSpace: "pre-wrap" }}>{c.descricao}</p>
              {c.resposta && (
                <div
                  style={{
                    borderLeft: "3px solid var(--accent)",
                    paddingLeft: "0.85rem",
                    marginTop: "0.25rem",
                  }}
                >
                  <p className="muted-xs">
                    Retorno de {c.respondidoPor?.nome ?? "Financeiro"}
                    {c.respondidoEm ? ` em ${formatarDataHora(c.respondidoEm)}` : ""}
                  </p>
                  <p style={{ whiteSpace: "pre-wrap" }}>{c.resposta}</p>
                </div>
              )}
            </article>
          ))
        )}

        <Link href="/" className="link">
          &larr; Voltar
        </Link>
      </div>
    </main>
  );
}
