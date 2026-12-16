"use server";

import { redirect } from "next/navigation";
import { comUsuarioAutenticado } from "@/lib/require-usuario";
import { preservarFormulario, redirectComErro } from "@/lib/redirect-with-error";
import { toFriendlyError } from "@/lib/prisma-errors";
import { exigirTodos, lerCampos } from "@/lib/form-helpers";
import { combinarAnexos } from "@/lib/anexos";
import { uploadAnexo } from "@/lib/storage";
import { obterTipoCompra } from "@/lib/tipos-compra";
import {
  confirmarCompra,
  criarSolicitacao,
  editarRascunho,
  editarSolicitacao,
  encerrarSolicitacaoPagamentoRecusado,
  encerrarSolicitacaoRejeitada,
  enviarParaPagamento,
  enviarSolicitacao,
  editarAntesDaAprovacao,
  excluirSolicitacao,
  obterSolicitacao,
  reenviarParaPagamento,
  reenviarSolicitacao,
  semCompraBloqueadoPorAdiantamento,
  submeterPrestacaoContasAdiantamento,
  type CriarSolicitacaoInput,
  type EnviarParaPagamentoInput,
} from "@/lib/workflow";
import { FormaPagamento, MetodoPagamento, type Usuario } from "@prisma/client";

// Um <input type="file" multiple> manda um File por entrada repetida sob o
// mesmo name — formData.getAll() (não .get(), que só pega a primeira) é o
// jeito de ler todas. Faz o upload de cada uma em paralelo.
async function lerArquivos(
  formData: FormData,
  name: string,
  solicitacaoId: string,
  extensoesPermitidas?: string[]
): Promise<string[]> {
  const arquivos = formData
    .getAll(name)
    .filter((valor): valor is File => valor instanceof File && valor.size > 0);
  return Promise.all(
    arquivos.map((arquivo) => uploadAnexo(arquivo, solicitacaoId, extensoesPermitidas))
  );
}

// Anexos de um campo, levando em conta o que a solicitação já tinha (ver
// combinarAnexos em src/lib/anexos.ts); a caixa "Substituir os anexos já
// enviados" do formulário chega aqui como substituirAnexos.
async function lerAnexos(
  formData: FormData,
  name: string,
  solicitacaoId: string,
  atuais: string[],
  extensoesPermitidas?: string[]
): Promise<string[]> {
  const novos = await lerArquivos(formData, name, solicitacaoId, extensoesPermitidas);
  return combinarAnexos(atuais, novos, formData.get("substituirAnexos") === "on");
}

// Documentação de uma solicitação sem compra — na edição (ver
// editarEReenviarAction), mantém ou acrescenta aos anexos já existentes em
// vez de exigir reanexar tudo (ver lerAnexos).
async function lerCamposSemCompra(
  formData: FormData,
  solicitacaoId: string,
  notaFiscalUrlsAtuais: string[]
): Promise<Pick<CriarSolicitacaoInput, "metodoPagamento" | "dadosPagamento" | "fornecedorDocumento" | "notaFiscalUrls">> {
  const campos = lerCampos(formData, ["metodoPagamento", "dadosPagamento", "fornecedorDocumento"]);
  exigirTodos(
    campos,
    "Método de pagamento, dados de pagamento e CNPJ/CPF do fornecedor são obrigatórios " +
      "para uma solicitação sem compra."
  );

  const notaFiscalUrls = await lerAnexos(formData, "notaFiscal", solicitacaoId, notaFiscalUrlsAtuais);
  if (notaFiscalUrls.length === 0) {
    throw new Error("A documentação (nota fiscal/guia) é obrigatória para uma solicitação sem compra.");
  }

  return {
    notaFiscalUrls,
    metodoPagamento: campos.metodoPagamento as MetodoPagamento,
    dadosPagamento: campos.dadosPagamento,
    fornecedorDocumento: campos.fornecedorDocumento,
  };
}

// Cotações/orçamentos — opcionais e independentes de semCompra (apoiam a
// decisão do aprovador, não são a documentação fiscal da compra em si).
// Mesmo comportamento de acrescentar/manter de notaFiscal (ver lerAnexos).
async function lerCotacoes(
  formData: FormData,
  solicitacaoId: string,
  cotacaoUrlsAtuais: string[]
): Promise<string[]> {
  return lerAnexos(formData, "cotacao", solicitacaoId, cotacaoUrlsAtuais);
}

// Anexos de despesa de pessoal também aceitam CSV/Excel (ex.: planilha de
// reembolso de plano de saúde, relatório de cartão), além dos formatos
// padrão de todo outro anexo do sistema — ver uploadAnexo em
// src/lib/storage.ts.
const EXTENSOES_DESPESA_PESSOAL = ["pdf", "jpg", "jpeg", "png", "csv", "xls", "xlsx"];

// Despesa de pessoal (ver TipoCompra.despesaPessoal) — campos próprios, bem
// mais enxutos que o resto do formulário. Mesmo padrão de "mantém o anexo
// atual se nenhum arquivo novo vier" que lerCamposSemCompra usa.
async function lerCamposDespesaPessoal(
  formData: FormData,
  solicitacaoId: string,
  notaFiscalUrlsAtuais: string[]
): Promise<
  Pick<
    CriarSolicitacaoInput,
    "categoriaDespesaPessoalId" | "numeroPedido" | "dataVencimento" | "dadosPagamento" | "notaFiscalUrls"
  >
> {
  const campos = lerCampos(formData, [
    "categoriaDespesaPessoalId",
    "numeroPedido",
    "dataVencimento",
    "dadosPagamentoDespesa",
  ]);
  const notaFiscalUrls = await lerAnexos(
    formData,
    "notaFiscal",
    solicitacaoId,
    notaFiscalUrlsAtuais,
    EXTENSOES_DESPESA_PESSOAL
  );
  return {
    categoriaDespesaPessoalId: campos.categoriaDespesaPessoalId || null,
    numeroPedido: campos.numeroPedido || null,
    dataVencimento: campos.dataVencimento || null,
    dadosPagamento: campos.dadosPagamentoDespesa || null,
    notaFiscalUrls,
  };
}

// RDV (ver TipoCompra.rdv) — prestação de contas de reembolso, campos
// próprios e diferentes dos de despesa de pessoal. Mesmo padrão de "mantém
// o anexo atual se nenhum arquivo novo vier" que lerCamposSemCompra usa.
async function lerCamposRdv(
  formData: FormData,
  solicitacaoId: string,
  notaFiscalUrlsAtuais: string[]
): Promise<
  Pick<
    CriarSolicitacaoInput,
    | "valorReembolsar"
    | "valorCartaoOnfly"
    | "dataRdv"
    | "numeroRdv"
    | "nomeColaboradorRdv"
    | "possuiAdiantamento"
    | "notaFiscalUrls"
  >
> {
  const campos = lerCampos(formData, [
    "valorReembolsar",
    "valorCartaoOnfly",
    "dataRdv",
    "numeroRdv",
    "nomeColaboradorRdv",
  ]);
  const notaFiscalUrls = await lerAnexos(formData, "notaFiscal", solicitacaoId, notaFiscalUrlsAtuais);
  return {
    valorReembolsar: campos.valorReembolsar || null,
    valorCartaoOnfly: campos.valorCartaoOnfly || null,
    dataRdv: campos.dataRdv || null,
    numeroRdv: campos.numeroRdv || null,
    nomeColaboradorRdv: campos.nomeColaboradorRdv || null,
    possuiAdiantamento: formData.get("possuiAdiantamento") === "on",
    notaFiscalUrls,
  };
}

// Caixa Interno (ver TipoCompra.caixaInterno) — prestação de contas de
// despesa já paga pelo caixa interno. Diferente de despesaPessoal/rdv,
// continua coletando centro de custo/resultado/conta contábil — mas sob
// name próprio (...CaixaInterno), já que os campos "padrão" (dentro de
// .campos-padrao) ficam escondidos inteiros pra esse tipo e não podem ter o
// mesmo name (formData.get() sempre pegaria o primeiro elemento no DOM,
// mesmo escondido — ver comentário em CamposSolicitacao). Mesmo padrão de
// "mantém o anexo atual se nenhum arquivo novo vier" que lerCamposSemCompra
// usa.
async function lerCamposCaixaInterno(
  formData: FormData,
  solicitacaoId: string,
  notaFiscalUrlsAtuais: string[]
): Promise<
  Pick<
    CriarSolicitacaoInput,
    "dataDespesa" | "centroCustoId" | "centroResultadoId" | "contaContabilId" | "notaFiscalUrls"
  >
> {
  const campos = lerCampos(formData, [
    "dataDespesa",
    "centroCustoIdCaixaInterno",
    "centroResultadoIdCaixaInterno",
    "contaContabilIdCaixaInterno",
  ]);
  const notaFiscalUrls = await lerAnexos(formData, "notaFiscal", solicitacaoId, notaFiscalUrlsAtuais);
  return {
    dataDespesa: campos.dataDespesa || null,
    centroCustoId: campos.centroCustoIdCaixaInterno || null,
    centroResultadoId: campos.centroResultadoIdCaixaInterno || null,
    contaContabilId: campos.contaContabilIdCaixaInterno || null,
    notaFiscalUrls,
  };
}

// Recarga ONFLY/Fundo Fixo (ver TipoCompra.fundoFixo) — data de vencimento e
// PIX para depósito sob name próprio (...FundoFixo/pixDeposito), mesmo
// raciocínio de Caixa Interno pra evitar colisão com os campos equivalentes
// escondidos em .despesa-pessoal-fields/.sem-compra-fields. Único tipo em
// que o anexo é opcional — não cai no padrão "mantém o anexo atual se
// nenhum arquivo novo vier" dos outros lerCampos*, porque aqui a ausência
// de arquivo é uma resposta válida, não só a falta de reenvio.
async function lerCamposFundoFixo(
  formData: FormData,
  solicitacaoId: string,
  notaFiscalUrlsAtuais: string[]
): Promise<Pick<CriarSolicitacaoInput, "dataVencimento" | "dadosPagamento" | "notaFiscalUrls">> {
  const campos = lerCampos(formData, ["dataVencimentoFundoFixo", "pixDeposito"]);
  const notaFiscalUrls = await lerAnexos(formData, "notaFiscal", solicitacaoId, notaFiscalUrlsAtuais);
  return {
    dataVencimento: campos.dataVencimentoFundoFixo || null,
    dadosPagamento: campos.pixDeposito || null,
    notaFiscalUrls,
  };
}

// Adiantamento para Compras Industriais (ver
// TipoCompra.adiantamentoIndustrial) — data de vencimento, nº do pedido e
// CNPJ sob name próprio (...Adiantamento), mesmo raciocínio de Fundo
// Fixo/Caixa Interno pra evitar colisão com os campos equivalentes
// escondidos em .despesa-pessoal-fields/.campos-padrao (ambos ficam
// escondidos inteiros nesse tipo). Cotação também é dedicada (o campo
// genérico dentro de .campos-padrao fica escondido) e opcional — mesmo
// comportamento de lerCotacoes, mas lendo de outro name.
async function lerCamposAdiantamentoIndustrial(
  formData: FormData,
  solicitacaoIdParaAnexo: string,
  cotacaoUrlsAtuais: string[]
): Promise<
  Pick<
    CriarSolicitacaoInput,
    "dataVencimento" | "numeroPedido" | "fornecedorDocumento" | "cotacaoUrls"
  >
> {
  const campos = lerCampos(formData, [
    "dataVencimentoAdiantamento",
    "numeroPedidoAdiantamento",
    "fornecedorDocumentoAdiantamento",
  ]);
  const cotacaoUrls = await lerAnexos(
    formData,
    "cotacaoAdiantamento",
    solicitacaoIdParaAnexo,
    cotacaoUrlsAtuais
  );
  return {
    dataVencimento: campos.dataVencimentoAdiantamento || null,
    numeroPedido: campos.numeroPedidoAdiantamento || null,
    fornecedorDocumento: campos.fornecedorDocumentoAdiantamento || null,
    cotacaoUrls,
  };
}

// O departamento nunca vem do formulário: cada funcionário já tem um
// departamento fixo no cadastro (ver /admin/funcionarios), então a
// solicitação sempre herda o do solicitante — nunca é uma escolha dele. Qual
// conjunto de campos ler (padrão ou despesa de pessoal) depende do tipo de
// compra escolhido, não de uma opção do próprio formulário — ver
// TipoCompra.despesaPessoal.
async function parseSolicitacaoForm(
  usuario: Usuario,
  formData: FormData,
  // Usado só como prefixo do caminho no Storage quando há upload de anexo
  // (cotação, ou a documentação de uma solicitação sem compra/despesa de
  // pessoal) — ver uploadAnexo em src/lib/storage.ts. Uma solicitação nova
  // ainda não tem id nesse ponto, daí o placeholder.
  solicitacaoIdParaAnexo: string,
  notaFiscalUrlsAtuais: string[] = [],
  cotacaoUrlsAtuais: string[] = []
): Promise<CriarSolicitacaoInput> {
  if (!usuario.departamentoId) {
    throw new Error(
      "Seu usuário ainda não tem um departamento definido — peça ao Financeiro para " +
        "configurar isso em Cadastros > Funcionários antes de criar uma solicitação."
    );
  }

  const campos = lerCampos(formData, ["descricao", "valor", "tipoCompraId"]);
  exigirTodos(
    { valor: campos.valor, tipoCompraId: campos.tipoCompraId },
    "Valor e tipo de compra são obrigatórios."
  );

  const tipoCompra = await obterTipoCompra(campos.tipoCompraId);

  // RDV e Fundo Fixo não coletam descrição no formulário (ver
  // CamposSolicitacao) — o workflow gera uma automaticamente pra ambos (ver
  // mapCamposSolicitacao).
  if (!tipoCompra?.rdv && !tipoCompra?.fundoFixo) {
    exigirTodos({ descricao: campos.descricao }, "A descrição é obrigatória.");
  }

  // Fornecedor e empresa não são exigidos aqui: dependem do tipo de compra
  // (TipoCompra.dispensaFornecedorForma/empresaFixaId — ex.: Mercado
  // Livre), que só o workflow sabe decidir (ver validarCriarSolicitacao em
  // src/lib/workflow.ts).
  const opcionaisTopo = lerCampos(formData, ["fornecedor", "empresaId"]);
  const opcionais = lerCampos(formData, ["linkCompra", "informacoesComplementares"]);
  const cotacaoUrls = await lerCotacoes(formData, solicitacaoIdParaAnexo, cotacaoUrlsAtuais);

  const base = {
    solicitanteId: usuario.id,
    descricao: campos.descricao,
    valor: campos.valor,
    departamentoId: usuario.departamentoId,
    tipoCompraId: campos.tipoCompraId,
    fornecedor: opcionaisTopo.fornecedor || null,
    empresaId: opcionaisTopo.empresaId || null,
    informacoesComplementares: opcionais.informacoesComplementares || null,
  };

  if (tipoCompra?.despesaPessoal) {
    return {
      ...base,
      ...(await lerCamposDespesaPessoal(formData, solicitacaoIdParaAnexo, notaFiscalUrlsAtuais)),
    };
  }
  if (tipoCompra?.rdv) {
    return {
      ...base,
      ...(await lerCamposRdv(formData, solicitacaoIdParaAnexo, notaFiscalUrlsAtuais)),
    };
  }
  if (tipoCompra?.caixaInterno) {
    return {
      ...base,
      ...(await lerCamposCaixaInterno(formData, solicitacaoIdParaAnexo, notaFiscalUrlsAtuais)),
    };
  }
  if (tipoCompra?.fundoFixo) {
    return {
      ...base,
      ...(await lerCamposFundoFixo(formData, solicitacaoIdParaAnexo, notaFiscalUrlsAtuais)),
    };
  }
  if (tipoCompra?.adiantamentoIndustrial) {
    return {
      ...base,
      ...(await lerCamposAdiantamentoIndustrial(formData, solicitacaoIdParaAnexo, cotacaoUrlsAtuais)),
    };
  }

  const padrao = lerCampos(formData, [
    "formaPagamento",
    "centroCustoId",
    "centroResultadoId",
    "contaContabilId",
    // "Compras pelo solicitante" (ver TipoCompra.compradorEhSolicitante) —
    // name próprio (não "dataVencimento") pra não colidir no FormData com o
    // campo de mesmo nome dentro de .despesa-pessoal-fields, que fica
    // escondido inteiro aqui mas continua no DOM. validarCriarSolicitacao é
    // quem decide se esse campo é obrigatório para o tipo de compra
    // escolhido — aqui só lê o que veio, sem checar nada.
    "dataVencimentoCompradorSolicitante",
  ]);
  exigirTodos(
    { centroCustoId: padrao.centroCustoId, centroResultadoId: padrao.centroResultadoId, contaContabilId: padrao.contaContabilId },
    "Centro de custo, centro de resultado e conta contábil são obrigatórios."
  );
  // Cartão de crédito pago por adiantamento nunca é "sem compra" (ver
  // semCompraBloqueadoPorAdiantamento): o formulário esconde a caixa nesse
  // caso, mas ela pode ter ficado marcada antes de a forma de pagamento
  // mudar — escondida, a pessoa não teria como desmarcar. Por isso ignora
  // aqui em vez de recusar o envio.
  const semCompra =
    formData.get("semCompra") === "on" &&
    !(
      tipoCompra &&
      semCompraBloqueadoPorAdiantamento(tipoCompra, (padrao.formaPagamento || null) as FormaPagamento | null)
    );

  return {
    ...base,
    formaPagamento: (padrao.formaPagamento || null) as FormaPagamento | null,
    centroCustoId: padrao.centroCustoId,
    centroResultadoId: padrao.centroResultadoId,
    contaContabilId: padrao.contaContabilId,
    linkCompra: opcionais.linkCompra || null,
    cotacaoUrls,
    dataVencimento: padrao.dataVencimentoCompradorSolicitante || null,
    semCompra,
    ...(semCompra
      ? await lerCamposSemCompra(formData, solicitacaoIdParaAnexo, notaFiscalUrlsAtuais)
      : {}),
  };
}

export const criarRascunhoAction = comUsuarioAutenticado(
  async (usuario, formData: FormData) => {
    let solicitacao: Awaited<ReturnType<typeof criarSolicitacao>>;
    try {
      const input = await parseSolicitacaoForm(usuario, formData, crypto.randomUUID());
      solicitacao = await criarSolicitacao(input);
    } catch (error) {
      await preservarFormulario(formData);
      redirectComErro("/solicitacoes/nova", toFriendlyError(error));
    }

    redirect(`/solicitacoes/${solicitacao.id}`);
  }
);

export const criarEEnviarAction = comUsuarioAutenticado(
  async (usuario, formData: FormData) => {
    let solicitacao: Awaited<ReturnType<typeof criarSolicitacao>> | null = null;
    try {
      const input = await parseSolicitacaoForm(usuario, formData, crypto.randomUUID());
      solicitacao = await criarSolicitacao(input);
      solicitacao = await enviarSolicitacao(solicitacao.id);
    } catch (error) {
      // Se a solicitação já foi criada (rascunho) antes do envio falhar, o
      // erro tem que voltar para a página dela, não para o formulário em
      // branco — senão o usuário não sabe que um rascunho já existe e, ao
      // tentar de novo, acaba criando um segundo rascunho órfão. Nesse caso
      // não precisa preservar os campos digitados: o rascunho já foi salvo
      // no banco com eles, então a própria página da solicitação já reflete
      // o que a pessoa digitou.
      if (solicitacao) {
        redirectComErro(`/solicitacoes/${solicitacao.id}`, toFriendlyError(error));
      }
      await preservarFormulario(formData);
      redirectComErro("/solicitacoes/nova", toFriendlyError(error));
    }

    redirect(`/solicitacoes/${solicitacao.id}`);
  }
);

export const editarEReenviarAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const atual = await obterSolicitacao(id);
      const input = await parseSolicitacaoForm(
        usuario,
        formData,
        id,
        atual?.notaFiscalUrls ?? [],
        atual?.cotacaoUrls ?? []
      );
      await editarSolicitacao(id, usuario.id, input);
      await reenviarSolicitacao(id);
    } catch (error) {
      // Diferente de criarEEnviarAction, aqui não existe risco de órfão: o
      // id já existe antes da chamada, então qualquer falha (na edição ou
      // no reenvio) sempre pode voltar para a própria página da solicitação
      // — o pior caso é ela ficar com os campos editados mas ainda
      // REJEITADO, o que é perfeitamente reenviável de novo.
      await preservarFormulario(formData);
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

// As duas ações de PainelEdicaoRascunho — mesmo raciocínio de
// editarEReenviarAction acima (sem risco de órfão, sempre volta pra própria
// página em caso de erro), só que a partir de RASCUNHO em vez de REJEITADO,
// e com "salvar sem enviar" como opção própria (diferente de REJEITADO, que
// sempre reenvia).
export const editarRascunhoAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const atual = await obterSolicitacao(id);
      const input = await parseSolicitacaoForm(
        usuario,
        formData,
        id,
        atual?.notaFiscalUrls ?? [],
        atual?.cotacaoUrls ?? []
      );
      await editarRascunho(id, usuario.id, input);
    } catch (error) {
      await preservarFormulario(formData);
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

export const editarRascunhoEEnviarAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const atual = await obterSolicitacao(id);
      const input = await parseSolicitacaoForm(
        usuario,
        formData,
        id,
        atual?.notaFiscalUrls ?? [],
        atual?.cotacaoUrls ?? []
      );
      await editarRascunho(id, usuario.id, input);
      await enviarSolicitacao(id);
    } catch (error) {
      await preservarFormulario(formData);
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

// Enviada mas ainda aguardando aprovação — mesmo raciocínio de
// editarEReenviarAction. editarAntesDaAprovacao já edita e reenvia junto (a
// aprovação recomeça do zero), então não há um segundo passo aqui.
export const editarAntesDaAprovacaoAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const atual = await obterSolicitacao(id);
      const input = await parseSolicitacaoForm(
        usuario,
        formData,
        id,
        atual?.notaFiscalUrls ?? [],
        atual?.cotacaoUrls ?? []
      );
      await editarAntesDaAprovacao(id, usuario.id, input);
    } catch (error) {
      await preservarFormulario(formData);
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

// Rascunho ou ainda aguardando aprovação (ver excluirSolicitacao).
export const excluirSolicitacaoAction = comUsuarioAutenticado(
  // formData é exigido só para casar com a assinatura que ExcluirButton
  // espera (form action sempre passa um) — a exclusão não usa nenhum campo.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async (usuario, id: string, _formData: FormData) => {
    try {
      await excluirSolicitacao(id, usuario.id);
    } catch (error) {
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect("/solicitacoes");
  }
);

// Ambas usam ExcluirButton (mesmo confirm()+pending de "Excluir rascunho"),
// só que redirecionando de volta para a própria solicitação em vez de para a
// listagem — encerrada, ela continua visível (com o novo status CANCELADO),
// diferente de um rascunho excluído, que deixa de existir.
export const encerrarSolicitacaoRejeitadaAction = comUsuarioAutenticado(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async (usuario, id: string, _formData: FormData) => {
    try {
      await encerrarSolicitacaoRejeitada(id, usuario.id);
    } catch (error) {
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

export const encerrarSolicitacaoPagamentoRecusadoAction = comUsuarioAutenticado(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async (usuario, id: string, _formData: FormData) => {
    try {
      await encerrarSolicitacaoPagamentoRecusado(id, usuario.id);
    } catch (error) {
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

export const confirmarCompraAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const previsaoChegada = String(formData.get("previsaoChegada") ?? "").trim() || null;
      await confirmarCompra(id, usuario.id, { previsaoChegada });
    } catch (error) {
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

// Compartilhado por enviarParaPagamentoAction e reenviarParaPagamentoAction
// — mesmos campos, mesmo upload; só a função do workflow que cada uma chama
// depois muda (qual status de origem é aceito). A obrigatoriedade de método/
// CNPJ-CPF do fornecedor não é checada aqui: depende de a solicitação ser
// uma despesa de pessoal ou não (ver processarEnvioPagamento em
// src/lib/workflow.ts), que só o workflow sabe decidir.
async function lerCamposEnviarPagamento(
  id: string,
  formData: FormData
): Promise<EnviarParaPagamentoInput> {
  const campos = lerCampos(formData, [
    "metodoPagamento",
    "dadosPagamento",
    "fornecedorDocumento",
  ]);

  const notaFiscalUrls = await lerArquivos(formData, "notaFiscal", id);
  if (notaFiscalUrls.length === 0) {
    throw new Error("A nota fiscal/comprovante da compra é obrigatória.");
  }

  return {
    notaFiscalUrls,
    metodoPagamento: (campos.metodoPagamento || null) as MetodoPagamento | null,
    dadosPagamento: campos.dadosPagamento || null,
    fornecedorDocumento: campos.fornecedorDocumento || null,
  };
}

export const enviarParaPagamentoAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const input = await lerCamposEnviarPagamento(id, formData);
      await enviarParaPagamento(id, usuario.id, input);
    } catch (error) {
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

export const reenviarParaPagamentoAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const input = await lerCamposEnviarPagamento(id, formData);
      await reenviarParaPagamento(id, usuario.id, input);
    } catch (error) {
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);

// Terceira etapa do adiantamento em "Compras pelo solicitante" (ver
// submeterPrestacaoContasAdiantamento em workflow.ts) — o comprador
// designado (= o próprio solicitante) anexa a documentação de baixa e, se
// marcar "Há saldo a pagar", programa o pagamento do saldo. Aceita mais de
// um arquivo, mesma convenção de lerArquivos acima.
export const submeterPrestacaoContasAdiantamentoAction = comUsuarioAutenticado(
  async (usuario, id: string, formData: FormData) => {
    try {
      const temSaldo = formData.get("temSaldo") === "on";
      const campos = lerCampos(formData, [
        "valorSaldo",
        "saldoDataVencimento",
        "saldoMetodoPagamento",
        "saldoDadosPagamento",
      ]);
      const documentacaoBaixaAdiantamentoUrls = await lerArquivos(
        formData,
        "documentacaoBaixa",
        id
      );
      await submeterPrestacaoContasAdiantamento(id, usuario.id, {
        documentacaoBaixaAdiantamentoUrls,
        saldo: temSaldo
          ? {
              valor: campos.valorSaldo,
              dataVencimento: campos.saldoDataVencimento,
              metodoPagamento: (campos.saldoMetodoPagamento || null) as MetodoPagamento | null,
              dadosPagamento: campos.saldoDadosPagamento || null,
            }
          : null,
      });
    } catch (error) {
      redirectComErro(`/solicitacoes/${id}`, toFriendlyError(error));
    }

    redirect(`/solicitacoes/${id}`);
  }
);
