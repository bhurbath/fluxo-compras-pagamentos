import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb, testDb } from "./helpers/db";
import { setEmailSender } from "@/lib/email";
import type { EmailMessage } from "@/lib/email";
import { adicionarDiasUteis } from "@/lib/dias-uteis";
import {
  criarLancamentoFundoFixo,
  excluirLancamentoFundoFixo,
  montarDemonstrativoRecarga,
  montarExtrato,
  obterControleFundoFixo,
  type MovimentoFundoFixo,
} from "@/lib/fundo-fixo";
import { solicitarRecargaFundoFixo } from "@/lib/fundo-fixo-recarga";
import { abrirChamado, listarChamados, responderChamado } from "@/lib/chamados";
import {
  aprovarNivel1,
  aprovarNivel2,
  baixarSemComprovante,
  confirmarBaixaAdiantamento,
  confirmarComprovante,
  confirmarCompra,
  criarSolicitacao,
  designarCompradorManualmente,
  DIAS_VALIDADE_LINK_COMPROVANTE,
  editarRascunho,
  editarSolicitacao,
  encerrarSolicitacaoPagamentoRecusado,
  encerrarSolicitacaoRejeitada,
  enviarParaPagamento,
  enviarSolicitacao,
  editarAntesDaAprovacao,
  excluirSolicitacao,
  listarMinhasSolicitacoes,
  listarPendentesComprador,
  listarPendentesComprovante,
  listarPendentesConfirmacaoBaixa,
  listarPendentesPagamentoSaldo,
  pagarSaldoAdiantamento,
  listarPendentesDesignacaoComprador,
  listarPendentesNivel1,
  listarPendentesNivel2,
  listarPendentesPagamento,
  listarSolicitacoesParaExportar,
  recusarPagamento,
  registrarPagamento,
  reenviarParaPagamento,
  reenviarSolicitacao,
  rejeitar,
  submeterPrestacaoContasAdiantamento,
  type CriarSolicitacaoInput,
} from "@/lib/workflow";

class FakeEmailSender {
  sent: EmailMessage[] = [];
  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }
}

async function criarUsuario(sufixo: string) {
  return testDb.usuario.create({
    data: {
      nome: `Usuário ${sufixo}`,
      email: `usuario-${sufixo}@empresa.com.br`,
      idEntra: `entra-${sufixo}`,
    },
  });
}

async function criarDepartamento(
  sufixo: string,
  overrides: { responsavelId?: string; diretorId?: string } = {}
) {
  const responsavel = overrides.responsavelId
    ? { id: overrides.responsavelId }
    : await criarUsuario(`resp-${sufixo}`);
  const diretor = overrides.diretorId
    ? { id: overrides.diretorId }
    : await criarUsuario(`dir-${sufixo}`);
  return testDb.departamento.create({
    data: {
      nome: `Departamento ${sufixo}`,
      responsavelId: responsavel.id,
      diretorId: diretor.id,
    },
  });
}

async function criarTipoCompra(
  nome: string,
  overrides: {
    despesaPessoal?: boolean;
    exigePrevisaoChegada?: boolean;
    rdv?: boolean;
    caixaInterno?: boolean;
    fundoFixo?: boolean;
    compradorEhSolicitante?: boolean;
    adiantamentoIndustrial?: boolean;
  } = {}
) {
  return testDb.tipoCompra.create({
    data: {
      nome,
      despesaPessoal: overrides.despesaPessoal ?? false,
      exigePrevisaoChegada: overrides.exigePrevisaoChegada ?? false,
      rdv: overrides.rdv ?? false,
      caixaInterno: overrides.caixaInterno ?? false,
      fundoFixo: overrides.fundoFixo ?? false,
      compradorEhSolicitante: overrides.compradorEhSolicitante ?? false,
      adiantamentoIndustrial: overrides.adiantamentoIndustrial ?? false,
    },
  });
}

async function criarFaixa(valorMin: string, valorMax: string | null, exigeNivel2: boolean) {
  return testDb.faixaAlcada.create({ data: { valorMin, valorMax, exigeNivel2 } });
}

// The template fields (fornecedor, forma de pagamento, e os 4 cadastros)
// are required on every solicitação but irrelevant to what most tests are
// asserting — this creates one of each lookup and returns a ready-to-spread
// object so each test doesn't repeat the setup.
async function criarCamposObrigatorios(sufixo = "1") {
  const [centroCusto, centroResultado, contaContabil, empresa] = await Promise.all([
    testDb.centroCusto.create({ data: { nome: `Centro de custo ${sufixo}` } }),
    testDb.centroResultado.create({ data: { nome: `Centro de resultado ${sufixo}` } }),
    testDb.contaContabil.create({ data: { nome: `Conta contábil ${sufixo}` } }),
    testDb.empresa.create({ data: { nome: `Empresa ${sufixo}` } }),
  ]);
  return {
    fornecedor: "Fornecedor Teste",
    formaPagamento: "A_VISTA" as const,
    centroCustoId: centroCusto.id,
    centroResultadoId: centroResultado.id,
    contaContabilId: contaContabil.id,
    empresaId: empresa.id,
  };
}

// Creates a full solicitação already in ENVIADO — the starting point every
// aprovarNivel1/rejeitar/listarPendentesNivel1 test needs. Caller must have
// already created whatever FaixaAlcada the test's `valor` requires.
async function criarSolicitacaoEnviada(
  sufixo: string,
  overrides: {
    solicitanteId?: string;
    responsavelId?: string;
    diretorId?: string;
    valor?: string;
  } = {}
) {
  const departamento = await criarDepartamento(sufixo, {
    responsavelId: overrides.responsavelId,
    diretorId: overrides.diretorId,
  });
  const solicitante = overrides.solicitanteId
    ? await testDb.usuario.findUniqueOrThrow({ where: { id: overrides.solicitanteId } })
    : await criarUsuario(`sol-${sufixo}`);
  const tipo = await criarTipoCompra(`Tipo ${sufixo}`);
  const campos = await criarCamposObrigatorios(sufixo);
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "Compra de teste",
    valor: overrides.valor ?? "500",
    ...campos,
  });
  const solicitacao = await enviarSolicitacao(rascunho.id);
  return { solicitacao, departamento, solicitante };
}

// A bare RASCUNHO, before enviarSolicitacao — the starting point every
// editarRascunho test needs.
async function criarSolicitacaoRascunho(sufixo: string) {
  const departamento = await criarDepartamento(sufixo);
  const solicitante = await criarUsuario(`sol-${sufixo}`);
  const tipo = await criarTipoCompra(`Tipo ${sufixo}`);
  const campos = await criarCamposObrigatorios(sufixo);
  const solicitacao = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "Compra de teste",
    valor: "500",
    ...campos,
  });
  return { solicitacao, departamento, solicitante };
}

// Builds on criarSolicitacaoEnviada by also rejecting it — the starting
// point every editarSolicitacao/reenvio test needs.
async function criarSolicitacaoRejeitada(sufixo: string) {
  const { solicitacao, departamento, solicitante } = await criarSolicitacaoEnviada(sufixo);
  const rejeitada = await rejeitar(
    solicitacao.id,
    departamento.responsavelId,
    "Motivo original de teste"
  );
  return { solicitacao: rejeitada, departamento, solicitante };
}

// Creates a full solicitação already in AGUARDANDO_NIVEL2 — the starting
// point every aprovarNivel2/listarPendentesNivel2 test needs. Uses a fixed
// alçada (valores acima de 1000 exigem nível 2) since no test needs a
// different threshold, and goes through aprovarNivel1 for real rather than
// faking the status directly.
async function criarSolicitacaoAguardandoNivel2(sufixo: string, diretorId?: string) {
  await criarFaixa("0", "1000", false);
  await criarFaixa("1000.01", null, true);
  const { solicitacao, departamento, solicitante } = await criarSolicitacaoEnviada(sufixo, {
    diretorId,
    valor: "5000",
  });
  const aguardando = await aprovarNivel1(solicitacao.id, departamento.responsavelId);
  return { solicitacao: aguardando, departamento, solicitante };
}

// Creates a full solicitação already in APROVADO (no nível 2 involved) —
// the starting point every designarComprador/designarCompradorManualmente/
// listarPendentesDesignacaoComprador test needs. Every call site only cares
// about the resulting solicitação, not the department/solicitante it was
// built from.
async function criarSolicitacaoAprovada(sufixo: string) {
  await criarFaixa("0", null, false);
  const { solicitacao, departamento } = await criarSolicitacaoEnviada(sufixo);
  return aprovarNivel1(solicitacao.id, departamento.responsavelId);
}

// Creates a full solicitação already in APROVADO with a comprador already
// designated (via matriz) — the starting point every
// confirmarCompra/enviarParaPagamento test needs.
async function criarSolicitacaoComCompradorDesignado(
  sufixo: string,
  tipoOverrides: { exigePrevisaoChegada?: boolean } = {}
) {
  const { enviada, departamento, comprador } =
    await criarSolicitacaoEnviadaComEntradaMatriz(sufixo, tipoOverrides);
  const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);
  const solicitante = await testDb.usuario.findUniqueOrThrow({
    where: { id: aprovada.solicitanteId },
  });
  return { solicitacao: aprovada, comprador, solicitante };
}

// Creates a full solicitação already in AGUARDANDO_PAGAMENTO — the starting
// point every recusarPagamento/registrarPagamento/listarPendentesPagamento
// test needs. Goes through confirmarCompra + enviarParaPagamento for real
// rather than faking the status directly.
async function criarSolicitacaoAguardandoPagamento(
  sufixo: string,
  tipoOverrides: { exigePrevisaoChegada?: boolean } = {}
) {
  const { solicitacao, comprador, solicitante } = await criarSolicitacaoComCompradorDesignado(
    sufixo,
    tipoOverrides
  );
  await confirmarCompra(
    solicitacao.id,
    comprador.id,
    tipoOverrides.exigePrevisaoChegada ? { previsaoChegada: "2026-09-30" } : {}
  );
  const aguardandoPagamento = await enviarParaPagamento(solicitacao.id, comprador.id, {
    notaFiscalUrls: [`${sufixo}/nota-fiscal.pdf`],
    metodoPagamento: "PIX",
    dadosPagamento: "Chave PIX: 12345678900",
    fornecedorDocumento: "12.345.678/0001-99",
  });
  return { solicitacao: aguardandoPagamento, comprador, solicitante };
}

// A bare PAGAMENTO_RECUSADO, recusado pelo Financeiro — o ponto de partida
// de todo teste de encerrarSolicitacaoPagamentoRecusado.
async function criarSolicitacaoPagamentoRecusado(sufixo: string) {
  const { solicitacao, comprador, solicitante } =
    await criarSolicitacaoAguardandoPagamento(sufixo);
  const financeiro = await criarUsuario(`fin-${sufixo}`);
  await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
  const recusada = await recusarPagamento(solicitacao.id, financeiro.id, "Motivo qualquer");
  return { solicitacao: recusada, comprador, solicitante };
}

async function criarEntradaMatriz(
  departamentoId: string,
  tipoCompraId: string,
  compradorId: string
) {
  return testDb.matrizComprador.create({ data: { departamentoId, tipoCompraId, compradorId } });
}

// Creates a solicitação already ENVIADO, with a matriz_comprador entry
// already set up for its (departamento, tipoCompra) pair — the shared setup
// every "designa automaticamente pela matriz" test needs before calling
// aprovarNivel1 itself.
async function criarSolicitacaoEnviadaComEntradaMatriz(
  sufixo: string,
  tipoOverrides: { exigePrevisaoChegada?: boolean } = {}
) {
  const comprador = await criarUsuario(`comp-${sufixo}`);
  await criarFaixa("0", null, false);
  const departamento = await criarDepartamento(sufixo);
  const tipo = await criarTipoCompra(`Tipo ${sufixo}`, tipoOverrides);
  await criarEntradaMatriz(departamento.id, tipo.id, comprador.id);
  const solicitante = await criarUsuario(`sol-${sufixo}`);
  const campos = await criarCamposObrigatorios(sufixo);
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "Compra de teste",
    valor: "500",
    ...campos,
  });
  const enviada = await enviarSolicitacao(rascunho.id);
  return { enviada, departamento, comprador };
}

// Reuses every field already on a solicitação as the base for an edit call
// — most editarSolicitacao tests only care about changing one or two
// fields, not retyping the whole shape each time.
function construirInputEdicao(
  solicitacao: Awaited<ReturnType<typeof criarSolicitacaoRejeitada>>["solicitacao"],
  overrides: Partial<CriarSolicitacaoInput> = {}
): CriarSolicitacaoInput {
  return {
    solicitanteId: solicitacao.solicitanteId,
    departamentoId: solicitacao.departamentoId,
    tipoCompraId: solicitacao.tipoCompraId,
    descricao: solicitacao.descricao,
    valor: solicitacao.valor.toString(),
    fornecedor: solicitacao.fornecedor,
    formaPagamento: solicitacao.formaPagamento,
    centroCustoId: solicitacao.centroCustoId,
    centroResultadoId: solicitacao.centroResultadoId,
    contaContabilId: solicitacao.contaContabilId,
    empresaId: solicitacao.empresaId,
    linkCompra: solicitacao.linkCompra,
    informacoesComplementares: solicitacao.informacoesComplementares,
    ...overrides,
  };
}

describe("workflow: criarSolicitacao", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("cria uma solicitação em rascunho", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    expect(solicitacao.status).toBe("RASCUNHO");
    expect(solicitacao.descricao).toBe("Compra de teclados");
  });

  it("rejeita descrição vazia", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "  ",
        valor: "500",
        ...campos,
      })
    ).rejects.toThrow();
  });

  it("rejeita valor zero ou negativo", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "Algo",
        valor: "0",
        ...campos,
      })
    ).rejects.toThrow();

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "Algo",
        valor: "-10",
        ...campos,
      })
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao criar", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
    });
    expect(historico).toHaveLength(1);
    expect(historico[0].evento).toBe("rascunho_criado");
  });

  it("grava a cotação/orçamento quando informada", async () => {
    const solicitante = await criarUsuario("sol-cot");
    const departamento = await criarDepartamento("mkt-cot");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios("cot");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
      cotacaoUrls: ["cotacoes/orcamento.pdf"],
    });

    expect(solicitacao.cotacaoUrls).toEqual(["cotacoes/orcamento.pdf"]);
  });

  it("aceita mais de uma cotação/orçamento, na ordem enviada", async () => {
    const solicitante = await criarUsuario("sol-cot2");
    const departamento = await criarDepartamento("mkt-cot2");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios("cot2");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
      cotacaoUrls: ["cotacoes/a.pdf", " cotacoes/b.pdf ", ""],
    });

    expect(solicitacao.cotacaoUrls).toEqual(["cotacoes/a.pdf", "cotacoes/b.pdf"]);
  });

  it("não exige cotação/orçamento — fica nula quando não informada", async () => {
    const solicitante = await criarUsuario("sol-semcot");
    const departamento = await criarDepartamento("mkt-semcot");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios("semcot");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    expect(solicitacao.cotacaoUrls).toEqual([]);
  });

  it("não exige fornecedor nem forma de pagamento quando o tipo de compra dispensa (ex.: Mercado Livre)", async () => {
    const solicitante = await criarUsuario("sol-dff");
    const departamento = await criarDepartamento("mkt-dff");
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Mercado Livre dff", dispensaFornecedorForma: true },
    });
    const campos = await criarCamposObrigatorios("dff");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra via link",
      valor: "500",
      // fornecedor e formaPagamento propositalmente omitidos.
      centroCustoId: campos.centroCustoId,
      centroResultadoId: campos.centroResultadoId,
      contaContabilId: campos.contaContabilId,
      empresaId: campos.empresaId,
    });

    expect(solicitacao.fornecedor).toBeNull();
    expect(solicitacao.formaPagamento).toBeNull();
  });

  it("continua exigindo valor mesmo quando o tipo de compra dispensa fornecedor/forma", async () => {
    const solicitante = await criarUsuario("sol-dff2");
    const departamento = await criarDepartamento("mkt-dff2");
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Mercado Livre dff2", dispensaFornecedorForma: true },
    });
    const campos = await criarCamposObrigatorios("dff2");

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "Compra via link",
        valor: "0",
        centroCustoId: campos.centroCustoId,
        centroResultadoId: campos.centroResultadoId,
        contaContabilId: campos.contaContabilId,
        empresaId: campos.empresaId,
      })
    ).rejects.toThrow();
  });

  it("continua exigindo centro de custo/resultado/conta contábil mesmo quando o tipo de compra dispensa fornecedor/forma", async () => {
    const solicitante = await criarUsuario("sol-dff3");
    const departamento = await criarDepartamento("mkt-dff3");
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Mercado Livre dff3", dispensaFornecedorForma: true },
    });
    const campos = await criarCamposObrigatorios("dff3");

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "Compra via link",
        valor: "500",
        empresaId: campos.empresaId,
      })
    ).rejects.toThrow(/centro de custo/);
  });

  it("usa a empresa fixa do tipo de compra, ignorando o que vier no formulário", async () => {
    const solicitante = await criarUsuario("sol-ef1");
    const departamento = await criarDepartamento("mkt-ef1");
    const empresaFixa = await testDb.empresa.create({ data: { nome: "SMELL ef1" } });
    const outraEmpresa = await testDb.empresa.create({ data: { nome: "Outra ef1" } });
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Mercado Livre ef1", empresaFixaId: empresaFixa.id },
    });
    const campos = await criarCamposObrigatorios("ef1");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra via link",
      valor: "500",
      fornecedor: campos.fornecedor,
      formaPagamento: campos.formaPagamento,
      centroCustoId: campos.centroCustoId,
      centroResultadoId: campos.centroResultadoId,
      contaContabilId: campos.contaContabilId,
      empresaId: outraEmpresa.id,
    });

    expect(solicitacao.empresaId).toBe(empresaFixa.id);
  });

  it("não exige empresa quando o tipo de compra tem empresa fixa", async () => {
    const solicitante = await criarUsuario("sol-ef2");
    const departamento = await criarDepartamento("mkt-ef2");
    const empresaFixa = await testDb.empresa.create({ data: { nome: "SMELL ef2" } });
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Mercado Livre ef2", empresaFixaId: empresaFixa.id },
    });
    const campos = await criarCamposObrigatorios("ef2");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra via link",
      valor: "500",
      fornecedor: campos.fornecedor,
      formaPagamento: campos.formaPagamento,
      centroCustoId: campos.centroCustoId,
      centroResultadoId: campos.centroResultadoId,
      contaContabilId: campos.contaContabilId,
      // empresaId propositalmente omitido.
    });

    expect(solicitacao.empresaId).toBe(empresaFixa.id);
  });
});

describe("workflow: criarSolicitacao — Compras pelo solicitante (vencimento)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function criarBase(sufixo: string) {
    const solicitante = await criarUsuario(`sol-${sufixo}`);
    const departamento = await criarDepartamento(sufixo);
    const tipo = await criarTipoCompra(`Compras pelo solicitante ${sufixo}`, {
      compradorEhSolicitante: true,
    });
    const campos = await criarCamposObrigatorios(sufixo);
    return { solicitante, departamento, tipo, campos };
  }

  it("exige data de vencimento", async () => {
    const { solicitante, departamento, tipo, campos } = await criarBase("cs1");

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "Assinatura de software",
        valor: "500",
        ...campos,
      })
    ).rejects.toThrow(/vencimento/);
  });

  it("rejeita uma data de vencimento com menos de 5 dias úteis de prazo", async () => {
    const { solicitante, departamento, tipo, campos } = await criarBase("cs2");
    const cedoDemais = adicionarDiasUteis(new Date(), 4).toISOString().slice(0, 10);

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "Assinatura de software",
        valor: "500",
        dataVencimento: cedoDemais,
        ...campos,
      })
    ).rejects.toThrow(/dias úteis/);
  });

  it("aceita uma data de vencimento com exatamente 5 dias úteis de prazo", async () => {
    const { solicitante, departamento, tipo, campos } = await criarBase("cs3");
    const noLimite = adicionarDiasUteis(new Date(), 5).toISOString().slice(0, 10);

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Assinatura de software",
      valor: "500",
      dataVencimento: noLimite,
      ...campos,
    });

    expect(solicitacao.dataVencimento?.toISOString().slice(0, 10)).toBe(noLimite);
  });

  it("aceita uma data de vencimento mais distante que o mínimo", async () => {
    const { solicitante, departamento, tipo, campos } = await criarBase("cs4");
    const bemAFrente = adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10);

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Assinatura de software",
      valor: "500",
      dataVencimento: bemAFrente,
      ...campos,
    });

    expect(solicitacao.dataVencimento?.toISOString().slice(0, 10)).toBe(bemAFrente);
  });
});

describe("workflow: enviarSolicitacao", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("vai para ENVIADO quando o solicitante não é o responsável do departamento", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(enviada.status).toBe("ENVIADO");
  });

  it("pula o nível 1 e vai para AGUARDANDO_NIVEL2 quando o solicitante é o responsável, mesmo que a alçada não exija nível 2", async () => {
    const responsavel = await criarUsuario("resp");
    const departamento = await criarDepartamento("mkt", { responsavelId: responsavel.id });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: responsavel.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(enviada.status).toBe("AGUARDANDO_NIVEL2");
  });

  it("pula o nível 1 e vai para AGUARDANDO_NIVEL2 quando a alçada exige nível 2 e o solicitante não é o diretor", async () => {
    const responsavel = await criarUsuario("resp");
    const departamento = await criarDepartamento("mkt", { responsavelId: responsavel.id });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const rascunho = await criarSolicitacao({
      solicitanteId: responsavel.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de servidores",
      valor: "5000",
      ...campos,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(enviada.status).toBe("AGUARDANDO_NIVEL2");
  });

  it("notifica o diretor por e-mail quando o envio pula direto para AGUARDANDO_NIVEL2", async () => {
    const enviarSpy = vi.spyOn(fake, "send");
    const responsavel = await criarUsuario("resp-dir");
    const departamento = await criarDepartamento("mkt-dir", { responsavelId: responsavel.id });
    const diretor = await testDb.usuario.findUniqueOrThrow({
      where: { id: departamento.diretorId },
    });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const rascunho = await criarSolicitacao({
      solicitanteId: responsavel.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de servidores",
      valor: "5000",
      ...campos,
    });

    await enviarSolicitacao(rascunho.id);

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: diretor.email })
    );
  });

  it("pula os dois níveis e vai direto para APROVADO quando o solicitante é responsável e diretor ao mesmo tempo", async () => {
    const pessoa = await criarUsuario("chefe");
    const departamento = await criarDepartamento("mkt", {
      responsavelId: pessoa.id,
      diretorId: pessoa.id,
    });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const rascunho = await criarSolicitacao({
      solicitanteId: pessoa.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de servidores",
      valor: "5000",
      ...campos,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(enviada.status).toBe("APROVADO");
  });

  // Caso real: Diretoria tem um diretor como responsável e o outro como
  // diretor, e LCQ tem o segundo diretor como responsável e o primeiro como
  // diretor — sem a regra, um diretor aprovava o que o outro abria.
  it("aprova na hora quando o solicitante é diretor de outro departamento e responsável deste", async () => {
    const diretorA = await criarUsuario("dir-a");
    const diretorB = await criarUsuario("dir-b");
    await criarDepartamento("outro-dir", { diretorId: diretorA.id });
    const diretoria = await criarDepartamento("diretoria", {
      responsavelId: diretorA.id,
      diretorId: diretorB.id,
    });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const rascunho = await criarSolicitacao({
      solicitanteId: diretorA.id,
      departamentoId: diretoria.id,
      tipoCompraId: tipo.id,
      descricao: "Compra da diretoria",
      valor: "5000",
      ...campos,
    });
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(enviada.status).not.toBe("ENVIADO");
    expect(enviada.status).not.toBe("AGUARDANDO_NIVEL2");
    const destinatarios = enviarSpy.mock.calls.map(([m]) => m.to);
    expect(destinatarios).not.toContain(diretorB.email);
    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: rascunho.id },
    });
    expect(historico.map((h) => h.detalhe)).toContain(
      "Aprovação dispensada — solicitante é diretor."
    );
  });

  it("aprova na hora quando o solicitante é diretor, mesmo num departamento em que não é responsável nem diretor", async () => {
    const diretor = await criarUsuario("dir-c");
    await criarDepartamento("dir-c-depto", { diretorId: diretor.id });
    const departamento = await criarDepartamento("alheio");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: diretor.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra",
      valor: "500",
      ...campos,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(["ENVIADO", "AGUARDANDO_NIVEL2"]).not.toContain(enviada.status);
  });

  it("diretor não depende de faixa de alçada cobrindo o valor", async () => {
    const diretor = await criarUsuario("dir-d");
    const departamento = await criarDepartamento("dir-d-depto", { diretorId: diretor.id });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    // Nenhuma faixa cadastrada.
    const rascunho = await criarSolicitacao({
      solicitanteId: diretor.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra",
      valor: "5000",
      ...campos,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(["ENVIADO", "AGUARDANDO_NIVEL2"]).not.toContain(enviada.status);
  });

  it("lança erro se nenhuma faixa de alçada cobre o valor", async () => {
    const responsavel = await criarUsuario("resp");
    const departamento = await criarDepartamento("mkt", { responsavelId: responsavel.id });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    // Nenhuma faixa cadastrada.
    const rascunho = await criarSolicitacao({
      solicitanteId: responsavel.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de servidores",
      valor: "5000",
      ...campos,
    });

    await expect(enviarSolicitacao(rascunho.id)).rejects.toThrow(/faixa de alçada/);
  });

  it("lança erro se nenhuma faixa cobre o valor mesmo quando o solicitante não pula nível 1", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    // Nenhuma faixa cadastrada — o caminho ENVIADO (solicitante não é o
    // responsável) também precisa validar que existe uma faixa cobrindo o
    // valor, não só o caminho de auto-aprovação.
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de servidores",
      valor: "5000",
      ...campos,
    });

    await expect(enviarSolicitacao(rascunho.id)).rejects.toThrow(/faixa de alçada/);
  });

  it("não permite enviar uma solicitação que não está em rascunho", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });
    await enviarSolicitacao(rascunho.id);

    await expect(enviarSolicitacao(rascunho.id)).rejects.toThrow();
  });

  it("grava um evento de histórico ao enviar", async () => {
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    await enviarSolicitacao(rascunho.id);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: rascunho.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual(["rascunho_criado", "enviado"]);
  });

  it("notifica o solicitante por e-mail ao enviar", async () => {
    const enviarSpy = vi.spyOn(fake, "send");
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    await enviarSolicitacao(rascunho.id);

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });

  it("notifica o responsável do departamento quando a solicitação vai para ENVIADO", async () => {
    const enviarSpy = vi.spyOn(fake, "send");
    const solicitante = await criarUsuario("sol");
    const departamento = await criarDepartamento("mkt");
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    await enviarSolicitacao(rascunho.id);

    const responsavel = await testDb.usuario.findUniqueOrThrow({
      where: { id: departamento.responsavelId },
    });
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: responsavel.email })
    );
  });

  it("notifica o diretor por e-mail mesmo quando a alçada não exige nível 2, se o solicitante é o responsável", async () => {
    const enviarSpy = vi.spyOn(fake, "send");
    const responsavel = await criarUsuario("resp");
    const departamento = await criarDepartamento("mkt", { responsavelId: responsavel.id });
    const diretor = await testDb.usuario.findUniqueOrThrow({
      where: { id: departamento.diretorId },
    });
    const tipo = await criarTipoCompra("Mercado Livre");
    const campos = await criarCamposObrigatorios();
    await criarFaixa("0", "1000", false);
    const rascunho = await criarSolicitacao({
      solicitanteId: responsavel.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teclados",
      valor: "500",
      ...campos,
    });

    await enviarSolicitacao(rascunho.id);

    // E-mail de confirmação ao solicitante + aviso de aprovação pendente ao
    // diretor — o nível 1 foi pulado (o solicitante é o próprio
    // responsável), mas o nível 2 nunca é, nesse caso.
    expect(enviarSpy).toHaveBeenCalledTimes(2);
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: diretor.email,
        subject: expect.stringContaining("aguardando sua aprovação"),
      })
    );
  });
});

describe("workflow: aprovarNivel1", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("aprova e vai para APROVADO quando a alçada não exige nível 2", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("a1");

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(aprovada.status).toBe("APROVADO");
  });

  it("vai para AGUARDANDO_NIVEL2 quando a alçada exige nível 2 e o solicitante não é o diretor", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("a2", { valor: "5000" });

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(aprovada.status).toBe("AGUARDANDO_NIVEL2");
  });

  it("notifica o diretor por e-mail quando a aprovação de nível 1 avança para nível 2", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("a2b", { valor: "5000" });
    const diretor = await testDb.usuario.findUniqueOrThrow({
      where: { id: departamento.diretorId },
    });
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: diretor.email })
    );
  });

  it("pula nível 2 e vai direto para APROVADO quando o solicitante é o diretor do departamento", async () => {
    // Diretor nunca chega a ENVIADO pelo envio (é aprovado na hora); esse
    // caminho só acontece se a pessoa virou diretora depois de enviar.
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento, solicitante } = await criarSolicitacaoEnviada("a3", {
      valor: "5000",
    });
    expect(solicitacao.status).toBe("ENVIADO");
    await testDb.departamento.update({
      where: { id: departamento.id },
      data: { diretorId: solicitante.id },
    });

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(aprovada.status).toBe("APROVADO");
  });

  it("lança erro se quem aprova não é o responsável do departamento", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao } = await criarSolicitacaoEnviada("a4");
    const intruso = await criarUsuario("intruso-a4");

    await expect(aprovarNivel1(solicitacao.id, intruso.id)).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aguardando aprovação de nível 1", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("a5");
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    await expect(
      aprovarNivel1(solicitacao.id, departamento.responsavelId)
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao aprovar", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("a6");

    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    // Sem entrada na matriz de comprador, designarComprador cai no
    // fallback e grava seu próprio evento de histórico logo em seguida.
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "aprovado",
      "aguardando_designacao_manual",
    ]);
  });

  it("notifica o solicitante por e-mail quando a aprovação finaliza a solicitação", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento, solicitante } = await criarSolicitacaoEnviada("a7");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    // Confirmação ao solicitante + aviso ao Financeiro (sem entrada na
    // matriz para esse tipo, ver designarComprador).
    expect(enviarSpy).toHaveBeenCalledTimes(2);
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });

  it("não notifica o solicitante quando a aprovação só avança para nível 2", async () => {
    // O diretor é notificado nesse caso (ver o teste "notifica o diretor..."
    // acima) — só o solicitante não deve ser, já que a decisão ainda não
    // chegou a um desfecho para ele.
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento, solicitante } = await criarSolicitacaoEnviada("a8", {
      valor: "5000",
    });
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(enviarSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });
});

describe("workflow: rejeitar", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("rejeita uma solicitação em ENVIADO quando quem rejeita é o responsável", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("r1");

    const rejeitada = await rejeitar(
      solicitacao.id,
      departamento.responsavelId,
      "Fora do orçamento"
    );

    expect(rejeitada.status).toBe("REJEITADO");
    expect(rejeitada.motivoRejeicao).toBe("Fora do orçamento");
  });

  it("rejeita uma solicitação em AGUARDANDO_NIVEL2 quando quem rejeita é o diretor", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("r2", { valor: "5000" });
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    const rejeitada = await rejeitar(
      solicitacao.id,
      departamento.diretorId,
      "Não é prioridade agora"
    );

    expect(rejeitada.status).toBe("REJEITADO");
  });

  it("lança erro se o motivo estiver vazio", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("r3");

    await expect(
      rejeitar(solicitacao.id, departamento.responsavelId, "   ")
    ).rejects.toThrow();
  });

  it("lança erro se quem rejeita não é o aprovador esperado", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao } = await criarSolicitacaoEnviada("r4");
    const intruso = await criarUsuario("intruso-r4");

    await expect(
      rejeitar(solicitacao.id, intruso.id, "Motivo qualquer")
    ).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aguardando aprovação", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("r5");
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    await expect(
      rejeitar(solicitacao.id, departamento.responsavelId, "Motivo qualquer")
    ).rejects.toThrow();
  });

  it("grava um evento de histórico com o motivo ao rejeitar", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("r6");

    await rejeitar(solicitacao.id, departamento.responsavelId, "Fora do orçamento");

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "rejeitado",
    ]);
    expect(historico.at(-1)?.detalhe).toBe("Fora do orçamento");
  });

  it("notifica o solicitante por e-mail ao rejeitar", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento, solicitante } = await criarSolicitacaoEnviada("r7");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await rejeitar(solicitacao.id, departamento.responsavelId, "Fora do orçamento");

    expect(enviarSpy).toHaveBeenCalledTimes(1);
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });

  // Comprador recusando uma compra em APROVADO — só quando o tipo de
  // compra exige previsão de chegada (ex.: Mercado Livre, cartão de
  // crédito). Ver TipoCompra.exigePrevisaoChegada em workflow.ts.
  it("permite ao comprador designado rejeitar uma compra em APROVADO quando o tipo exige previsão de chegada", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("r8", {
      exigePrevisaoChegada: true,
    });

    const rejeitada = await rejeitar(solicitacao.id, comprador.id, "Item indisponível");

    expect(rejeitada.status).toBe("REJEITADO");
    expect(rejeitada.motivoRejeicao).toBe("Item indisponível");
  });

  it("limpa o comprador designado ao rejeitar", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("r9", {
      exigePrevisaoChegada: true,
    });

    const rejeitada = await rejeitar(solicitacao.id, comprador.id, "Item indisponível");

    expect(rejeitada.compradorId).toBeNull();
  });

  it("lança erro se o comprador tenta rejeitar uma compra de um tipo que não exige previsão de chegada", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("r10");

    await expect(
      rejeitar(solicitacao.id, comprador.id, "Item indisponível")
    ).rejects.toThrow();
  });

  it("lança erro se quem tenta rejeitar não é o comprador designado, mesmo com previsão de chegada", async () => {
    const { solicitacao } = await criarSolicitacaoComCompradorDesignado("r11", {
      exigePrevisaoChegada: true,
    });
    const intruso = await criarUsuario("intruso-r11");

    await expect(
      rejeitar(solicitacao.id, intruso.id, "Item indisponível")
    ).rejects.toThrow();
  });

  it("permite reenviar e designar um comprador de novo depois de o comprador rejeitar", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, comprador, solicitante } = await criarSolicitacaoComCompradorDesignado(
      "r12",
      { exigePrevisaoChegada: true }
    );
    const departamento = await testDb.departamento.findUniqueOrThrow({
      where: { id: solicitacao.departamentoId },
    });
    const rejeitada = await rejeitar(solicitacao.id, comprador.id, "Item indisponível");
    expect(rejeitada.compradorId).toBeNull();

    const editada = await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(rejeitada)
    );
    expect(editada.status).toBe("REJEITADO");

    const reenviada = await reenviarSolicitacao(solicitacao.id);
    expect(reenviada.status).toBe("ENVIADO");

    // Ainda existe entrada na matriz de comprador — designarComprador
    // reatribui o mesmo comprador automaticamente, em vez de ficar travado
    // porque compradorId já estava preenchido (ver rejeitar em
    // workflow.ts).
    const aprovada = await aprovarNivel1(reenviada.id, departamento.responsavelId);
    expect(aprovada.status).toBe("APROVADO");
    expect(aprovada.compradorId).toBe(comprador.id);
  });
});

describe("workflow: listarPendentesNivel1", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações ENVIADO do departamento onde o usuário é responsável", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao: s1, departamento } = await criarSolicitacaoEnviada("l1");
    const { solicitacao: s2 } = await criarSolicitacaoEnviada("l1b", {
      responsavelId: departamento.responsavelId,
    });

    const pendentes = await listarPendentesNivel1(departamento.responsavelId);

    expect(pendentes.map((s) => s.id).sort()).toEqual([s1.id, s2.id].sort());
  });

  it("não lista solicitações de outro departamento nem que já saíram de ENVIADO", async () => {
    await criarFaixa("0", "1000", false);
    const { departamento } = await criarSolicitacaoEnviada("l2");
    // De outro departamento, com outro responsável.
    await criarSolicitacaoEnviada("l2-outro");
    // Do mesmo departamento, mas já aprovada — não deve mais aparecer.
    const { solicitacao: aprovada } = await criarSolicitacaoEnviada("l2-aprovada", {
      responsavelId: departamento.responsavelId,
    });
    await aprovarNivel1(aprovada.id, departamento.responsavelId);

    const pendentes = await listarPendentesNivel1(departamento.responsavelId);

    expect(pendentes).toHaveLength(1);
  });
});

describe("workflow: editarSolicitacao", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("edita os campos de uma solicitação rejeitada", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("e1");
    const novoTipo = await criarTipoCompra("Novo tipo e1");

    const editada = await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, {
        tipoCompraId: novoTipo.id,
        descricao: "Descrição corrigida",
        valor: "600",
      })
    );

    expect(editada.descricao).toBe("Descrição corrigida");
    expect(editada.valor.toString()).toBe("600");
    expect(editada.tipoCompraId).toBe(novoTipo.id);
    expect(editada.status).toBe("REJEITADO");
  });

  it("permite anexar/trocar a cotação/orçamento ao editar", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("e-cot");
    expect(solicitacao.cotacaoUrls).toEqual([]);

    const editada = await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { cotacaoUrls: ["cotacoes/nova.pdf", "cotacoes/outra.pdf"] })
    );

    expect(editada.cotacaoUrls).toEqual(["cotacoes/nova.pdf", "cotacoes/outra.pdf"]);
  });

  it("mantém o motivo da rejeição visível depois de editar, antes do reenvio", async () => {
    // motivoRejeicao só é limpo quando o reenvio de fato acontece (ver
    // reenviarSolicitacao) — se ele sumisse aqui, um reenvio que falhasse
    // logo em seguida deixaria a solicitação sem nenhum motivo visível na
    // tela, mesmo continuando REJEITADO.
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("e2");
    expect(solicitacao.motivoRejeicao).not.toBeNull();

    const editada = await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao)
    );

    expect(editada.motivoRejeicao).toBe("Motivo original de teste");
  });

  it("lança erro se a solicitação não está rejeitada", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoEnviada("e3");

    await expect(
      editarSolicitacao(
        solicitacao.id,
        solicitante.id,
        construirInputEdicao(solicitacao, { descricao: "Tentativa" })
      )
    ).rejects.toThrow();
  });

  it("lança erro se quem edita não é o solicitante", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao } = await criarSolicitacaoRejeitada("e4");
    const intruso = await criarUsuario("intruso-e4");

    await expect(
      editarSolicitacao(
        solicitacao.id,
        intruso.id,
        construirInputEdicao(solicitacao, { descricao: "Tentativa" })
      )
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao editar", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("e5");

    await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { descricao: "Descrição corrigida" })
    );

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "rejeitado",
      "editado_apos_rejeicao",
    ]);
  });
});

describe("workflow: editarRascunho", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  // Regressão: "Salvar rascunho" não tinha nenhuma tela que permitisse
  // retomar o rascunho depois — editarSolicitacao só aceitava REJEITADO,
  // então um rascunho salvo ficava permanentemente preso, sem forma de
  // editar nem enviar.
  it("edita os campos de um rascunho, sem mudar o status", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRascunho("er1");
    const novoTipo = await criarTipoCompra("Novo tipo er1");

    const editada = await editarRascunho(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, {
        tipoCompraId: novoTipo.id,
        descricao: "Descrição corrigida",
        valor: "600",
      })
    );

    expect(editada.descricao).toBe("Descrição corrigida");
    expect(editada.valor.toString()).toBe("600");
    expect(editada.tipoCompraId).toBe(novoTipo.id);
    expect(editada.status).toBe("RASCUNHO");
  });

  it("lança erro se a solicitação não está em rascunho", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoEnviada("er2");

    await expect(
      editarRascunho(
        solicitacao.id,
        solicitante.id,
        construirInputEdicao(solicitacao, { descricao: "Tentativa" })
      )
    ).rejects.toThrow();
  });

  it("lança erro se quem edita não é o solicitante", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao } = await criarSolicitacaoRascunho("er3");
    const intruso = await criarUsuario("intruso-er3");

    await expect(
      editarRascunho(
        solicitacao.id,
        intruso.id,
        construirInputEdicao(solicitacao, { descricao: "Tentativa" })
      )
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao editar, e continua enviável em seguida", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRascunho("er4");

    await editarRascunho(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { descricao: "Descrição corrigida" })
    );
    const enviada = await enviarSolicitacao(solicitacao.id);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "rascunho_editado",
      "enviado",
    ]);
    expect(enviada.status).toBe("ENVIADO");
    expect(enviada.descricao).toBe("Descrição corrigida");
  });
});

describe("workflow: excluirSolicitacao", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  // Regressão: um rascunho criado por engano não tinha como sair de "Minhas
  // solicitações" — só dava para editar ou enviar, nunca descartar.
  it("apaga o rascunho e seu histórico", async () => {
    const { solicitacao, solicitante } = await criarSolicitacaoRascunho("ex1");

    await excluirSolicitacao(solicitacao.id, solicitante.id);

    const encontrada = await testDb.solicitacao.findUnique({ where: { id: solicitacao.id } });
    expect(encontrada).toBeNull();
    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
    });
    expect(historico).toHaveLength(0);
    expect(fake.sent).toHaveLength(0);
  });

  it("apaga uma solicitação aguardando nível 1 e avisa o responsável", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante, departamento } = await criarSolicitacaoEnviada("ex2");
    const responsavel = await testDb.usuario.findUniqueOrThrow({
      where: { id: departamento.responsavelId },
    });
    fake.sent = [];

    await excluirSolicitacao(solicitacao.id, solicitante.id);

    const encontrada = await testDb.solicitacao.findUnique({ where: { id: solicitacao.id } });
    expect(encontrada).toBeNull();
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].to).toBe(responsavel.email);
    expect(fake.sent[0].subject).toContain("excluída");
  });

  it("apaga uma solicitação aguardando nível 2 e avisa o diretor", async () => {
    const { solicitacao, solicitante, departamento } =
      await criarSolicitacaoAguardandoNivel2("ex4");
    const diretor = await testDb.usuario.findUniqueOrThrow({
      where: { id: departamento.diretorId },
    });
    fake.sent = [];

    await excluirSolicitacao(solicitacao.id, solicitante.id);

    const encontrada = await testDb.solicitacao.findUnique({ where: { id: solicitacao.id } });
    expect(encontrada).toBeNull();
    expect(fake.sent.map((m) => m.to)).toEqual([diretor.email]);
  });

  it("lança erro se a solicitação já foi aprovada", async () => {
    const aprovada = await criarSolicitacaoAprovada("ex5");

    await expect(excluirSolicitacao(aprovada.id, aprovada.solicitanteId)).rejects.toThrow();
    const aindaExiste = await testDb.solicitacao.findUnique({ where: { id: aprovada.id } });
    expect(aindaExiste).not.toBeNull();
  });

  it("lança erro se quem exclui não é o solicitante", async () => {
    const { solicitacao } = await criarSolicitacaoRascunho("ex3");
    const intruso = await criarUsuario("intruso-ex3");

    await expect(excluirSolicitacao(solicitacao.id, intruso.id)).rejects.toThrow();
    const aindaExiste = await testDb.solicitacao.findUnique({ where: { id: solicitacao.id } });
    expect(aindaExiste).not.toBeNull();
  });
});

describe("workflow: editarAntesDaAprovacao", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("edita uma solicitação aguardando nível 1 e reenvia ao responsável", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante, departamento } = await criarSolicitacaoEnviada("ea1");
    const responsavel = await testDb.usuario.findUniqueOrThrow({
      where: { id: departamento.responsavelId },
    });
    fake.sent = [];

    const editada = await editarAntesDaAprovacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { descricao: "Descrição corrigida" })
    );

    expect(editada.descricao).toBe("Descrição corrigida");
    expect(editada.status).toBe("ENVIADO");
    expect(fake.sent.map((m) => m.to)).toContain(responsavel.email);
    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "editado_antes_aprovacao",
      "reenviado",
    ]);
  });

  // A aprovação de nível 1 já dada não pode valer para dados que o
  // responsável não viu — recomeça do zero.
  it("volta para o nível 1 quando editada aguardando o nível 2", async () => {
    const { solicitacao, solicitante } = await criarSolicitacaoAguardandoNivel2("ea2");

    const editada = await editarAntesDaAprovacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { valor: "800" })
    );

    expect(editada.status).toBe("ENVIADO");
    expect(editada.valor.toString()).toBe("800");
  });

  it("lança erro se a solicitação já foi aprovada", async () => {
    const aprovada = await criarSolicitacaoAprovada("ea3");

    await expect(
      editarAntesDaAprovacao(
        aprovada.id,
        aprovada.solicitanteId,
        construirInputEdicao(aprovada, { descricao: "Tentativa" })
      )
    ).rejects.toThrow();
    const intacta = await testDb.solicitacao.findUniqueOrThrow({ where: { id: aprovada.id } });
    expect(intacta.descricao).toBe("Compra de teste");
    expect(intacta.status).toBe("APROVADO");
  });

  it("lança erro se quem edita não é o solicitante", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao } = await criarSolicitacaoEnviada("ea4");
    const intruso = await criarUsuario("intruso-ea4");

    await expect(
      editarAntesDaAprovacao(
        solicitacao.id,
        intruso.id,
        construirInputEdicao(solicitacao, { descricao: "Tentativa" })
      )
    ).rejects.toThrow();
    const intacta = await testDb.solicitacao.findUniqueOrThrow({ where: { id: solicitacao.id } });
    expect(intacta.status).toBe("ENVIADO");
  });
});

describe("workflow: encerrarSolicitacaoRejeitada", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  // Regressão: uma solicitação rejeitada só podia ser corrigida e
  // reenviada — sem forma de desistir, ficava como pendência permanente
  // (fila do Financeiro, relatório de SLA) até alguém decidir reenviar.
  it("encerra a solicitação, indo para CANCELADO", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("enc1");

    await encerrarSolicitacaoRejeitada(solicitacao.id, solicitante.id);

    const atualizada = await testDb.solicitacao.findUniqueOrThrow({
      where: { id: solicitacao.id },
    });
    expect(atualizada.status).toBe("CANCELADO");
  });

  it("grava um evento de histórico ao encerrar", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("enc2");

    await encerrarSolicitacaoRejeitada(solicitacao.id, solicitante.id);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("encerrado_apos_rejeicao");
    expect(historico.at(-1)?.atorId).toBe(solicitante.id);
  });

  it("lança erro se a solicitação não está rejeitada", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoEnviada("enc3");

    await expect(
      encerrarSolicitacaoRejeitada(solicitacao.id, solicitante.id)
    ).rejects.toThrow();
  });

  it("lança erro se quem encerra não é o solicitante", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao } = await criarSolicitacaoRejeitada("enc4");
    const intruso = await criarUsuario("intruso-enc4");

    await expect(encerrarSolicitacaoRejeitada(solicitacao.id, intruso.id)).rejects.toThrow();
    const aindaRejeitada = await testDb.solicitacao.findUniqueOrThrow({
      where: { id: solicitacao.id },
    });
    expect(aindaRejeitada.status).toBe("REJEITADO");
  });
});

describe("workflow: encerrarSolicitacaoPagamentoRecusado", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("encerra a solicitação, indo para CANCELADO", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoPagamentoRecusado("enc5");

    await encerrarSolicitacaoPagamentoRecusado(solicitacao.id, comprador.id);

    const atualizada = await testDb.solicitacao.findUniqueOrThrow({
      where: { id: solicitacao.id },
    });
    expect(atualizada.status).toBe("CANCELADO");
  });

  it("grava um evento de histórico ao encerrar", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoPagamentoRecusado("enc6");

    await encerrarSolicitacaoPagamentoRecusado(solicitacao.id, comprador.id);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("pagamento_recusado_encerrado");
    expect(historico.at(-1)?.atorId).toBe(comprador.id);
  });

  it("lança erro se a solicitação não está com pagamento recusado", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("enc7");

    await expect(
      encerrarSolicitacaoPagamentoRecusado(solicitacao.id, comprador.id)
    ).rejects.toThrow();
  });

  it("lança erro se quem encerra não é o comprador designado", async () => {
    const { solicitacao } = await criarSolicitacaoPagamentoRecusado("enc8");
    const intruso = await criarUsuario("intruso-enc8");

    await expect(
      encerrarSolicitacaoPagamentoRecusado(solicitacao.id, intruso.id)
    ).rejects.toThrow();
    const aindaRecusado = await testDb.solicitacao.findUniqueOrThrow({
      where: { id: solicitacao.id },
    });
    expect(aindaRecusado.status).toBe("PAGAMENTO_RECUSADO");
  });
});

describe("workflow: reenviarSolicitacao", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("reenvia uma solicitação rejeitada e reinicia o fluxo a partir do nível 1", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("v1");
    await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { descricao: "Corrigido" })
    );

    const reenviada = await reenviarSolicitacao(solicitacao.id);

    expect(reenviada.status).toBe("ENVIADO");
  });

  it("limpa o motivo da rejeição da solicitação ao reenviar, mas mantém visível no histórico", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("v2");
    await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { descricao: "Corrigido" })
    );

    const reenviada = await reenviarSolicitacao(solicitacao.id);

    expect(reenviada.motivoRejeicao).toBeNull();

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "rejeitado",
      "editado_apos_rejeicao",
      "reenviado",
    ]);
    const eventoRejeicao = historico.find((h) => h.evento === "rejeitado");
    expect(eventoRejeicao?.detalhe).toBe("Motivo original de teste");
  });

  it("mantém o motivo da rejeição visível se o reenvio falhar depois da edição", async () => {
    // Regressão: motivoRejeicao não pode ser limpo em editarSolicitacao —
    // só quando o reenvio de fato é confirmado. Aqui a edição sobe o valor
    // para uma faixa sem alçada cadastrada, então reenviarSolicitacao
    // lança e a solicitação continua REJEITADO com o motivo original ainda
    // visível, não silenciosamente vazio.
    await criarFaixa("0", "1000", false);
    const { solicitacao, solicitante } = await criarSolicitacaoRejeitada("v3");

    await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { valor: "999999" })
    );

    await expect(reenviarSolicitacao(solicitacao.id)).rejects.toThrow(/faixa de alçada/);

    const atual = await testDb.solicitacao.findUniqueOrThrow({ where: { id: solicitacao.id } });
    expect(atual.status).toBe("REJEITADO");
    expect(atual.motivoRejeicao).toBe("Motivo original de teste");
  });

  it("aplica auto-skip normalmente também no reenvio (solicitante é o responsável)", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento, solicitante } = await criarSolicitacaoRejeitada("v4");
    await editarSolicitacao(
      solicitacao.id,
      solicitante.id,
      construirInputEdicao(solicitacao, { descricao: "Corrigido" })
    );
    // Simula o solicitante virando responsável do próprio departamento antes
    // do reenvio, para exercitar o mesmo auto-skip que o envio original já
    // tem — resolverEstadoInicial roda do zero a cada reenvio, não retoma
    // de onde a rejeição parou.
    await testDb.departamento.update({
      where: { id: departamento.id },
      data: { responsavelId: solicitante.id },
    });

    const reenviada = await reenviarSolicitacao(solicitacao.id);

    expect(reenviada.status).toBe("AGUARDANDO_NIVEL2");
  });

  it("lança erro ao tentar reenviar uma solicitação que não está rejeitada", async () => {
    await criarFaixa("0", "1000", false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("v5");
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    await expect(reenviarSolicitacao(solicitacao.id)).rejects.toThrow();
  });

  it("lança erro ao tentar reenviar uma solicitação que ainda é rascunho", async () => {
    await criarFaixa("0", "1000", false);
    const solicitante = await criarUsuario("sol-v6");
    const departamento = await criarDepartamento("v6");
    const tipo = await criarTipoCompra("Tipo v6");
    const campos = await criarCamposObrigatorios("v6");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teste",
      valor: "500",
      ...campos,
    });

    await expect(reenviarSolicitacao(rascunho.id)).rejects.toThrow();
  });
});

describe("workflow: aprovarNivel2", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("aprova e vai direto para APROVADO", async () => {
    const { solicitacao, departamento } = await criarSolicitacaoAguardandoNivel2("n1");

    const aprovada = await aprovarNivel2(solicitacao.id, departamento.diretorId);

    expect(aprovada.status).toBe("APROVADO");
  });

  it("lança erro se quem aprova não é o diretor do departamento", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoNivel2("n2");
    const intruso = await criarUsuario("intruso-n2");

    await expect(aprovarNivel2(solicitacao.id, intruso.id)).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aguardando aprovação de nível 2", async () => {
    const { solicitacao, departamento } = await criarSolicitacaoAguardandoNivel2("n3");
    await aprovarNivel2(solicitacao.id, departamento.diretorId);

    await expect(aprovarNivel2(solicitacao.id, departamento.diretorId)).rejects.toThrow();
  });

  it("grava um evento de histórico ao aprovar", async () => {
    const { solicitacao, departamento } = await criarSolicitacaoAguardandoNivel2("n4");

    await aprovarNivel2(solicitacao.id, departamento.diretorId);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    // Sem entrada na matriz de comprador, designarComprador cai no
    // fallback e grava seu próprio evento de histórico logo em seguida.
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "aguardando_nivel2",
      "aprovado",
      "aguardando_designacao_manual",
    ]);
  });

  it("notifica o solicitante por e-mail ao aprovar", async () => {
    const { solicitacao, departamento, solicitante } =
      await criarSolicitacaoAguardandoNivel2("n5");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await aprovarNivel2(solicitacao.id, departamento.diretorId);

    // Confirmação ao solicitante + aviso ao Financeiro (sem entrada na
    // matriz para esse tipo, ver designarComprador).
    expect(enviarSpy).toHaveBeenCalledTimes(2);
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });
});

describe("workflow: listarPendentesNivel2", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações AGUARDANDO_NIVEL2 do departamento onde o usuário é diretor", async () => {
    const { solicitacao, departamento } = await criarSolicitacaoAguardandoNivel2("d1");

    const pendentes = await listarPendentesNivel2(departamento.diretorId);

    expect(pendentes.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("não lista solicitações de outro departamento nem que já saíram de AGUARDANDO_NIVEL2", async () => {
    const { departamento } = await criarSolicitacaoAguardandoNivel2("d2");
    // De outro departamento, com outro diretor.
    await criarSolicitacaoAguardandoNivel2("d2-outro");
    // Do mesmo departamento, mas já aprovada — não deve mais aparecer.
    const { solicitacao: aprovada } = await criarSolicitacaoAguardandoNivel2(
      "d2-aprovada",
      departamento.diretorId
    );
    await aprovarNivel2(aprovada.id, departamento.diretorId);

    const pendentes = await listarPendentesNivel2(departamento.diretorId);

    expect(pendentes).toHaveLength(1);
  });
});

describe("workflow: designarComprador (automático)", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("designa o comprador automaticamente quando há uma entrada na matriz", async () => {
    const { enviada, departamento, comprador } =
      await criarSolicitacaoEnviadaComEntradaMatriz("m1");

    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);

    expect(aprovada.compradorId).toBe(comprador.id);
  });

  it("mantém compradorId nulo e notifica a lista do Financeiro quando não há entrada na matriz", async () => {
    const enviarSpy = vi.spyOn(fake, "send");

    const solicitacao = await criarSolicitacaoAprovada("m2");

    expect(solicitacao.compradorId).toBeNull();
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("notifica o comprador designado automaticamente por e-mail", async () => {
    const { enviada, departamento, comprador } =
      await criarSolicitacaoEnviadaComEntradaMatriz("m3");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await aprovarNivel1(enviada.id, departamento.responsavelId);

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: comprador.email })
    );
  });

  it("grava um evento de histórico ao designar automaticamente pela matriz", async () => {
    const { enviada, departamento } = await criarSolicitacaoEnviadaComEntradaMatriz("m4");

    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: aprovada.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "aprovado",
      "comprador_designado",
    ]);
  });

  it("designa automaticamente também ao aprovar de nível 2", async () => {
    const comprador = await criarUsuario("comp-m5");
    const { solicitacao, departamento } = await criarSolicitacaoAguardandoNivel2("m5");
    await criarEntradaMatriz(departamento.id, solicitacao.tipoCompraId, comprador.id);

    const aprovada = await aprovarNivel2(solicitacao.id, departamento.diretorId);

    expect(aprovada.compradorId).toBe(comprador.id);
  });

  it("designa automaticamente também quando o envio pula direto para aprovado (solicitante é responsável e diretor)", async () => {
    const comprador = await criarUsuario("comp-m6");
    await criarFaixa("0", null, false);
    const pessoa = await criarUsuario("resp-m6");
    const departamento = await criarDepartamento("m6", {
      responsavelId: pessoa.id,
      diretorId: pessoa.id,
    });
    const tipo = await criarTipoCompra("Tipo m6");
    await criarEntradaMatriz(departamento.id, tipo.id, comprador.id);
    const campos = await criarCamposObrigatorios("m6");
    const rascunho = await criarSolicitacao({
      solicitanteId: pessoa.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teste",
      valor: "500",
      ...campos,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(enviada.status).toBe("APROVADO");
    expect(enviada.compradorId).toBe(comprador.id);
  });

  it("designa o próprio solicitante quando o tipo de compra está configurado assim", async () => {
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento("m7");
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Tipo m7", compradorEhSolicitante: true },
    });
    const solicitante = await criarUsuario("sol-m7");
    const campos = await criarCamposObrigatorios("m7");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teste",
      valor: "500",
      // compradorEhSolicitante agora também exige dataVencimento (ver
      // validarCriarSolicitacao) — irrelevante para o que este teste
      // verifica, só precisa ser uma data válida bem à frente.
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
    });
    const enviada = await enviarSolicitacao(rascunho.id);

    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);

    expect(aprovada.status).toBe("APROVADO");
    expect(aprovada.compradorId).toBe(solicitante.id);
  });

  it("notifica o solicitante como comprador designado quando o tipo de compra está configurado assim", async () => {
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento("m8");
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Tipo m8", compradorEhSolicitante: true },
    });
    const solicitante = await criarUsuario("sol-m8");
    const campos = await criarCamposObrigatorios("m8");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teste",
      valor: "500",
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
    });
    const enviada = await enviarSolicitacao(rascunho.id);
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await aprovarNivel1(enviada.id, departamento.responsavelId);

    expect(enviarSpy).toHaveBeenCalledWith(expect.objectContaining({ to: solicitante.email }));
  });

  it("grava um evento de histórico ao designar o solicitante como comprador", async () => {
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento("m9");
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Tipo m9", compradorEhSolicitante: true },
    });
    const solicitante = await criarUsuario("sol-m9");
    const campos = await criarCamposObrigatorios("m9");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teste",
      valor: "500",
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
    });
    const enviada = await enviarSolicitacao(rascunho.id);

    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: aprovada.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "aprovado",
      "comprador_designado",
    ]);
  });

  it("prioriza compradorEhSolicitante sobre uma entrada na matriz", async () => {
    await criarFaixa("0", null, false);
    const outroComprador = await criarUsuario("comp-m10");
    const departamento = await criarDepartamento("m10");
    const tipo = await testDb.tipoCompra.create({
      data: { nome: "Tipo m10", compradorEhSolicitante: true },
    });
    await criarEntradaMatriz(departamento.id, tipo.id, outroComprador.id);
    const solicitante = await criarUsuario("sol-m10");
    const campos = await criarCamposObrigatorios("m10");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra de teste",
      valor: "500",
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
    });
    const enviada = await enviarSolicitacao(rascunho.id);

    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);

    expect(aprovada.compradorId).toBe(solicitante.id);
  });
});

describe("workflow: designarCompradorManualmente", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("designa o comprador escolhido manualmente", async () => {
    const solicitacao = await criarSolicitacaoAprovada("man1");
    const financeiro = await criarUsuario("fin-man1");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const comprador = await criarUsuario("comp-man1");

    const designada = await designarCompradorManualmente(
      solicitacao.id,
      financeiro.id,
      comprador.id
    );

    expect(designada.compradorId).toBe(comprador.id);
  });

  it("lança erro se quem designa não é do Financeiro", async () => {
    const solicitacao = await criarSolicitacaoAprovada("man2");
    const naoFinanceiro = await criarUsuario("naofin-man2");
    const comprador = await criarUsuario("comp-man2");

    await expect(
      designarCompradorManualmente(solicitacao.id, naoFinanceiro.id, comprador.id)
    ).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aprovada", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoEnviada("man3");
    const financeiro = await criarUsuario("fin-man3");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const comprador = await criarUsuario("comp-man3");

    await expect(
      designarCompradorManualmente(solicitacao.id, financeiro.id, comprador.id)
    ).rejects.toThrow();
  });

  it("lança erro se a solicitação já tem comprador designado", async () => {
    const solicitacao = await criarSolicitacaoAprovada("man4");
    const financeiro = await criarUsuario("fin-man4");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const comprador1 = await criarUsuario("comp-man4a");
    const comprador2 = await criarUsuario("comp-man4b");
    await designarCompradorManualmente(solicitacao.id, financeiro.id, comprador1.id);

    await expect(
      designarCompradorManualmente(solicitacao.id, financeiro.id, comprador2.id)
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao designar manualmente", async () => {
    const solicitacao = await criarSolicitacaoAprovada("man5");
    const financeiro = await criarUsuario("fin-man5");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const comprador = await criarUsuario("comp-man5");

    await designarCompradorManualmente(solicitacao.id, financeiro.id, comprador.id);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("comprador_designado");
    expect(historico.at(-1)?.atorId).toBe(financeiro.id);
  });

  it("notifica o comprador designado manualmente por e-mail", async () => {
    const solicitacao = await criarSolicitacaoAprovada("man6");
    const financeiro = await criarUsuario("fin-man6");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const comprador = await criarUsuario("comp-man6");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await designarCompradorManualmente(solicitacao.id, financeiro.id, comprador.id);

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: comprador.email })
    );
  });
});

describe("workflow: listarPendentesDesignacaoComprador", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações aprovadas sem comprador designado", async () => {
    const solicitacao = await criarSolicitacaoAprovada("p1");

    const pendentes = await listarPendentesDesignacaoComprador();

    expect(pendentes.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("não lista solicitações com comprador já designado nem em outros status", async () => {
    // Aprovada, mas já com comprador — não deve aparecer.
    const comComprador = await criarSolicitacaoAprovada("p2");
    const financeiro = await criarUsuario("fin-p2");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const comprador = await criarUsuario("comp-p2");
    await designarCompradorManualmente(comComprador.id, financeiro.id, comprador.id);

    // Ainda enviada, nem aprovada — não deve aparecer.
    await criarSolicitacaoEnviada("p2-enviada");

    const pendentes = await listarPendentesDesignacaoComprador();

    expect(pendentes).toHaveLength(0);
  });
});

describe("workflow: confirmarCompra", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("confirma a compra e transiciona para COMPRA_CONFIRMADA", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("cc1");

    const confirmada = await confirmarCompra(solicitacao.id, comprador.id);

    expect(confirmada.status).toBe("COMPRA_CONFIRMADA");
  });

  it("lança erro se quem confirma não é o comprador designado", async () => {
    const { solicitacao } = await criarSolicitacaoComCompradorDesignado("cc2");
    const outro = await criarUsuario("outro-cc2");

    await expect(confirmarCompra(solicitacao.id, outro.id)).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aprovada", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("cc3");
    await confirmarCompra(solicitacao.id, comprador.id);

    await expect(confirmarCompra(solicitacao.id, comprador.id)).rejects.toThrow();
  });

  it("grava um evento de histórico ao confirmar a compra", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("cc4");

    await confirmarCompra(solicitacao.id, comprador.id);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("compra_confirmada");
    expect(historico.at(-1)?.atorId).toBe(comprador.id);
  });

  it("notifica o solicitante por e-mail", async () => {
    const { solicitacao, comprador, solicitante } =
      await criarSolicitacaoComCompradorDesignado("cc5");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await confirmarCompra(solicitacao.id, comprador.id);

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });

  it("não exige previsão de chegada quando o tipo de compra não exige", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("cc6");

    const confirmada = await confirmarCompra(solicitacao.id, comprador.id);

    expect(confirmada.status).toBe("COMPRA_CONFIRMADA");
    expect(confirmada.previsaoChegada).toBeNull();
  });

  it("exige previsão de chegada quando o tipo de compra exige (ex.: Mercado Livre)", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("cc7", {
      exigePrevisaoChegada: true,
    });

    await expect(confirmarCompra(solicitacao.id, comprador.id)).rejects.toThrow(
      /previsão de chegada/
    );
  });

  it("grava a previsão de chegada e avisa o solicitante dela por e-mail", async () => {
    const { solicitacao, comprador, solicitante } = await criarSolicitacaoComCompradorDesignado(
      "cc8",
      { exigePrevisaoChegada: true }
    );
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    const confirmada = await confirmarCompra(solicitacao.id, comprador.id, {
      previsaoChegada: "2026-09-30",
    });

    expect(confirmada.previsaoChegada?.toISOString().slice(0, 10)).toBe("2026-09-30");
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: solicitante.email,
        html: expect.stringContaining("Previsão de chegada"),
      })
    );
  });
});

// Input válido para enviarParaPagamento — a maioria dos testes só quer
// passar pela validação dos campos obrigatórios sem testar essa validação em
// si; os testes que testam essa validação sobrescrevem um campo por vez.
const INPUT_PAGAMENTO_VALIDO = {
  notaFiscalUrls: ["sol-teste/1700000000000-nota-fiscal.pdf"],
  metodoPagamento: "PIX" as const,
  dadosPagamento: "Chave PIX: 12345678900",
  fornecedorDocumento: "12.345.678/0001-99",
};

describe("workflow: enviarParaPagamento", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("envia para pagamento e transiciona para AGUARDANDO_PAGAMENTO", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep1");
    await confirmarCompra(solicitacao.id, comprador.id);

    const enviada = await enviarParaPagamento(
      solicitacao.id,
      comprador.id,
      INPUT_PAGAMENTO_VALIDO
    );

    expect(enviada.status).toBe("AGUARDANDO_PAGAMENTO");
  });

  it("grava nota fiscal, método de pagamento, dados de pagamento e CNPJ/CPF do fornecedor", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep1b");
    await confirmarCompra(solicitacao.id, comprador.id);

    const enviada = await enviarParaPagamento(
      solicitacao.id,
      comprador.id,
      INPUT_PAGAMENTO_VALIDO
    );

    expect(enviada.notaFiscalUrls).toEqual(INPUT_PAGAMENTO_VALIDO.notaFiscalUrls);
    expect(enviada.metodoPagamento).toBe("PIX");
    expect(enviada.dadosPagamento).toBe(INPUT_PAGAMENTO_VALIDO.dadosPagamento);
    expect(enviada.fornecedorDocumento).toBe(INPUT_PAGAMENTO_VALIDO.fornecedorDocumento);
  });

  it("grava mais de uma nota fiscal/comprovante quando mais de um arquivo é enviado", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep1c");
    await confirmarCompra(solicitacao.id, comprador.id);

    const enviada = await enviarParaPagamento(solicitacao.id, comprador.id, {
      ...INPUT_PAGAMENTO_VALIDO,
      notaFiscalUrls: ["ep1c/nota-fiscal.pdf", "ep1c/boleto.pdf"],
    });

    expect(enviada.notaFiscalUrls).toEqual(["ep1c/nota-fiscal.pdf", "ep1c/boleto.pdf"]);
  });

  it("lança erro se a nota fiscal não for informada", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep2");
    await confirmarCompra(solicitacao.id, comprador.id);

    await expect(
      enviarParaPagamento(solicitacao.id, comprador.id, {
        ...INPUT_PAGAMENTO_VALIDO,
        notaFiscalUrls: [],
      })
    ).rejects.toThrow();
  });

  it("lança erro se quem envia não é o comprador designado", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep3");
    await confirmarCompra(solicitacao.id, comprador.id);
    const outro = await criarUsuario("outro-ep3");

    await expect(
      enviarParaPagamento(solicitacao.id, outro.id, INPUT_PAGAMENTO_VALIDO)
    ).rejects.toThrow();
  });

  it("lança erro se a compra ainda não foi confirmada", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep4");

    await expect(
      enviarParaPagamento(solicitacao.id, comprador.id, INPUT_PAGAMENTO_VALIDO)
    ).rejects.toThrow();
  });

  it("lança erro se o método de pagamento não for informado", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep4b");
    await confirmarCompra(solicitacao.id, comprador.id);

    await expect(
      enviarParaPagamento(solicitacao.id, comprador.id, {
        ...INPUT_PAGAMENTO_VALIDO,
        metodoPagamento: "" as never,
      })
    ).rejects.toThrow();
  });

  it("lança erro se os dados de pagamento não forem informados", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep4c");
    await confirmarCompra(solicitacao.id, comprador.id);

    await expect(
      enviarParaPagamento(solicitacao.id, comprador.id, {
        ...INPUT_PAGAMENTO_VALIDO,
        dadosPagamento: "  ",
      })
    ).rejects.toThrow();
  });

  it("lança erro se o CNPJ/CPF do fornecedor não for informado", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep4d");
    await confirmarCompra(solicitacao.id, comprador.id);

    await expect(
      enviarParaPagamento(solicitacao.id, comprador.id, {
        ...INPUT_PAGAMENTO_VALIDO,
        fornecedorDocumento: "  ",
      })
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao enviar para pagamento", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("ep5");
    await confirmarCompra(solicitacao.id, comprador.id);

    await enviarParaPagamento(solicitacao.id, comprador.id, INPUT_PAGAMENTO_VALIDO);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("enviado_para_pagamento");
    expect(historico.at(-1)?.atorId).toBe(comprador.id);
  });

  it("notifica o solicitante e a lista do Financeiro por e-mail", async () => {
    const { solicitacao, comprador, solicitante } =
      await criarSolicitacaoComCompradorDesignado("ep6");
    await confirmarCompra(solicitacao.id, comprador.id);
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await enviarParaPagamento(solicitacao.id, comprador.id, INPUT_PAGAMENTO_VALIDO);

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("lança erro se a solicitação está com pagamento recusado (usar reenviarParaPagamento)", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("ep7");
    const financeiro = await criarUsuario("fin-ep7");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await recusarPagamento(solicitacao.id, financeiro.id, "Nota fiscal ilegível");

    await expect(
      enviarParaPagamento(solicitacao.id, comprador.id, INPUT_PAGAMENTO_VALIDO)
    ).rejects.toThrow();
  });

  it("notifica só o Financeiro (não o solicitante) quando o tipo de compra exige previsão de chegada", async () => {
    const { solicitacao, comprador, solicitante } = await criarSolicitacaoComCompradorDesignado(
      "ep8",
      { exigePrevisaoChegada: true }
    );
    await confirmarCompra(solicitacao.id, comprador.id, { previsaoChegada: "2026-09-30" });
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await enviarParaPagamento(solicitacao.id, comprador.id, INPUT_PAGAMENTO_VALIDO);

    expect(enviarSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });
});

describe("workflow: reenviarParaPagamento", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("reenvia a partir de PAGAMENTO_RECUSADO, limpando o motivo da recusa", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("rv1");
    const financeiro = await criarUsuario("fin-rv1");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await recusarPagamento(solicitacao.id, financeiro.id, "Nota fiscal ilegível");

    const reenviada = await reenviarParaPagamento(solicitacao.id, comprador.id, {
      ...INPUT_PAGAMENTO_VALIDO,
      notaFiscalUrls: ["rv1/nota-fiscal-corrigida.pdf"],
    });

    expect(reenviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(reenviada.motivoRecusaPagamento).toBeNull();
    expect(reenviada.notaFiscalUrls).toEqual(["rv1/nota-fiscal-corrigida.pdf"]);
  });

  it("lança erro se a solicitação não está com pagamento recusado", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("rv2");

    await expect(
      reenviarParaPagamento(solicitacao.id, comprador.id, INPUT_PAGAMENTO_VALIDO)
    ).rejects.toThrow();
  });

  it("lança erro se quem reenvia não é o comprador designado", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("rv3");
    const financeiro = await criarUsuario("fin-rv3");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await recusarPagamento(solicitacao.id, financeiro.id, "Motivo qualquer");
    const outro = await criarUsuario("outro-rv3");

    await expect(
      reenviarParaPagamento(solicitacao.id, outro.id, INPUT_PAGAMENTO_VALIDO)
    ).rejects.toThrow();
  });

  it("grava um evento reenviado_para_pagamento no histórico", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("rv4");
    const financeiro = await criarUsuario("fin-rv4");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await recusarPagamento(solicitacao.id, financeiro.id, "Motivo qualquer");

    await reenviarParaPagamento(solicitacao.id, comprador.id, INPUT_PAGAMENTO_VALIDO);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("reenviado_para_pagamento");
    expect(historico.at(-1)?.atorId).toBe(comprador.id);
  });
});

describe("workflow: recusarPagamento", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("recusa o pagamento e transiciona para PAGAMENTO_RECUSADO", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("rp1");
    const financeiro = await criarUsuario("fin-rp1");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const recusada = await recusarPagamento(solicitacao.id, financeiro.id, "Falta nota fiscal");

    expect(recusada.status).toBe("PAGAMENTO_RECUSADO");
    expect(recusada.motivoRecusaPagamento).toBe("Falta nota fiscal");
  });

  it("lança erro se o motivo estiver vazio", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("rp2");
    const financeiro = await criarUsuario("fin-rp2");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    await expect(recusarPagamento(solicitacao.id, financeiro.id, "  ")).rejects.toThrow();
  });

  it("lança erro se quem recusa não é do Financeiro", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("rp3");
    const naoFinanceiro = await criarUsuario("naofin-rp3");

    await expect(
      recusarPagamento(solicitacao.id, naoFinanceiro.id, "Motivo qualquer")
    ).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aguardando pagamento", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("rp4");
    await confirmarCompra(solicitacao.id, comprador.id);
    const financeiro = await criarUsuario("fin-rp4");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    await expect(
      recusarPagamento(solicitacao.id, financeiro.id, "Motivo qualquer")
    ).rejects.toThrow();
  });

  it("grava um evento de histórico com o motivo ao recusar", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("rp5");
    const financeiro = await criarUsuario("fin-rp5");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    await recusarPagamento(solicitacao.id, financeiro.id, "Dados bancários incorretos");

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("pagamento_recusado");
    expect(historico.at(-1)?.atorId).toBe(financeiro.id);
    expect(historico.at(-1)?.detalhe).toBe("Dados bancários incorretos");
  });

  it("notifica o comprador designado por e-mail", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("rp6");
    const financeiro = await criarUsuario("fin-rp6");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await recusarPagamento(solicitacao.id, financeiro.id, "Motivo qualquer");

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: comprador.email })
    );
  });
});

describe("workflow: compra no cartão de crédito paga por adiantamento", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  async function montarCenario(sufixo: string) {
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento(sufixo);
    const tipo = await criarTipoCompra(`Cartão ${sufixo}`, { exigePrevisaoChegada: true });
    const comprador = await criarUsuario(`comp-${sufixo}`);
    await criarEntradaMatriz(departamento.id, tipo.id, comprador.id);
    const solicitante = await criarUsuario(`sol-${sufixo}`);
    const campos = await criarCamposObrigatorios(sufixo);
    const base = {
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra no cartão por adiantamento",
      valor: "300",
      ...campos,
      formaPagamento: "ADIANTAMENTO" as const,
    };
    return { departamento, comprador, solicitante, base };
  }

  // A nota fiscal ainda não existe num adiantamento: "sem compra" (que exige
  // a documentação já na criação e pula o comprador) não pode ser usado.
  it("recusa \"sem compra\"", async () => {
    const { base } = await montarCenario("ca1");

    await expect(
      criarSolicitacao({
        ...base,
        semCompra: true,
        notaFiscalUrls: ["ca1/nota.pdf"],
        metodoPagamento: "CARTAO_CREDITO",
        dadosPagamento: "Cartão corporativo",
        fornecedorDocumento: "12.345.678/0001-99",
      })
    ).rejects.toThrow(/Adiantamento não pode ser "sem compra"/);
  });

  it("segue comprador → nota fiscal → Financeiro → PAGO sem comprovante", async () => {
    const { departamento, comprador, solicitante, base } = await montarCenario("ca2");

    const rascunho = await criarSolicitacao(base);
    await enviarSolicitacao(rascunho.id);
    const aprovada = await aprovarNivel1(rascunho.id, departamento.responsavelId);
    expect(aprovada.status).toBe("APROVADO");
    expect(aprovada.compradorId).toBe(comprador.id);

    fake.sent = [];
    const confirmada = await confirmarCompra(rascunho.id, comprador.id, {
      previsaoChegada: "2026-12-20",
    });
    expect(confirmada.status).toBe("COMPRA_CONFIRMADA");
    expect(fake.sent.map((m) => m.to)).toContain(solicitante.email);

    const enviada = await enviarParaPagamento(rascunho.id, comprador.id, {
      notaFiscalUrls: ["ca2/nota-fiscal.pdf"],
      metodoPagamento: "CARTAO_CREDITO",
      dadosPagamento: "Cartão corporativo final 1234",
      fornecedorDocumento: "12.345.678/0001-99",
    });
    expect(enviada.status).toBe("AGUARDANDO_PAGAMENTO");

    const financeiro = await criarUsuario("fin-ca2");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const registrada = await registrarPagamento(rascunho.id, financeiro.id, {
      dataPrevistaPagamento: "2026-12-22",
    });
    expect(registrada.status).toBe("PAGO");
  });
});

describe("workflow: registrarPagamento", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("registra o pagamento e transiciona para AGUARDANDO_COMPROVANTE quando o tipo exige comprovante", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("pg1");
    const financeiro = await criarUsuario("fin-pg1");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const registrada = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    expect(registrada.status).toBe("AGUARDANDO_COMPROVANTE");
    expect(registrada.comprovantePagamentoUrls).toEqual([]);
    expect(registrada.dataPrevistaPagamento?.toISOString().slice(0, 10)).toBe("2026-09-30");
  });

  it("lança erro se a data prevista não for informada", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("pg2");
    const financeiro = await criarUsuario("fin-pg2");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    await expect(
      registrarPagamento(solicitacao.id, financeiro.id, { dataPrevistaPagamento: "  " })
    ).rejects.toThrow();
  });

  it("lança erro se quem registra não é do Financeiro", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("pg3");
    const naoFinanceiro = await criarUsuario("naofin-pg3");

    await expect(
      registrarPagamento(solicitacao.id, naoFinanceiro.id, {
        dataPrevistaPagamento: "2026-09-30",
      })
    ).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aguardando pagamento", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("pg4");
    await confirmarCompra(solicitacao.id, comprador.id);
    const financeiro = await criarUsuario("fin-pg4");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    await expect(
      registrarPagamento(solicitacao.id, financeiro.id, {
        dataPrevistaPagamento: "2026-09-30",
      })
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao registrar o pagamento", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("pg5");
    const financeiro = await criarUsuario("fin-pg5");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("aguardando_comprovante");
    expect(historico.at(-1)?.atorId).toBe(financeiro.id);
  });

  it("notifica o solicitante por e-mail", async () => {
    const { solicitacao, solicitante } = await criarSolicitacaoAguardandoPagamento("pg6");
    const financeiro = await criarUsuario("fin-pg6");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });

  it("vai direto para PAGO quando o tipo de compra exige previsão de chegada (ex.: Mercado Livre)", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("pg7", {
      exigePrevisaoChegada: true,
    });
    const financeiro = await criarUsuario("fin-pg7");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const paga = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual([]);
  });
});

describe("workflow: confirmarComprovante", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  async function criarSolicitacaoAguardandoComprovante(sufixo: string) {
    const { solicitacao, solicitante } = await criarSolicitacaoAguardandoPagamento(sufixo);
    const financeiro = await criarUsuario(`fin-${sufixo}`);
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const registrada = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });
    return { solicitacao: registrada, solicitante, financeiro };
  }

  it("anexa o comprovante e transiciona para PAGO", async () => {
    const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("cc1");

    const paga = await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["cc1/comprovante.pdf"],
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual(["cc1/comprovante.pdf"]);
  });

  it("lança erro se o comprovante não for informado", async () => {
    const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("cc2");

    await expect(
      confirmarComprovante(solicitacao.id, financeiro.id, { comprovantePagamentoUrls: ["  "] })
    ).rejects.toThrow();
  });

  it("aceita mais de um comprovante", async () => {
    const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("cc7");

    const paga = await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["cc7/banco.pdf", "cc7/extrato.pdf"],
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual(["cc7/banco.pdf", "cc7/extrato.pdf"]);
  });

  it("lança erro se quem confirma não é do Financeiro", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoComprovante("cc3");
    const naoFinanceiro = await criarUsuario("naofin-cc3");

    await expect(
      confirmarComprovante(solicitacao.id, naoFinanceiro.id, {
        comprovantePagamentoUrls: ["cc3/comprovante.pdf"],
      })
    ).rejects.toThrow();
  });

  it("lança erro se a solicitação não está aguardando comprovante", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("cc4");
    const financeiro = await criarUsuario("fin-cc4");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    await expect(
      confirmarComprovante(solicitacao.id, financeiro.id, {
        comprovantePagamentoUrls: ["cc4/comprovante.pdf"],
      })
    ).rejects.toThrow();
  });

  it("grava um evento de histórico ao confirmar o comprovante", async () => {
    const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("cc5");

    await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["cc5/comprovante.pdf"],
    });

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("pago");
    expect(historico.at(-1)?.atorId).toBe(financeiro.id);
  });

  it("notifica o solicitante por e-mail", async () => {
    const { solicitacao, solicitante, financeiro } =
      await criarSolicitacaoAguardandoComprovante("cc6");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["cc6/comprovante.pdf"],
    });

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: solicitante.email })
    );
  });

  it("inclui um link numerado por comprovante no e-mail quando há mais de um", async () => {
    const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("cc8");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["cc8/banco.pdf", "cc8/extrato.pdf"],
      comprovanteUrlsAssinadas: ["https://exemplo.com/banco", "https://exemplo.com/extrato"],
    });

    const [{ html }] = enviarSpy.mock.calls.at(-1)!;
    expect(html).toContain("Baixar comprovante 1");
    expect(html).toContain("Baixar comprovante 2");
    expect(html).toContain("https://exemplo.com/banco");
    expect(html).toContain("https://exemplo.com/extrato");
  });

  it("informa no e-mail que os links de comprovante valem por 30 dias", async () => {
    const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("cc9");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["cc9/comprovante.pdf"],
      comprovanteUrlsAssinadas: ["https://exemplo.com/comprovante"],
    });

    const [{ html }] = enviarSpy.mock.calls.at(-1)!;
    expect(DIAS_VALIDADE_LINK_COMPROVANTE).toBe(30);
    expect(html).toContain("link válido por 30 dias");
  });

  describe("baixarSemComprovante", () => {
    it("conclui a solicitação sem comprovante, indo para PAGO", async () => {
      const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("bs1");

      const paga = await baixarSemComprovante(solicitacao.id, financeiro.id);

      expect(paga.status).toBe("PAGO");
      expect(paga.comprovantePagamentoUrls).toEqual([]);
    });

    it("grava o evento pago, com o detalhe de que foi sem comprovante", async () => {
      const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("bs2");

      await baixarSemComprovante(solicitacao.id, financeiro.id);

      const historico = await testDb.solicitacaoHistorico.findMany({
        where: { solicitacaoId: solicitacao.id },
        orderBy: { criadoEm: "asc" },
      });
      expect(historico.at(-1)?.evento).toBe("pago");
      expect(historico.at(-1)?.atorId).toBe(financeiro.id);
      expect(historico.at(-1)?.detalhe).toContain("sem comprovante");
    });

    it("notifica o solicitante por e-mail", async () => {
      const { solicitacao, solicitante, financeiro } =
        await criarSolicitacaoAguardandoComprovante("bs3");
      const enviarSpy = vi.spyOn(fake, "send");
      enviarSpy.mockClear();

      await baixarSemComprovante(solicitacao.id, financeiro.id);

      expect(enviarSpy).toHaveBeenCalledWith(expect.objectContaining({ to: solicitante.email }));
    });

    it("lança erro se quem dá a baixa não é do Financeiro", async () => {
      const { solicitacao } = await criarSolicitacaoAguardandoComprovante("bs4");
      const naoFinanceiro = await criarUsuario("naofin-bs4");

      await expect(baixarSemComprovante(solicitacao.id, naoFinanceiro.id)).rejects.toThrow();
      const aindaAguardando = await testDb.solicitacao.findUniqueOrThrow({
        where: { id: solicitacao.id },
      });
      expect(aindaAguardando.status).toBe("AGUARDANDO_COMPROVANTE");
    });

    it("lança erro se a solicitação não está aguardando comprovante", async () => {
      const { solicitacao } = await criarSolicitacaoAguardandoPagamento("bs5");
      const financeiro = await criarUsuario("fin-bs5");
      await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

      await expect(baixarSemComprovante(solicitacao.id, financeiro.id)).rejects.toThrow();
    });

    it("não permite dar baixa duas vezes", async () => {
      const { solicitacao, financeiro } = await criarSolicitacaoAguardandoComprovante("bs6");
      await baixarSemComprovante(solicitacao.id, financeiro.id);

      await expect(baixarSemComprovante(solicitacao.id, financeiro.id)).rejects.toThrow();
    });
  });
});

describe("workflow: adiantamento em Compras pelo solicitante", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  // Cria e envia uma solicitação de um tipo compradorEhSolicitante com forma
  // de pagamento Adiantamento (ou outra, via overrides) — ponto de partida
  // de todo teste deste describe. Ainda em ENVIADO: cada teste decide até
  // onde avançar (aprovarNivel1, registrarPagamento, etc.).
  async function criarSolicitacaoAdiantamentoEnviada(
    sufixo: string,
    overrides: { formaPagamento?: "ADIANTAMENTO" | "A_VISTA" | "PARCELADO" } = {}
  ) {
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento(sufixo);
    const tipo = await criarTipoCompra(`Tipo ${sufixo}`, { compradorEhSolicitante: true });
    const solicitante = await criarUsuario(`sol-${sufixo}`);
    const campos = await criarCamposObrigatorios(sufixo);
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Adiantamento de teste",
      valor: "500",
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
      formaPagamento: overrides.formaPagamento ?? "ADIANTAMENTO",
    });
    const enviada = await enviarSolicitacao(rascunho.id);
    return { solicitacao: enviada, departamento, solicitante };
  }

  async function criarSolicitacaoAdiantamentoAguardandoPagamento(sufixo: string) {
    const { solicitacao, departamento, solicitante } =
      await criarSolicitacaoAdiantamentoEnviada(sufixo);
    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    return { solicitacao: aprovada, departamento, solicitante };
  }

  async function criarSolicitacaoAdiantamentoAguardandoComprovante(sufixo: string) {
    const { solicitacao, solicitante } =
      await criarSolicitacaoAdiantamentoAguardandoPagamento(sufixo);
    const financeiro = await criarUsuario(`fin-${sufixo}`);
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const registrada = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });
    return { solicitacao: registrada, solicitante, financeiro };
  }

  async function criarSolicitacaoAdiantamentoAguardandoPrestacaoContas(sufixo: string) {
    const { solicitacao, solicitante, financeiro } =
      await criarSolicitacaoAdiantamentoAguardandoComprovante(sufixo);
    const comprovada = await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: [`${sufixo}/comprovante-adiantamento.pdf`],
    });
    return { solicitacao: comprovada, solicitante, financeiro };
  }

  async function criarSolicitacaoAdiantamentoAguardandoConfirmacaoBaixa(sufixo: string) {
    const { solicitacao, solicitante, financeiro } =
      await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas(sufixo);
    const enviada = await submeterPrestacaoContasAdiantamento(solicitacao.id, solicitante.id, {
      documentacaoBaixaAdiantamentoUrls: [`${sufixo}/nota-fiscal-baixa.pdf`],
    });
    return { solicitacao: enviada, solicitante, financeiro };
  }

  it("baixa sem comprovante não conclui o adiantamento: vai para a prestação de contas", async () => {
    const { solicitacao, financeiro } =
      await criarSolicitacaoAdiantamentoAguardandoComprovante("ad-bs");

    const baixada = await baixarSemComprovante(solicitacao.id, financeiro.id);

    expect(baixada.status).toBe("AGUARDANDO_PRESTACAO_CONTAS");
    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.at(-1)?.evento).toBe("baixa_sem_comprovante");
  });

  it("após aprovado, vai direto para AGUARDANDO_PAGAMENTO com o solicitante como comprador designado", async () => {
    const { solicitacao, solicitante } =
      await criarSolicitacaoAdiantamentoAguardandoPagamento("ad1");

    expect(solicitacao.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(solicitacao.compradorId).toBe(solicitante.id);
  });

  it("grava comprador_designado e enviado_para_pagamento automaticamente, sem passar por compra", async () => {
    const { solicitacao } = await criarSolicitacaoAdiantamentoAguardandoPagamento("ad2");

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "aprovado",
      "comprador_designado",
      "enviado_para_pagamento",
    ]);
  });

  it("notifica o solicitante e o Financeiro quando avança automaticamente para pagamento", async () => {
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    const { solicitacao, solicitante } = await criarSolicitacaoAdiantamentoAguardandoPagamento(
      "ad3"
    );

    expect(enviarSpy).toHaveBeenCalledWith(expect.objectContaining({ to: solicitante.email }));
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
    void solicitacao;
  });

  it("não pula a etapa quando a forma de pagamento não é Adiantamento", async () => {
    const { solicitacao } = await criarSolicitacaoAdiantamentoEnviada("ad4", {
      formaPagamento: "A_VISTA",
    });
    const departamento = await testDb.departamento.findUniqueOrThrow({
      where: { id: solicitacao.departamentoId },
    });

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(aprovada.status).toBe("APROVADO");
    expect(aprovada.compradorId).not.toBeNull();
  });

  it("marcando 'sem compra' manualmente, também fica aguardando a prestação de contas (NF) depois do comprovante", async () => {
    // Combinação legal (validarCriarSolicitacao não a proíbe): tipo
    // compradorEhSolicitante + Adiantamento, mas com a caixa "sem compra"
    // marcada manualmente pelo solicitante. Continua sendo um adiantamento:
    // o solicitante é designado comprador na aprovação e, depois do
    // comprovante, a solicitação fica aberta aguardando a NF — antes ia
    // direto para PAGO (caso real: notebooks Lenovo, nov/2026).
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento("ad12");
    const tipo = await criarTipoCompra("Tipo ad12", { compradorEhSolicitante: true });
    const solicitante = await criarUsuario("sol-ad12");
    const campos = await criarCamposObrigatorios("ad12");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Adiantamento sem compra de teste",
      valor: "500",
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
      formaPagamento: "ADIANTAMENTO",
      semCompra: true,
      notaFiscalUrls: ["ad12/documentacao.pdf"],
      metodoPagamento: "PIX",
      dadosPagamento: "Chave PIX: 12345678900",
      fornecedorDocumento: "12.345.678/0001-99",
    });
    const enviada = await enviarSolicitacao(rascunho.id);
    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);

    expect(aprovada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(aprovada.compradorId).toBe(solicitante.id);

    const financeiro = await criarUsuario("fin-ad12");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const registrada = await registrarPagamento(aprovada.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });
    expect(registrada.status).toBe("AGUARDANDO_COMPROVANTE");

    const comComprovante = await confirmarComprovante(aprovada.id, financeiro.id, {
      comprovantePagamentoUrls: ["ad12/comprovante.pdf"],
    });
    expect(comComprovante.status).toBe("AGUARDANDO_PRESTACAO_CONTAS");

    const comNf = await submeterPrestacaoContasAdiantamento(aprovada.id, solicitante.id, {
      documentacaoBaixaAdiantamentoUrls: ["ad12/nota-fiscal.pdf"],
    });
    expect(comNf.status).toBe("AGUARDANDO_CONFIRMACAO_BAIXA");

    const paga = await confirmarBaixaAdiantamento(aprovada.id, financeiro.id);
    expect(paga.status).toBe("PAGO");
  });

  it("marcando 'sem compra' manualmente, a baixa sem comprovante também fica aguardando a prestação de contas", async () => {
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento("ad13");
    const tipo = await criarTipoCompra("Tipo ad13", { compradorEhSolicitante: true });
    const solicitante = await criarUsuario("sol-ad13");
    const campos = await criarCamposObrigatorios("ad13");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Adiantamento sem compra, baixa sem comprovante",
      valor: "500",
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
      formaPagamento: "ADIANTAMENTO",
      semCompra: true,
      notaFiscalUrls: ["ad13/boleto.pdf"],
      metodoPagamento: "BOLETO",
      dadosPagamento: "Boleto anexo",
      fornecedorDocumento: "12.345.678/0001-99",
    });
    const enviada = await enviarSolicitacao(rascunho.id);
    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);
    const financeiro = await criarUsuario("fin-ad13");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await registrarPagamento(aprovada.id, financeiro.id, { dataPrevistaPagamento: "2026-09-30" });

    const baixada = await baixarSemComprovante(aprovada.id, financeiro.id);

    expect(baixada.status).toBe("AGUARDANDO_PRESTACAO_CONTAS");
  });

  it("'sem compra' com forma À vista não vira adiantamento: vai para PAGO após o comprovante", async () => {
    await criarFaixa("0", null, false);
    const departamento = await criarDepartamento("ad14");
    const tipo = await criarTipoCompra("Tipo ad14", { compradorEhSolicitante: true });
    const solicitante = await criarUsuario("sol-ad14");
    const campos = await criarCamposObrigatorios("ad14");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Sem compra à vista",
      valor: "500",
      dataVencimento: adicionarDiasUteis(new Date(), 20).toISOString().slice(0, 10),
      ...campos,
      formaPagamento: "A_VISTA",
      semCompra: true,
      notaFiscalUrls: ["ad14/nota.pdf"],
      metodoPagamento: "PIX",
      dadosPagamento: "Chave PIX: 12345678900",
      fornecedorDocumento: "12.345.678/0001-99",
    });
    const enviada = await enviarSolicitacao(rascunho.id);
    const aprovada = await aprovarNivel1(enviada.id, departamento.responsavelId);
    expect(aprovada.compradorId).toBeNull();
    const financeiro = await criarUsuario("fin-ad14");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await registrarPagamento(aprovada.id, financeiro.id, { dataPrevistaPagamento: "2026-09-30" });

    const paga = await confirmarComprovante(aprovada.id, financeiro.id, {
      comprovantePagamentoUrls: ["ad14/comprovante.pdf"],
    });

    expect(paga.status).toBe("PAGO");
  });

  it("ainda exige comprovante do Financeiro (não é dispensado como Fundo Fixo/Caixa Interno)", async () => {
    const { solicitacao, financeiro } =
      await criarSolicitacaoAdiantamentoAguardandoComprovante("ad5");

    expect(solicitacao.status).toBe("AGUARDANDO_COMPROVANTE");

    await expect(
      confirmarComprovante(solicitacao.id, financeiro.id, { comprovantePagamentoUrls: [] })
    ).rejects.toThrow();
  });

  it("ao anexar o comprovante, vai para AGUARDANDO_PRESTACAO_CONTAS em vez de PAGO", async () => {
    const { solicitacao } =
      await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas("ad6");

    expect(solicitacao.status).toBe("AGUARDANDO_PRESTACAO_CONTAS");
  });

  it("submeterPrestacaoContasAdiantamento exige documentação e só aceita o comprador designado", async () => {
    const { solicitacao, solicitante } =
      await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas("ad7");
    const outroUsuario = await criarUsuario("outro-ad7");

    await expect(
      submeterPrestacaoContasAdiantamento(solicitacao.id, solicitante.id, {
        documentacaoBaixaAdiantamentoUrls: [],
      })
    ).rejects.toThrow();

    await expect(
      submeterPrestacaoContasAdiantamento(solicitacao.id, outroUsuario.id, {
        documentacaoBaixaAdiantamentoUrls: ["ad7/nota.pdf"],
      })
    ).rejects.toThrow();
  });

  it("submeterPrestacaoContasAdiantamento grava a documentação e avança para AGUARDANDO_CONFIRMACAO_BAIXA", async () => {
    const { solicitacao } =
      await criarSolicitacaoAdiantamentoAguardandoConfirmacaoBaixa("ad8");

    expect(solicitacao.status).toBe("AGUARDANDO_CONFIRMACAO_BAIXA");
    expect(solicitacao.documentacaoBaixaAdiantamentoUrls).toEqual(["ad8/nota-fiscal-baixa.pdf"]);
  });

  it("notifica o Financeiro quando a prestação de contas é submetida", async () => {
    const { solicitacao, solicitante } =
      await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas("ad9");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await submeterPrestacaoContasAdiantamento(solicitacao.id, solicitante.id, {
      documentacaoBaixaAdiantamentoUrls: ["ad9/nota.pdf"],
    });

    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("confirmarBaixaAdiantamento exige Financeiro e conclui o fluxo em PAGO", async () => {
    const { solicitacao, solicitante } =
      await criarSolicitacaoAdiantamentoAguardandoConfirmacaoBaixa("ad10");
    const naoFinanceiro = await criarUsuario("naofin-ad10");

    await expect(confirmarBaixaAdiantamento(solicitacao.id, naoFinanceiro.id)).rejects.toThrow();

    const financeiro2 = await criarUsuario("fin2-ad10");
    await testDb.usuario.update({ where: { id: financeiro2.id }, data: { flagFinanceiro: true } });
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    const paga = await confirmarBaixaAdiantamento(solicitacao.id, financeiro2.id);

    expect(paga.status).toBe("PAGO");
    expect(enviarSpy).toHaveBeenCalledWith(expect.objectContaining({ to: solicitante.email }));
  });

  it("aparece em listarPendentesComprador (AGUARDANDO_PRESTACAO_CONTAS) e listarPendentesConfirmacaoBaixa", async () => {
    const { solicitacao, solicitante } =
      await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas("ad11");

    const pendentesComprador = await listarPendentesComprador(solicitante.id);
    expect(pendentesComprador.map((s) => s.id)).toContain(solicitacao.id);

    await submeterPrestacaoContasAdiantamento(solicitacao.id, solicitante.id, {
      documentacaoBaixaAdiantamentoUrls: ["ad11/nota.pdf"],
    });

    const pendentesConfirmacaoBaixa = await listarPendentesConfirmacaoBaixa();
    expect(pendentesConfirmacaoBaixa.map((s) => s.id)).toContain(solicitacao.id);
  });

  describe("saldo do adiantamento", () => {
    const saldoValido = {
      valor: "950",
      dataVencimento: "2027-01-10",
      metodoPagamento: "PIX" as "PIX" | "BOLETO" | null,
      dadosPagamento: "Chave PIX: 12.345.678/0001-99",
    };

    it("com saldo, a baixa vai para AGUARDANDO_PAGAMENTO_SALDO e o pagamento do saldo conclui em PAGO", async () => {
      const { solicitacao, solicitante, financeiro } =
        await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas("sd1");

      const enviada = await submeterPrestacaoContasAdiantamento(solicitacao.id, solicitante.id, {
        documentacaoBaixaAdiantamentoUrls: ["sd1/nota.pdf"],
        saldo: saldoValido,
      });
      expect(enviada.status).toBe("AGUARDANDO_CONFIRMACAO_BAIXA");
      expect(enviada.valorSaldo?.toString()).toBe("950");
      expect(enviada.saldoMetodoPagamento).toBe("PIX");
      // valor continua sendo o adiantamento aprovado.
      expect(enviada.valor.toString()).toBe("500");

      const baixada = await confirmarBaixaAdiantamento(solicitacao.id, financeiro.id);
      expect(baixada.status).toBe("AGUARDANDO_PAGAMENTO_SALDO");
      const pendentes = await listarPendentesPagamentoSaldo();
      expect(pendentes.map((s) => s.id)).toContain(solicitacao.id);

      const enviarSpy = vi.spyOn(fake, "send");
      enviarSpy.mockClear();
      const paga = await pagarSaldoAdiantamento(solicitacao.id, financeiro.id, {
        saldoComprovanteUrls: ["sd1/comprovante-saldo.pdf"],
      });
      expect(paga.status).toBe("PAGO");
      expect(paga.saldoComprovanteUrls).toEqual(["sd1/comprovante-saldo.pdf"]);
      expect(enviarSpy).toHaveBeenCalledWith(expect.objectContaining({ to: solicitante.email }));

      const historico = await testDb.solicitacaoHistorico.findMany({
        where: { solicitacaoId: solicitacao.id },
        orderBy: { criadoEm: "asc" },
      });
      const eventos = historico.map((h) => h.evento);
      expect(eventos.slice(-3)).toEqual([
        "prestacao_contas_adiantamento_enviada",
        "baixa_confirmada_saldo_pendente",
        "pago",
      ]);
      // Um único "pago": é ele que fecha o ciclo no SLA.
      expect(eventos.filter((e) => e === "pago")).toHaveLength(1);
    });

    it("sem saldo, a baixa continua concluindo em PAGO", async () => {
      const { solicitacao, financeiro } =
        await criarSolicitacaoAdiantamentoAguardandoConfirmacaoBaixa("sd2");

      expect(solicitacao.valorSaldo).toBeNull();
      const paga = await confirmarBaixaAdiantamento(solicitacao.id, financeiro.id);
      expect(paga.status).toBe("PAGO");
    });

    it("valida os dados do saldo", async () => {
      const { solicitacao, solicitante } =
        await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas("sd3");
      const enviar = (saldo: Partial<typeof saldoValido>) =>
        submeterPrestacaoContasAdiantamento(solicitacao.id, solicitante.id, {
          documentacaoBaixaAdiantamentoUrls: ["sd3/nota.pdf"],
          saldo: { ...saldoValido, ...saldo },
        });

      await expect(enviar({ valor: "0" })).rejects.toThrow(/maior que zero/);
      await expect(enviar({ valor: "abc" })).rejects.toThrow(/número válido/);
      await expect(enviar({ dataVencimento: "" })).rejects.toThrow(/vencimento/);
      await expect(enviar({ metodoPagamento: null })).rejects.toThrow(/método/);
      await expect(enviar({ dadosPagamento: "" })).rejects.toThrow(/dados de pagamento/);

      // Boleto dispensa os dados (o boleto vai anexado com a NF).
      const comBoleto = await enviar({ metodoPagamento: "BOLETO", dadosPagamento: "" });
      expect(comBoleto.status).toBe("AGUARDANDO_CONFIRMACAO_BAIXA");
      expect(comBoleto.saldoDadosPagamento).toBeNull();
    });

    it("pagarSaldoAdiantamento exige Financeiro, o status certo e aceita baixa sem comprovante", async () => {
      const { solicitacao, solicitante, financeiro } =
        await criarSolicitacaoAdiantamentoAguardandoPrestacaoContas("sd4");
      await submeterPrestacaoContasAdiantamento(solicitacao.id, solicitante.id, {
        documentacaoBaixaAdiantamentoUrls: ["sd4/nota.pdf"],
        saldo: saldoValido,
      });

      // Antes da baixa confirmada, ainda não dá para pagar o saldo.
      await expect(
        pagarSaldoAdiantamento(solicitacao.id, financeiro.id, { saldoComprovanteUrls: [] })
      ).rejects.toThrow();

      await confirmarBaixaAdiantamento(solicitacao.id, financeiro.id);
      await expect(
        pagarSaldoAdiantamento(solicitacao.id, solicitante.id, { saldoComprovanteUrls: [] })
      ).rejects.toThrow();

      const paga = await pagarSaldoAdiantamento(solicitacao.id, financeiro.id, {
        saldoComprovanteUrls: [],
      });
      expect(paga.status).toBe("PAGO");
      expect(paga.saldoComprovanteUrls).toEqual([]);
    });
  });
});

describe("workflow: listarPendentesPagamento", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações aguardando pagamento", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("lp1");

    const pendentes = await listarPendentesPagamento();

    expect(pendentes.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("não lista solicitações em outros status", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("lp2");
    await confirmarCompra(solicitacao.id, comprador.id);

    const pendentes = await listarPendentesPagamento();

    expect(pendentes).toHaveLength(0);
  });
});

describe("workflow: listarPendentesComprovante", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações aguardando comprovante", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("lc1");
    const financeiro = await criarUsuario("fin-lc1");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    const pendentes = await listarPendentesComprovante();

    expect(pendentes.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("não lista solicitações em outros status", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("lc2");

    const pendentes = await listarPendentesComprovante();

    expect(pendentes).toHaveLength(0);
    expect(solicitacao.status).toBe("AGUARDANDO_PAGAMENTO");
  });

  it("não lista solicitações já pagas (tipo que dispensa comprovante)", async () => {
    const { solicitacao } = await criarSolicitacaoAguardandoPagamento("lc3", {
      exigePrevisaoChegada: true,
    });
    const financeiro = await criarUsuario("fin-lc3");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    const pendentes = await listarPendentesComprovante();

    expect(pendentes).toHaveLength(0);
  });
});

describe("workflow: listarMinhasSolicitacoes", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações criadas pelo usuário, mais recente primeiro", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: primeira, solicitante } = await criarSolicitacaoEnviada("ms1");
    const { solicitacao: segunda } = await criarSolicitacaoEnviada("ms2", {
      solicitanteId: solicitante.id,
    });

    const minhas = await listarMinhasSolicitacoes(solicitante.id);

    expect(minhas.map((s) => s.id)).toEqual([segunda.id, primeira.id]);
  });

  it("inclui rascunhos (não só solicitações enviadas)", async () => {
    const departamento = await criarDepartamento("ms3");
    const solicitante = await criarUsuario("sol-ms3");
    const tipo = await criarTipoCompra("Tipo ms3");
    const campos = await criarCamposObrigatorios("ms3");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Rascunho de teste",
      valor: "100",
      ...campos,
    });

    const minhas = await listarMinhasSolicitacoes(solicitante.id);

    expect(minhas.map((s) => s.id)).toEqual([rascunho.id]);
  });

  it("não lista solicitações de outro usuário", async () => {
    await criarFaixa("0", null, false);
    await criarSolicitacaoEnviada("ms4");
    const outro = await criarUsuario("outro-ms4");

    const minhas = await listarMinhasSolicitacoes(outro.id);

    expect(minhas).toHaveLength(0);
  });

  it("filtra por status", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: enviada, solicitante } = await criarSolicitacaoEnviada("ms5");
    const campos = await criarCamposObrigatorios("ms5b");
    const tipo = await criarTipoCompra("Tipo ms5b");
    const rascunho = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: enviada.departamentoId,
      tipoCompraId: tipo.id,
      descricao: "Outro",
      valor: "100",
      ...campos,
    });

    const soRascunhos = await listarMinhasSolicitacoes(solicitante.id, { status: "RASCUNHO" });
    const soEnviadas = await listarMinhasSolicitacoes(solicitante.id, { status: "ENVIADO" });

    expect(soRascunhos.map((s) => s.id)).toEqual([rascunho.id]);
    expect(soEnviadas.map((s) => s.id)).toEqual([enviada.id]);
  });

  it("filtra por período de criação, com os dois extremos inclusivos", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: antiga, solicitante } = await criarSolicitacaoEnviada("ms6");
    const { solicitacao: recente } = await criarSolicitacaoEnviada("ms7", {
      solicitanteId: solicitante.id,
    });
    await testDb.solicitacao.update({
      where: { id: antiga.id },
      data: { criadoEm: new Date("2026-01-10T12:00:00.000") },
    });
    await testDb.solicitacao.update({
      where: { id: recente.id },
      data: { criadoEm: new Date("2026-03-20T12:00:00.000") },
    });

    const soAntiga = await listarMinhasSolicitacoes(solicitante.id, {
      de: new Date("2026-01-10T00:00:00.000"),
      ate: new Date("2026-02-01T23:59:59.999"),
    });
    const soRecente = await listarMinhasSolicitacoes(solicitante.id, {
      de: new Date("2026-03-01T00:00:00.000"),
    });

    expect(soAntiga.map((s) => s.id)).toEqual([antiga.id]);
    expect(soRecente.map((s) => s.id)).toEqual([recente.id]);
  });

  it("busca por trecho da descrição, sem diferenciar maiúsculas de minúsculas", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: notebook, solicitante } = await criarSolicitacaoEnviada("ms8");
    const { solicitacao: cadeira } = await criarSolicitacaoEnviada("ms9", {
      solicitanteId: solicitante.id,
    });
    await testDb.solicitacao.update({
      where: { id: notebook.id },
      data: { descricao: "Notebook para o time comercial" },
    });
    await testDb.solicitacao.update({
      where: { id: cadeira.id },
      data: { descricao: "Cadeira ergonômica" },
    });

    const resultado = await listarMinhasSolicitacoes(solicitante.id, { busca: "  NOTEBOOK " });

    expect(resultado.map((s) => s.id)).toEqual([notebook.id]);
  });
});

describe("workflow: listarPendentesComprador", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações aprovadas aguardando confirmação de compra", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("pc1");

    const pendentes = await listarPendentesComprador(comprador.id);

    expect(pendentes.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("lista solicitações com compra confirmada aguardando envio para pagamento", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoComCompradorDesignado("pc2");
    await confirmarCompra(solicitacao.id, comprador.id);

    const pendentes = await listarPendentesComprador(comprador.id);

    expect(pendentes.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("lista solicitações com pagamento recusado aguardando reenvio", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("pc3");
    const financeiro = await criarUsuario("fin-pc3");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await recusarPagamento(solicitacao.id, financeiro.id, "Motivo qualquer");

    const pendentes = await listarPendentesComprador(comprador.id);

    expect(pendentes.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("não lista solicitações aguardando pagamento", async () => {
    const { comprador } = await criarSolicitacaoAguardandoPagamento("pc4");

    const pendentes = await listarPendentesComprador(comprador.id);

    expect(pendentes).toHaveLength(0);
  });

  it("não lista solicitações já pagas", async () => {
    const { solicitacao, comprador } = await criarSolicitacaoAguardandoPagamento("pc4b");
    const financeiro = await criarUsuario("fin-pc4b");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    const pendentes = await listarPendentesComprador(comprador.id);

    expect(pendentes).toHaveLength(0);
  });

  it("não lista solicitações de outro comprador", async () => {
    await criarSolicitacaoComCompradorDesignado("pc5");
    const outro = await criarUsuario("outro-pc5");

    const pendentes = await listarPendentesComprador(outro.id);

    expect(pendentes).toHaveLength(0);
  });
});

describe("workflow: listarSolicitacoesParaExportar", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("lista solicitações sem filtro nenhum", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoEnviada("ex1");

    const exportadas = await listarSolicitacoesParaExportar({});

    expect(exportadas.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("filtra por departamento", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento } = await criarSolicitacaoEnviada("ex2");
    await criarSolicitacaoEnviada("ex2b");

    const exportadas = await listarSolicitacoesParaExportar({
      departamentoId: departamento.id,
    });

    expect(exportadas.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("filtra por status", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoEnviada("ex3");
    await criarSolicitacaoRejeitada("ex3b");

    const exportadas = await listarSolicitacoesParaExportar({
      status: "ENVIADO",
    });

    expect(exportadas.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("filtra por tipo de compra", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoEnviada("ex9");
    await criarSolicitacaoEnviada("ex9b");

    const exportadas = await listarSolicitacoesParaExportar({
      tipoCompraId: solicitacao.tipoCompraId,
    });

    expect(exportadas.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("filtra por empresa, trecho da descrição, do fornecedor e do nome do solicitante", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: alvo } = await criarSolicitacaoEnviada("exf1");
    const { solicitacao: outra } = await criarSolicitacaoEnviada("exf2");
    await testDb.solicitacao.update({
      where: { id: alvo.id },
      data: { descricao: "Chop confraternização", fornecedor: "CBR Comércio de Bebidas" },
    });
    await testDb.solicitacao.update({
      where: { id: outra.id },
      data: { descricao: "Notebook Lenovo", fornecedor: "Lenovo Tecnologia" },
    });

    const ids = async (filtros: Parameters<typeof listarSolicitacoesParaExportar>[0]) =>
      (await listarSolicitacoesParaExportar(filtros)).map((s) => s.id);

    expect(await ids({ empresaId: alvo.empresaId })).toEqual([alvo.id]);
    expect(await ids({ descricao: "CHOP" })).toEqual([alvo.id]);
    expect(await ids({ fornecedor: "bebidas" })).toEqual([alvo.id]);
    expect(await ids({ solicitante: "sol-exf2" })).toEqual([outra.id]);
    // Combinados valem juntos (E, não OU).
    expect(await ids({ descricao: "chop", fornecedor: "lenovo" })).toEqual([]);
  });

  it("inclui solicitações criadas dentro do período informado", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoEnviada("ex4");

    const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const exportadas = await listarSolicitacoesParaExportar({ de: ontem, ate: amanha });

    expect(exportadas.map((s) => s.id)).toEqual([solicitacao.id]);
  });

  it("exclui solicitações fora do período informado", async () => {
    await criarFaixa("0", null, false);
    await criarSolicitacaoEnviada("ex5");

    const semanaPassada = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const exportadas = await listarSolicitacoesParaExportar({
      de: semanaPassada,
      ate: ontem,
    });

    expect(exportadas).toHaveLength(0);
  });

  it("inclui o histórico completo, com o ator de cada evento", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, solicitante } = await criarSolicitacaoEnviada("ex6");

    const [exportada] = await listarSolicitacoesParaExportar({});

    expect(exportada.id).toBe(solicitacao.id);
    expect(exportada.historico.length).toBeGreaterThan(0);
    expect(exportada.historico[0]?.ator?.id).toBe(solicitante.id);
  });

  it("ordena por data de criação crescente por padrão", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: primeira } = await criarSolicitacaoEnviada("ex7a");
    const { solicitacao: segunda } = await criarSolicitacaoEnviada("ex7b");

    const exportadas = await listarSolicitacoesParaExportar({});

    expect(exportadas.map((s) => s.id)).toEqual([primeira.id, segunda.id]);
  });

  it("ordena por data de criação decrescente quando ordenacao é desc (tela de consulta)", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: primeira } = await criarSolicitacaoEnviada("ex8a");
    const { solicitacao: segunda } = await criarSolicitacaoEnviada("ex8b");

    const exportadas = await listarSolicitacoesParaExportar({ ordenacao: "desc" });

    expect(exportadas.map((s) => s.id)).toEqual([segunda.id, primeira.id]);
  });

  it("filtra por um conjunto de departamentos (departamentoIds, tela do gestor)", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao: doMkt, departamento: marketing } = await criarSolicitacaoEnviada("ex9a");
    const { solicitacao: doVendas, departamento: vendas } = await criarSolicitacaoEnviada("ex9b");
    await criarSolicitacaoEnviada("ex9c");

    const exportadas = await listarSolicitacoesParaExportar({
      departamentoIds: [marketing.id, vendas.id],
    });

    expect(exportadas.map((s) => s.id).sort()).toEqual([doMkt.id, doVendas.id].sort());
  });
});

// Encargos, taxas e outras despesas sem etapa de compra (ver DNI 0007:
// ENCARGOS, ANVISA, MOTOBOY) — a documentação e os dados de pagamento já
// chegam anexados na criação, então a aprovação final pula direto para
// AGUARDANDO_PAGAMENTO em vez de designação de comprador/confirmação de
// compra (ver enviarDiretoParaPagamento em src/lib/workflow.ts).
const CAMPOS_SEM_COMPRA = {
  semCompra: true as const,
  notaFiscalUrls: ["guia.pdf"],
  metodoPagamento: "PIX" as const,
  dadosPagamento: "Chave PIX: 12345678900",
  fornecedorDocumento: "12.345.678/0001-99",
};

// Cria uma solicitação sem compra já ENVIADO — mesmo papel que
// criarSolicitacaoEnviada, mas com os campos de semCompra desde a criação.
async function criarSolicitacaoSemCompraEnviada(
  sufixo: string,
  overrides: { solicitanteId?: string; responsavelId?: string; diretorId?: string; valor?: string } = {}
) {
  const departamento = await criarDepartamento(sufixo, {
    responsavelId: overrides.responsavelId,
    diretorId: overrides.diretorId,
  });
  const solicitante = overrides.solicitanteId
    ? await testDb.usuario.findUniqueOrThrow({ where: { id: overrides.solicitanteId } })
    : await criarUsuario(`sol-${sufixo}`);
  const tipo = await criarTipoCompra(`Tipo ${sufixo}`);
  const campos = await criarCamposObrigatorios(sufixo);
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "Pagamento de encargo",
    valor: overrides.valor ?? "500",
    ...campos,
    ...CAMPOS_SEM_COMPRA,
  });
  const solicitacao = await enviarSolicitacao(rascunho.id);
  return { solicitacao, departamento, solicitante };
}

describe("workflow: solicitação sem compra", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("exige documentação, método, dados de pagamento e CNPJ/CPF do fornecedor", async () => {
    const solicitante = await criarUsuario("sc1");
    const departamento = await criarDepartamento("sc1");
    const tipo = await criarTipoCompra("Tipo sc1");
    const campos = await criarCamposObrigatorios("sc1");
    const base = {
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Pagamento de encargo",
      valor: "500",
      ...campos,
      semCompra: true as const,
    };

    await expect(criarSolicitacao(base)).rejects.toThrow();
    await expect(
      criarSolicitacao({ ...base, notaFiscalUrls: ["guia.pdf"] })
    ).rejects.toThrow();
    await expect(
      criarSolicitacao({ ...base, notaFiscalUrls: ["guia.pdf"], metodoPagamento: "PIX" })
    ).rejects.toThrow();
    await expect(
      criarSolicitacao({
        ...base,
        notaFiscalUrls: ["guia.pdf"],
        metodoPagamento: "PIX",
        dadosPagamento: "Chave PIX: 123",
      })
    ).rejects.toThrow();
  });

  it("grava os campos de pagamento já na criação", async () => {
    const solicitante = await criarUsuario("sc2");
    const departamento = await criarDepartamento("sc2");
    const tipo = await criarTipoCompra("Tipo sc2");
    const campos = await criarCamposObrigatorios("sc2");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Pagamento de encargo",
      valor: "500",
      ...campos,
      ...CAMPOS_SEM_COMPRA,
    });

    expect(solicitacao.semCompra).toBe(true);
    expect(solicitacao.notaFiscalUrls).toEqual(["guia.pdf"]);
    expect(solicitacao.metodoPagamento).toBe("PIX");
    expect(solicitacao.fornecedorDocumento).toBe("12.345.678/0001-99");
  });

  it("não grava os campos de pagamento quando semCompra não é informado", async () => {
    const solicitante = await criarUsuario("sc3");
    const departamento = await criarDepartamento("sc3");
    const tipo = await criarTipoCompra("Tipo sc3");
    const campos = await criarCamposObrigatorios("sc3");

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Compra normal",
      valor: "500",
      ...campos,
      notaFiscalUrls: ["não deveria ser gravado"],
    });

    expect(solicitacao.semCompra).toBe(false);
    expect(solicitacao.notaFiscalUrls).toEqual([]);
  });

  it("ao ser aprovada (nível 1, sem exigir nível 2), pula direto para AGUARDANDO_PAGAMENTO sem designar comprador", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento } = await criarSolicitacaoSemCompraEnviada("sc4");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(aprovada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(aprovada.compradorId).toBeNull();
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("ao ser aprovada com o envio pulando direto para aprovado, também vai direto para AGUARDANDO_PAGAMENTO", async () => {
    await criarFaixa("0", null, false);
    const pessoa = await criarUsuario("resp-sc5");
    const departamento = await criarDepartamento("sc5", {
      responsavelId: pessoa.id,
      diretorId: pessoa.id,
    });
    const tipo = await criarTipoCompra("Tipo sc5");
    const campos = await criarCamposObrigatorios("sc5");
    const rascunho = await criarSolicitacao({
      solicitanteId: pessoa.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Pagamento de encargo",
      valor: "500",
      ...campos,
      ...CAMPOS_SEM_COMPRA,
    });

    const enviada = await enviarSolicitacao(rascunho.id);

    expect(enviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(enviada.compradorId).toBeNull();
  });

  it("ao ser aprovada em nível 2, também pula direto para AGUARDANDO_PAGAMENTO", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento } = await criarSolicitacaoSemCompraEnviada("sc6", {
      valor: "5000",
    });
    const aguardandoNivel2 = await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    expect(aguardandoNivel2.status).toBe("AGUARDANDO_NIVEL2");

    const aprovada = await aprovarNivel2(aguardandoNivel2.id, departamento.diretorId);

    expect(aprovada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(aprovada.compradorId).toBeNull();
  });

  it("registra um histórico direto de aprovado para enviado_para_pagamento", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento } = await criarSolicitacaoSemCompraEnviada("sc7");

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: aprovada.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "enviado",
      "aprovado",
      "enviado_para_pagamento",
    ]);
  });

  it("permite ao solicitante (não a um comprador) corrigir e reenviar após recusa de pagamento", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento, solicitante } =
      await criarSolicitacaoSemCompraEnviada("sc8");
    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    const financeiro = await criarUsuario("fin-sc8");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const recusada = await recusarPagamento(aprovada.id, financeiro.id, "Guia vencida");
    expect(recusada.status).toBe("PAGAMENTO_RECUSADO");

    const outraPessoa = await criarUsuario("outra-sc8");
    await expect(
      reenviarParaPagamento(recusada.id, outraPessoa.id, {
        notaFiscalUrls: ["guia-nova.pdf"],
        metodoPagamento: "PIX",
        dadosPagamento: "Chave PIX: nova",
        fornecedorDocumento: "12.345.678/0001-99",
      })
    ).rejects.toThrow();

    const reenviada = await reenviarParaPagamento(recusada.id, solicitante.id, {
      notaFiscalUrls: ["guia-nova.pdf"],
      metodoPagamento: "PIX",
      dadosPagamento: "Chave PIX: nova",
      fornecedorDocumento: "12.345.678/0001-99",
    });
    expect(reenviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(reenviada.notaFiscalUrls).toEqual(["guia-nova.pdf"]);
  });

  it("lista para o solicitante, em listarPendentesComprador, uma solicitação sem compra recusada", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento, solicitante } =
      await criarSolicitacaoSemCompraEnviada("sc9");
    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    const financeiro = await criarUsuario("fin-sc9");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    await recusarPagamento(aprovada.id, financeiro.id, "Guia vencida");

    const pendentes = await listarPendentesComprador(solicitante.id);

    expect(pendentes.map((s) => s.id)).toEqual([aprovada.id]);
  });
});

// Salários, encargos, benefícios, taxas etc. (ver TipoCompra.despesaPessoal)
// — formulário reduzido, sem aprovação nem etapa de compra, direto para
// AGUARDANDO_PAGAMENTO. Mesmo papel que criarSolicitacaoSemCompraEnviada,
// mas para esse tipo de compra.
async function criarSolicitacaoDespesaPessoalEnviada(
  sufixo: string,
  overrides: { solicitanteId?: string; responsavelId?: string; diretorId?: string; valor?: string } = {}
) {
  const departamento = await criarDepartamento(sufixo, {
    responsavelId: overrides.responsavelId,
    diretorId: overrides.diretorId,
  });
  const solicitante = overrides.solicitanteId
    ? await testDb.usuario.findUniqueOrThrow({ where: { id: overrides.solicitanteId } })
    : await criarUsuario(`sol-dp-${sufixo}`);
  const tipo = await criarTipoCompra(`Despesa Pessoal ${sufixo}`, { despesaPessoal: true });
  const categoria = await testDb.categoriaDespesaPessoal.create({
    data: { nome: `Categoria ${sufixo}` },
  });
  const empresa = await testDb.empresa.create({ data: { nome: `Empresa dp ${sufixo}` } });
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "Vale-transporte",
    valor: overrides.valor ?? "500",
    fornecedor: "Fornecedor Teste",
    empresaId: empresa.id,
    categoriaDespesaPessoalId: categoria.id,
    dataVencimento: "2026-09-30",
    notaFiscalUrls: ["guia.pdf"],
  });
  const solicitacao = await enviarSolicitacao(rascunho.id);
  return { solicitacao, departamento, solicitante, tipo, categoria };
}

describe("workflow: despesa de pessoal", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("exige categoria, data de vencimento e ao menos um anexo", async () => {
    const solicitante = await criarUsuario("dp1");
    const departamento = await criarDepartamento("dp1");
    const tipo = await criarTipoCompra("Despesa Pessoal dp1", { despesaPessoal: true });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa dp1" } });
    const base = {
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Vale-transporte",
      valor: "500",
      fornecedor: "Fornecedor Teste",
      empresaId: empresa.id,
    };

    await expect(criarSolicitacao(base)).rejects.toThrow(/categoria/);
    await expect(
      criarSolicitacao({ ...base, categoriaDespesaPessoalId: "categoria-x" })
    ).rejects.toThrow(/vencimento/);
    await expect(
      criarSolicitacao({
        ...base,
        categoriaDespesaPessoalId: "categoria-x",
        dataVencimento: "2026-09-30",
      })
    ).rejects.toThrow(/anexo/);
  });

  it("não exige os campos padrão (centro de custo, resultado, conta contábil, forma de pagamento)", async () => {
    const solicitante = await criarUsuario("dp2");
    const departamento = await criarDepartamento("dp2");
    const tipo = await criarTipoCompra("Despesa Pessoal dp2", { despesaPessoal: true });
    const categoria = await testDb.categoriaDespesaPessoal.create({
      data: { nome: "Categoria dp2" },
    });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa dp2" } });

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Vale-transporte",
      valor: "500",
      fornecedor: "Fornecedor Teste",
      empresaId: empresa.id,
      categoriaDespesaPessoalId: categoria.id,
      dataVencimento: "2026-09-30",
      notaFiscalUrls: ["guia.pdf"],
    });

    expect(solicitacao.centroCustoId).toBeNull();
    expect(solicitacao.centroResultadoId).toBeNull();
    expect(solicitacao.contaContabilId).toBeNull();
    expect(solicitacao.formaPagamento).toBeNull();
    expect(solicitacao.semCompra).toBe(true);
    expect(solicitacao.categoriaDespesaPessoalId).toBe(categoria.id);
    expect(solicitacao.notaFiscalUrls).toEqual(["guia.pdf"]);
  });

  // Regressão: o formulário de despesa de pessoal (ver CamposSolicitacao)
  // nunca coleta fornecedor — não tem esse campo na tela. Sem esse teste,
  // toda solicitação de despesa de pessoal real (nunca as de teste, que
  // sempre passavam um fornecedor "de brinde") quebrava com "O fornecedor
  // é obrigatório." ao ser criada — validarCriarSolicitacao dispensava
  // RDV/Caixa Interno/Fundo Fixo do fornecedor, mas não despesaPessoal,
  // apesar do comentário no próprio tipo CriarSolicitacaoInput.fornecedor
  // já documentar essa dispensa.
  it("não exige fornecedor — o formulário nem o coleta", async () => {
    const solicitante = await criarUsuario("dp2b");
    const departamento = await criarDepartamento("dp2b");
    const tipo = await criarTipoCompra("Despesa Pessoal dp2b", { despesaPessoal: true });
    const categoria = await testDb.categoriaDespesaPessoal.create({
      data: { nome: "Categoria dp2b" },
    });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa dp2b" } });

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Vale-transporte",
      valor: "500",
      empresaId: empresa.id,
      categoriaDespesaPessoalId: categoria.id,
      dataVencimento: "2026-09-30",
      notaFiscalUrls: ["guia.pdf"],
    });

    expect(solicitacao.fornecedor).toBeNull();
  });

  it("grava nº do pedido e dados de pagamento, ambos opcionais, e mantém método/CNPJ-CPF nulos", async () => {
    const solicitante = await criarUsuario("dp3");
    const departamento = await criarDepartamento("dp3");
    const tipo = await criarTipoCompra("Despesa Pessoal dp3", { despesaPessoal: true });
    const categoria = await testDb.categoriaDespesaPessoal.create({
      data: { nome: "Categoria dp3" },
    });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa dp3" } });

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Vale-transporte",
      valor: "500",
      fornecedor: "Fornecedor Teste",
      empresaId: empresa.id,
      categoriaDespesaPessoalId: categoria.id,
      dataVencimento: "2026-09-30",
      notaFiscalUrls: ["guia.pdf"],
      numeroPedido: "PED-123",
      dadosPagamento: "Chave PIX: 123",
    });

    expect(solicitacao.numeroPedido).toBe("PED-123");
    expect(solicitacao.dadosPagamento).toBe("Chave PIX: 123");
    expect(solicitacao.metodoPagamento).toBeNull();
    expect(solicitacao.fornecedorDocumento).toBeNull();
  });

  it("pula aprovação e vai direto para AGUARDANDO_PAGAMENTO, mesmo quando o solicitante não é o responsável e o valor exigiria nível 2", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao } = await criarSolicitacaoDespesaPessoalEnviada("dp4", { valor: "5000" });

    expect(solicitacao.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(solicitacao.compradorId).toBeNull();
  });

  it("registra um histórico direto de aprovado para enviado_para_pagamento, sem nenhuma etapa de aprovação", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoDespesaPessoalEnviada("dp5");

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    // Diferente de "sem compra" (que ainda passa por ENVIADO antes de
    // auto-aprovar), despesa de pessoal pula ENVIADO por completo — o
    // próprio resolverEstadoInicial já resolve para APROVADO no envio.
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "aprovado",
      "enviado_para_pagamento",
    ]);
  });

  it("notifica o Financeiro ao ser enviada, nunca um responsável/diretor para aprovação", async () => {
    await criarFaixa("0", null, false);
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await criarSolicitacaoDespesaPessoalEnviada("dp6");

    expect(enviarSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ subject: expect.stringContaining("aguardando sua aprovação") })
    );
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("permite ao solicitante corrigir e reenviar após recusa de pagamento, sem exigir método de pagamento nem CNPJ/CPF do fornecedor", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, solicitante } = await criarSolicitacaoDespesaPessoalEnviada("dp7");
    const financeiro = await criarUsuario("fin-dp7");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const recusada = await recusarPagamento(solicitacao.id, financeiro.id, "Guia vencida");
    expect(recusada.status).toBe("PAGAMENTO_RECUSADO");

    const reenviada = await reenviarParaPagamento(recusada.id, solicitante.id, {
      notaFiscalUrls: ["guia-nova.pdf"],
    });

    expect(reenviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(reenviada.notaFiscalUrls).toEqual(["guia-nova.pdf"]);
    expect(reenviada.metodoPagamento).toBeNull();
    expect(reenviada.fornecedorDocumento).toBeNull();
  });
});

// Prestação de contas de reembolso (ver TipoCompra.rdv) — já aprovada pelo
// gestor em outro sistema, formulário próprio, direto para
// AGUARDANDO_PAGAMENTO. Mesmo papel que criarSolicitacaoDespesaPessoalEnviada,
// mas para esse tipo de compra.
async function criarSolicitacaoRdvEnviada(
  sufixo: string,
  overrides: {
    solicitanteId?: string;
    responsavelId?: string;
    diretorId?: string;
    valor?: string;
    // Default deixa valorReembolsar diferente de zero (ver
    // dispensaComprovantePagamento) — passar "0"/valorCartaoOnfly igual ao
    // valor total simula o caso em que a RDV é só cartão ONFLY.
    valorReembolsar?: string;
    valorCartaoOnfly?: string;
  } = {}
) {
  const departamento = await criarDepartamento(sufixo, {
    responsavelId: overrides.responsavelId,
    diretorId: overrides.diretorId,
  });
  const solicitante = overrides.solicitanteId
    ? await testDb.usuario.findUniqueOrThrow({ where: { id: overrides.solicitanteId } })
    : await criarUsuario(`sol-rdv-${sufixo}`);
  const tipo = await criarTipoCompra(`RDV ${sufixo}`, { rdv: true });
  const empresa = await testDb.empresa.create({ data: { nome: `Empresa rdv ${sufixo}` } });
  const valor = Number(overrides.valor ?? "500");
  const valorCartaoOnfly = overrides.valorCartaoOnfly ?? "120.50";
  const valorReembolsar =
    overrides.valorReembolsar ?? (valor - Number(valorCartaoOnfly)).toFixed(2);
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    // Ignorada para RDV (ver mapCamposSolicitacao) — o campo nem é
    // obrigatório nesse tipo, mas CriarSolicitacaoInput.descricao continua
    // não-opcional no tipo.
    descricao: "",
    valor: valor.toString(),
    empresaId: empresa.id,
    valorReembolsar,
    valorCartaoOnfly,
    dataRdv: "2026-09-15",
    numeroRdv: "RDV-001",
    nomeColaboradorRdv: "Colaborador Teste",
    possuiAdiantamento: false,
    notaFiscalUrls: ["rdv.pdf"],
  });
  const solicitacao = await enviarSolicitacao(rascunho.id);
  return { solicitacao, departamento, solicitante, tipo };
}

describe("workflow: RDV", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("exige valor a reembolsar, valor no cartão ONFLY, data, nº da RDV, o flag de adiantamento e ao menos um anexo", async () => {
    const solicitante = await criarUsuario("rdv1");
    const departamento = await criarDepartamento("rdv1");
    const tipo = await criarTipoCompra("RDV rdv1", { rdv: true });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa rdv1" } });
    const base = {
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Reembolso",
      valor: "500",
      empresaId: empresa.id,
    };

    await expect(criarSolicitacao(base)).rejects.toThrow(/reembolsar/);
    await expect(
      criarSolicitacao({ ...base, valorReembolsar: "400" })
    ).rejects.toThrow(/cartão ONFLY/);
    await expect(
      criarSolicitacao({ ...base, valorReembolsar: "400", valorCartaoOnfly: "100" })
    ).rejects.toThrow(/data da RDV/);
    await expect(
      criarSolicitacao({
        ...base,
        valorReembolsar: "400",
        valorCartaoOnfly: "100",
        dataRdv: "2026-09-15",
      })
    ).rejects.toThrow(/nº da RDV/);
    await expect(
      criarSolicitacao({
        ...base,
        valorReembolsar: "400",
        valorCartaoOnfly: "100",
        dataRdv: "2026-09-15",
        numeroRdv: "RDV-002",
      })
    ).rejects.toThrow(/colaborador/);
    await expect(
      criarSolicitacao({
        ...base,
        valorReembolsar: "400",
        valorCartaoOnfly: "100",
        dataRdv: "2026-09-15",
        numeroRdv: "RDV-002",
        nomeColaboradorRdv: "Fulano de Tal",
      })
    ).rejects.toThrow(/adiantamento/);
    await expect(
      criarSolicitacao({
        ...base,
        valorReembolsar: "400",
        valorCartaoOnfly: "100",
        dataRdv: "2026-09-15",
        numeroRdv: "RDV-002",
        nomeColaboradorRdv: "Fulano de Tal",
        possuiAdiantamento: false,
      })
    ).rejects.toThrow(/anexo/);
  });

  it("exige que o valor total seja igual à soma do valor a reembolsar com o valor pago no cartão ONFLY", async () => {
    const solicitante = await criarUsuario("rdv1b");
    const departamento = await criarDepartamento("rdv1b");
    const tipo = await criarTipoCompra("RDV rdv1b", { rdv: true });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa rdv1b" } });

    await expect(
      criarSolicitacao({
        solicitanteId: solicitante.id,
        departamentoId: departamento.id,
        tipoCompraId: tipo.id,
        descricao: "Reembolso",
        valor: "500",
        empresaId: empresa.id,
        valorReembolsar: "400",
        valorCartaoOnfly: "150",
        dataRdv: "2026-09-15",
        numeroRdv: "RDV-002",
        possuiAdiantamento: false,
        notaFiscalUrls: ["rdv.pdf"],
      })
    ).rejects.toThrow(/soma/);
  });

  it("não exige fornecedor nem os campos padrão (centro de custo, resultado, conta contábil, forma de pagamento)", async () => {
    const solicitante = await criarUsuario("rdv2");
    const departamento = await criarDepartamento("rdv2");
    const tipo = await criarTipoCompra("RDV rdv2", { rdv: true });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa rdv2" } });

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Reembolso",
      valor: "500",
      empresaId: empresa.id,
      valorReembolsar: "400",
      valorCartaoOnfly: "100",
      dataRdv: "2026-09-15",
      numeroRdv: "RDV-003",
      nomeColaboradorRdv: "Fulano de Tal",
      possuiAdiantamento: true,
      notaFiscalUrls: ["rdv.pdf"],
    });

    expect(solicitacao.fornecedor).toBeNull();
    expect(solicitacao.centroCustoId).toBeNull();
    expect(solicitacao.centroResultadoId).toBeNull();
    expect(solicitacao.contaContabilId).toBeNull();
    expect(solicitacao.formaPagamento).toBeNull();
    expect(solicitacao.semCompra).toBe(true);
    expect(solicitacao.valorReembolsar?.toString()).toBe("400");
    expect(solicitacao.valorCartaoOnfly?.toString()).toBe("100");
    expect(solicitacao.numeroRdv).toBe("RDV-003");
    expect(solicitacao.nomeColaboradorRdv).toBe("Fulano de Tal");
    expect(solicitacao.possuiAdiantamento).toBe(true);
    expect(solicitacao.descricao).toBe("Reembolso RDV nº RDV-003 — Fulano de Tal");
  });

  it("pula aprovação e vai direto para AGUARDANDO_PAGAMENTO, mesmo quando o solicitante não é o responsável e o valor exigiria nível 2", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao } = await criarSolicitacaoRdvEnviada("rdv3", { valor: "5000" });

    expect(solicitacao.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(solicitacao.compradorId).toBeNull();
  });

  it("registra um histórico direto de aprovado para enviado_para_pagamento, sem nenhuma etapa de aprovação", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoRdvEnviada("rdv4");

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "aprovado",
      "enviado_para_pagamento",
    ]);
  });

  it("notifica o Financeiro ao ser enviada, nunca um responsável/diretor para aprovação", async () => {
    await criarFaixa("0", null, false);
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await criarSolicitacaoRdvEnviada("rdv5");

    expect(enviarSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ subject: expect.stringContaining("aguardando sua aprovação") })
    );
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("permite ao solicitante corrigir e reenviar após recusa de pagamento, sem exigir método de pagamento nem CNPJ/CPF do fornecedor", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, solicitante } = await criarSolicitacaoRdvEnviada("rdv6");
    const financeiro = await criarUsuario("fin-rdv6");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const recusada = await recusarPagamento(solicitacao.id, financeiro.id, "Recibo ilegível");
    expect(recusada.status).toBe("PAGAMENTO_RECUSADO");

    const reenviada = await reenviarParaPagamento(recusada.id, solicitante.id, {
      notaFiscalUrls: ["rdv-novo.pdf"],
    });

    expect(reenviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(reenviada.notaFiscalUrls).toEqual(["rdv-novo.pdf"]);
    expect(reenviada.metodoPagamento).toBeNull();
    expect(reenviada.fornecedorDocumento).toBeNull();
  });

  it("com valor a reembolsar diferente de zero, exige comprovante na segunda etapa antes de ir para PAGO", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoRdvEnviada("rdv7");
    const financeiro = await criarUsuario("fin-rdv7");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const registrada = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    expect(registrada.status).toBe("AGUARDANDO_COMPROVANTE");
    expect(registrada.comprovantePagamentoUrls).toEqual([]);

    const paga = await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["rdv7/comprovante.pdf"],
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual(["rdv7/comprovante.pdf"]);
  });

  it("com valor a reembolsar igual a zero (só cartão ONFLY), permite ao Financeiro registrar o pagamento sem anexar comprovante", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoRdvEnviada("rdv8", {
      valorReembolsar: "0",
      valorCartaoOnfly: "500",
    });
    const financeiro = await criarUsuario("fin-rdv8");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const paga = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual([]);
  });
});

// Prestação de contas de despesa já paga pelo caixa interno (ver
// TipoCompra.caixaInterno) — mesmo desvio de aprovação/compra que RDV, mas
// mantém centro de custo/resultado/conta contábil e não exige comprovante ao
// registrar o pagamento. Mesmo papel que criarSolicitacaoRdvEnviada, mas
// para esse tipo de compra.
async function criarSolicitacaoCaixaInternoEnviada(
  sufixo: string,
  overrides: { solicitanteId?: string; responsavelId?: string; diretorId?: string; valor?: string } = {}
) {
  const departamento = await criarDepartamento(sufixo, {
    responsavelId: overrides.responsavelId,
    diretorId: overrides.diretorId,
  });
  const solicitante = overrides.solicitanteId
    ? await testDb.usuario.findUniqueOrThrow({ where: { id: overrides.solicitanteId } })
    : await criarUsuario(`sol-ci-${sufixo}`);
  const tipo = await criarTipoCompra(`Caixa Interno ${sufixo}`, { caixaInterno: true });
  const [centroCusto, centroResultado, contaContabil, empresa] = await Promise.all([
    testDb.centroCusto.create({ data: { nome: `Centro de custo ci ${sufixo}` } }),
    testDb.centroResultado.create({ data: { nome: `Centro de resultado ci ${sufixo}` } }),
    testDb.contaContabil.create({ data: { nome: `Conta contábil ci ${sufixo}` } }),
    testDb.empresa.create({ data: { nome: `Empresa ci ${sufixo}` } }),
  ]);
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "Despesa do caixa interno",
    valor: overrides.valor ?? "500",
    empresaId: empresa.id,
    centroCustoId: centroCusto.id,
    centroResultadoId: centroResultado.id,
    contaContabilId: contaContabil.id,
    dataDespesa: "2026-09-15",
    notaFiscalUrls: ["ci.pdf"],
  });
  const solicitacao = await enviarSolicitacao(rascunho.id);
  return { solicitacao, departamento, solicitante, tipo };
}

describe("workflow: Caixa Interno", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("exige data da despesa, centro de custo, centro de resultado, conta contábil e ao menos um anexo", async () => {
    const solicitante = await criarUsuario("ci1");
    const departamento = await criarDepartamento("ci1");
    const tipo = await criarTipoCompra("Caixa Interno ci1", { caixaInterno: true });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa ci1" } });
    const base = {
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Despesa",
      valor: "500",
      empresaId: empresa.id,
    };

    await expect(criarSolicitacao(base)).rejects.toThrow(/data da despesa/);

    const [centroCusto, centroResultado, contaContabil] = await Promise.all([
      testDb.centroCusto.create({ data: { nome: "Centro de custo ci1" } }),
      testDb.centroResultado.create({ data: { nome: "Centro de resultado ci1" } }),
      testDb.contaContabil.create({ data: { nome: "Conta contábil ci1" } }),
    ]);

    await expect(
      criarSolicitacao({ ...base, dataDespesa: "2026-09-15" })
    ).rejects.toThrow(/centro de custo/);
    await expect(
      criarSolicitacao({ ...base, dataDespesa: "2026-09-15", centroCustoId: centroCusto.id })
    ).rejects.toThrow(/centro de resultado/);
    await expect(
      criarSolicitacao({
        ...base,
        dataDespesa: "2026-09-15",
        centroCustoId: centroCusto.id,
        centroResultadoId: centroResultado.id,
      })
    ).rejects.toThrow(/conta contábil/);
    await expect(
      criarSolicitacao({
        ...base,
        dataDespesa: "2026-09-15",
        centroCustoId: centroCusto.id,
        centroResultadoId: centroResultado.id,
        contaContabilId: contaContabil.id,
      })
    ).rejects.toThrow(/anexo/);
  });

  it("não exige fornecedor nem forma de pagamento, mas mantém centro de custo/resultado/conta contábil", async () => {
    const { solicitacao } = await criarSolicitacaoCaixaInternoEnviada("ci2");

    expect(solicitacao.fornecedor).toBeNull();
    expect(solicitacao.formaPagamento).toBeNull();
    expect(solicitacao.centroCustoId).not.toBeNull();
    expect(solicitacao.centroResultadoId).not.toBeNull();
    expect(solicitacao.contaContabilId).not.toBeNull();
    expect(solicitacao.semCompra).toBe(true);
  });

  it("pula aprovação e vai direto para AGUARDANDO_PAGAMENTO, mesmo quando o solicitante não é o responsável e o valor exigiria nível 2", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao } = await criarSolicitacaoCaixaInternoEnviada("ci3", { valor: "5000" });

    expect(solicitacao.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(solicitacao.compradorId).toBeNull();
  });

  it("registra um histórico direto de aprovado para enviado_para_pagamento, sem nenhuma etapa de aprovação", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoCaixaInternoEnviada("ci4");

    const historico = await testDb.solicitacaoHistorico.findMany({
      where: { solicitacaoId: solicitacao.id },
      orderBy: { criadoEm: "asc" },
    });
    expect(historico.map((h) => h.evento)).toEqual([
      "rascunho_criado",
      "aprovado",
      "enviado_para_pagamento",
    ]);
  });

  it("notifica o Financeiro ao ser enviada, nunca um responsável/diretor para aprovação", async () => {
    await criarFaixa("0", null, false);
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    await criarSolicitacaoCaixaInternoEnviada("ci5");

    expect(enviarSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ subject: expect.stringContaining("aguardando sua aprovação") })
    );
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("permite ao Financeiro registrar o pagamento sem anexar comprovante", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoCaixaInternoEnviada("ci6");
    const financeiro = await criarUsuario("fin-ci6");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const paga = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual([]);
  });

  it("permite ao solicitante corrigir e reenviar após recusa de pagamento, sem exigir método de pagamento nem CNPJ/CPF do fornecedor", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, solicitante } = await criarSolicitacaoCaixaInternoEnviada("ci7");
    const financeiro = await criarUsuario("fin-ci7");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const recusada = await recusarPagamento(solicitacao.id, financeiro.id, "Anexo ilegível");
    expect(recusada.status).toBe("PAGAMENTO_RECUSADO");

    const reenviada = await reenviarParaPagamento(recusada.id, solicitante.id, {
      notaFiscalUrls: ["ci-novo.pdf"],
    });

    expect(reenviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(reenviada.notaFiscalUrls).toEqual(["ci-novo.pdf"]);
    expect(reenviada.metodoPagamento).toBeNull();
    expect(reenviada.fornecedorDocumento).toBeNull();
  });
});

// Recarga ONFLY/Fundo Fixo (ver TipoCompra.fundoFixo) — diferente dos outros
// três tipos "sem etapa de compra" acima, esse continua passando pela
// aprovação normal de nível 1/2 por alçada; só pula comprador/compra.
async function criarSolicitacaoFundoFixoEnviada(
  sufixo: string,
  overrides: { solicitanteId?: string; responsavelId?: string; diretorId?: string; valor?: string } = {}
) {
  const departamento = await criarDepartamento(sufixo, {
    responsavelId: overrides.responsavelId,
    diretorId: overrides.diretorId,
  });
  const solicitante = overrides.solicitanteId
    ? await testDb.usuario.findUniqueOrThrow({ where: { id: overrides.solicitanteId } })
    : await criarUsuario(`sol-ff-${sufixo}`);
  const tipo = await criarTipoCompra(`Fundo Fixo ${sufixo}`, { fundoFixo: true });
  const empresa = await testDb.empresa.create({ data: { nome: `Empresa ff ${sufixo}` } });
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "",
    valor: overrides.valor ?? "500",
    empresaId: empresa.id,
    dataVencimento: "2026-09-20",
    dadosPagamento: "Chave PIX: 12345678900",
  });
  const solicitacao = await enviarSolicitacao(rascunho.id);
  return { solicitacao, departamento, solicitante, tipo };
}

describe("workflow: Recarga ONFLY/Fundo Fixo", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("exige data de vencimento e PIX para depósito, mas não exige anexo", async () => {
    const solicitante = await criarUsuario("ff1");
    const departamento = await criarDepartamento("ff1");
    const tipo = await criarTipoCompra("Fundo Fixo ff1", { fundoFixo: true });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa ff1" } });
    const base = {
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Recarga",
      valor: "500",
      empresaId: empresa.id,
    };

    await expect(criarSolicitacao(base)).rejects.toThrow(/data de vencimento/);
    await expect(
      criarSolicitacao({ ...base, dataVencimento: "2026-09-20" })
    ).rejects.toThrow(/PIX para depósito/);

    const solicitacao = await criarSolicitacao({
      ...base,
      dataVencimento: "2026-09-20",
      dadosPagamento: "Chave PIX: 12345678900",
    });
    expect(solicitacao.notaFiscalUrls).toEqual([]);
  });

  it("não exige fornecedor nem os campos padrão (centro de custo, resultado, conta contábil, forma de pagamento)", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoFundoFixoEnviada("ff2");

    expect(solicitacao.fornecedor).toBeNull();
    expect(solicitacao.centroCustoId).toBeNull();
    expect(solicitacao.centroResultadoId).toBeNull();
    expect(solicitacao.contaContabilId).toBeNull();
    expect(solicitacao.formaPagamento).toBeNull();
    expect(solicitacao.semCompra).toBe(true);
    expect(solicitacao.dadosPagamento).toBe("Chave PIX: 12345678900");
    expect(solicitacao.descricao).toContain("vencimento em 2026-09-20");
  });

  it("passa pela aprovação normal de nível 1/2 (não é auto-aprovado como os demais tipos sem compra)", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoFundoFixoEnviada("ff3");

    expect(solicitacao.status).toBe("ENVIADO");
  });

  it("ao ser aprovada (nível 1, sem exigir nível 2), pula direto para AGUARDANDO_PAGAMENTO sem designar comprador", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento } = await criarSolicitacaoFundoFixoEnviada("ff4");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(aprovada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(aprovada.compradorId).toBeNull();
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("exige aprovação de nível 2 quando a alçada exigir", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento } = await criarSolicitacaoFundoFixoEnviada("ff5", {
      valor: "5000",
    });

    const aguardandoNivel2 = await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    expect(aguardandoNivel2.status).toBe("AGUARDANDO_NIVEL2");

    const aprovada = await aprovarNivel2(solicitacao.id, departamento.diretorId);
    expect(aprovada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(aprovada.compradorId).toBeNull();
  });

  it("permite ao Financeiro registrar o pagamento sem anexar comprovante", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento } = await criarSolicitacaoFundoFixoEnviada("ff6");
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    const financeiro = await criarUsuario("fin-ff6");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const paga = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-09-30",
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual([]);
  });

  it("permite ao solicitante corrigir e reenviar após recusa de pagamento, sem exigir método de pagamento nem CNPJ/CPF do fornecedor", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento, solicitante } = await criarSolicitacaoFundoFixoEnviada("ff7");
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    const financeiro = await criarUsuario("fin-ff7");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const recusada = await recusarPagamento(solicitacao.id, financeiro.id, "Dados incompletos");
    expect(recusada.status).toBe("PAGAMENTO_RECUSADO");

    const reenviada = await reenviarParaPagamento(recusada.id, solicitante.id, {
      notaFiscalUrls: ["ff-novo.pdf"],
    });

    expect(reenviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(reenviada.metodoPagamento).toBeNull();
    expect(reenviada.fornecedorDocumento).toBeNull();
  });
});

// Adiantamento para Compras Industriais (ver TipoCompra.adiantamentoIndustrial)
// — mesmo desvio de Fundo Fixo acima (pula comprador/compra, mas continua
// passando pela aprovação normal de nível 1/2), mas com fornecedor, CNPJ,
// vencimento sem prazo mínimo, nº do pedido, descrição de verdade e cotação
// opcional; diferente de Fundo Fixo/Caixa Interno, exige comprovante de
// pagamento do Financeiro.
async function criarSolicitacaoAdiantamentoIndustrialEnviada(
  sufixo: string,
  overrides: { solicitanteId?: string; responsavelId?: string; diretorId?: string; valor?: string } = {}
) {
  const departamento = await criarDepartamento(sufixo, {
    responsavelId: overrides.responsavelId,
    diretorId: overrides.diretorId,
  });
  const solicitante = overrides.solicitanteId
    ? await testDb.usuario.findUniqueOrThrow({ where: { id: overrides.solicitanteId } })
    : await criarUsuario(`sol-ai-${sufixo}`);
  const tipo = await criarTipoCompra(`Adiantamento Industrial ${sufixo}`, {
    adiantamentoIndustrial: true,
  });
  const empresa = await testDb.empresa.create({ data: { nome: `Empresa ai ${sufixo}` } });
  const rascunho = await criarSolicitacao({
    solicitanteId: solicitante.id,
    departamentoId: departamento.id,
    tipoCompraId: tipo.id,
    descricao: "Adiantamento para compra industrial",
    valor: overrides.valor ?? "500",
    empresaId: empresa.id,
    fornecedor: "Fornecedor Industrial Teste",
    fornecedorDocumento: "12.345.678/0001-99",
    dataVencimento: "2026-10-20",
    numeroPedido: "PED-001",
  });
  const solicitacao = await enviarSolicitacao(rascunho.id);
  return { solicitacao, departamento, solicitante, tipo };
}

describe("workflow: Adiantamento para Compras Industriais", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  it("exige fornecedor, empresa, data de vencimento, nº do pedido e CNPJ, mas não exige anexo", async () => {
    const solicitante = await criarUsuario("ai1");
    const departamento = await criarDepartamento("ai1");
    const tipo = await criarTipoCompra("Adiantamento Industrial ai1", {
      adiantamentoIndustrial: true,
    });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa ai1" } });
    const base = {
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Adiantamento",
      valor: "500",
    };

    await expect(criarSolicitacao(base)).rejects.toThrow(/fornecedor/);
    await expect(
      criarSolicitacao({ ...base, fornecedor: "Fornecedor X" })
    ).rejects.toThrow(/empresa/);
    await expect(
      criarSolicitacao({ ...base, fornecedor: "Fornecedor X", empresaId: empresa.id })
    ).rejects.toThrow(/data de vencimento/);
    await expect(
      criarSolicitacao({
        ...base,
        fornecedor: "Fornecedor X",
        empresaId: empresa.id,
        dataVencimento: "2026-10-20",
      })
    ).rejects.toThrow(/pedido/);
    await expect(
      criarSolicitacao({
        ...base,
        fornecedor: "Fornecedor X",
        empresaId: empresa.id,
        dataVencimento: "2026-10-20",
        numeroPedido: "PED-001",
      })
    ).rejects.toThrow(/CNPJ/);

    const solicitacao = await criarSolicitacao({
      ...base,
      fornecedor: "Fornecedor X",
      empresaId: empresa.id,
      dataVencimento: "2026-10-20",
      numeroPedido: "PED-001",
      fornecedorDocumento: "12.345.678/0001-99",
    });
    expect(solicitacao.notaFiscalUrls).toEqual([]);
  });

  it("não exige o prazo mínimo de dias úteis de Compras pelo solicitante", async () => {
    const solicitante = await criarUsuario("ai2");
    const departamento = await criarDepartamento("ai2");
    const tipo = await criarTipoCompra("Adiantamento Industrial ai2", {
      adiantamentoIndustrial: true,
    });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa ai2" } });
    // Vencimento amanhã — bem menos que os 5 dias úteis exigidos de
    // compradorEhSolicitante, mas válido aqui.
    const amanha = new Date();
    amanha.setUTCDate(amanha.getUTCDate() + 1);
    const amanhaStr = amanha.toISOString().slice(0, 10);

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Adiantamento urgente",
      valor: "500",
      fornecedor: "Fornecedor X",
      empresaId: empresa.id,
      dataVencimento: amanhaStr,
      numeroPedido: "PED-002",
      fornecedorDocumento: "12.345.678/0001-99",
    });

    expect(solicitacao.dataVencimento?.toISOString().slice(0, 10)).toBe(amanhaStr);
  });

  it("permite anexar cotação (opcional)", async () => {
    const solicitante = await criarUsuario("ai3");
    const departamento = await criarDepartamento("ai3");
    const tipo = await criarTipoCompra("Adiantamento Industrial ai3", {
      adiantamentoIndustrial: true,
    });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa ai3" } });

    const solicitacao = await criarSolicitacao({
      solicitanteId: solicitante.id,
      departamentoId: departamento.id,
      tipoCompraId: tipo.id,
      descricao: "Adiantamento",
      valor: "500",
      fornecedor: "Fornecedor X",
      empresaId: empresa.id,
      dataVencimento: "2026-10-20",
      numeroPedido: "PED-003",
      fornecedorDocumento: "12.345.678/0001-99",
      cotacaoUrls: ["ai3/cotacao.pdf", "ai3/cotacao-2.pdf"],
    });

    expect(solicitacao.cotacaoUrls).toEqual(["ai3/cotacao.pdf", "ai3/cotacao-2.pdf"]);
  });

  it("não exige centro de custo/resultado/conta contábil nem forma de pagamento", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoAdiantamentoIndustrialEnviada("ai4");

    expect(solicitacao.centroCustoId).toBeNull();
    expect(solicitacao.centroResultadoId).toBeNull();
    expect(solicitacao.contaContabilId).toBeNull();
    expect(solicitacao.formaPagamento).toBeNull();
    expect(solicitacao.semCompra).toBe(true);
    expect(solicitacao.fornecedor).toBe("Fornecedor Industrial Teste");
    expect(solicitacao.fornecedorDocumento).toBe("12.345.678/0001-99");
    expect(solicitacao.numeroPedido).toBe("PED-001");
    expect(solicitacao.descricao).toBe("Adiantamento para compra industrial");
  });

  it("passa pela aprovação normal de nível 1/2 (não é auto-aprovado)", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao } = await criarSolicitacaoAdiantamentoIndustrialEnviada("ai5");

    expect(solicitacao.status).toBe("ENVIADO");
  });

  it("ao ser aprovada (nível 1, sem exigir nível 2), pula direto para AGUARDANDO_PAGAMENTO sem designar comprador", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento } = await criarSolicitacaoAdiantamentoIndustrialEnviada("ai6");
    const enviarSpy = vi.spyOn(fake, "send");
    enviarSpy.mockClear();

    const aprovada = await aprovarNivel1(solicitacao.id, departamento.responsavelId);

    expect(aprovada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(aprovada.compradorId).toBeNull();
    expect(enviarSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: process.env.EMAIL_FINANCEIRO })
    );
  });

  it("exige aprovação de nível 2 quando a alçada exigir", async () => {
    await criarFaixa("0", "1000", false);
    await criarFaixa("1000.01", null, true);
    const { solicitacao, departamento } = await criarSolicitacaoAdiantamentoIndustrialEnviada(
      "ai7",
      { valor: "5000" }
    );

    const aguardandoNivel2 = await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    expect(aguardandoNivel2.status).toBe("AGUARDANDO_NIVEL2");

    const aprovada = await aprovarNivel2(solicitacao.id, departamento.diretorId);
    expect(aprovada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(aprovada.compradorId).toBeNull();
  });

  it("exige comprovante de pagamento do Financeiro (diferente de Fundo Fixo/Caixa Interno)", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento } = await criarSolicitacaoAdiantamentoIndustrialEnviada("ai8");
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    const financeiro = await criarUsuario("fin-ai8");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });

    const registrada = await registrarPagamento(solicitacao.id, financeiro.id, {
      dataPrevistaPagamento: "2026-10-25",
    });

    expect(registrada.status).toBe("AGUARDANDO_COMPROVANTE");

    const paga = await confirmarComprovante(solicitacao.id, financeiro.id, {
      comprovantePagamentoUrls: ["ai8/comprovante.pdf"],
    });

    expect(paga.status).toBe("PAGO");
    expect(paga.comprovantePagamentoUrls).toEqual(["ai8/comprovante.pdf"]);
  });

  it("permite ao solicitante corrigir e reenviar após recusa de pagamento, sem exigir método de pagamento nem CNPJ/CPF do fornecedor de novo", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, departamento, solicitante } =
      await criarSolicitacaoAdiantamentoIndustrialEnviada("ai9");
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    const financeiro = await criarUsuario("fin-ai9");
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    const recusada = await recusarPagamento(solicitacao.id, financeiro.id, "Dados incompletos");
    expect(recusada.status).toBe("PAGAMENTO_RECUSADO");

    const reenviada = await reenviarParaPagamento(recusada.id, solicitante.id, {
      notaFiscalUrls: ["ai-novo.pdf"],
    });

    expect(reenviada.status).toBe("AGUARDANDO_PAGAMENTO");
    expect(reenviada.metodoPagamento).toBeNull();
  });
});

describe("controle de fundo fixo", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  async function criarFinanceiro(sufixo: string) {
    const financeiro = await criarUsuario(`fin-${sufixo}`);
    await testDb.usuario.update({ where: { id: financeiro.id }, data: { flagFinanceiro: true } });
    return financeiro;
  }

  async function aprovarEPagarRecarga(sufixo: string, valor: string, financeiroId: string) {
    const { solicitacao, departamento, tipo } = await criarSolicitacaoFundoFixoEnviada(sufixo, { valor });
    await aprovarNivel1(solicitacao.id, departamento.responsavelId);
    await registrarPagamento(solicitacao.id, financeiroId, { dataPrevistaPagamento: "2026-09-21" });
    return { solicitacao, tipo };
  }

  it("soma recargas pagas do fundo fixo, desconta caixa interno confirmado e separa os pendentes", async () => {
    await criarFaixa("0", null, false);
    const financeiro = await criarFinanceiro("cf1");

    // Recarga Fundo Fixo paga: entra.
    const { tipo: tipoFundoFixo } = await aprovarEPagarRecarga("cf1", "1000", financeiro.id);
    await testDb.tipoCompra.update({ where: { id: tipoFundoFixo.id }, data: { entraNoFundoFixo: true } });
    // Recarga ONFLY paga (mesmo formulário, sem a marcação): fica de fora.
    await aprovarEPagarRecarga("cf2", "700", financeiro.id);
    // Caixa interno confirmado pelo Financeiro: sai, na data da despesa (15/09).
    const { solicitacao: despesa } = await criarSolicitacaoCaixaInternoEnviada("cf3", { valor: "150" });
    await registrarPagamento(despesa.id, financeiro.id, { dataPrevistaPagamento: "2026-09-30" });
    // Caixa interno ainda aguardando o Financeiro: pendente.
    await criarSolicitacaoCaixaInternoEnviada("cf4", { valor: "40" });
    // Saldo inicial manual.
    await criarLancamentoFundoFixo(
      { data: "2026-09-01", descricao: "Saldo inicial", valor: "200", sentido: "entrada" },
      financeiro.id
    );

    const controle = await obterControleFundoFixo();

    expect(controle.saldoAtualCentavos).toBe(20000 + 100000 - 15000);
    expect(controle.extrato.linhas.map((l) => [l.origem, l.saldoCentavos])).toEqual([
      ["lancamento", 20000],
      ["caixa_interno", 5000],
      ["recarga", 105000],
    ]);
    expect(controle.extrato.linhas[1].data.toISOString().slice(0, 10)).toBe("2026-09-15");
    expect(controle.extrato.linhas[2].data.toISOString().slice(0, 10)).toBe("2026-09-21");
    expect(controle.pendentes).toHaveLength(1);
    expect(controle.despesasPendentesCentavos).toBe(4000);
    expect(controle.saldoProjetadoCentavos).toBe(105000 - 4000);
    expect(controle.tiposRecarga).toEqual([tipoFundoFixo.nome]);
    // Percorre o fluxo real (2 aprovações, 3 pagamentos, 1 lançamento) contra
    // o Postgres: passa dos 15s padrão (vitest.config.mts) na suíte completa.
  }, 45_000);

  it("gera a descrição da recarga com o nome do tipo", async () => {
    await criarFaixa("0", null, false);
    const { solicitacao, tipo } = await criarSolicitacaoFundoFixoEnviada("cf5");
    expect(solicitacao.descricao).toBe(`${tipo.nome} — vencimento em 2026-09-20`);
  });

  it("grava saída com valor negativo, recusa valor zero e quem não é Financeiro", async () => {
    const financeiro = await criarFinanceiro("cf6");
    const outro = await criarUsuario("cf6-outro");
    const base = { data: "2026-10-01", descricao: "Ajuste da contagem", valor: "12,50" };

    const saida = await criarLancamentoFundoFixo({ ...base, sentido: "saida" }, financeiro.id);
    expect(saida.valor.toString()).toBe("-12.5");

    await expect(
      criarLancamentoFundoFixo({ ...base, valor: "0", sentido: "entrada" }, financeiro.id)
    ).rejects.toThrow(/maior que zero/);
    await expect(
      criarLancamentoFundoFixo({ ...base, sentido: "entrada" }, outro.id)
    ).rejects.toThrow(/Financeiro/);
    await expect(excluirLancamentoFundoFixo(saida.id, outro.id)).rejects.toThrow(/Financeiro/);

    await excluirLancamentoFundoFixo(saida.id, financeiro.id);
    expect(await testDb.fundoFixoLancamento.count()).toBe(0);
  });
});

describe("montarExtrato", () => {
  const mov = (id: string, dia: string, valorCentavos: number, origem: MovimentoFundoFixo["origem"] = "lancamento"): MovimentoFundoFixo => ({
    id,
    origem,
    data: new Date(`${dia}T00:00:00.000Z`),
    descricao: id,
    valorCentavos,
  });

  it("no período, leva o que vem antes para o saldo anterior e ignora o que vem depois", () => {
    const extrato = montarExtrato(
      [mov("a", "2026-09-01", 50000), mov("b", "2026-10-05", -2000, "caixa_interno"), mov("c", "2026-10-20", 10000, "recarga"), mov("d", "2026-11-02", -1000, "caixa_interno")],
      { de: new Date("2026-10-01T00:00:00.000Z"), ate: new Date("2026-10-31T00:00:00.000Z") }
    );

    expect(extrato.saldoAnteriorCentavos).toBe(50000);
    expect(extrato.linhas.map((l) => [l.id, l.saldoCentavos])).toEqual([
      ["b", 48000],
      ["c", 58000],
    ]);
    expect(extrato.entradasCentavos).toBe(10000);
    expect(extrato.saidasCentavos).toBe(2000);
    expect(extrato.saldoFinalCentavos).toBe(58000);
  });

  it("no mesmo dia, põe lançamento e recarga antes da despesa", () => {
    const extrato = montarExtrato([
      mov("despesa", "2026-09-10", -3000, "caixa_interno"),
      mov("recarga", "2026-09-10", 5000, "recarga"),
      mov("inicial", "2026-09-10", 1000, "lancamento"),
    ]);
    expect(extrato.linhas.map((l) => l.id)).toEqual(["inicial", "recarga", "despesa"]);
    expect(extrato.linhas.every((l) => l.saldoCentavos >= 0)).toBe(true);
  });
});

describe("solicitar recarga do fundo fixo", () => {
  beforeEach(async () => {
    await resetDb();
    setEmailSender(new FakeEmailSender());
  });

  it("cria a recarga com o demonstrativo anexado, ignora pagamento recusado e bloqueia um segundo pedido", async () => {
    await criarFaixa("0", null, false);
    const departamentoFin = await criarDepartamento("rf-fin");
    const financeiroBase = await criarUsuario("fin-rf");
    const financeiro = await testDb.usuario.update({
      where: { id: financeiroBase.id },
      data: { flagFinanceiro: true, departamentoId: departamentoFin.id },
    });

    // Última recarga paga: R$ 1.000 (o tipo dela é o que entra no fundo fixo).
    const { solicitacao: recarga, departamento, tipo } = await criarSolicitacaoFundoFixoEnviada("rf1", {
      valor: "1000",
    });
    await testDb.tipoCompra.update({ where: { id: tipo.id }, data: { entraNoFundoFixo: true } });
    await aprovarNivel1(recarga.id, departamento.responsavelId);
    await registrarPagamento(recarga.id, financeiro.id, { dataPrevistaPagamento: "2026-09-10" });

    // Depois dela: uma despesa aguardando (R$ 80) e uma com pagamento recusado (fica de fora).
    await criarSolicitacaoCaixaInternoEnviada("rf2", { valor: "80" });
    const { solicitacao: recusada } = await criarSolicitacaoCaixaInternoEnviada("rf3", { valor: "999" });
    await recusarPagamento(recusada.id, financeiro.id, "Nota ilegível");

    const anexos: File[] = [];
    const resultado = await solicitarRecargaFundoFixo(
      {
        valor: "300,50",
        dataVencimento: "2026-12-20",
        pix: "Chave PIX do fundo",
        empresaId: recarga.empresaId!,
        saldoDinheiro: "200",
      },
      financeiro,
      async (arquivo) => {
        anexos.push(arquivo);
        return "teste/demonstrativo.pdf";
      }
    );

    expect(resultado.erroEnvio).toBeUndefined();
    const criada = await testDb.solicitacao.findUniqueOrThrow({ where: { id: resultado.solicitacaoId } });
    expect(criada.tipoCompraId).toBe(tipo.id);
    expect(criada.valor.toString()).toBe("300.5");
    expect(criada.status).toBe("ENVIADO");
    expect(criada.notaFiscalUrls).toEqual(["teste/demonstrativo.pdf"]);
    expect(criada.dadosPagamento).toBe("Chave PIX do fundo");
    expect(criada.informacoesComplementares).toContain("Despesas do período: R$");
    expect(criada.informacoesComplementares).not.toContain("999");
    // Saldo final = R$ 1.000 (recarga) − R$ 80 (despesa aguardando) = R$ 920;
    // em dinheiro R$ 200, então em conta R$ 720.
    expect(criada.informacoesComplementares).toContain("Saldo final: R$ 920,00");
    expect(criada.informacoesComplementares).toContain("em dinheiro: R$ 200,00; em conta: R$ 720,00");
    expect(anexos).toHaveLength(1);
    expect(anexos[0].type).toBe("application/pdf");
    expect(Buffer.from(await anexos[0].arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");

    const controle = await obterControleFundoFixo();
    expect(controle.pendentes.map((p) => p.valorCentavos).sort((a, b) => a - b)).toEqual([-8000, 30050]);

    await expect(
      solicitarRecargaFundoFixo(
        { valor: "100", dataVencimento: "2026-12-21", pix: "PIX", empresaId: recarga.empresaId!, saldoDinheiro: "0" },
        financeiro,
        async () => "teste/outro.pdf"
      )
    ).rejects.toThrow(/Já existe uma recarga/);
  }, 60_000);
});

describe("montarDemonstrativoRecarga", () => {
  const mov = (id: string, dia: string, valorCentavos: number, origem: MovimentoFundoFixo["origem"]): MovimentoFundoFixo => ({
    id,
    origem,
    data: new Date(`${dia}T00:00:00.000Z`),
    descricao: id,
    valorCentavos,
  });

  it("parte do saldo logo após a última recarga e inclui despesas pendentes antigas", () => {
    const confirmados = [
      mov("inicial", "2026-09-01", -10000, "lancamento"),
      mov("antes", "2026-09-03", -20000, "caixa_interno"),
      mov("recarga1", "2026-09-04", 50000, "recarga"),
      mov("recarga2", "2026-09-05", 100000, "recarga"),
      mov("depois", "2026-09-10", -5000, "caixa_interno"),
      mov("ajuste", "2026-09-12", 1000, "lancamento"),
    ];
    const pendentes = [mov("pendente-antiga", "2026-08-20", -3000, "caixa_interno")];

    const d = montarDemonstrativoRecarga(confirmados, pendentes);

    expect(d.ultimaRecarga?.valorCentavos).toBe(100000);
    expect(d.saldoInicialCentavos).toBe(-10000 - 20000 + 50000 + 100000);
    expect(d.itens.map((i) => [i.id, i.situacao])).toEqual([
      ["pendente-antiga", "aguardando"],
      ["depois", "confirmada"],
      ["ajuste", "confirmada"],
    ]);
    expect(d.despesasCentavos).toBe(8000);
    expect(d.despesasAguardandoCentavos).toBe(3000);
    expect(d.ajustesCentavos).toBe(1000);
    expect(d.saldoFinalCentavos).toBe(120000 - 3000 - 5000 + 1000);
    expect(d.recargaPendente).toBe(false);
  });

  it("sem recarga paga, parte de zero; recarga pendente bloqueia novo pedido", () => {
    const d = montarDemonstrativoRecarga(
      [mov("despesa", "2026-09-10", -5000, "caixa_interno")],
      [mov("recarga-pedida", "2026-09-15", 20000, "recarga")]
    );
    expect(d.ultimaRecarga).toBeNull();
    expect(d.saldoInicialCentavos).toBe(0);
    expect(d.saldoFinalCentavos).toBe(-5000);
    expect(d.recargaPendente).toBe(true);
  });
});

describe("chamados de melhoria e problema", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
    delete process.env.EMAIL_CHAMADOS;
  });

  it("abre o chamado, avisa o TI e escapa o texto digitado no e-mail", async () => {
    const usuario = await criarUsuario("ch1");

    const chamado = await abrirChamado(
      {
        tipo: "PROBLEMA",
        titulo: "Erro <b>ao anexar</b>",
        descricao: "Clico em enviar e aparece <script>alert(1)</script>",
        pagina: "/solicitacoes/abc?erro=x",
      },
      usuario
    );

    expect(chamado.status).toBe("ABERTO");
    expect(chamado.numero).toBeGreaterThan(0);
    expect(chamado.pagina).toBe("/solicitacoes/abc");
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].to).toBe("ti@aromarketing.com.br");
    expect(fake.sent[0].subject).toContain(`#${chamado.numero}`);
    expect(fake.sent[0].html).toContain("&lt;script&gt;");
    expect(fake.sent[0].html).not.toContain("<script>");
    expect(fake.sent[0].html).not.toContain("<b>ao anexar</b>");
  });

  it("recusa tipo inválido, título vazio e página fora do sistema", async () => {
    const usuario = await criarUsuario("ch2");
    const base = { tipo: "MELHORIA", titulo: "Filtro novo", descricao: "Seria útil." };

    await expect(abrirChamado({ ...base, tipo: "OUTRO" }, usuario)).rejects.toThrow(/melhoria ou um problema/);
    await expect(abrirChamado({ ...base, titulo: "  " }, usuario)).rejects.toThrow(/título/);
    const externo = await abrirChamado({ ...base, pagina: "https://outro-site.com/x" }, usuario);
    expect(externo.pagina).toBeNull();
  });

  it("só o Financeiro responde; a resposta vai por e-mail para quem abriu", async () => {
    const solicitante = await criarUsuario("ch3");
    const financeiroBase = await criarUsuario("ch3-fin");
    const financeiro = await testDb.usuario.update({
      where: { id: financeiroBase.id },
      data: { flagFinanceiro: true },
    });
    const chamado = await abrirChamado(
      { tipo: "MELHORIA", titulo: "Exportar em Excel", descricao: "Hoje só sai CSV." },
      solicitante
    );
    fake.sent = [];

    await expect(responderChamado(chamado.id, "Feito", solicitante)).rejects.toThrow(/Financeiro/);

    const respondido = await responderChamado(chamado.id, "Feito: o CSV abre direto no Excel.", financeiro);
    expect(respondido.status).toBe("RESPONDIDO");
    expect(respondido.respondidoPorId).toBe(financeiro.id);
    expect(fake.sent.map((m) => m.to)).toEqual([solicitante.email]);
    expect(fake.sent[0].html).toContain("o CSV abre direto no Excel");

    const outro = await abrirChamado(
      { tipo: "PROBLEMA", titulo: "Lentidão", descricao: "Demora para abrir." },
      solicitante
    );
    const lista = await listarChamados();
    expect(lista.map((c) => c.id)).toEqual([outro.id, chamado.id]);
  });
});
