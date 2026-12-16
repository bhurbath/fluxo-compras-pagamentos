import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StatusSolicitacao } from "@prisma/client";
import {
  aprovarNivel1Action,
  aprovarNivel2Action,
  baixarSemComprovanteAction,
  confirmarBaixaAdiantamentoAction,
  confirmarComprovanteAction,
  designarCompradorManualmenteAction,
  pagarSaldoAdiantamentoAction,
  registrarPagamentoAction,
  recusarPagamentoAction,
  rejeitarAction,
} from "@/app/aprovacoes/actions";
import {
  confirmarCompraAction,
  editarEReenviarAction,
  editarRascunhoAction,
  editarRascunhoEEnviarAction,
  encerrarSolicitacaoPagamentoRecusadoAction,
  encerrarSolicitacaoRejeitadaAction,
  enviarParaPagamentoAction,
  editarAntesDaAprovacaoAction,
  excluirSolicitacaoAction,
  reenviarParaPagamentoAction,
  submeterPrestacaoContasAdiantamentoAction,
} from "../actions";
import { ExcluirButton } from "@/app/admin/_components/excluir-button";
import { DetalhesSolicitacao } from "../_components/detalhes-solicitacao";
import { PainelAprovacao } from "../_components/painel-aprovacao";
import { PainelEdicaoReenvio } from "../_components/painel-edicao-reenvio";
import { PainelEdicaoRascunho } from "../_components/painel-edicao-rascunho";
import { PainelDesignacaoComprador } from "../_components/painel-designacao-comprador";
import { PainelConfirmarCompra } from "../_components/painel-confirmar-compra";
import { PainelEnviarPagamento } from "../_components/painel-enviar-pagamento";
import { PainelRegistrarPagamento } from "../_components/painel-registrar-pagamento";
import { PainelConfirmarComprovante } from "../_components/painel-confirmar-comprovante";
import { PainelPrestacaoContasAdiantamento } from "../_components/painel-prestacao-contas-adiantamento";
import { PainelConfirmarBaixaAdiantamento } from "../_components/painel-confirmar-baixa-adiantamento";
import { PainelPagarSaldoAdiantamento } from "../_components/painel-pagar-saldo-adiantamento";
import { ErroMensagem } from "@/app/_components/erro-mensagem";
import { getUsuarioAutenticado } from "@/lib/require-usuario";
import {
  DIAS_UTEIS_VENCIMENTO_COMPRADOR_SOLICITANTE,
  ehAdiantamentoCompradorSolicitante,
  estaAguardandoAprovacao,
  obterSolicitacao,
} from "@/lib/workflow";
import { listarListasSolicitacao } from "@/lib/solicitacao-listas";
import { listarFuncionarios } from "@/lib/departamentos";
import { gerarUrlAssinada } from "@/lib/storage";
import { adicionarDiasUteis } from "@/lib/dias-uteis";
import { lerFormularioPreservado } from "@/lib/redirect-with-error";

export default async function SolicitacaoDetalhePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string }>;
}) {
  const usuario = await getUsuarioAutenticado();
  if (!usuario) {
    redirect("/");
  }

  const { id } = await params;
  const { erro } = await searchParams;
  const solicitacao = await obterSolicitacao(id);

  // The solicitante can always view their own request. The department's
  // responsável (nível 1), diretor (nível 2), the designated comprador,
  // anyone who has ever acted on it (ex: um comprador que recusou a compra
  // — rejeitar() limpa compradorId, então sem isso ele perderia acesso à
  // própria solicitação logo depois de agir nela), or Financeiro can view
  // it too, but only once it has actually been submitted — not a draft the
  // solicitante hasn't sent for approval yet.
  const podeVer =
    solicitacao !== null &&
    (solicitacao.solicitanteId === usuario.id ||
      ((solicitacao.departamento.responsavelId === usuario.id ||
        solicitacao.departamento.diretorId === usuario.id ||
        solicitacao.compradorId === usuario.id ||
        solicitacao.historico.some((h) => h.atorId === usuario.id) ||
        usuario.flagFinanceiro) &&
        solicitacao.status !== StatusSolicitacao.RASCUNHO));
  if (!solicitacao || !podeVer) {
    notFound();
  }

  const podeAprovarNivel1 =
    solicitacao.status === StatusSolicitacao.ENVIADO &&
    solicitacao.departamento.responsavelId === usuario.id;

  const podeAprovarNivel2 =
    solicitacao.status === StatusSolicitacao.AGUARDANDO_NIVEL2 &&
    solicitacao.departamento.diretorId === usuario.id;

  const podeEditarEReenviar =
    solicitacao.status === StatusSolicitacao.REJEITADO &&
    solicitacao.solicitanteId === usuario.id;

  // Mesma permissão de podeEditarEReenviar — quem pode corrigir e reenviar
  // também pode desistir e encerrar em vez disso (ver
  // encerrarSolicitacaoRejeitada em workflow.ts).
  const podeEncerrarRejeitado = podeEditarEReenviar;

  const podeEditarRascunho =
    solicitacao.status === StatusSolicitacao.RASCUNHO &&
    solicitacao.solicitanteId === usuario.id;

  // Enviada mas sem aprovação final ainda — o solicitante pode corrigir (a
  // aprovação recomeça do zero) ou excluir (ver editarAntesDaAprovacao/
  // excluirSolicitacao em workflow.ts).
  const podeEditarAntesDaAprovacao =
    estaAguardandoAprovacao(solicitacao.status) &&
    solicitacao.solicitanteId === usuario.id;

  const podeDesignarComprador =
    solicitacao.status === StatusSolicitacao.APROVADO &&
    solicitacao.compradorId === null &&
    usuario.flagFinanceiro;

  const podeConfirmarCompra =
    solicitacao.status === StatusSolicitacao.APROVADO &&
    solicitacao.compradorId === usuario.id;

  const podeEnviarParaPagamento =
    solicitacao.status === StatusSolicitacao.COMPRA_CONFIRMADA &&
    solicitacao.compradorId === usuario.id;

  // Numa solicitação sem compra não existe comprador designado — quem
  // corrige e reenvia depois de uma recusa é o próprio solicitante (ver
  // processarEnvioPagamento em src/lib/workflow.ts). O adiantamento em
  // "Compras pelo solicitante" nunca chega a ter nota fiscal, método de
  // pagamento nem CNPJ/CPF do fornecedor coletados (é todo o ponto desse
  // meio de pagamento) — não há nada que a tela de "corrigir e reenviar"
  // deixaria corrigir, então essa combinação não tem reenvio: uma recusa do
  // Financeiro aqui exige abrir uma nova solicitação.
  const podeReenviarParaPagamento =
    solicitacao.status === StatusSolicitacao.PAGAMENTO_RECUSADO &&
    !ehAdiantamentoCompradorSolicitante(solicitacao) &&
    (solicitacao.semCompra
      ? solicitacao.solicitanteId === usuario.id
      : solicitacao.compradorId === usuario.id);

  // Mesma regra de posse, mas SEM a exclusão de ehAdiantamentoCompradorSolicitante
  // — ali não existe reenvio (ver comentário acima), então encerrar é a
  // única saída além de abrir uma solicitação nova (ver
  // encerrarSolicitacaoPagamentoRecusado em workflow.ts).
  const podeEncerrarPagamentoRecusado =
    solicitacao.status === StatusSolicitacao.PAGAMENTO_RECUSADO &&
    (solicitacao.semCompra
      ? solicitacao.solicitanteId === usuario.id
      : solicitacao.compradorId === usuario.id);

  const podeAprovarPagamento =
    solicitacao.status === StatusSolicitacao.AGUARDANDO_PAGAMENTO && usuario.flagFinanceiro;

  // Segunda etapa (ver confirmarComprovante em workflow.ts) — só existe
  // depois que o Financeiro já registrou o pagamento na primeira etapa,
  // para tipos de compra que exigem comprovante.
  const podeConfirmarComprovante =
    solicitacao.status === StatusSolicitacao.AGUARDANDO_COMPROVANTE && usuario.flagFinanceiro;

  // Terceira etapa, exclusiva do adiantamento em "Compras pelo solicitante"
  // (ver submeterPrestacaoContasAdiantamento em workflow.ts) — só o
  // comprador designado (= o próprio solicitante) anexa a documentação de
  // baixa.
  const podeSubmeterPrestacaoContasAdiantamento =
    solicitacao.status === StatusSolicitacao.AGUARDANDO_PRESTACAO_CONTAS &&
    solicitacao.compradorId === usuario.id;

  // Quarta e última etapa (ver confirmarBaixaAdiantamento em workflow.ts) —
  // só o Financeiro confirma a baixa, depois de conferir a documentação
  // anexada acima.
  const podeConfirmarBaixaAdiantamento =
    solicitacao.status === StatusSolicitacao.AGUARDANDO_CONFIRMACAO_BAIXA &&
    usuario.flagFinanceiro;

  // Depois da baixa, quando o solicitante programou um saldo (ver
  // pagarSaldoAdiantamento em workflow.ts) — só o Financeiro paga.
  const podePagarSaldoAdiantamento =
    solicitacao.status === StatusSolicitacao.AGUARDANDO_PAGAMENTO_SALDO &&
    usuario.flagFinanceiro;

  // Só busca as listas dos dropdowns quando alguma seção de edição vai
  // efetivamente aparecer (rejeitada OU rascunho) — evita 6 consultas
  // desnecessárias em toda visualização de uma solicitação que não está em
  // um desses dois estados. Mesma lógica para o formulário preservado (ver
  // CamposSolicitacao) — só faz sentido ler o cookie quando algum painel de
  // edição vai de fato aparecer.
  const [listasParaEdicao, valoresPreservados] =
    podeEditarEReenviar || podeEditarRascunho || podeEditarAntesDaAprovacao
      ? await Promise.all([listarListasSolicitacao(), lerFormularioPreservado()])
      : [null, undefined];

  // Ver comentário em CamposSolicitacao — usado só como `min` do
  // <input type="date"> de "Compras pelo solicitante"; calculado a partir
  // de agora, não da criação original da solicitação (corrigir e reenviar
  // já é, por natureza, um momento posterior ao criadoEm original).
  const dataVencimentoMinima = adicionarDiasUteis(
    new Date(),
    DIAS_UTEIS_VENCIMENTO_COMPRADOR_SOLICITANTE
  )
    .toISOString()
    .slice(0, 10);

  const funcionarios = podeDesignarComprador ? await listarFuncionarios() : null;

  // Independentes entre si (URLs assinadas de vários anexos) — cada uma é
  // uma chamada de rede real ao Storage, então rodam todas em paralelo em
  // vez de uma esperar a outra.
  const [
    notaFiscalUrlsAssinadas,
    comprovantePagamentoUrlsAssinadas,
    cotacaoUrlsAssinadas,
    documentacaoBaixaAdiantamentoUrlsAssinadas,
    saldoComprovanteUrlsAssinadas,
  ] = await Promise.all([
    Promise.all(solicitacao.notaFiscalUrls.map((url) => gerarUrlAssinada(url))),
    Promise.all(solicitacao.comprovantePagamentoUrls.map((url) => gerarUrlAssinada(url))),
    Promise.all(solicitacao.cotacaoUrls.map((url) => gerarUrlAssinada(url))),
    Promise.all(solicitacao.documentacaoBaixaAdiantamentoUrls.map((url) => gerarUrlAssinada(url))),
    Promise.all(solicitacao.saldoComprovanteUrls.map((url) => gerarUrlAssinada(url))),
  ]);

  return (
    <main className="shell">
      <div className="shell-inner" style={{ maxWidth: "36rem" }}>
        <div className="panel flex flex-col gap-4">
          <h1 className="page-title">Solicitação de compra</h1>

          <ErroMensagem erro={erro} />

          <DetalhesSolicitacao
            solicitacao={solicitacao}
            notaFiscalUrlsAssinadas={notaFiscalUrlsAssinadas}
            comprovantePagamentoUrlsAssinadas={comprovantePagamentoUrlsAssinadas}
            cotacaoUrlsAssinadas={cotacaoUrlsAssinadas}
            documentacaoBaixaAdiantamentoUrlsAssinadas={documentacaoBaixaAdiantamentoUrlsAssinadas}
            saldoComprovanteUrlsAssinadas={saldoComprovanteUrlsAssinadas}
          />

          {solicitacao.solicitanteId === usuario.id && (
            <div>
              <Link href={`/solicitacoes/nova?copiarDe=${solicitacao.id}`} className="btn-secondary">
                Copiar solicitação
              </Link>
            </div>
          )}
        </div>

        {podeAprovarNivel1 && (
          <PainelAprovacao
            titulo="Aprovação de nível 1"
            solicitacaoId={solicitacao.id}
            aprovarAction={aprovarNivel1Action}
            rejeitarAction={rejeitarAction}
          />
        )}

        {podeAprovarNivel2 && (
          <PainelAprovacao
            titulo="Aprovação de nível 2"
            solicitacaoId={solicitacao.id}
            aprovarAction={aprovarNivel2Action}
            rejeitarAction={rejeitarAction}
          />
        )}

        {podeEditarEReenviar && listasParaEdicao && (
          <PainelEdicaoReenvio
            solicitacao={solicitacao}
            listas={listasParaEdicao}
            action={editarEReenviarAction}
            dataVencimentoMinima={dataVencimentoMinima}
            valoresPreservados={valoresPreservados}
          />
        )}

        {podeEncerrarRejeitado && (
          <div className="card-block">
            <p className="muted" style={{ marginBottom: "0.75rem" }}>
              Não vai corrigir e reenviar? Você pode encerrar esta solicitação em vez disso.
            </p>
            <ExcluirButton
              action={encerrarSolicitacaoRejeitadaAction.bind(null, solicitacao.id)}
              confirmMessage="Encerrar esta solicitação? Essa ação não pode ser desfeita."
              label="Encerrar solicitação"
              labelPendente="Encerrando…"
            />
          </div>
        )}

        {podeEditarRascunho && listasParaEdicao && (
          <PainelEdicaoRascunho
            solicitacao={solicitacao}
            listas={listasParaEdicao}
            salvarAction={editarRascunhoAction}
            enviarAction={editarRascunhoEEnviarAction}
            excluirAction={excluirSolicitacaoAction}
            dataVencimentoMinima={dataVencimentoMinima}
            valoresPreservados={valoresPreservados}
          />
        )}

        {podeEditarAntesDaAprovacao && listasParaEdicao && (
          <PainelEdicaoReenvio
            solicitacao={solicitacao}
            listas={listasParaEdicao}
            action={editarAntesDaAprovacaoAction}
            dataVencimentoMinima={dataVencimentoMinima}
            valoresPreservados={valoresPreservados}
            titulo="Editar antes da aprovação"
            aviso="Ao salvar, a aprovação recomeça do zero: a solicitação volta para o primeiro aprovador, que será avisado por e-mail."
          />
        )}

        {podeEditarAntesDaAprovacao && (
          <div className="card-block">
            <p className="muted" style={{ marginBottom: "0.75rem" }}>
              Não precisa mais dessa compra? Você pode excluir a solicitação enquanto ela não foi
              aprovada.
            </p>
            <ExcluirButton
              action={excluirSolicitacaoAction.bind(null, solicitacao.id)}
              confirmMessage="Excluir esta solicitação? O aprovador será avisado e essa ação não pode ser desfeita."
              label="Excluir solicitação"
            />
          </div>
        )}

        {funcionarios && (
          <PainelDesignacaoComprador
            solicitacaoId={solicitacao.id}
            funcionarios={funcionarios}
            action={designarCompradorManualmenteAction}
          />
        )}

        {podeConfirmarCompra && (
          <PainelConfirmarCompra
            solicitacaoId={solicitacao.id}
            action={confirmarCompraAction}
            exigePrevisaoChegada={solicitacao.tipoCompra.exigePrevisaoChegada}
            rejeitarAction={rejeitarAction}
          />
        )}

        {podeEnviarParaPagamento && (
          <PainelEnviarPagamento
            solicitacaoId={solicitacao.id}
            action={enviarParaPagamentoAction}
          />
        )}

        {podeReenviarParaPagamento && (
          <PainelEnviarPagamento
            solicitacaoId={solicitacao.id}
            action={reenviarParaPagamentoAction}
            titulo="Corrigir e reenviar para pagamento"
            semEtapaDeCompra={
              solicitacao.tipoCompra.despesaPessoal ||
              solicitacao.tipoCompra.rdv ||
              solicitacao.tipoCompra.caixaInterno ||
              solicitacao.tipoCompra.fundoFixo ||
              solicitacao.tipoCompra.adiantamentoIndustrial
            }
          />
        )}

        {podeEncerrarPagamentoRecusado && (
          <div className="card-block">
            <p className="muted" style={{ marginBottom: "0.75rem" }}>
              {podeReenviarParaPagamento
                ? "Não vai corrigir e reenviar? Você pode encerrar esta solicitação em vez disso."
                : "Essa combinação não permite reenviar para pagamento — abra uma nova solicitação, ou encerre esta."}
            </p>
            <ExcluirButton
              action={encerrarSolicitacaoPagamentoRecusadoAction.bind(null, solicitacao.id)}
              confirmMessage="Encerrar esta solicitação? Essa ação não pode ser desfeita."
              label="Encerrar solicitação"
              labelPendente="Encerrando…"
            />
          </div>
        )}

        {podeAprovarPagamento && (
          <PainelRegistrarPagamento
            solicitacaoId={solicitacao.id}
            registrarAction={registrarPagamentoAction}
            recusarAction={recusarPagamentoAction}
          />
        )}

        {podeConfirmarComprovante && (
          <PainelConfirmarComprovante
            solicitacaoId={solicitacao.id}
            action={confirmarComprovanteAction}
            baixarSemComprovanteAction={baixarSemComprovanteAction}
          />
        )}

        {podeSubmeterPrestacaoContasAdiantamento && (
          <PainelPrestacaoContasAdiantamento
            solicitacaoId={solicitacao.id}
            action={submeterPrestacaoContasAdiantamentoAction}
          />
        )}

        {podeConfirmarBaixaAdiantamento && (
          <PainelConfirmarBaixaAdiantamento
            solicitacaoId={solicitacao.id}
            action={confirmarBaixaAdiantamentoAction}
          />
        )}

        {podePagarSaldoAdiantamento && (
          <PainelPagarSaldoAdiantamento
            solicitacaoId={solicitacao.id}
            action={pagarSaldoAdiantamentoAction}
          />
        )}

        <Link href="/" className="link">
          Voltar
        </Link>
      </div>
    </main>
  );
}
