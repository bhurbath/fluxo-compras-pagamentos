import { getDb } from "@/lib/db";
import { paraDecimal } from "@/lib/decimal";
import { adicionarDiasUteis } from "@/lib/dias-uteis";
import { getEmailSender } from "@/lib/email";
import { formatarDataCalendario, formatarReais } from "@/lib/format";
import { FormaPagamento, MetodoPagamento, Prisma, StatusSolicitacao } from "@prisma/client";

export async function obterSolicitacao(id: string) {
  return getDb().solicitacao.findUnique({
    where: { id },
    include: {
      solicitante: true,
      departamento: true,
      tipoCompra: true,
      centroCusto: true,
      centroResultado: true,
      contaContabil: true,
      empresa: true,
      categoriaDespesaPessoal: true,
      comprador: true,
      historico: {
        include: { ator: true },
        orderBy: { criadoEm: "asc" },
      },
    },
  });
}

export type CriarSolicitacaoInput = {
  solicitanteId: string;
  departamentoId: string;
  tipoCompraId: string;
  descricao: string;
  valor: string;
  // Ausente/ignorado para uma despesa de pessoal sem fornecedor definido ou
  // para um tipo de compra com TipoCompra.dispensaFornecedorForma (ex.:
  // Mercado Livre — o link da compra já traz o fornecedor). Obrigatório em
  // qualquer outro caso, checado em validarCriarSolicitacao.
  fornecedor?: string | null;
  // Ausentes/ignorados para uma despesa de pessoal (ver
  // TipoCompra.despesaPessoal) — obrigatórios em qualquer outro tipo de
  // compra, checado em validarCriarSolicitacao. formaPagamento também é
  // dispensado por TipoCompra.dispensaFornecedorForma.
  formaPagamento?: FormaPagamento | null;
  centroCustoId?: string | null;
  centroResultadoId?: string | null;
  contaContabilId?: string | null;
  // Ausente/ignorado quando TipoCompra.empresaFixaId está definido — nesse
  // caso a empresa da solicitação é sempre a fixada, não uma escolha do
  // solicitante (ver mapCamposSolicitacao). Obrigatório em qualquer outro
  // caso.
  empresaId?: string | null;
  linkCompra?: string | null;
  informacoesComplementares?: string | null;
  // Cotações/orçamentos opcionais, para apoiar a decisão do aprovador — ver
  // comentário no schema (model Solicitacao). Também disponíveis (opcionais)
  // em Adiantamento para Compras Industriais (ver
  // TipoCompra.adiantamentoIndustrial), mesmo esse pulando a etapa de
  // compra — os demais tipos que pulam a etapa de compra não os coletam.
  cotacaoUrls?: string[];
  // Encargos, taxas e outras despesas sem etapa de compra (ver
  // enviarDiretoParaPagamento, abaixo) — quando true, a documentação e os
  // dados de pagamento já chegam anexados na criação em vez de serem
  // preenchidos depois pelo comprador em enviarParaPagamento. Sempre true,
  // implicitamente, para uma despesa de pessoal — ver mapCamposSolicitacao.
  semCompra?: boolean;
  notaFiscalUrls?: string[];
  metodoPagamento?: MetodoPagamento | null;
  dadosPagamento?: string | null;
  // Também obrigatório (CNPJ) em Adiantamento para Compras Industriais (ver
  // TipoCompra.adiantamentoIndustrial), fora do fluxo "sem compra" normal.
  fornecedorDocumento?: string | null;
  // Despesa de pessoal (ver TipoCompra.despesaPessoal): categoria e
  // vencimento obrigatórios, nº do pedido opcional. dataVencimento também é
  // reaproveitado por Recarga ONFLY/Fundo Fixo (ver comentário mais abaixo),
  // por "Compras pelo solicitante" (ver TipoCompra.compradorEhSolicitante) —
  // nesse último, validarCriarSolicitacao exige pelo menos
  // DIAS_UTEIS_VENCIMENTO_COMPRADOR_SOLICITANTE dias úteis de prazo a
  // partir de agora — e por Adiantamento para Compras Industriais (ver
  // TipoCompra.adiantamentoIndustrial), sem esse prazo mínimo. numeroPedido
  // também é obrigatório (não opcional) nesse último.
  categoriaDespesaPessoalId?: string | null;
  numeroPedido?: string | null;
  dataVencimento?: string | null;
  // RDV (ver TipoCompra.rdv): todos obrigatórios. valor (acima) é o valor
  // total, sempre igual a valorReembolsar + valorCartaoOnfly — checado em
  // validarCriarSolicitacao. descricao não é coletada no formulário para
  // esse tipo (ver CamposSolicitacao) — mapCamposSolicitacao gera uma a
  // partir do nº da RDV e do nome do colaborador. nomeColaboradorRdv é
  // lançamento manual — o colaborador não precisa estar cadastrado como
  // Usuario no sistema.
  valorReembolsar?: string | null;
  valorCartaoOnfly?: string | null;
  dataRdv?: string | null;
  numeroRdv?: string | null;
  nomeColaboradorRdv?: string | null;
  possuiAdiantamento?: boolean | null;
  // Caixa Interno (ver TipoCompra.caixaInterno): obrigatória. Diferente de
  // despesaPessoal/rdv, esse tipo continua coletando centro de custo,
  // centro de resultado e conta contábil (campos acima).
  dataDespesa?: string | null;
  // Recarga ONFLY/Fundo Fixo (ver TipoCompra.fundoFixo): dataVencimento e
  // dadosPagamento (acima, campos já existentes reaproveitados com outro
  // sentido aqui — respectivamente "data de vencimento" e "PIX para
  // depósito") são obrigatórios; notaFiscalUrls (anexo) é opcional, único
  // tipo de compra em que isso vale. descricao também não é coletada no
  // formulário (mapCamposSolicitacao gera uma a partir da data de
  // vencimento), como em RDV.
};

const CAMPOS_OBRIGATORIOS: {
  chave: keyof CriarSolicitacaoInput;
  mensagem: string;
}[] = [
  { chave: "solicitanteId", mensagem: "O solicitante é obrigatório." },
  { chave: "departamentoId", mensagem: "O departamento é obrigatório." },
  { chave: "tipoCompraId", mensagem: "O tipo de compra é obrigatório." },
];

// Prazo mínimo de vencimento para "Compras pelo solicitante" (ver
// TipoCompra.compradorEhSolicitante) — só dias úteis (sem calendário de
// feriados por enquanto, ver adicionarDiasUteis). Exportado porque as
// páginas de criação/edição também usam pra calcular o `min` do
// <input type="date"> (ver CamposSolicitacao) — mesma fonte de verdade que
// essa validação, pra nunca sair de sincronia.
export const DIAS_UTEIS_VENCIMENTO_COMPRADOR_SOLICITANTE = 5;

// Só exigidos fora de uma despesa de pessoal (ver TipoCompra.despesaPessoal
// e validarCriarSolicitacao) — nesse tipo o formulário nem os mostra.
const CAMPOS_OBRIGATORIOS_PADRAO: {
  chave: keyof CriarSolicitacaoInput;
  mensagem: string;
}[] = [
  { chave: "centroCustoId", mensagem: "O centro de custo é obrigatório." },
  { chave: "centroResultadoId", mensagem: "O centro de resultado é obrigatório." },
  { chave: "contaContabilId", mensagem: "A conta contábil é obrigatória." },
];

// "Compras no cartão de crédito" (o tipo com TipoCompra.exigePrevisaoChegada
// que tem forma de pagamento — Mercado Livre dispensa) pago por adiantamento:
// a nota fiscal ainda não existe quando a solicitação é criada, então ela não
// pode ser "sem compra" (que exige a documentação já na criação e pula o
// comprador). Segue sempre o fluxo com comprador: aprovação → comprador
// confirma a compra (solicitante é avisado) → comprador anexa a nota fiscal →
// Financeiro registra → PAGO, sem comprovante (ver
// dispensaComprovantePagamento). Usado pelo formulário (parseSolicitacaoForm
// ignora a caixa nesse caso) e por validarCriarSolicitacao, como garantia.
export function semCompraBloqueadoPorAdiantamento(
  tipoCompra: { exigePrevisaoChegada: boolean },
  formaPagamento: FormaPagamento | null | undefined
): boolean {
  return tipoCompra.exigePrevisaoChegada && formaPagamento === FormaPagamento.ADIANTAMENTO;
}

function validarCriarSolicitacao(
  input: CriarSolicitacaoInput,
  tipoCompra: {
    despesaPessoal: boolean;
    dispensaFornecedorForma: boolean;
    empresaFixaId: string | null;
    rdv: boolean;
    caixaInterno: boolean;
    fundoFixo: boolean;
    compradorEhSolicitante: boolean;
    adiantamentoIndustrial: boolean;
    exigePrevisaoChegada: boolean;
  }
): void {
  // RDV e Fundo Fixo não coletam descrição no formulário (ver
  // CamposSolicitacao) — mapCamposSolicitacao gera uma automaticamente pra
  // ambos, então não faz sentido exigi-la aqui.
  if (!tipoCompra.rdv && !tipoCompra.fundoFixo && !input.descricao.trim()) {
    throw new Error("A descrição é obrigatória.");
  }
  const valor = paraDecimal(input.valor, "O valor");
  if (valor.lessThanOrEqualTo(0)) {
    throw new Error("O valor precisa ser maior que zero.");
  }
  for (const { chave, mensagem } of CAMPOS_OBRIGATORIOS) {
    if (!String(input[chave] ?? "").trim()) {
      throw new Error(mensagem);
    }
  }

  // Fornecedor é dispensado independentemente do tipo de solicitação
  // (padrão, sem compra, despesa de pessoal, RDV, Caixa Interno ou Fundo
  // Fixo) — depende só dessas flags do tipo de compra, checadas primeiro.
  // RDV, Caixa Interno, Fundo Fixo e Despesa de Pessoal nunca têm fornecedor
  // (não são compra de terceiro — ver comentário em
  // CriarSolicitacaoInput.fornecedor).
  if (
    !tipoCompra.dispensaFornecedorForma &&
    !tipoCompra.rdv &&
    !tipoCompra.caixaInterno &&
    !tipoCompra.fundoFixo &&
    !tipoCompra.despesaPessoal &&
    !input.fornecedor?.trim()
  ) {
    throw new Error("O fornecedor é obrigatório.");
  }
  if (!tipoCompra.empresaFixaId && !input.empresaId?.trim()) {
    throw new Error("A empresa é obrigatória.");
  }

  // Despesa de pessoal e RDV têm cada um seu próprio conjunto de campos
  // obrigatórios, menor e diferente do padrão — nem passam pelos campos
  // contábeis/forma de pagamento/semCompra abaixo, que nenhum dos dois
  // coleta.
  if (tipoCompra.despesaPessoal) {
    if (!input.categoriaDespesaPessoalId?.trim()) {
      throw new Error("A categoria da despesa é obrigatória.");
    }
    if (!input.dataVencimento?.trim()) {
      throw new Error("A data de vencimento é obrigatória.");
    }
    if (!input.notaFiscalUrls?.length) {
      throw new Error("Pelo menos um anexo é obrigatório para uma despesa de pessoal.");
    }
    return;
  }

  if (tipoCompra.rdv) {
    if (!input.valorReembolsar?.trim()) {
      throw new Error("O valor a reembolsar é obrigatório.");
    }
    const valorReembolsar = paraDecimal(input.valorReembolsar, "O valor a reembolsar");
    if (valorReembolsar.lessThan(0)) {
      throw new Error("O valor a reembolsar não pode ser negativo.");
    }
    if (!input.valorCartaoOnfly?.trim()) {
      throw new Error("O valor pago no cartão ONFLY é obrigatório.");
    }
    const valorCartaoOnfly = paraDecimal(input.valorCartaoOnfly, "O valor pago no cartão ONFLY");
    if (valorCartaoOnfly.lessThan(0)) {
      throw new Error("O valor pago no cartão ONFLY não pode ser negativo.");
    }
    if (!valor.equals(valorReembolsar.plus(valorCartaoOnfly))) {
      throw new Error(
        "O valor total precisa ser igual à soma do valor a reembolsar com o valor pago no " +
          "cartão ONFLY."
      );
    }
    if (!input.dataRdv?.trim()) {
      throw new Error("A data da RDV é obrigatória.");
    }
    if (!input.numeroRdv?.trim()) {
      throw new Error("O nº da RDV é obrigatório.");
    }
    if (!input.nomeColaboradorRdv?.trim()) {
      throw new Error("O nome do colaborador é obrigatório.");
    }
    if (typeof input.possuiAdiantamento !== "boolean") {
      throw new Error("Informe se a RDV possui adiantamento.");
    }
    if (!input.notaFiscalUrls?.length) {
      throw new Error("Pelo menos um anexo é obrigatório para uma RDV.");
    }
    return;
  }

  if (tipoCompra.caixaInterno) {
    if (!input.dataDespesa?.trim()) {
      throw new Error("A data da despesa é obrigatória.");
    }
    for (const { chave, mensagem } of CAMPOS_OBRIGATORIOS_PADRAO) {
      if (!String(input[chave] ?? "").trim()) {
        throw new Error(mensagem);
      }
    }
    if (!input.notaFiscalUrls?.length) {
      throw new Error("Pelo menos um anexo é obrigatório para uma despesa de Caixa Interno.");
    }
    return;
  }

  // Fundo Fixo é o único tipo de compra em que o anexo é opcional — os
  // demais campos (data de vencimento, PIX para depósito) continuam
  // obrigatórios.
  if (tipoCompra.fundoFixo) {
    if (!input.dataVencimento?.trim()) {
      throw new Error("A data de vencimento é obrigatória.");
    }
    if (!input.dadosPagamento?.trim()) {
      throw new Error("O PIX para depósito é obrigatório.");
    }
    return;
  }

  // Adiantamento para Compras Industriais — sem o prazo mínimo de dias
  // úteis de compradorEhSolicitante (ver comentário no schema); fornecedor
  // e empresa já são exigidos genericamente acima. Cotação é opcional, não
  // checada aqui.
  if (tipoCompra.adiantamentoIndustrial) {
    if (!input.dataVencimento?.trim()) {
      throw new Error("A data de vencimento é obrigatória.");
    }
    if (!input.numeroPedido?.trim()) {
      throw new Error("O nº do pedido é obrigatório.");
    }
    if (!input.fornecedorDocumento?.trim()) {
      throw new Error("O CNPJ do fornecedor é obrigatório.");
    }
    return;
  }

  for (const { chave, mensagem } of CAMPOS_OBRIGATORIOS_PADRAO) {
    if (!String(input[chave] ?? "").trim()) {
      throw new Error(mensagem);
    }
  }
  if (
    !tipoCompra.dispensaFornecedorForma &&
    (!input.formaPagamento || !Object.values(FormaPagamento).includes(input.formaPagamento))
  ) {
    throw new Error("A forma de pagamento é obrigatória.");
  }
  // "Compras pelo solicitante" (ver TipoCompra.compradorEhSolicitante)
  // passa a exigir uma data de vencimento com pelo menos
  // DIAS_UTEIS_VENCIMENTO_COMPRADOR_SOLICITANTE dias úteis de prazo a
  // partir de agora — que é, na prática, a data de criação da
  // solicitação: para criarSolicitacao esse "agora" é o mesmo instante
  // que vai virar criadoEm; para editarSolicitacao (correção após
  // rejeição) usa o momento da edição, não o criadoEm original — mais
  // simples e ainda seguro (nunca deixa passar um vencimento vencido).
  if (tipoCompra.compradorEhSolicitante) {
    if (!input.dataVencimento?.trim()) {
      throw new Error("A data de vencimento é obrigatória.");
    }
    const dataVencimento = new Date(input.dataVencimento);
    const minimo = adicionarDiasUteis(new Date(), DIAS_UTEIS_VENCIMENTO_COMPRADOR_SOLICITANTE);
    if (dataVencimento < minimo) {
      throw new Error(
        `A data de vencimento precisa ser pelo menos ${DIAS_UTEIS_VENCIMENTO_COMPRADOR_SOLICITANTE} ` +
          "dias úteis após a data de criação da solicitação."
      );
    }
  }
  if (input.semCompra) {
    if (semCompraBloqueadoPorAdiantamento(tipoCompra, input.formaPagamento)) {
      throw new Error(
        "Compra no cartão com forma de pagamento Adiantamento não pode ser \"sem compra\": " +
          "a nota fiscal ainda não existe. Desmarque essa opção — o comprador anexa a nota " +
          "fiscal depois de confirmar a compra."
      );
    }
    if (!input.notaFiscalUrls?.length) {
      throw new Error("A documentação (nota fiscal/guia) é obrigatória para uma solicitação sem compra.");
    }
    if (!input.metodoPagamento || !Object.values(MetodoPagamento).includes(input.metodoPagamento)) {
      throw new Error("O método de pagamento é obrigatório para uma solicitação sem compra.");
    }
    if (!input.dadosPagamento?.trim()) {
      throw new Error("Os dados de pagamento são obrigatórios para uma solicitação sem compra.");
    }
    if (!input.fornecedorDocumento?.trim()) {
      throw new Error("O CNPJ/CPF do fornecedor é obrigatório para uma solicitação sem compra.");
    }
  }
}

async function registrarHistorico(
  solicitacaoId: string,
  evento: string,
  atorId: string | null,
  detalhe?: string
): Promise<void> {
  await getDb().solicitacaoHistorico.create({
    data: { solicitacaoId, evento, atorId, detalhe },
  });
}

// Anexado ao fim de todo e-mail de notificação, para que quem recebe consiga
// ir direto para a solicitação (e daí para o login, se ainda não estiver
// autenticado) em vez de precisar navegar até lá a partir da home.
function linkAcessoHtml(solicitacaoId: string): string {
  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    throw new Error("APP_URL precisa estar definido para montar links nos e-mails.");
  }
  return `<p><a href="${appUrl}/solicitacoes/${solicitacaoId}">Acessar a solicitação no sistema</a></p>`;
}

// Shared by every transition that mutates status (processarEnvio,
// aprovarNivel1, aprovarNivel2, rejeitar, ...) — the `where` reconfirms the
// expected starting status, not just `id`, so two concurrent actions on the
// same solicitação (e.g. aprovar and rejeitar firing close together) can't
// both succeed; only the one that still finds the row in that status does.
// Reachable from more than one starting status? Give each origin its own
// exported wrapper around a shared internal helper (ex: enviarSolicitacao/
// reenviarSolicitacao via processarEnvio, ou enviarParaPagamento/
// reenviarParaPagamento via processarEnvioPagamento) instead of widening
// statusEsperado here — a single expected status per call is the guard's
// whole point.
async function atualizarStatusComGuarda(
  id: string,
  statusEsperado: StatusSolicitacao,
  // Unchecked, não só UpdateManyMutationInput — esse último omite todo FK
  // "checked" (compradorId incluso), já que normalmente esses só seriam
  // graváveis através do objeto de relação. Uma das chamadas (rejeitar)
  // precisa zerar compradorId diretamente.
  data: Prisma.SolicitacaoUncheckedUpdateManyInput,
  mensagemConflito: string
): Promise<void> {
  const { count } = await getDb().solicitacao.updateMany({
    where: { id, status: statusEsperado },
    data,
  });
  if (count === 0) {
    throw new Error(mensagemConflito);
  }
}

type TipoCompraFlags = {
  nome: string;
  despesaPessoal: boolean;
  dispensaFornecedorForma: boolean;
  empresaFixaId: string | null;
  rdv: boolean;
  caixaInterno: boolean;
  fundoFixo: boolean;
  compradorEhSolicitante: boolean;
  adiantamentoIndustrial: boolean;
  exigePrevisaoChegada: boolean;
};

// Despesa de pessoal, RDV, Caixa Interno, Fundo Fixo e Adiantamento para
// Compras Industriais nunca passam por comprador nem etapa de compra,
// indo direto para o Financeiro assim que aprovadas (ver
// mapCamposSolicitacao e processarEnvioPagamento) — mas só os três
// primeiros pulam a APROVAÇÃO em si (ver autoAprovado, abaixo); Fundo Fixo
// e Adiantamento para Compras Industriais continuam exigindo a aprovação
// normal de nível 1/2 por alçada, só não têm comprador. Esses cinco têm,
// porém, conjuntos de campos bem diferentes entre si (ex.: Caixa Interno
// mantém centro de custo/resultado/conta contábil, os outros não), então
// essa combinação só vale pra essa decisão de fluxo, não pra mapear os
// campos abaixo.
function semEtapaDeCompra(tipoCompra: {
  despesaPessoal: boolean;
  rdv: boolean;
  caixaInterno: boolean;
  fundoFixo: boolean;
  adiantamentoIndustrial: boolean;
}): boolean {
  return (
    tipoCompra.despesaPessoal ||
    tipoCompra.rdv ||
    tipoCompra.caixaInterno ||
    tipoCompra.fundoFixo ||
    tipoCompra.adiantamentoIndustrial
  );
}

// Usado só por resolverEstadoInicial — o subconjunto de semEtapaDeCompra que
// também pula a aprovação de nível 1/2 (RDV já vem aprovada pelo gestor em
// outro sistema; despesa de pessoal e Caixa Interno são só processamento,
// sem decisão de negócio a aprovar). Fundo Fixo e Adiantamento para Compras
// Industriais ficam de fora de propósito: passam pela mesma alçada de
// qualquer solicitação normal.
function autoAprovado(tipoCompra: {
  despesaPessoal: boolean;
  rdv: boolean;
  caixaInterno: boolean;
}): boolean {
  return tipoCompra.despesaPessoal || tipoCompra.rdv || tipoCompra.caixaInterno;
}

// The fields both criarSolicitacao and editarSolicitacao write — everything
// about "the request" except who made it and what status it's in, which
// each of those two functions owns differently (create sets both fresh;
// edit changes neither). despesaPessoal/rdv/caixaInterno/fundoFixo forçam
// semCompra: true mesmo que o formulário (que nem mostra a caixa nesses
// tipos) não tenha mandado nada — factualmente correto (nenhum dos quatro
// tem etapa de compra) e é o que faz todo o resto do workflow
// (designarComprador, recusarPagamento, ...) já tratar essa solicitação do
// jeito certo sem precisar de mais nenhuma checagem espalhada por aí.
// empresaId nunca confia no que veio do formulário quando há empresaFixaId
// — o servidor decide, não o cliente (o campo nem aparece no formulário
// nesse caso, mas mesmo que viesse algo seria ignorado).
function mapCamposSolicitacao(input: CriarSolicitacaoInput, tipoCompra: TipoCompraFlags) {
  const {
    despesaPessoal,
    dispensaFornecedorForma,
    empresaFixaId,
    rdv,
    caixaInterno,
    fundoFixo,
    compradorEhSolicitante,
    adiantamentoIndustrial,
  } = tipoCompra;
  const pulaCompra = semEtapaDeCompra(tipoCompra);
  // Diferente de despesaPessoal/rdv/fundoFixo/adiantamentoIndustrial, Caixa
  // Interno continua coletando centro de custo/resultado/conta contábil —
  // só esses quatro precisam de uma condição própria, não a combinação
  // acima.
  const semClassificacaoContabil = despesaPessoal || rdv || fundoFixo || adiantamentoIndustrial;
  const semCompra = pulaCompra || (input.semCompra ?? false);
  const empresaId = empresaFixaId ?? input.empresaId;
  if (!empresaId) {
    // Não deveria acontecer — validarCriarSolicitacao já garante um dos
    // dois antes de mapCamposSolicitacao ser chamada — mas mantém o retorno
    // desta função honesto (empresaId nunca opcional na tabela) em vez de
    // um non-null assertion.
    throw new Error("A empresa é obrigatória.");
  }
  return {
    departamentoId: input.departamentoId,
    tipoCompraId: input.tipoCompraId,
    // RDV e Fundo Fixo não coletam descrição no formulário (ver
    // CamposSolicitacao) — o resto do sistema (e-mails, listas, relatórios)
    // ainda usa esse campo como o "título" da solicitação, então gera um a
    // partir do nº da RDV e do nome do colaborador (RDV) ou da data de
    // vencimento (Fundo Fixo), com o nome do tipo — "Recarga Fundo Fixo" e
    // "Recarga ONFLY" usam o mesmo formulário.
    descricao: rdv
      ? `Reembolso RDV nº ${input.numeroRdv?.trim()} — ${input.nomeColaboradorRdv?.trim()}`
      : fundoFixo
        ? `${tipoCompra.nome} — vencimento em ${input.dataVencimento?.trim()}`
        : input.descricao.trim(),
    valor: input.valor,
    fornecedor:
      dispensaFornecedorForma || rdv || caixaInterno || fundoFixo
        ? null
        : input.fornecedor?.trim() || null,
    formaPagamento: pulaCompra || dispensaFornecedorForma ? null : input.formaPagamento,
    centroCustoId: semClassificacaoContabil ? null : input.centroCustoId,
    centroResultadoId: semClassificacaoContabil ? null : input.centroResultadoId,
    contaContabilId: semClassificacaoContabil ? null : input.contaContabilId,
    empresaId,
    linkCompra: pulaCompra ? null : input.linkCompra?.trim() || null,
    informacoesComplementares: input.informacoesComplementares?.trim() || null,
    // Adiantamento para Compras Industriais também coleta cotações, apesar
    // de pular a etapa de compra — os demais tipos que pulam essa etapa
    // não as coletam.
    cotacaoUrls:
      pulaCompra && !adiantamentoIndustrial
        ? []
        : (input.cotacaoUrls ?? []).map((url) => url.trim()).filter(Boolean),
    semCompra,
    notaFiscalUrls: semCompra ? (input.notaFiscalUrls ?? []) : [],
    metodoPagamento: !pulaCompra && semCompra ? input.metodoPagamento ?? null : null,
    dadosPagamento: semCompra ? input.dadosPagamento?.trim() || null : null,
    // Adiantamento para Compras Industriais também coleta CNPJ, fora do
    // fluxo "sem compra" (semCompra) normal.
    fornecedorDocumento:
      adiantamentoIndustrial || (!pulaCompra && semCompra)
        ? input.fornecedorDocumento?.trim() || null
        : null,
    categoriaDespesaPessoalId: despesaPessoal ? input.categoriaDespesaPessoalId?.trim() || null : null,
    numeroPedido:
      despesaPessoal || adiantamentoIndustrial ? input.numeroPedido?.trim() || null : null,
    dataVencimento:
      (despesaPessoal || fundoFixo || compradorEhSolicitante || adiantamentoIndustrial) &&
      input.dataVencimento
        ? new Date(input.dataVencimento)
        : null,
    valorReembolsar: rdv ? input.valorReembolsar?.trim() || null : null,
    valorCartaoOnfly: rdv ? input.valorCartaoOnfly?.trim() || null : null,
    dataRdv: rdv && input.dataRdv ? new Date(input.dataRdv) : null,
    numeroRdv: rdv ? input.numeroRdv?.trim() || null : null,
    nomeColaboradorRdv: rdv ? input.nomeColaboradorRdv?.trim() || null : null,
    possuiAdiantamento: rdv ? (input.possuiAdiantamento ?? false) : null,
    dataDespesa: caixaInterno && input.dataDespesa ? new Date(input.dataDespesa) : null,
  };
}

async function obterTipoCompraOuLancar(tipoCompraId: string): Promise<TipoCompraFlags> {
  const tipoCompra = await getDb().tipoCompra.findUnique({ where: { id: tipoCompraId } });
  if (!tipoCompra) {
    throw new Error("Tipo de compra inválido.");
  }
  return tipoCompra;
}

export async function criarSolicitacao(input: CriarSolicitacaoInput) {
  const tipoCompra = await obterTipoCompraOuLancar(input.tipoCompraId);
  validarCriarSolicitacao(input, tipoCompra);

  const solicitacao = await getDb().solicitacao.create({
    data: {
      solicitanteId: input.solicitanteId,
      status: StatusSolicitacao.RASCUNHO,
      ...mapCamposSolicitacao(input, tipoCompra),
    },
  });

  await registrarHistorico(solicitacao.id, "rascunho_criado", input.solicitanteId);

  return solicitacao;
}

// Compartilhado por editarSolicitacao (REJEITADO → mesmo status, campos
// corrigidos) e editarRascunho (RASCUNHO → mesmo status) — mesma validação e
// mesmo mapeamento de campos nos dois casos; só o status de origem esperado
// e o nome do evento de histórico mudam, então cada caso vira um wrapper
// fino em vez de um statusEsperado dinâmico (ver comentário de
// atualizarStatusComGuarda, acima). Nenhum dos dois muda o status da
// solicitação — quem faz isso é reenviarSolicitacao/enviarSolicitacao,
// chamado à parte por quem invoca (ver editarEReenviarAction/
// editarRascunhoEEnviarAction em src/app/solicitacoes/actions.ts).
async function processarEdicaoSolicitacao(
  id: string,
  atorId: string,
  input: CriarSolicitacaoInput,
  statusOrigem: StatusSolicitacao,
  eventoEdicao: string,
  mensagemStatusInvalido: string,
  // Só editarAntesDaAprovacao usa: grava junto, na mesma atualização com
  // guarda, a volta para RASCUNHO — ver o comentário dela.
  dadosExtras: Prisma.SolicitacaoUncheckedUpdateManyInput = {}
) {
  const tipoCompra = await obterTipoCompraOuLancar(input.tipoCompraId);
  validarCriarSolicitacao(input, tipoCompra);

  const solicitacao = await getDb().solicitacao.findUnique({ where: { id } });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  // Ownership antes do status: assim quem não é o solicitante sempre recebe
  // o mesmo erro de permissão, sem dar pra distinguir pelo texto se o id
  // existe nem em qual status ele está.
  if (atorId !== solicitacao.solicitanteId) {
    throw new Error("Só o solicitante pode editar essa solicitação.");
  }
  if (solicitacao.status !== statusOrigem) {
    throw new Error(mensagemStatusInvalido);
  }

  // input.solicitanteId é ignorado de propósito — editar corrige os campos
  // do pedido, não pode trocar quem é o dono dele. motivoRejeicao também
  // não é tocado aqui (relevante só no caso REJEITADO): ele continua visível
  // até o reenvio de fato acontecer (ver reenviarSolicitacao), não antes
  // disso ter sido confirmado.
  await atualizarStatusComGuarda(
    id,
    statusOrigem,
    { ...mapCamposSolicitacao(input, tipoCompra), ...dadosExtras },
    "Essa solicitação foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(id, eventoEdicao, atorId);

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export async function editarSolicitacao(
  id: string,
  atorId: string,
  input: CriarSolicitacaoInput
) {
  return processarEdicaoSolicitacao(
    id,
    atorId,
    input,
    StatusSolicitacao.REJEITADO,
    "editado_apos_rejeicao",
    "Só é possível editar uma solicitação que foi rejeitada."
  );
}

// Sem isso, "Salvar rascunho" era um beco sem saída: a tela de detalhe só
// oferecia edição para REJEITADO, nunca para RASCUNHO — um rascunho salvo
// não tinha como ser retomado nem enviado depois. Ver
// editarRascunhoAction/editarRascunhoEEnviarAction em
// src/app/solicitacoes/actions.ts para os dois botões (salvar de novo como
// rascunho, ou editar e já enviar).
export async function editarRascunho(id: string, atorId: string, input: CriarSolicitacaoInput) {
  return processarEdicaoSolicitacao(
    id,
    atorId,
    input,
    StatusSolicitacao.RASCUNHO,
    "rascunho_editado",
    "Só é possível editar uma solicitação que está em rascunho."
  );
}

// Enviada, mas ninguém deu a aprovação final ainda (nem o nível 1, nem —
// quando exigido — o nível 2). Até aqui o solicitante ainda pode editar
// (editarAntesDaAprovacao) ou excluir (excluirSolicitacao) por conta própria.
const STATUS_AGUARDANDO_APROVACAO: StatusSolicitacao[] = [
  StatusSolicitacao.ENVIADO,
  StatusSolicitacao.AGUARDANDO_NIVEL2,
];

export function estaAguardandoAprovacao(status: StatusSolicitacao): boolean {
  return STATUS_AGUARDANDO_APROVACAO.includes(status);
}

// Corrigir uma solicitação já enviada, antes da aprovação final. A
// aprovação recomeça do zero: os dados mudaram (inclusive, talvez, o valor —
// e com ele a alçada), então uma aprovação de nível 1 já dada não pode valer
// para o que o responsável não viu. Por isso a edição devolve a solicitação
// a RASCUNHO na mesma atualização com guarda que grava os campos (tira ela da
// fila do aprovador atomicamente — se ele aprovar no mesmo instante, só uma
// das duas ações vence) e em seguida reenvia pelo mesmo caminho de
// enviarSolicitacao, que recalcula tudo e notifica quem precisa aprovar. Se o
// reenvio falhar (ex.: o novo valor não cai em nenhuma faixa de alçada), ela
// fica em RASCUNHO com os dados novos — editável e enviável de novo pela
// própria tela.
export async function editarAntesDaAprovacao(
  id: string,
  atorId: string,
  input: CriarSolicitacaoInput
) {
  const atual = await getDb().solicitacao.findUnique({
    where: { id },
    select: { status: true, solicitanteId: true },
  });
  if (!atual) {
    throw new Error("Solicitação não encontrada.");
  }
  if (atorId !== atual.solicitanteId) {
    throw new Error("Só o solicitante pode editar essa solicitação.");
  }
  const mensagemStatusInvalido =
    "Só é possível editar uma solicitação que ainda está aguardando aprovação.";
  if (!estaAguardandoAprovacao(atual.status)) {
    throw new Error(mensagemStatusInvalido);
  }

  await processarEdicaoSolicitacao(
    id,
    atorId,
    input,
    atual.status,
    "editado_antes_aprovacao",
    mensagemStatusInvalido,
    { status: StatusSolicitacao.RASCUNHO }
  );

  return processarEnvio(
    id,
    StatusSolicitacao.RASCUNHO,
    "reenviado",
    "Essa solicitação foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );
}

// Sem isso, um rascunho criado por engano (tipo errado, duplicado) não tinha
// como sair da lista de "Minhas solicitações" — só dava para editar ou
// enviar, nunca descartar. Vale também depois de enviada, enquanto ainda
// aguarda aprovação (ver STATUS_AGUARDANDO_APROVACAO): até a aprovação final
// nada aconteceu fora do fluxo de aprovação. Depois disso, não — a
// solicitação passa a ter histórico relevante para comprador e Financeiro e
// sai do fluxo por rejeição ou conclusão, não por exclusão.
// SolicitacaoHistorico tem FK ON DELETE RESTRICT para solicitacoes — precisa
// apagar o histórico antes da própria solicitação, daí a transação.
export async function excluirSolicitacao(id: string, atorId: string): Promise<void> {
  const solicitacao = await getDb().solicitacao.findUnique({
    where: { id },
    include: {
      departamento: { include: { responsavel: true, diretor: true } },
      solicitante: true,
    },
  });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (atorId !== solicitacao.solicitanteId) {
    throw new Error("Só o solicitante pode excluir essa solicitação.");
  }
  if (
    solicitacao.status !== StatusSolicitacao.RASCUNHO &&
    !estaAguardandoAprovacao(solicitacao.status)
  ) {
    throw new Error(
      "Só é possível excluir uma solicitação em rascunho ou que ainda está aguardando aprovação."
    );
  }

  await getDb().$transaction(async (tx) => {
    await tx.solicitacaoHistorico.deleteMany({ where: { solicitacaoId: id } });
    const { count } = await tx.solicitacao.deleteMany({
      where: { id, status: solicitacao.status },
    });
    if (count === 0) {
      throw new Error(
        "Essa solicitação foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
      );
    }
  });

  // Quem estava com a aprovação pendente recebeu um e-mail com o link — avisa
  // que ela não existe mais, em vez de deixá-lo cair numa página 404. Sem
  // link aqui de propósito, pelo mesmo motivo.
  const aprovadorPendente =
    solicitacao.status === StatusSolicitacao.ENVIADO
      ? solicitacao.departamento.responsavel
      : solicitacao.status === StatusSolicitacao.AGUARDANDO_NIVEL2
        ? solicitacao.departamento.diretor
        : null;
  if (aprovadorPendente) {
    await getEmailSender().send({
      to: aprovadorPendente.email,
      subject: "Solicitação de compra excluída pelo solicitante",
      html:
        `<p>Olá, ${aprovadorPendente.nome}.</p>` +
        `<p>${solicitacao.solicitante.nome} excluiu a solicitação "${solicitacao.descricao}" ` +
        `(${formatarReais(solicitacao.valor)}), que estava aguardando sua aprovação. ` +
        "Não é preciso fazer mais nada.</p>",
    });
  }
}

// Compartilhado por encerrarSolicitacaoRejeitada (REJEITADO → CANCELADO) e
// encerrarSolicitacaoPagamentoRecusado (PAGAMENTO_RECUSADO → CANCELADO) —
// mesmo padrão de processarEdicaoSolicitacao/processarEnvioPagamento: uma
// rejeição ou uma recusa de pagamento podem ser corrigidas e reenviadas, mas
// sem isso não havia como desistir — a solicitação ficava como pendência
// para sempre (na fila do Financeiro, no relatório de SLA) até alguém
// decidir reenviar. "Encerrar" é a saída: cada wrapper exportado só fixa de
// qual status ela parte, quem tem permissão para agir, o nome do evento e as
// mensagens de erro.
async function processarEncerramento(
  id: string,
  atorId: string,
  statusOrigem: typeof StatusSolicitacao.REJEITADO | typeof StatusSolicitacao.PAGAMENTO_RECUSADO,
  temPermissao: (solicitacao: {
    solicitanteId: string;
    compradorId: string | null;
    semCompra: boolean;
  }) => boolean,
  mensagemSemPermissao: string,
  eventoEncerramento: string,
  mensagemStatusInvalido: string
): Promise<void> {
  const solicitacao = await getDb().solicitacao.findUnique({ where: { id } });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (!temPermissao(solicitacao)) {
    throw new Error(mensagemSemPermissao);
  }
  if (solicitacao.status !== statusOrigem) {
    throw new Error(mensagemStatusInvalido);
  }

  await atualizarStatusComGuarda(
    id,
    statusOrigem,
    { status: StatusSolicitacao.CANCELADO },
    "Essa solicitação foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );
  await registrarHistorico(id, eventoEncerramento, atorId);
}

export async function encerrarSolicitacaoRejeitada(id: string, atorId: string): Promise<void> {
  return processarEncerramento(
    id,
    atorId,
    StatusSolicitacao.REJEITADO,
    (solicitacao) => atorId === solicitacao.solicitanteId,
    "Só o solicitante pode encerrar essa solicitação.",
    "encerrado_apos_rejeicao",
    "Só é possível encerrar uma solicitação que foi rejeitada."
  );
}

// Mesma regra de posse de processarEnvioPagamento (podeEnviar): numa
// solicitação sem compra quem pode agir é o solicitante; nas demais, o
// comprador designado. Isso já cobre de propósito o adiantamento em "Compras
// pelo solicitante" (TipoCompra.compradorEhSolicitante) — ali não existe
// reenvio após recusa (ver podeReenviarParaPagamento em [id]/page.tsx), só
// encerrar ou abrir uma solicitação nova, e o comprador designado é o
// próprio solicitante nesse caso, então a checagem de comprador basta.
export async function encerrarSolicitacaoPagamentoRecusado(
  id: string,
  atorId: string
): Promise<void> {
  return processarEncerramento(
    id,
    atorId,
    StatusSolicitacao.PAGAMENTO_RECUSADO,
    (solicitacao) =>
      solicitacao.semCompra
        ? atorId === solicitacao.solicitanteId
        : atorId === solicitacao.compradorId,
    "Só quem pode reenviar essa solicitação para pagamento também pode encerrá-la.",
    "pagamento_recusado_encerrado",
    "Só é possível encerrar uma solicitação com pagamento recusado."
  );
}

// Looks up which faixa de alçada covers `valor` (both bounds inclusive,
// matching how faixas are validated/entered in ticket 03) and returns
// whether it requires level-2 approval. Throws rather than guessing when no
// faixa covers the value — an operational gap in the Financeiro's alçada
// configuration, not something this function should silently paper over.
async function resolverExigeNivel2(valor: Prisma.Decimal): Promise<boolean> {
  const faixa = await getDb().faixaAlcada.findFirst({
    where: {
      valorMin: { lte: valor },
      OR: [{ valorMax: null }, { valorMax: { gte: valor } }],
    },
  });
  if (!faixa) {
    throw new Error(
      "Nenhuma faixa de alçada cadastrada cobre esse valor. Peça ao Financeiro " +
        "para cadastrar uma faixa que cubra esse valor antes de enviar."
    );
  }
  return faixa.exigeNivel2;
}

type ResultadoResolucao = {
  status:
    | typeof StatusSolicitacao.ENVIADO
    | typeof StatusSolicitacao.APROVADO
    | typeof StatusSolicitacao.AGUARDANDO_NIVEL2;
  evento: string;
  detalhe?: string;
};

type ResolucaoPosNivel1 = {
  status: typeof StatusSolicitacao.APROVADO | typeof StatusSolicitacao.AGUARDANDO_NIVEL2;
  evento: "aprovado" | "aguardando_nivel2";
};

// Shared by the submission-time auto-skip (resolverEstadoInicial, below) and
// the real nível-1 approval (aprovarNivel1) — both need the exact same
// "does this land on AGUARDANDO_NIVEL2 or skip straight to APROVADO" rule;
// only the detalhe wording they attach differs per call site.
function decidirStatusPosNivel1(exigeNivel2: boolean, pulaNivel2: boolean): ResolucaoPosNivel1 {
  if (!exigeNivel2 || pulaNivel2) {
    return { status: StatusSolicitacao.APROVADO, evento: "aprovado" };
  }
  return { status: StatusSolicitacao.AGUARDANDO_NIVEL2, evento: "aguardando_nivel2" };
}

async function ehDiretorDeAlgumDepartamento(usuarioId: string): Promise<boolean> {
  const total = await getDb().departamento.count({ where: { diretorId: usuarioId } });
  return total > 0;
}

// Applies the auto-approval rule a fresh submission could land on. Se o
// solicitante é o responsável do departamento (pulaNivel1), ele não tem
// como aprovar a própria solicitação — e, diferente de um solicitante
// comum, não existe um nível abaixo dele fazendo essa checagem por conta da
// alçada. Por isso, nesse caso, a aprovação do diretor é sempre exigida,
// independente do valor cair numa faixa que dispensaria nível 2 para
// qualquer outro solicitante — a alçada só continua decidindo o caminho
// normal (ENVIADO) quando o solicitante não é o responsável. Solicitante que
// é diretor (de qualquer departamento) é aprovado automaticamente — ver a
// regra de diretor dentro da função.
async function resolverEstadoInicial(solicitacao: {
  solicitanteId: string;
  valor: Prisma.Decimal;
  departamento: { responsavelId: string; diretorId: string };
  tipoCompra: { despesaPessoal: boolean; rdv: boolean; caixaInterno: boolean };
}): Promise<ResultadoResolucao> {
  // Despesa de pessoal, RDV e Caixa Interno (ver TipoCompra) nunca passam
  // por aprovação, nem de nível 1 nem de nível 2 — independente de quem é o
  // solicitante ou de qual faixa de alçada o valor cairia. RDV já vem
  // aprovada pelo gestor em outro sistema; Caixa Interno é só prestação de
  // contas de uma despesa já paga. Por isso nem chega a checar
  // pulaNivel1/alçada abaixo. Fundo Fixo e Adiantamento para Compras
  // Industriais NÃO entram aqui de propósito — ver autoAprovado: continuam
  // passando pela alçada normal, só não têm etapa de compra (isso é
  // decidido depois, via solicitacao.semCompra).
  if (autoAprovado(solicitacao.tipoCompra)) {
    return {
      status: StatusSolicitacao.APROVADO,
      evento: "aprovado",
      detalhe: solicitacao.tipoCompra.rdv
        ? "Aprovação dispensada — RDV (já aprovada pelo gestor em outro sistema)."
        : solicitacao.tipoCompra.caixaInterno
          ? "Aprovação dispensada — Caixa Interno (tipo de compra configurado assim)."
          : "Aprovação dispensada — despesa de pessoal (tipo de compra configurado assim).",
    };
  }

  // Diretores (quem é diretor de pelo menos um departamento) não passam por
  // aprovação em nenhum departamento: a empresa decidiu que a solicitação de
  // um diretor segue direto para compra ou pagamento. Sem essa regra, os
  // diretores acabavam aprovando um ao outro (ex.: Diretoria tem um diretor
  // como responsável e o outro como diretor). Vale para qualquer diretor
  // cadastrado em /admin/departamentos, sem marcação por pessoa. Também não
  // checa a alçada: o valor não decide nada para um diretor.
  if (await ehDiretorDeAlgumDepartamento(solicitacao.solicitanteId)) {
    return {
      status: StatusSolicitacao.APROVADO,
      evento: "aprovado",
      detalhe: "Aprovação dispensada — solicitante é diretor.",
    };
  }

  const pulaNivel1 = solicitacao.solicitanteId === solicitacao.departamento.responsavelId;
  if (!pulaNivel1) {
    // A decisão de nível 2 só é tomada quando o nível 1 aprova, mas o valor
    // ainda precisa cair dentro de alguma faixa cadastrada agora — senão o
    // gap de configuração só apareceria bem mais tarde, na aprovação, em vez
    // de no envio. O booleano retornado aqui não importa, só o efeito
    // colateral de lançar quando nenhuma faixa cobre.
    await resolverExigeNivel2(solicitacao.valor);
    return { status: StatusSolicitacao.ENVIADO, evento: "enviado" };
  }

  // Mesmo motivo do bloco acima: precisa lançar cedo se nenhuma faixa cobre
  // o valor, mesmo que o resultado não decida mais o caminho abaixo.
  await resolverExigeNivel2(solicitacao.valor);

  // O caso "responsável e diretor do mesmo departamento" não precisa de
  // tratamento aqui: quem é diretor já saiu aprovado pela regra de diretor
  // acima.
  return {
    status: StatusSolicitacao.AGUARDANDO_NIVEL2,
    evento: "aguardando_nivel2",
    detalhe:
      "Aprovação de nível 1 pulada automaticamente (solicitante é o responsável do " +
      "departamento); aprovação de nível 2 (diretor) é sempre exigida nesse caso, " +
      "independente da alçada.",
  };
}

// Shared by processarEnvio's auto-skip-to-nível-2 path and aprovarNivel1's
// real approval path — both are the only two places a solicitação can
// arrive at AGUARDANDO_NIVEL2, and the diretor only needs to hear about it
// once it's actually their turn, not on every submission.
async function notificarDiretorPendente(solicitacao: {
  id: string;
  descricao: string;
  valor: Prisma.Decimal;
  solicitante: { nome: string };
  departamento: { diretor: { email: string; nome: string } };
}): Promise<void> {
  await getEmailSender().send({
    to: solicitacao.departamento.diretor.email,
    subject: "Solicitação de compra aguardando sua aprovação",
    html:
      `<p>Olá, ${solicitacao.departamento.diretor.nome}.</p>` +
      `<p>${solicitacao.solicitante.nome} enviou a solicitação "${solicitacao.descricao}" ` +
      `(${formatarReais(solicitacao.valor)}) e ela está aguardando sua aprovação.</p>` +
      linkAcessoHtml(solicitacao.id),
  });
}

// Shared by aprovarNivel1's and aprovarNivel2's final-approval outcome —
// the only two places a solicitação reaches APROVADO.
async function notificarSolicitanteAprovado(solicitacao: {
  id: string;
  descricao: string;
  valor: Prisma.Decimal;
  solicitante: { email: string; nome: string };
}): Promise<void> {
  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Solicitação de compra aprovada",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>Sua solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
      "foi aprovada.</p>" +
      linkAcessoHtml(solicitacao.id),
  });
}

// Shared by the automatic (matriz match) and manual (Financeiro-picked)
// comprador designation paths — same "you've been assigned" email either way.
async function notificarComprador(
  solicitacao: { id: string; descricao: string; valor: Prisma.Decimal },
  comprador: { email: string; nome: string }
): Promise<void> {
  await getEmailSender().send({
    to: comprador.email,
    subject: "Você foi designado para realizar uma compra",
    html:
      `<p>Olá, ${comprador.nome}.</p>` +
      `<p>Você foi designado para realizar a compra da solicitação "${solicitacao.descricao}" ` +
      `(${formatarReais(solicitacao.valor)}).</p>` +
      linkAcessoHtml(solicitacao.id),
  });
}

// Vai para a lista de distribuição do Financeiro (EMAIL_FINANCEIRO), não
// para os usuários com a flag Financeiro individualmente — a flag continua
// controlando quem pode agir no sistema (registrar/recusar pagamento,
// designar comprador manualmente, acessar /admin), mas não é mais quem
// recebe esses avisos por e-mail.
async function notificarTodosFinanceiros(assunto: string, html: string): Promise<void> {
  const listaFinanceiro = process.env.EMAIL_FINANCEIRO;
  if (!listaFinanceiro) {
    throw new Error("EMAIL_FINANCEIRO precisa estar definido para notificar o Financeiro.");
  }
  await getEmailSender().send({ to: listaFinanceiro, subject: assunto, html });
}

// Sibling of designarComprador for solicitações sem compra (encargos, taxas
// — ver CriarSolicitacaoInput.semCompra): a documentação e os dados de
// pagamento já chegaram anexados na criação, então em vez de designar um
// comprador a aprovação final pula direto para AGUARDANDO_PAGAMENTO. Mesmos
// três pontos de chamada que designarComprador (processarEnvio,
// aprovarNivel1, aprovarNivel2), escolhido no lugar dele quando
// solicitacao.semCompra é true. Também usada, com opts.adiantamento, por
// designarCompradorEAvancarSeAdiantamento para o adiantamento em "Compras
// pelo solicitante" (TipoCompra.compradorEhSolicitante) — mesma transição e
// mesmo formato de notificação, só o texto muda: diferente do caso
// semCompra, essa solicitação TEM um comprador designado (precisa dele mais
// adiante, para prestar contas do adiantamento — ver
// AGUARDANDO_PRESTACAO_CONTAS no schema).
async function enviarDiretoParaPagamento(
  solicitacao: {
    id: string;
    descricao: string;
    valor: Prisma.Decimal;
    solicitante: { email: string; nome: string };
  },
  opts: { adiantamento?: boolean } = {}
): Promise<void> {
  const { adiantamento = false } = opts;

  await atualizarStatusComGuarda(
    solicitacao.id,
    StatusSolicitacao.APROVADO,
    { status: StatusSolicitacao.AGUARDANDO_PAGAMENTO },
    "Essa solicitação já foi alterada por outra ação enquanto isso."
  );

  await registrarHistorico(
    solicitacao.id,
    "enviado_para_pagamento",
    null,
    adiantamento
      ? 'Enviado automaticamente para o Financeiro — adiantamento em "Compras pelo solicitante", sem etapa de compra.'
      : "Enviado automaticamente para o Financeiro — solicitação sem etapa de compra."
  );

  await Promise.all([
    getEmailSender().send({
      to: solicitacao.solicitante.email,
      subject: "Solicitação aprovada e enviada para pagamento",
      html:
        `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
        `<p>Sua solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
        (adiantamento
          ? "foi aprovada e enviada ao Financeiro para o pagamento do adiantamento.</p>"
          : "foi aprovada e enviada ao Financeiro para pagamento.</p>") +
        linkAcessoHtml(solicitacao.id),
    }),
    notificarTodosFinanceiros(
      adiantamento
        ? "Solicitação de adiantamento aguardando pagamento"
        : "Solicitação de pagamento aguardando processamento",
      "<p>Olá.</p>" +
        `<p>A solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
        (adiantamento
          ? "é um adiantamento aprovado, sem etapa de compra, aguardando o processamento do pagamento.</p>"
          : "não envolve compra e já está com a documentação anexada, aguardando o processamento do pagamento.</p>") +
        linkAcessoHtml(solicitacao.id)
    ),
  ]);
}

// Adiantamento em "Compras pelo solicitante" SEM a caixa "sem compra"
// marcada — o caso em que nada além da forma de pagamento foi coletado na
// criação (sem nota fiscal, método de pagamento nem CNPJ/CPF). Usado na
// designação automática (que, só nesse caso, pula a etapa de compra por
// conta própria) e na tela da solicitação, para não oferecer "corrigir e
// reenviar" depois de uma recusa: não há o que corrigir. Com "sem compra"
// marcada esses dados existem e o reenvio funciona como em qualquer
// solicitação sem compra. Para "fica aberta aguardando a prestação de
// contas depois do comprovante", que vale nos dois casos, ver
// exigePrestacaoContasAdiantamento abaixo.
export function ehAdiantamentoCompradorSolicitante(solicitacao: {
  semCompra: boolean;
  tipoCompra: { compradorEhSolicitante: boolean };
  formaPagamento: FormaPagamento | null;
}): boolean {
  return (
    !solicitacao.semCompra &&
    solicitacao.tipoCompra.compradorEhSolicitante &&
    solicitacao.formaPagamento === FormaPagamento.ADIANTAMENTO
  );
}

// Todo adiantamento em "Compras pelo solicitante", com ou sem a caixa "sem
// compra" marcada: depois do comprovante (ou da baixa sem comprovante) a
// solicitação não vai para PAGO — fica em AGUARDANDO_PRESTACAO_CONTAS até o
// solicitante (designado comprador) anexar a NF/documentação e o Financeiro
// confirmar a baixa. Antes, o caso "sem compra" ficava de fora e um
// adiantamento terminava como PAGO sem a nota fiscal ter chegado.
export function exigePrestacaoContasAdiantamento(solicitacao: {
  tipoCompra: { compradorEhSolicitante: boolean };
  formaPagamento: FormaPagamento | null;
}): boolean {
  return (
    solicitacao.tipoCompra.compradorEhSolicitante &&
    solicitacao.formaPagamento === FormaPagamento.ADIANTAMENTO
  );
}

// Caminho da aprovação final de uma solicitação sem compra (os três call
// sites: processarEnvio, aprovarNivel1, aprovarNivel2). No adiantamento em
// "Compras pelo solicitante" o solicitante é designado comprador antes,
// silenciosamente — sem isso ninguém poderia anexar a documentação de baixa
// em AGUARDANDO_PRESTACAO_CONTAS (submeterPrestacaoContasAdiantamento exige
// o comprador designado).
async function encaminharSemCompra(
  solicitacao: Parameters<typeof designarCompradorEAvancarSeAdiantamento>[0]
): Promise<void> {
  const adiantamento = exigePrestacaoContasAdiantamento(solicitacao);
  if (adiantamento) {
    await designarComprador(solicitacao, { silencioso: true });
  }
  await enviarDiretoParaPagamento(solicitacao, { adiantamento });
}

// Runs automatically the moment a solicitação reaches APROVADO (called from
// processarEnvio, aprovarNivel1, and aprovarNivel2 — the only three places
// that transition can happen). Looks up matriz_comprador by
// (departamentoId, tipoCompraId); with no match, the request just stays
// with compradorId null and every Financeiro user is notified to designate
// one manually via designarCompradorManualmente.
//
// Retorna true quando de fato designou alguém agora (false = já estava
// designado por outra ação concorrente, ou não há matriz — aguardando
// designação manual) — usado por designarCompradorEAvancarSeAdiantamento,
// abaixo, para só avançar pro pagamento quando a designação realmente
// aconteceu aqui. opts.silencioso pula o e-mail "você foi designado para
// comprar" da designação automática por compradorEhSolicitante — usado
// quando o chamador já vai mandar, na sequência, um e-mail mais preciso
// (ver enviarDiretoParaPagamento com opts.adiantamento) porque essa
// solicitação não tem etapa de compra nenhuma para o comprador executar.
async function designarComprador(
  solicitacao: {
    id: string;
    departamentoId: string;
    tipoCompraId: string;
    descricao: string;
    valor: Prisma.Decimal;
    solicitanteId: string;
    solicitante: { email: string; nome: string };
    tipoCompra: { compradorEhSolicitante: boolean };
  },
  opts: { silencioso?: boolean } = {}
): Promise<boolean> {
  // Alguns tipos de compra (ex: serviços por departamento) são sempre
  // executados por quem pediu — a matriz não sabe expressar "o comprador é
  // quem solicitou" (ela mapeia departamento+tipo para uma pessoa fixa), daí
  // esse atalho checado antes de qualquer lookup na matriz.
  if (solicitacao.tipoCompra.compradorEhSolicitante) {
    const { count } = await getDb().solicitacao.updateMany({
      where: { id: solicitacao.id, compradorId: null },
      data: { compradorId: solicitacao.solicitanteId },
    });
    if (count === 0) {
      return false;
    }
    await registrarHistorico(
      solicitacao.id,
      "comprador_designado",
      null,
      "Designado automaticamente: o comprador é o próprio solicitante (tipo de compra configurado assim)."
    );
    if (!opts.silencioso) {
      await notificarComprador(solicitacao, solicitacao.solicitante);
    }
    return true;
  }

  const entrada = await getDb().matrizComprador.findFirst({
    where: {
      departamentoId: solicitacao.departamentoId,
      tipoCompraId: solicitacao.tipoCompraId,
    },
    include: { comprador: true },
  });

  if (entrada) {
    // O `where` reconfirma compradorId ainda nulo — sem isso, essa
    // designação automática poderia sobrescrever uma designação manual
    // que o Financeiro tenha feito na janela entre a solicitação chegar
    // em APROVADO e este lookup rodar.
    const { count } = await getDb().solicitacao.updateMany({
      where: { id: solicitacao.id, compradorId: null },
      data: { compradorId: entrada.compradorId },
    });
    if (count === 0) {
      return false;
    }
    await registrarHistorico(
      solicitacao.id,
      "comprador_designado",
      null,
      `Designado automaticamente pela matriz: ${entrada.comprador.nome}.`
    );
    await notificarComprador(solicitacao, entrada.comprador);
    return true;
  }

  await registrarHistorico(
    solicitacao.id,
    "aguardando_designacao_manual",
    null,
    "Nenhuma combinação encontrada na matriz de comprador — aguardando designação manual pelo Financeiro."
  );
  await notificarTodosFinanceiros(
    "Solicitação aguardando designação de comprador",
    "<p>Olá.</p>" +
      `<p>A solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
      "foi aprovada, mas não há um comprador cadastrado na matriz para essa combinação " +
      "de departamento e tipo de compra. Designe um comprador manualmente.</p>" +
      linkAcessoHtml(solicitacao.id)
  );
  return false;
}

// Encapsula designarComprador + o desvio para enviarDiretoParaPagamento
// (acima, com opts.adiantamento) — os três call sites (processarEnvio,
// aprovarNivel1, aprovarNivel2)
// chamam só esta função em vez de repetir a mesma condição em cada um. Só
// avança pro pagamento quando designarComprador de fato designou agora
// (não quando outra ação concorrente já tinha feito isso e esta chamada foi
// um no-op) — ver o comentário de designarComprador acima.
async function designarCompradorEAvancarSeAdiantamento(solicitacao: {
  id: string;
  departamentoId: string;
  tipoCompraId: string;
  descricao: string;
  valor: Prisma.Decimal;
  solicitanteId: string;
  solicitante: { email: string; nome: string };
  tipoCompra: { compradorEhSolicitante: boolean };
  formaPagamento: FormaPagamento | null;
  semCompra: boolean;
}): Promise<void> {
  const ehAdiantamento = ehAdiantamentoCompradorSolicitante(solicitacao);
  const designado = await designarComprador(solicitacao, { silencioso: ehAdiantamento });
  if (designado && ehAdiantamento) {
    await enviarDiretoParaPagamento(solicitacao, { adiantamento: true });
  }
}

// Compartilhado por toda transição restrita ao Financeiro que só recebe um
// atorId (não o Usuario já carregado) — designarCompradorManualmente,
// recusarPagamento, registrarPagamento. A mensagem de erro fica a cargo de
// quem chama porque cada ação descreve o que especificamente foi negado.
async function requireFinanceiroAtor(atorId: string, mensagemErro: string) {
  const ator = await getDb().usuario.findUnique({ where: { id: atorId } });
  if (!ator?.flagFinanceiro) {
    throw new Error(mensagemErro);
  }
  return ator;
}

export async function designarCompradorManualmente(
  id: string,
  atorId: string,
  compradorId: string
) {
  await requireFinanceiroAtor(atorId, "Só o Financeiro pode designar um comprador manualmente.");

  const solicitacao = await getDb().solicitacao.findUnique({ where: { id } });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (solicitacao.status !== StatusSolicitacao.APROVADO) {
    throw new Error("Só é possível designar comprador para uma solicitação aprovada.");
  }
  if (solicitacao.compradorId !== null) {
    throw new Error("Essa solicitação já tem um comprador designado.");
  }

  const comprador = await getDb().usuario.findUnique({ where: { id: compradorId } });
  if (!comprador) {
    throw new Error("Comprador inválido.");
  }

  // O `where` reconfirma status ainda aprovado e compradorId ainda nulo —
  // protege contra duas designações concorrentes (manual e automática, ou
  // duas manuais ao mesmo tempo) sobrescrevendo uma à outra.
  const { count } = await getDb().solicitacao.updateMany({
    where: { id, status: StatusSolicitacao.APROVADO, compradorId: null },
    data: { compradorId },
  });
  if (count === 0) {
    throw new Error(
      "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
    );
  }

  await registrarHistorico(
    id,
    "comprador_designado",
    atorId,
    `Designado manualmente pelo Financeiro: ${comprador.nome}.`
  );
  await notificarComprador(solicitacao, comprador);

  return { ...solicitacao, compradorId };
}

export async function listarPendentesDesignacaoComprador() {
  return getDb().solicitacao.findMany({
    where: { status: StatusSolicitacao.APROVADO, compradorId: null },
    include: { solicitante: true, departamento: true },
    orderBy: { criadoEm: "asc" },
  });
}

// Shared by enviarSolicitacao (RASCUNHO → ...) and reenviarSolicitacao
// (REJEITADO → ...) — both re-run the exact same resolution (auto-skip,
// alçada) from scratch, not resuming from wherever the request stopped
// last time. They differ only in which status they start from, what the
// "arrived at ENVIADO" história event is called, and the error message for
// an invalid starting status.
async function processarEnvio(
  id: string,
  statusOrigem: typeof StatusSolicitacao.RASCUNHO | typeof StatusSolicitacao.REJEITADO,
  eventoEnvio: string,
  mensagemStatusInvalido: string
) {
  const solicitacao = await getDb().solicitacao.findUnique({
    where: { id },
    include: {
      departamento: { include: { responsavel: true, diretor: true } },
      solicitante: true,
      tipoCompra: true,
    },
  });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (solicitacao.status !== statusOrigem) {
    throw new Error(mensagemStatusInvalido);
  }

  const resolucao = await resolverEstadoInicial(solicitacao);

  await atualizarStatusComGuarda(
    id,
    statusOrigem,
    {
      status: resolucao.status,
      // Só faz diferença vindo de REJEITADO (de RASCUNHO já é null) — limpa
      // o motivo antigo atomicamente junto com a transição de status, nunca
      // antes disso ter de fato acontecido.
      motivoRejeicao: null,
    },
    "Essa solicitação foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(
    id,
    resolucao.status === StatusSolicitacao.ENVIADO ? eventoEnvio : resolucao.evento,
    solicitacao.solicitanteId,
    resolucao.detalhe
  );

  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Solicitação de compra enviada",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>Sua solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
      "foi enviada com sucesso e está em análise.</p>" +
      linkAcessoHtml(id),
  });

  // Só os caminhos ENVIADO/AGUARDANDO_NIVEL2 deixam uma aprovação de fato
  // pendente — os caminhos de auto-aprovação não têm ninguém esperando
  // para agir.
  if (resolucao.status === StatusSolicitacao.ENVIADO) {
    await getEmailSender().send({
      to: solicitacao.departamento.responsavel.email,
      subject: "Nova solicitação de compra aguardando sua aprovação",
      html:
        `<p>Olá, ${solicitacao.departamento.responsavel.nome}.</p>` +
        `<p>${solicitacao.solicitante.nome} enviou a solicitação "${solicitacao.descricao}" ` +
        `(${formatarReais(solicitacao.valor)}) e ela está aguardando sua aprovação.</p>` +
        linkAcessoHtml(id),
    });
  } else if (resolucao.status === StatusSolicitacao.AGUARDANDO_NIVEL2) {
    await notificarDiretorPendente(solicitacao);
  } else if (resolucao.status === StatusSolicitacao.APROVADO) {
    if (solicitacao.semCompra) {
      await encaminharSemCompra(solicitacao);
    } else {
      await designarCompradorEAvancarSeAdiantamento(solicitacao);
    }
  }

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export async function enviarSolicitacao(id: string) {
  return processarEnvio(
    id,
    StatusSolicitacao.RASCUNHO,
    "enviado",
    "Só é possível enviar uma solicitação que está em rascunho."
  );
}

export async function reenviarSolicitacao(id: string) {
  return processarEnvio(
    id,
    StatusSolicitacao.REJEITADO,
    "reenviado",
    "Só é possível reenviar uma solicitação que foi rejeitada."
  );
}

export async function listarPendentesNivel1(responsavelId: string) {
  return getDb().solicitacao.findMany({
    where: {
      status: StatusSolicitacao.ENVIADO,
      departamento: { responsavelId },
    },
    include: { solicitante: true, departamento: true },
    orderBy: { criadoEm: "asc" },
  });
}

export async function aprovarNivel1(id: string, atorId: string) {
  const solicitacao = await getDb().solicitacao.findUnique({
    where: { id },
    include: {
      departamento: { include: { diretor: true } },
      solicitante: true,
      tipoCompra: true,
    },
  });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (solicitacao.status !== StatusSolicitacao.ENVIADO) {
    throw new Error(
      "Só é possível aprovar uma solicitação que está aguardando aprovação de nível 1."
    );
  }
  if (atorId !== solicitacao.departamento.responsavelId) {
    throw new Error("Só o responsável do departamento pode aprovar essa solicitação.");
  }

  const exigeNivel2 = await resolverExigeNivel2(solicitacao.valor);
  const pulaNivel2 = solicitacao.solicitanteId === solicitacao.departamento.diretorId;
  const resolucao = decidirStatusPosNivel1(exigeNivel2, pulaNivel2);
  const detalhe =
    exigeNivel2 && pulaNivel2
      ? "Aprovação de nível 2 pulada automaticamente (solicitante é o diretor do departamento)."
      : undefined;

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.ENVIADO,
    { status: resolucao.status },
    "Essa solicitação já foi decidida por outra ação e não está mais aguardando " +
      "aprovação de nível 1."
  );

  await registrarHistorico(id, resolucao.evento, atorId, detalhe);

  // Assim como no envio, só a aprovação final notifica o solicitante — se a
  // solicitação foi para AGUARDANDO_NIVEL2, ela ainda não chegou a um
  // desfecho para ele saber; nesse caso quem precisa ser avisado é o
  // diretor, que agora tem uma aprovação de fato pendente.
  if (resolucao.status === StatusSolicitacao.APROVADO) {
    if (solicitacao.semCompra) {
      await encaminharSemCompra(solicitacao);
    } else {
      await notificarSolicitanteAprovado(solicitacao);
      await designarCompradorEAvancarSeAdiantamento(solicitacao);
    }
  } else if (resolucao.status === StatusSolicitacao.AGUARDANDO_NIVEL2) {
    await notificarDiretorPendente(solicitacao);
  }

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export async function aprovarNivel2(id: string, atorId: string) {
  const solicitacao = await getDb().solicitacao.findUnique({
    where: { id },
    include: { departamento: true, solicitante: true, tipoCompra: true },
  });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (solicitacao.status !== StatusSolicitacao.AGUARDANDO_NIVEL2) {
    throw new Error(
      "Só é possível aprovar uma solicitação que está aguardando aprovação de nível 2."
    );
  }
  if (atorId !== solicitacao.departamento.diretorId) {
    throw new Error("Só o diretor do departamento pode aprovar essa solicitação.");
  }

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_NIVEL2,
    { status: StatusSolicitacao.APROVADO },
    "Essa solicitação já foi decidida por outra ação e não está mais aguardando " +
      "aprovação de nível 2."
  );

  await registrarHistorico(id, "aprovado", atorId);

  if (solicitacao.semCompra) {
    await encaminharSemCompra(solicitacao);
  } else {
    await notificarSolicitanteAprovado(solicitacao);
    await designarCompradorEAvancarSeAdiantamento(solicitacao);
  }

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export async function listarPendentesNivel2(diretorId: string) {
  return getDb().solicitacao.findMany({
    where: {
      status: StatusSolicitacao.AGUARDANDO_NIVEL2,
      departamento: { diretorId },
    },
    include: { solicitante: true, departamento: true },
    orderBy: { criadoEm: "asc" },
  });
}

export async function rejeitar(id: string, atorId: string, motivo: string) {
  const motivoTrim = motivo.trim();
  if (!motivoTrim) {
    throw new Error("O motivo da rejeição é obrigatório.");
  }

  const solicitacao = await getDb().solicitacao.findUnique({
    where: { id },
    include: { departamento: true, solicitante: true, tipoCompra: true },
  });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }

  // Rejeitado é alcançável a partir de qualquer nível de aprovação pendente
  // — o aprovador esperado muda conforme em qual nível a solicitação está.
  // Também alcançável a partir de APROVADO pelo próprio comprador designado,
  // só quando o tipo de compra exige previsão de chegada (ex.: Mercado
  // Livre, cartão de crédito — item indisponível, preço mudou, etc.): não
  // existia nenhuma forma de o comprador recusar uma compra designada a
  // ele, então essa reprovação passa pelo mesmo caminho de uma reprovação
  // de nível 1/2 — a solicitação inteira vai para REJEITADO e o solicitante
  // precisa corrigir e reenviar.
  const aprovadorPorStatus: Partial<Record<StatusSolicitacao, string | null>> = {
    [StatusSolicitacao.ENVIADO]: solicitacao.departamento.responsavelId,
    [StatusSolicitacao.AGUARDANDO_NIVEL2]: solicitacao.departamento.diretorId,
    [StatusSolicitacao.APROVADO]: solicitacao.tipoCompra.exigePrevisaoChegada
      ? solicitacao.compradorId
      : null,
  };
  const aprovadorEsperado = aprovadorPorStatus[solicitacao.status];
  if (!aprovadorEsperado) {
    throw new Error("Só é possível rejeitar uma solicitação que está aguardando aprovação.");
  }
  if (atorId !== aprovadorEsperado) {
    throw new Error("Você não tem permissão para rejeitar essa solicitação.");
  }

  await atualizarStatusComGuarda(
    id,
    solicitacao.status,
    {
      status: StatusSolicitacao.REJEITADO,
      motivoRejeicao: motivoTrim,
      // Limpa o comprador designado — sem isso, designarComprador (que só
      // atribui quando compradorId ainda é nulo) ficaria travado em
      // silêncio na próxima vez que a solicitação chegar de novo em
      // APROVADO, deixando o mesmo comprador que acabou de recusar como
      // "designado" sem ninguém ser notificado.
      compradorId: null,
    },
    "Essa solicitação já foi decidida por outra ação e não está mais aguardando aprovação."
  );

  await registrarHistorico(id, "rejeitado", atorId, motivoTrim);

  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Solicitação de compra rejeitada",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>Sua solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
      "foi rejeitada.</p>" +
      `<p>Motivo: ${motivoTrim}</p>` +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export type ConfirmarCompraInput = {
  // Obrigatória só quando TipoCompra.exigePrevisaoChegada é true (ex.:
  // Mercado Livre, cartão de crédito) — data estimada de chegada da
  // mercadoria, string yyyy-mm-dd (o formato de <input type="date">).
  previsaoChegada?: string | null;
};

export async function confirmarCompra(
  id: string,
  atorId: string,
  input: ConfirmarCompraInput = {}
) {
  const solicitacao = await getDb().solicitacao.findUnique({
    where: { id },
    include: { solicitante: true, tipoCompra: true },
  });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (atorId !== solicitacao.compradorId) {
    throw new Error("Só o comprador designado pode confirmar essa compra.");
  }
  if (solicitacao.status !== StatusSolicitacao.APROVADO) {
    throw new Error("Só é possível confirmar a compra de uma solicitação aprovada.");
  }

  const previsaoChegadaTrim = input.previsaoChegada?.trim() || "";
  if (solicitacao.tipoCompra.exigePrevisaoChegada && !previsaoChegadaTrim) {
    throw new Error("A previsão de chegada é obrigatória para esse tipo de compra.");
  }
  const previsaoChegada = previsaoChegadaTrim ? new Date(previsaoChegadaTrim) : null;

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.APROVADO,
    { status: StatusSolicitacao.COMPRA_CONFIRMADA, previsaoChegada },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(id, "compra_confirmada", atorId);

  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Compra confirmada",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>A compra da sua solicitação "${solicitacao.descricao}" ` +
      `(${formatarReais(solicitacao.valor)}) foi confirmada.</p>` +
      (previsaoChegada
        ? `<p>Previsão de chegada: ${formatarDataCalendario(previsaoChegada)}.</p>`
        : "<p>Em breve o pagamento será processado.</p>") +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export type EnviarParaPagamentoInput = {
  // Um ou mais caminhos de arquivo no bucket de Storage (ver
  // src/lib/storage.ts), não URLs públicas — o bucket é privado, então quem
  // exibe os anexos precisa gerar uma URL assinada a partir de cada caminho
  // na hora de renderizar. Mais de um porque às vezes há nota fiscal e
  // boleto para enviar juntos, por exemplo.
  notaFiscalUrls: string[];
  // Ausentes/opcionais só no reenvio de uma despesa de pessoal (ver
  // TipoCompra.despesaPessoal) — esse tipo nunca coletou método de
  // pagamento nem CNPJ/CPF do fornecedor, então exigi-los de novo aqui,
  // só porque o pagamento foi recusado, seria inconsistente com a
  // criação. Ver processarEnvioPagamento.
  metodoPagamento?: MetodoPagamento | null;
  dadosPagamento?: string | null;
  fornecedorDocumento?: string | null;
};

// Compartilhado por enviarParaPagamento (COMPRA_CONFIRMADA → ...) e
// reenviarParaPagamento (PAGAMENTO_RECUSADO → ..., depois de o Financeiro
// recusar) — mesmo padrão de processarEnvio/enviarSolicitacao/
// reenviarSolicitacao: uma função interna faz validação+transição+
// notificação, cada wrapper exportado só fixa de qual status ela parte, o
// nome do evento de histórico, e a mensagem de erro para um status inválido.
// Anexar a nota fiscal e enviar para pagamento são um único passo atômico
// (não duas funções separadas) — mantê-los separados só criava uma janela de
// corrida (a escrita da nota fiscal não tinha guarda de concorrência,
// diferente de toda outra mutação neste arquivo) e um estado parcial
// possível (nota fiscal anexada, envio ainda não confirmado) sem trazer
// benefício real, já que não existe fluxo que anexe a nota fiscal sem também
// enviar para pagamento em seguida. O upload em si (validação de formato,
// envio ao Storage) já aconteceu antes desta função ser chamada — ver
// uploadAnexo em src/lib/storage.ts — então aqui só resta confirmar que um
// caminho de fato chegou.
async function processarEnvioPagamento(
  id: string,
  atorId: string,
  input: EnviarParaPagamentoInput,
  statusOrigem:
    | typeof StatusSolicitacao.COMPRA_CONFIRMADA
    | typeof StatusSolicitacao.PAGAMENTO_RECUSADO,
  eventoEnvio: string,
  mensagemStatusInvalido: string
) {
  const notaFiscalUrls = input.notaFiscalUrls.map((url) => url.trim()).filter(Boolean);
  const dadosPagamentoTrim = input.dadosPagamento?.trim() ?? "";
  const fornecedorDocumentoTrim = input.fornecedorDocumento?.trim() ?? "";
  if (notaFiscalUrls.length === 0) {
    throw new Error("A nota fiscal/comprovante da compra é obrigatória.");
  }

  const solicitacao = await getDb().solicitacao.findUnique({
    where: { id },
    include: { solicitante: true, tipoCompra: true },
  });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }

  // Despesa de pessoal, RDV e Caixa Interno (ver TipoCompra) nunca
  // coletaram método de pagamento nem CNPJ/CPF do fornecedor na criação —
  // só chegam aqui pelo reenvio após uma recusa de pagamento, então exigi-
  // los agora seria inconsistente com o que a criação pediu.
  if (!semEtapaDeCompra(solicitacao.tipoCompra)) {
    if (!input.metodoPagamento || !Object.values(MetodoPagamento).includes(input.metodoPagamento)) {
      throw new Error("O método de pagamento é obrigatório.");
    }
    if (!dadosPagamentoTrim) {
      throw new Error("Os dados de pagamento são obrigatórios.");
    }
    if (!fornecedorDocumentoTrim) {
      throw new Error("O CNPJ/CPF do fornecedor é obrigatório.");
    }
  }

  // Numa solicitação sem compra não existe comprador designado — quem pode
  // corrigir e reenviar depois de uma recusa de pagamento é o próprio
  // solicitante, já que foi ele quem anexou a documentação na criação.
  const podeEnviar = solicitacao.semCompra
    ? atorId === solicitacao.solicitanteId
    : atorId === solicitacao.compradorId;
  if (!podeEnviar) {
    throw new Error(
      solicitacao.semCompra
        ? "Só o solicitante pode corrigir e reenviar essa solicitação para pagamento."
        : "Só o comprador designado pode enviar essa solicitação para pagamento."
    );
  }
  if (solicitacao.status !== statusOrigem) {
    throw new Error(mensagemStatusInvalido);
  }

  await atualizarStatusComGuarda(
    id,
    statusOrigem,
    {
      status: StatusSolicitacao.AGUARDANDO_PAGAMENTO,
      notaFiscalUrls,
      metodoPagamento: semEtapaDeCompra(solicitacao.tipoCompra) ? null : input.metodoPagamento,
      dadosPagamento: dadosPagamentoTrim || null,
      fornecedorDocumento: semEtapaDeCompra(solicitacao.tipoCompra)
        ? null
        : fornecedorDocumentoTrim,
      // Só faz diferença vindo de PAGAMENTO_RECUSADO (de COMPRA_CONFIRMADA já
      // é null) — limpa o motivo antigo atomicamente junto com a transição,
      // mesmo padrão de processarEnvio limpando motivoRejeicao no reenvio.
      motivoRecusaPagamento: null,
    },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(id, eventoEnvio, atorId);

  await Promise.all([
    // Tipo de compra com exigePrevisaoChegada (ex.: Mercado Livre, cartão de
    // crédito): o solicitante já foi avisado da compra e da previsão de
    // chegada em confirmarCompra — o envio da nota fiscal aqui é só
    // administrativo, entre comprador e Financeiro, então não notifica o
    // solicitante de novo.
    ...(solicitacao.tipoCompra.exigePrevisaoChegada
      ? []
      : [
          getEmailSender().send({
            to: solicitacao.solicitante.email,
            subject: "Solicitação de compra enviada para pagamento",
            html:
              `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
              `<p>Sua solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
              "foi enviada ao Financeiro para pagamento.</p>" +
              linkAcessoHtml(id),
          }),
        ]),
    notificarTodosFinanceiros(
      "Solicitação de compra aguardando pagamento",
      "<p>Olá.</p>" +
        `<p>A solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
        "teve a compra confirmada e a nota fiscal anexada, e está aguardando o processamento do pagamento.</p>" +
        linkAcessoHtml(id)
    ),
  ]);

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export async function enviarParaPagamento(
  id: string,
  atorId: string,
  input: EnviarParaPagamentoInput
) {
  return processarEnvioPagamento(
    id,
    atorId,
    input,
    StatusSolicitacao.COMPRA_CONFIRMADA,
    "enviado_para_pagamento",
    "Só é possível enviar para pagamento uma solicitação com a compra confirmada."
  );
}

export async function reenviarParaPagamento(
  id: string,
  atorId: string,
  input: EnviarParaPagamentoInput
) {
  return processarEnvioPagamento(
    id,
    atorId,
    input,
    StatusSolicitacao.PAGAMENTO_RECUSADO,
    "reenviado_para_pagamento",
    "Só é possível reenviar para pagamento uma solicitação com o pagamento recusado."
  );
}

export async function listarPendentesPagamento() {
  return getDb().solicitacao.findMany({
    where: { status: StatusSolicitacao.AGUARDANDO_PAGAMENTO },
    include: { solicitante: true, departamento: true },
    orderBy: { criadoEm: "asc" },
  });
}

// Fila da segunda etapa (ver confirmarComprovante) — solicitações onde o
// Financeiro já registrou o pagamento e só falta anexar o comprovante.
export async function listarPendentesComprovante() {
  return getDb().solicitacao.findMany({
    where: { status: StatusSolicitacao.AGUARDANDO_COMPROVANTE },
    include: { solicitante: true, departamento: true },
    orderBy: { criadoEm: "asc" },
  });
}

// Fila da quarta etapa, exclusiva do adiantamento em "Compras pelo
// solicitante" (ver confirmarBaixaAdiantamento) — o comprador já anexou a
// documentação de baixa e só falta o Financeiro conferir e confirmar.
export async function listarPendentesConfirmacaoBaixa() {
  return getDb().solicitacao.findMany({
    where: { status: StatusSolicitacao.AGUARDANDO_CONFIRMACAO_BAIXA },
    include: { solicitante: true, departamento: true },
    orderBy: { criadoEm: "asc" },
  });
}

// Fila do pagamento do saldo do adiantamento (ver pagarSaldoAdiantamento) —
// vencimento mais próximo primeiro, já que é ele que define a urgência.
export async function listarPendentesPagamentoSaldo() {
  return getDb().solicitacao.findMany({
    where: { status: StatusSolicitacao.AGUARDANDO_PAGAMENTO_SALDO },
    include: { solicitante: true, departamento: true },
    orderBy: [{ saldoDataVencimento: "asc" }, { criadoEm: "asc" }],
  });
}

export async function recusarPagamento(id: string, atorId: string, motivo: string) {
  const motivoTrim = motivo.trim();
  if (!motivoTrim) {
    throw new Error("O motivo da recusa é obrigatório.");
  }

  const [, solicitacao] = await Promise.all([
    requireFinanceiroAtor(atorId, "Só o Financeiro pode recusar um pagamento."),
    getDb().solicitacao.findUnique({
      where: { id },
      include: { comprador: true, solicitante: true },
    }),
  ]);
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (solicitacao.status !== StatusSolicitacao.AGUARDANDO_PAGAMENTO) {
    throw new Error("Só é possível recusar uma solicitação que está aguardando pagamento.");
  }
  // Numa solicitação sem compra não existe comprador (ver
  // enviarDiretoParaPagamento) — quem precisa corrigir e reenviar é o
  // próprio solicitante, então é ele quem é avisado nesse caso.
  const destinatario = solicitacao.semCompra ? solicitacao.solicitante : solicitacao.comprador;
  // Garantido pelo próprio enviarParaPagamento (exige atorId === compradorId
  // para entrar em AGUARDANDO_PAGAMENTO fora do caminho sem compra) — não
  // deveria acontecer, mas se acontecer é melhor lançar do que notificar
  // ninguém silenciosamente.
  if (!destinatario) {
    throw new Error("Essa solicitação não tem um comprador designado.");
  }

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_PAGAMENTO,
    { status: StatusSolicitacao.PAGAMENTO_RECUSADO, motivoRecusaPagamento: motivoTrim },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(id, "pagamento_recusado", atorId, motivoTrim);

  await getEmailSender().send({
    to: destinatario.email,
    subject: "Solicitação de pagamento recusada",
    html:
      `<p>Olá, ${destinatario.nome}.</p>` +
      `<p>O Financeiro recusou o pagamento da solicitação "${solicitacao.descricao}" ` +
      `(${formatarReais(solicitacao.valor)}).</p>` +
      `<p>Motivo: ${motivoTrim}</p>` +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

// Usado só por registrarPagamento, abaixo, pra decidir entre PAGO direto ou
// AGUARDANDO_COMPROVANTE. TipoCompra.exigePrevisaoChegada (Mercado Livre,
// cartão de crédito — o comprovante desses meios de pagamento normalmente já
// está registrado na fatura do cartão/na conta Mercado Livre),
// TipoCompra.caixaInterno e TipoCompra.fundoFixo (nenhum dos dois é um
// pagamento de fato — o Financeiro só confirma a contabilização/recarga)
// sempre dispensam o comprovante. TipoCompra.rdv é um caso à parte: só
// dispensa quando valorReembolsar é zero (só cartão ONFLY, sem repasse em
// dinheiro ao colaborador) — havendo valor a reembolsar, é um pagamento de
// verdade ao colaborador e exige comprovante como qualquer outro.
export function dispensaComprovantePagamento(solicitacao: {
  tipoCompra: {
    exigePrevisaoChegada: boolean;
    rdv: boolean;
    caixaInterno: boolean;
    fundoFixo: boolean;
  };
  valorReembolsar: Prisma.Decimal | null;
}): boolean {
  const { tipoCompra, valorReembolsar } = solicitacao;
  if (tipoCompra.rdv) {
    return valorReembolsar == null || valorReembolsar.isZero();
  }
  return tipoCompra.exigePrevisaoChegada || tipoCompra.caixaInterno || tipoCompra.fundoFixo;
}

export type RegistrarPagamentoInput = {
  // Obrigatória — comunicada ao solicitante por e-mail nesta mesma etapa.
  // Não é necessariamente a data em que o status muda (o pagamento já foi
  // lançado no banco agora), e sim uma previsão de quando ele deve
  // efetivamente cair na conta do fornecedor/solicitante.
  dataPrevistaPagamento: string;
};

// Primeira etapa da confirmação de pagamento pelo Financeiro: registra que
// o pagamento foi lançado no banco e informa a data prevista ao
// solicitante — nunca pede comprovante aqui, mesmo para os tipos que
// exigem um (isso fica pra confirmarComprovante, a segunda etapa, abaixo).
// Tipos que dispensam comprovante (ver dispensaComprovantePagamento) vão
// direto para PAGO nesta função — não têm segunda etapa nenhuma; os demais
// vão para AGUARDANDO_COMPROVANTE, esperando o Financeiro anexar o
// comprovante depois.
export async function registrarPagamento(
  id: string,
  atorId: string,
  input: RegistrarPagamentoInput
) {
  const dataPrevistaTrim = input.dataPrevistaPagamento?.trim();
  if (!dataPrevistaTrim) {
    throw new Error("A data prevista do pagamento é obrigatória.");
  }
  const dataPrevistaPagamento = new Date(dataPrevistaTrim);

  const [, solicitacao] = await Promise.all([
    requireFinanceiroAtor(atorId, "Só o Financeiro pode registrar um pagamento."),
    getDb().solicitacao.findUnique({
      where: { id },
      include: { solicitante: true, tipoCompra: true },
    }),
  ]);
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (solicitacao.status !== StatusSolicitacao.AGUARDANDO_PAGAMENTO) {
    throw new Error(
      "Só é possível registrar o pagamento de uma solicitação que está aguardando pagamento."
    );
  }

  const vaiDiretoParaPago = dispensaComprovantePagamento(solicitacao);
  const novoStatus = vaiDiretoParaPago
    ? StatusSolicitacao.PAGO
    : StatusSolicitacao.AGUARDANDO_COMPROVANTE;

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_PAGAMENTO,
    { status: novoStatus, dataPrevistaPagamento },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(
    id,
    vaiDiretoParaPago ? "pago" : "aguardando_comprovante",
    atorId,
    `Previsão de pagamento: ${formatarDataCalendario(dataPrevistaPagamento)}.`
  );

  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Pagamento registrado",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>O pagamento da sua solicitação "${solicitacao.descricao}" ` +
      `(${formatarReais(solicitacao.valor)}) foi registrado, com previsão de ` +
      `${formatarDataCalendario(dataPrevistaPagamento)}.</p>` +
      (vaiDiretoParaPago
        ? "<p>Não há comprovante a anexar para esse tipo de compra.</p>"
        : "<p>O Financeiro vai anexar o comprovante assim que disponível.</p>") +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

// Validade do link de comprovante enviado por e-mail (ver
// confirmarComprovanteAction, que gera o link, e o texto do e-mail em
// confirmarComprovante) — maior que a de uma página (1h) porque o e-mail
// pode ser aberto semanas depois. Depois disso o comprovante continua na
// página da solicitação.
export const DIAS_VALIDADE_LINK_COMPROVANTE = 30;

export type ConfirmarComprovanteInput = {
  // Um ou mais caminhos no bucket de Storage, não URLs públicas — ver
  // src/lib/storage.ts. Pelo menos um sempre obrigatório aqui: só chega a
  // essa etapa quem já passou por registrarPagamento acima e, portanto, é
  // de um tipo de compra que exige comprovante (dispensaComprovantePagamento
  // já teria levado direto a PAGO, sem essa segunda etapa). Mais de um
  // comprovante é permitido (ex.: comprovante do banco + extrato).
  comprovantePagamentoUrls: string[];
  // Links temporários gerados em confirmarComprovanteAction (ver
  // src/app/aprovacoes/actions.ts) para incluir no e-mail — mesma posição,
  // mesma ordem que comprovantePagamentoUrls.
  comprovanteUrlsAssinadas?: (string | null)[];
};

// Segunda etapa da confirmação de pagamento — só alcançável depois de
// registrarPagamento ter deixado a solicitação em AGUARDANDO_COMPROVANTE.
// Anexa o comprovante. Na maioria dos casos isso já conclui o fluxo (PAGO);
// exceção: "Compras pelo solicitante" com forma de pagamento Adiantamento
// (ver designarCompradorEAvancarSeAdiantamento) não termina aqui — o
// adiantamento em si já foi pago, mas ainda falta o comprador designado
// (= o próprio solicitante) prestar contas de como o dinheiro foi usado, daí
// AGUARDANDO_PRESTACAO_CONTAS em vez de PAGO (ver
// submeterPrestacaoContasAdiantamento e confirmarBaixaAdiantamento, abaixo).
export async function confirmarComprovante(
  id: string,
  atorId: string,
  input: ConfirmarComprovanteInput
) {
  const comprovantePagamentoUrls = (input.comprovantePagamentoUrls ?? [])
    .map((url) => url.trim())
    .filter((url) => url.length > 0);
  if (comprovantePagamentoUrls.length === 0) {
    throw new Error("O comprovante de pagamento é obrigatório.");
  }

  const [, solicitacao] = await Promise.all([
    requireFinanceiroAtor(atorId, "Só o Financeiro pode anexar o comprovante."),
    getDb().solicitacao.findUnique({
      where: { id },
      include: { solicitante: true, tipoCompra: true },
    }),
  ]);
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }

  const ehAdiantamento = exigePrestacaoContasAdiantamento(solicitacao);
  const novoStatus = ehAdiantamento
    ? StatusSolicitacao.AGUARDANDO_PRESTACAO_CONTAS
    : StatusSolicitacao.PAGO;

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_COMPROVANTE,
    { status: novoStatus, comprovantePagamentoUrls },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(id, ehAdiantamento ? "comprovante_anexado" : "pago", atorId);

  const linksComprovante = (input.comprovanteUrlsAssinadas ?? []).filter(
    (url): url is string => Boolean(url)
  );
  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Comprovante de pagamento disponível",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>O comprovante de pagamento da sua solicitação "${solicitacao.descricao}" ` +
      `(${formatarReais(solicitacao.valor)}) já está disponível.</p>` +
      (linksComprovante.length > 0
        ? "<p>" +
          linksComprovante
            .map(
              (url, indice) =>
                `<a href="${url}">Baixar comprovante${linksComprovante.length > 1 ? ` ${indice + 1}` : ""}</a>`
            )
            .join(" — ") +
          ` (link válido por ${DIAS_VALIDADE_LINK_COMPROVANTE} dias).</p>`
        : "<p>O comprovante já está disponível na página da solicitação.</p>") +
      (ehAdiantamento
        ? "<p>Como comprador designado, agora você precisa anexar a documentação de " +
          "baixa do adiantamento (notas fiscais, recibos etc.) na página da solicitação.</p>"
        : "") +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

// Alternativa a confirmarComprovante: o pagamento já foi lançado
// (registrarPagamento) e o Financeiro dá a baixa sem anexar comprovante
// nenhum — para quando não existe um a anexar. Mesma transição de
// confirmarComprovante (PAGO, ou AGUARDANDO_PRESTACAO_CONTAS no adiantamento
// em "Compras pelo solicitante", que ainda precisa da prestação de contas).
// Fora do adiantamento o evento continua sendo "pago" — é ele que fecha o
// ciclo nos relatórios de SLA —, com o detalhe dizendo que foi sem
// comprovante; no adiantamento, um evento próprio, para a linha do tempo não
// afirmar que um comprovante foi anexado.
export async function baixarSemComprovante(id: string, atorId: string) {
  const [, solicitacao] = await Promise.all([
    requireFinanceiroAtor(atorId, "Só o Financeiro pode dar baixa em um pagamento."),
    getDb().solicitacao.findUnique({
      where: { id },
      include: { solicitante: true, tipoCompra: true },
    }),
  ]);
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (solicitacao.status !== StatusSolicitacao.AGUARDANDO_COMPROVANTE) {
    throw new Error(
      "Só é possível dar baixa sem comprovante em uma solicitação que está aguardando comprovante."
    );
  }

  const ehAdiantamento = exigePrestacaoContasAdiantamento(solicitacao);
  const novoStatus = ehAdiantamento
    ? StatusSolicitacao.AGUARDANDO_PRESTACAO_CONTAS
    : StatusSolicitacao.PAGO;

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_COMPROVANTE,
    { status: novoStatus },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(
    id,
    ehAdiantamento ? "baixa_sem_comprovante" : "pago",
    atorId,
    "Baixa registrada sem comprovante."
  );

  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Pagamento concluído",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>O pagamento da sua solicitação "${solicitacao.descricao}" ` +
      `(${formatarReais(solicitacao.valor)}) foi concluído, sem comprovante anexado.</p>` +
      (ehAdiantamento
        ? "<p>Como comprador designado, agora você precisa anexar a documentação de " +
          "baixa do adiantamento (notas fiscais, recibos etc.) na página da solicitação.</p>"
        : "") +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export type SubmeterPrestacaoContasAdiantamentoInput = {
  // Um ou mais caminhos no bucket de Storage — mesma convenção de
  // ConfirmarComprovanteInput.comprovantePagamentoUrls.
  documentacaoBaixaAdiantamentoUrls: string[];
  // Opcional: quando o adiantamento cobriu só parte da compra (ex.: 50% de
  // sinal), o solicitante programa aqui o pagamento do saldo contra a NF —
  // ver Solicitacao.valorSaldo no schema. Ausente/null = não há saldo.
  saldo?: {
    valor: string;
    dataVencimento: string;
    metodoPagamento: MetodoPagamento | null;
    dadosPagamento?: string | null;
  } | null;
};

// PIX e TED precisam de chave/conta para o Financeiro pagar; boleto vem
// anexado junto com a NF, e cartão/dinheiro não têm dado a informar.
const METODOS_SALDO_EXIGEM_DADOS: MetodoPagamento[] = [MetodoPagamento.PIX, MetodoPagamento.TED];

function validarSaldo(saldo: NonNullable<SubmeterPrestacaoContasAdiantamentoInput["saldo"]>) {
  const valor = paraDecimal(saldo.valor?.trim() ?? "", "O valor do saldo");
  if (valor.lte(0)) {
    throw new Error("O valor do saldo precisa ser maior que zero.");
  }
  const dataVencimentoTrim = saldo.dataVencimento?.trim();
  if (!dataVencimentoTrim) {
    throw new Error("A data de vencimento do saldo é obrigatória.");
  }
  const dataVencimento = new Date(dataVencimentoTrim);
  if (Number.isNaN(dataVencimento.getTime())) {
    throw new Error("A data de vencimento do saldo é inválida.");
  }
  const metodoPagamento = saldo.metodoPagamento;
  if (!metodoPagamento || !Object.values(MetodoPagamento).includes(metodoPagamento)) {
    throw new Error("O método de pagamento do saldo é obrigatório.");
  }
  const dadosPagamento = saldo.dadosPagamento?.trim() || null;
  if (!dadosPagamento && METODOS_SALDO_EXIGEM_DADOS.includes(metodoPagamento)) {
    throw new Error("Informe os dados de pagamento do saldo (chave PIX ou conta).");
  }
  return {
    valorSaldo: valor,
    saldoDataVencimento: dataVencimento,
    saldoMetodoPagamento: metodoPagamento,
    saldoDadosPagamento: dadosPagamento,
  };
}

// Terceira etapa, exclusiva do adiantamento em "Compras pelo solicitante"
// (ver confirmarComprovante acima) — o comprador designado (= o próprio
// solicitante) anexa a documentação que comprova como o adiantamento foi
// usado e, se houver, programa o pagamento do saldo. Só o Financeiro
// confirma a baixa depois (confirmarBaixaAdiantamento, abaixo) — anexar aqui
// não conclui o fluxo sozinho.
export async function submeterPrestacaoContasAdiantamento(
  id: string,
  atorId: string,
  input: SubmeterPrestacaoContasAdiantamentoInput
) {
  const documentacaoBaixaAdiantamentoUrls = (input.documentacaoBaixaAdiantamentoUrls ?? [])
    .map((url) => url.trim())
    .filter((url) => url.length > 0);
  if (documentacaoBaixaAdiantamentoUrls.length === 0) {
    throw new Error("A documentação de baixa do adiantamento é obrigatória.");
  }
  const dadosSaldo = input.saldo ? validarSaldo(input.saldo) : null;

  const solicitacao = await getDb().solicitacao.findUnique({ where: { id } });
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }
  if (atorId !== solicitacao.compradorId) {
    throw new Error("Só o comprador designado pode anexar a documentação de baixa.");
  }

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_PRESTACAO_CONTAS,
    {
      status: StatusSolicitacao.AGUARDANDO_CONFIRMACAO_BAIXA,
      documentacaoBaixaAdiantamentoUrls,
      // Sempre grava (inclusive null) para o que foi enviado agora ser a
      // única verdade sobre o saldo.
      valorSaldo: dadosSaldo?.valorSaldo ?? null,
      saldoDataVencimento: dadosSaldo?.saldoDataVencimento ?? null,
      saldoMetodoPagamento: dadosSaldo?.saldoMetodoPagamento ?? null,
      saldoDadosPagamento: dadosSaldo?.saldoDadosPagamento ?? null,
    },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  const textoSaldo = dadosSaldo
    ? `Saldo a pagar: ${formatarReais(dadosSaldo.valorSaldo)}, vencimento em ` +
      `${formatarDataCalendario(dadosSaldo.saldoDataVencimento)}.`
    : null;

  await registrarHistorico(
    id,
    "prestacao_contas_adiantamento_enviada",
    atorId,
    textoSaldo ?? undefined
  );

  await notificarTodosFinanceiros(
    "Documentação de baixa de adiantamento aguardando confirmação",
    "<p>Olá.</p>" +
      `<p>A solicitação "${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}) ` +
      "teve a documentação de baixa do adiantamento anexada pelo comprador e está " +
      "aguardando a confirmação do Financeiro.</p>" +
      (textoSaldo ? `<p>${textoSaldo} O pagamento do saldo fica liberado depois da confirmação da baixa.</p>` : "") +
      linkAcessoHtml(id)
  );

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

// Quarta etapa do adiantamento em "Compras pelo solicitante" — o
// Financeiro confere a documentação de baixa enviada
// (submeterPrestacaoContasAdiantamento, acima) e, só então, conclui o fluxo
// (PAGO) — ou, havendo saldo programado, libera o pagamento do saldo
// (AGUARDANDO_PAGAMENTO_SALDO, ver pagarSaldoAdiantamento abaixo). Não é
// automático no upload porque a conferência da prestação de contas é uma
// etapa de verdade, não um mero registro.
export async function confirmarBaixaAdiantamento(id: string, atorId: string) {
  const [, solicitacao] = await Promise.all([
    requireFinanceiroAtor(atorId, "Só o Financeiro pode confirmar a baixa do adiantamento."),
    getDb().solicitacao.findUnique({
      where: { id },
      include: { solicitante: true },
    }),
  ]);
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }

  if (solicitacao.valorSaldo) {
    await atualizarStatusComGuarda(
      id,
      StatusSolicitacao.AGUARDANDO_CONFIRMACAO_BAIXA,
      { status: StatusSolicitacao.AGUARDANDO_PAGAMENTO_SALDO },
      "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
    );

    // Não é "pago": o ciclo (e o SLA, que fecha no evento "pago") só termina
    // quando o saldo for pago.
    await registrarHistorico(
      id,
      "baixa_confirmada_saldo_pendente",
      atorId,
      `Saldo a pagar: ${formatarReais(solicitacao.valorSaldo)}.`
    );

    await getEmailSender().send({
      to: solicitacao.solicitante.email,
      subject: "Baixa do adiantamento confirmada — saldo programado",
      html:
        `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
        `<p>O Financeiro confirmou a baixa do adiantamento da sua solicitação ` +
        `"${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}). ` +
        `O saldo de ${formatarReais(solicitacao.valorSaldo)} está programado para pagamento` +
        (solicitacao.saldoDataVencimento
          ? ` com vencimento em ${formatarDataCalendario(solicitacao.saldoDataVencimento)}`
          : "") +
        ".</p>" +
        linkAcessoHtml(id),
    });

    return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
  }

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_CONFIRMACAO_BAIXA,
    { status: StatusSolicitacao.PAGO },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  await registrarHistorico(id, "pago", atorId, "Baixa do adiantamento confirmada pelo Financeiro.");

  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Baixa do adiantamento confirmada",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>O Financeiro confirmou a baixa do adiantamento da sua solicitação ` +
      `"${solicitacao.descricao}" (${formatarReais(solicitacao.valor)}). O fluxo está concluído.</p>` +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

export type PagarSaldoAdiantamentoInput = {
  // Caminhos no bucket de Storage. Vazio = baixa do saldo sem comprovante
  // (mesma ideia de baixarSemComprovante na etapa do adiantamento).
  saldoComprovanteUrls: string[];
};

// Última etapa do adiantamento com saldo (ver confirmarBaixaAdiantamento,
// acima): o Financeiro paga o saldo programado pelo solicitante e anexa o
// comprovante — ou dá baixa sem ele —, concluindo o fluxo (PAGO).
export async function pagarSaldoAdiantamento(
  id: string,
  atorId: string,
  input: PagarSaldoAdiantamentoInput
) {
  const saldoComprovanteUrls = (input.saldoComprovanteUrls ?? [])
    .map((url) => url.trim())
    .filter((url) => url.length > 0);

  const [, solicitacao] = await Promise.all([
    requireFinanceiroAtor(atorId, "Só o Financeiro pode registrar o pagamento do saldo."),
    getDb().solicitacao.findUnique({
      where: { id },
      include: { solicitante: true },
    }),
  ]);
  if (!solicitacao) {
    throw new Error("Solicitação não encontrada.");
  }

  await atualizarStatusComGuarda(
    id,
    StatusSolicitacao.AGUARDANDO_PAGAMENTO_SALDO,
    { status: StatusSolicitacao.PAGO, saldoComprovanteUrls },
    "Essa solicitação já foi alterada por outra ação enquanto isso — atualize a página e tente de novo."
  );

  const valorSaldoTexto = solicitacao.valorSaldo ? formatarReais(solicitacao.valorSaldo) : "";
  await registrarHistorico(
    id,
    "pago",
    atorId,
    saldoComprovanteUrls.length > 0
      ? `Saldo de ${valorSaldoTexto} pago, com comprovante.`
      : `Saldo de ${valorSaldoTexto} pago, baixa sem comprovante.`
  );

  await getEmailSender().send({
    to: solicitacao.solicitante.email,
    subject: "Saldo do adiantamento pago",
    html:
      `<p>Olá, ${solicitacao.solicitante.nome}.</p>` +
      `<p>O Financeiro pagou o saldo de ${valorSaldoTexto} da sua solicitação ` +
      `"${solicitacao.descricao}". O fluxo está concluído.</p>` +
      (saldoComprovanteUrls.length > 0
        ? "<p>O comprovante está disponível na página da solicitação.</p>"
        : "") +
      linkAcessoHtml(id),
  });

  return getDb().solicitacao.findUniqueOrThrow({ where: { id } });
}

// "Minhas solicitações" — todo pedido criado pelo usuário, em qualquer
// status (inclusive RASCUNHO, que só o próprio solicitante pode ver). Mais
// recente primeiro, já que é uma lista de acompanhamento pessoal, não uma
// fila de ação como as listas de pendentes.
export type FiltrosMinhasSolicitacoes = {
  status?: StatusSolicitacao;
  de?: Date;
  ate?: Date;
  // Trecho da descrição, sem diferenciar maiúsculas de minúsculas.
  busca?: string;
};

export async function listarMinhasSolicitacoes(
  solicitanteId: string,
  filtros: FiltrosMinhasSolicitacoes = {}
) {
  const busca = filtros.busca?.trim();
  return getDb().solicitacao.findMany({
    where: {
      solicitanteId,
      status: filtros.status,
      criadoEm: { gte: filtros.de, lte: filtros.ate },
      descricao: busca ? { contains: busca, mode: "insensitive" } : undefined,
    },
    include: { departamento: true },
    orderBy: { criadoEm: "desc" },
  });
}

// "Pendentes de mim" (papel de comprador) — os status em que o comprador
// designado tem uma ação real a tomar: confirmar a compra (APROVADO), enviar
// para pagamento (COMPRA_CONFIRMADA), corrigir e reenviar depois de uma
// recusa (PAGAMENTO_RECUSADO), ou anexar a documentação de baixa de um
// adiantamento em "Compras pelo solicitante" (AGUARDANDO_PRESTACAO_CONTAS —
// ver submeterPrestacaoContasAdiantamento).
export async function listarPendentesComprador(compradorId: string) {
  return getDb().solicitacao.findMany({
    where: {
      OR: [
        {
          compradorId,
          status: {
            in: [
              StatusSolicitacao.APROVADO,
              StatusSolicitacao.COMPRA_CONFIRMADA,
              StatusSolicitacao.PAGAMENTO_RECUSADO,
              StatusSolicitacao.AGUARDANDO_PRESTACAO_CONTAS,
            ],
          },
        },
        // Solicitação sem compra recusada pelo Financeiro: sem comprador
        // designado, quem precisa corrigir e reenviar é o próprio
        // solicitante (ver processarEnvioPagamento em workflow.ts).
        {
          semCompra: true,
          solicitanteId: compradorId,
          status: StatusSolicitacao.PAGAMENTO_RECUSADO,
        },
      ],
    },
    include: { solicitante: true, departamento: true },
    orderBy: { criadoEm: "asc" },
  });
}

export type FiltrosExportacao = {
  departamentoId?: string;
  // Restringe a um conjunto de departamentos em vez de um só — usado pela
  // tela /departamento (gestor vê só os departamentos onde é responsável
  // e/ou diretor). Nunca combinado com departamentoId pelo mesmo chamador:
  // quem chama decide um ou outro, conforme o usuário tenha ou não filtrado
  // por um departamento específico dentro do conjunto permitido.
  departamentoIds?: string[];
  status?: StatusSolicitacao;
  tipoCompraId?: string;
  empresaId?: string;
  // Trechos de texto, sem diferenciar maiúsculas/minúsculas (ver
  // lerFiltrosConsulta em src/lib/filtros-consulta.ts). solicitante busca
  // pelo nome da pessoa.
  descricao?: string;
  fornecedor?: string;
  solicitante?: string;
  de?: Date;
  ate?: Date;
  // A tela de consulta (/consultar) quer as mais recentes primeiro; o CSV de
  // exportação mantém a ordem cronológica ascendente (default, ver comentário
  // abaixo) — cada chamador decide a sua.
  ordenacao?: "asc" | "desc";
};

// Para o relatório CSV do Financeiro (ticket 13) — não é uma transição, só
// uma consulta com filtro, mas fica no módulo junto com o resto por ser a
// mesma entidade e os mesmos includes que as outras funções de listagem já
// usam. Traz o histórico completo (com o ator de cada evento) para "datas de
// cada transição de status" e para a coluna "aprovadores" — de propósito,
// não usa departamento.responsavel/diretor para essa coluna: aprovador
// designado hoje ≠ quem de fato aprovou no passado se o departamento trocou
// de responsável/diretor depois (a tela de admin permite isso a qualquer
// momento). Um relatório de auditoria tem que refletir o que aconteceu, não
// a configuração atual.
export async function listarSolicitacoesParaExportar(filtros: FiltrosExportacao) {
  return getDb().solicitacao.findMany({
    where: {
      departamentoId: filtros.departamentoIds ? { in: filtros.departamentoIds } : filtros.departamentoId,
      status: filtros.status,
      tipoCompraId: filtros.tipoCompraId,
      empresaId: filtros.empresaId,
      descricao: filtros.descricao ? { contains: filtros.descricao, mode: "insensitive" } : undefined,
      fornecedor: filtros.fornecedor ? { contains: filtros.fornecedor, mode: "insensitive" } : undefined,
      solicitante: filtros.solicitante
        ? { nome: { contains: filtros.solicitante, mode: "insensitive" } }
        : undefined,
      criadoEm: { gte: filtros.de, lte: filtros.ate },
    },
    include: {
      solicitante: true,
      departamento: true,
      tipoCompra: true,
      comprador: true,
      historico: { include: { ator: true }, orderBy: { criadoEm: "asc" } },
    },
    orderBy: { criadoEm: filtros.ordenacao ?? "asc" },
  });
}
