import Link from "next/link";
import { redirect } from "next/navigation";
import { ErroMensagem } from "@/app/_components/erro-mensagem";
import { BotaoEnviar } from "@/app/_components/botao-enviar";
import { getUsuarioAutenticado } from "@/lib/require-usuario";
import { abrirChamadoAction } from "../actions";

export default async function NovoChamadoPage({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string; erro?: string }>;
}) {
  if (!(await getUsuarioAutenticado())) {
    redirect("/");
  }
  const { pagina, erro } = await searchParams;

  return (
    <main className="shell">
      <div className="shell-inner" style={{ maxWidth: "34rem" }}>
        <div className="panel flex flex-col gap-4">
          <div>
            <h1 className="page-title">Abrir chamado</h1>
            <p className="muted">
              Sugira uma melhoria ou conte um problema/erro que encontrou no sistema. O TI recebe na
              hora, e você é avisado por e-mail quando houver retorno.
            </p>
          </div>

          <ErroMensagem erro={erro} />

          <form action={abrirChamadoAction} className="flex flex-col gap-3">
            <input type="hidden" name="pagina" value={pagina ?? ""} />
            <fieldset className="field">
              <legend style={{ marginBottom: "0.35rem" }}>O que você quer fazer?</legend>
              <label className="field-inline">
                <input type="radio" name="tipo" value="PROBLEMA" required />
                Informar um problema ou erro
              </label>
              <label className="field-inline">
                <input type="radio" name="tipo" value="MELHORIA" required />
                Sugerir uma melhoria
              </label>
            </fieldset>
            <label className="field">
              Título
              <input
                type="text"
                name="titulo"
                required
                maxLength={150}
                placeholder="Ex.: Erro ao anexar nota fiscal"
                className="input-field"
              />
            </label>
            <label className="field">
              Descrição
              <textarea
                name="descricao"
                required
                maxLength={5000}
                rows={7}
                placeholder="O que aconteceu ou o que você gostaria? Se for um erro, conte o que estava fazendo e o que apareceu na tela (o código do erro, se houver)."
                className="input-field"
              />
            </label>
            {pagina && (
              <p className="muted-xs">Tela em que você estava: {pagina}</p>
            )}
            <div className="flex items-center gap-3">
              <BotaoEnviar labelPendente="Enviando…">Abrir chamado</BotaoEnviar>
              <Link href="/chamados" className="link">
                Meus chamados
              </Link>
            </div>
          </form>
        </div>
      </div>
    </main>
  );
}
