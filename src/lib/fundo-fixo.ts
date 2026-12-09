import { Prisma, StatusSolicitacao } from "@prisma/client";
import { getDb } from "@/lib/db";
import { paraDecimal } from "@/lib/decimal";

// Controle de fundo fixo (/fundo-fixo, só Financeiro).
//
// O fundo fixo é o dinheiro que o Financeiro mantém para despesas pequenas
// do dia a dia. Ele:
// - ENTRA pelas recargas: solicitações PAGAS de tipos com
//   TipoCompra.entraNoFundoFixo (hoje, "Recarga Fundo Fixo" — a "Recarga
//   ONFLY" usa o mesmo formulário, mas abastece outro saldo e fica de fora);
// - SAI pelas prestações de contas de caixa interno: solicitações PAGAS de
//   tipos com TipoCompra.caixaInterno (o "pago" ali é o Financeiro
//   confirmando a despesa, não um pagamento de fato);
// - e tem lançamentos manuais (FundoFixoLancamento): saldo inicial e ajustes.
//
// Cada movimento entra no extrato na data da recarga ou da despesa, não na
// data em que foi registrado no sistema. Solicitações ainda no fluxo (nem
// pagas, nem rejeitadas/canceladas) aparecem à parte, como pendentes, e só
// entram no saldo projetado.

export type OrigemMovimento = "recarga" | "caixa_interno" | "lancamento";

export type MovimentoFundoFixo = {
  id: string;
  origem: OrigemMovimento;
  // Data de calendário (meia-noite UTC do dia), como os demais campos de
  // data pura do sistema — exibir com formatarDataCalendario.
  data: Date;
  descricao: string;
  // Em centavos, com sinal: positivo entra no fundo, negativo sai. Inteiro
  // para a soma do saldo nunca acumular erro de ponto flutuante.
  valorCentavos: number;
  solicitacaoId?: string;
  solicitante?: string;
  status?: StatusSolicitacao;
};

export type LinhaExtrato = MovimentoFundoFixo & { saldoCentavos: number };

export type ExtratoFundoFixo = {
  // Saldo de tudo que é anterior ao início do período (0 sem período).
  saldoAnteriorCentavos: number;
  linhas: LinhaExtrato[];
  entradasCentavos: number;
  saidasCentavos: number;
  saldoFinalCentavos: number;
};

// No mesmo dia, lançamentos manuais (ex.: saldo inicial) vêm antes, depois
// as recargas e por último as despesas — assim o saldo do dia nunca aparece
// negativo só pela ordem em que as linhas foram listadas.
const ORDEM_ORIGEM: Record<OrigemMovimento, number> = {
  lancamento: 0,
  recarga: 1,
  caixa_interno: 2,
};

function compararMovimentos(a: MovimentoFundoFixo, b: MovimentoFundoFixo): number {
  return (
    a.data.getTime() - b.data.getTime() ||
    ORDEM_ORIGEM[a.origem] - ORDEM_ORIGEM[b.origem] ||
    a.id.localeCompare(b.id)
  );
}

export function centavos(valor: Prisma.Decimal | number | string): number {
  return Math.round(Number(valor.toString()) * 100);
}

// Monta o extrato de um período (de/até inclusivos, datas de calendário em
// meia-noite UTC; ambos opcionais) a partir dos movimentos JÁ CONFIRMADOS.
export function montarExtrato(
  movimentos: MovimentoFundoFixo[],
  periodo: { de?: Date; ate?: Date } = {}
): ExtratoFundoFixo {
  const ordenados = [...movimentos].sort(compararMovimentos);
  const de = periodo.de?.getTime();
  const ate = periodo.ate?.getTime();

  let saldoAnteriorCentavos = 0;
  let saldo = 0;
  let entradasCentavos = 0;
  let saidasCentavos = 0;
  const linhas: LinhaExtrato[] = [];

  for (const m of ordenados) {
    const t = m.data.getTime();
    if (de !== undefined && t < de) {
      saldoAnteriorCentavos += m.valorCentavos;
      saldo += m.valorCentavos;
      continue;
    }
    if (ate !== undefined && t > ate) {
      continue;
    }
    saldo += m.valorCentavos;
    if (m.valorCentavos >= 0) entradasCentavos += m.valorCentavos;
    else saidasCentavos += -m.valorCentavos;
    linhas.push({ ...m, saldoCentavos: saldo });
  }

  return {
    saldoAnteriorCentavos,
    linhas,
    entradasCentavos,
    saidasCentavos,
    saldoFinalCentavos: saldo,
  };
}

// Um instante real (ex.: criadoEm, data do evento "pago") → a data de
// calendário dele em Brasília, como meia-noite UTC (mesmo formato de
// dataDespesa/dataVencimento).
export function paraDataCalendario(instante: Date): Date {
  const dia = instante.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return new Date(`${dia}T00:00:00.000Z`);
}

// "yyyy-mm-dd" (o formato de <input type="date">) → meia-noite UTC do dia.
// undefined para vazio, null para inválido.
export function parseDataCalendario(valor: string | null | undefined): Date | null | undefined {
  const texto = valor?.trim();
  if (!texto) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const data = new Date(`${texto}T00:00:00.000Z`);
  return Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== texto ? null : data;
}

// Não contam nem como confirmadas nem como pendentes: fora do fluxo de vez
// (rascunho, rejeitada, cancelada) ou com o pagamento recusado pelo
// Financeiro — uma prestação de contas recusada não é aceita como despesa do
// fundo até ser corrigida e reenviada (aí volta a AGUARDANDO_PAGAMENTO e
// aparece de novo como pendente).
const STATUS_FORA = [
  StatusSolicitacao.RASCUNHO,
  StatusSolicitacao.REJEITADO,
  StatusSolicitacao.CANCELADO,
  StatusSolicitacao.PAGAMENTO_RECUSADO,
];

export type ControleFundoFixo = {
  extrato: ExtratoFundoFixo;
  // Saldo de todos os movimentos confirmados, independente do período.
  saldoAtualCentavos: number;
  pendentes: MovimentoFundoFixo[];
  recargasPendentesCentavos: number;
  despesasPendentesCentavos: number;
  saldoProjetadoCentavos: number;
  lancamentos: { id: string; data: Date; descricao: string; valorCentavos: number; criadoPor: string }[];
  tiposRecarga: string[];
};

async function carregarMovimentos() {
  const [solicitacoes, lancamentos, tiposRecarga] = await Promise.all([
    getDb().solicitacao.findMany({
      where: {
        status: { notIn: STATUS_FORA },
        tipoCompra: { OR: [{ entraNoFundoFixo: true }, { caixaInterno: true }] },
      },
      include: {
        tipoCompra: true,
        solicitante: true,
        historico: { where: { evento: "pago" }, orderBy: { criadoEm: "asc" }, take: 1 },
      },
    }),
    getDb().fundoFixoLancamento.findMany({
      include: { criadoPor: true },
      orderBy: [{ data: "asc" }, { criadoEm: "asc" }],
    }),
    getDb().tipoCompra.findMany({
      where: { entraNoFundoFixo: true },
      select: { nome: true },
      orderBy: { nome: "asc" },
    }),
  ]);

  const confirmados: MovimentoFundoFixo[] = [];
  const pendentes: MovimentoFundoFixo[] = [];

  for (const s of solicitacoes) {
    const ehRecarga = s.tipoCompra.entraNoFundoFixo;
    const pago = s.status === StatusSolicitacao.PAGO;
    const dataPago = s.historico[0]?.criadoEm;
    // Recarga: a data em que o dinheiro foi para o fundo — a data de
    // pagamento informada pelo Financeiro ao registrar; sem ela, o dia do
    // registro; ainda pendente, o vencimento pedido. Despesa: a data da
    // despesa informada na prestação de contas.
    const data = ehRecarga
      ? (s.dataPrevistaPagamento ??
        (dataPago ? paraDataCalendario(dataPago) : undefined) ??
        s.dataVencimento ??
        paraDataCalendario(s.criadoEm))
      : (s.dataDespesa ?? paraDataCalendario(s.criadoEm));
    const valor = centavos(s.valor);
    const movimento: MovimentoFundoFixo = {
      id: s.id,
      origem: ehRecarga ? "recarga" : "caixa_interno",
      data,
      descricao: s.descricao,
      valorCentavos: ehRecarga ? valor : -valor,
      solicitacaoId: s.id,
      solicitante: s.solicitante.nome,
      status: s.status,
    };
    (pago ? confirmados : pendentes).push(movimento);
  }

  for (const l of lancamentos) {
    confirmados.push({
      id: l.id,
      origem: "lancamento",
      data: l.data,
      descricao: l.descricao,
      valorCentavos: centavos(l.valor),
    });
  }

  return { confirmados, pendentes, lancamentos, tiposRecarga };
}

export async function obterControleFundoFixo(
  periodo: { de?: Date; ate?: Date } = {}
): Promise<ControleFundoFixo> {
  const { confirmados, pendentes, lancamentos, tiposRecarga } = await carregarMovimentos();

  const saldoAtualCentavos = confirmados.reduce((soma, m) => soma + m.valorCentavos, 0);
  const recargasPendentesCentavos = pendentes
    .filter((m) => m.valorCentavos > 0)
    .reduce((soma, m) => soma + m.valorCentavos, 0);
  const despesasPendentesCentavos = pendentes
    .filter((m) => m.valorCentavos < 0)
    .reduce((soma, m) => soma - m.valorCentavos, 0);

  return {
    extrato: montarExtrato(confirmados, periodo),
    saldoAtualCentavos,
    pendentes: pendentes.sort(compararMovimentos),
    recargasPendentesCentavos,
    despesasPendentesCentavos,
    saldoProjetadoCentavos:
      saldoAtualCentavos + recargasPendentesCentavos - despesasPendentesCentavos,
    lancamentos: lancamentos.map((l) => ({
      id: l.id,
      data: l.data,
      descricao: l.descricao,
      valorCentavos: centavos(l.valor),
      criadoPor: l.criadoPor.nome,
    })),
    tiposRecarga: tiposRecarga.map((t) => t.nome),
  };
}

// --- Demonstrativo para pedir uma nova recarga ----------------------------
//
// Período: desde a última recarga paga. Saldo inicial = saldo do fundo logo
// depois dela; entram todas as despesas de caixa interno enviadas depois
// (confirmadas ou ainda aguardando o Financeiro — o dinheiro já saiu do
// caixa), as despesas que ainda aguardavam antes dela (não entraram em
// nenhum demonstrativo, porque pendentes não abatem o saldo) e os ajustes
// manuais do período. Saldo final = saldo inicial + tudo isso. Sem nenhuma
// recarga paga ainda, o período é o histórico inteiro, a partir de zero.

export type ItemDemonstrativo = MovimentoFundoFixo & {
  situacao: "confirmada" | "aguardando";
};

export type DemonstrativoRecarga = {
  ultimaRecarga: { data: Date; valorCentavos: number; descricao: string } | null;
  saldoInicialCentavos: number;
  itens: ItemDemonstrativo[];
  // Soma (positiva) das despesas do período, confirmadas e aguardando.
  despesasCentavos: number;
  despesasAguardandoCentavos: number;
  // Soma líquida dos lançamentos manuais do período (com sinal).
  ajustesCentavos: number;
  saldoFinalCentavos: number;
  // Já existe uma recarga pedida e ainda não paga — não deixa pedir outra.
  recargaPendente: boolean;
};

export function montarDemonstrativoRecarga(
  confirmados: MovimentoFundoFixo[],
  pendentes: MovimentoFundoFixo[]
): DemonstrativoRecarga {
  const ordenados = [...confirmados].sort(compararMovimentos);
  let indiceRecarga = -1;
  ordenados.forEach((m, i) => {
    if (m.origem === "recarga") indiceRecarga = i;
  });

  const saldoInicialCentavos = ordenados
    .slice(0, indiceRecarga + 1)
    .reduce((soma, m) => soma + m.valorCentavos, 0);
  const recarga = indiceRecarga >= 0 ? ordenados[indiceRecarga] : null;

  const itens: ItemDemonstrativo[] = [
    ...ordenados.slice(indiceRecarga + 1).map((m) => ({ ...m, situacao: "confirmada" as const })),
    ...pendentes
      .filter((m) => m.valorCentavos < 0)
      .map((m) => ({ ...m, situacao: "aguardando" as const })),
  ].sort(compararMovimentos);

  const despesas = itens.filter((m) => m.origem === "caixa_interno");
  const despesasCentavos = despesas.reduce((soma, m) => soma - m.valorCentavos, 0);
  const despesasAguardandoCentavos = despesas
    .filter((m) => m.situacao === "aguardando")
    .reduce((soma, m) => soma - m.valorCentavos, 0);
  const ajustesCentavos = itens
    .filter((m) => m.origem === "lancamento")
    .reduce((soma, m) => soma + m.valorCentavos, 0);

  return {
    ultimaRecarga: recarga
      ? { data: recarga.data, valorCentavos: recarga.valorCentavos, descricao: recarga.descricao }
      : null,
    saldoInicialCentavos,
    itens,
    despesasCentavos,
    despesasAguardandoCentavos,
    ajustesCentavos,
    saldoFinalCentavos: saldoInicialCentavos + itens.reduce((soma, m) => soma + m.valorCentavos, 0),
    recargaPendente: pendentes.some((m) => m.origem === "recarga"),
  };
}

export async function obterDemonstrativoRecarga(): Promise<DemonstrativoRecarga> {
  const { confirmados, pendentes } = await carregarMovimentos();
  return montarDemonstrativoRecarga(confirmados, pendentes);
}

// O tipo de compra usado ao pedir a recarga (o único com entraNoFundoFixo) e
// os valores da última recarga dele, para vir pré-preenchido no formulário.
export async function obterPadroesRecarga() {
  const tipos = await getDb().tipoCompra.findMany({ where: { entraNoFundoFixo: true } });
  const tipo = tipos.length === 1 ? tipos[0] : null;
  const ultima = tipo
    ? await getDb().solicitacao.findFirst({
        where: { tipoCompraId: tipo.id, status: { notIn: STATUS_FORA } },
        orderBy: { criadoEm: "desc" },
        select: { dadosPagamento: true, empresaId: true },
      })
    : null;
  return {
    tipo,
    // Mais de um tipo marcado: não dá para saber qual usar.
    quantidadeTipos: tipos.length,
    pix: ultima?.dadosPagamento ?? "",
    empresaId: tipo?.empresaFixaId ?? ultima?.empresaId ?? "",
  };
}

async function exigirFinanceiro(atorId: string): Promise<void> {
  const ator = await getDb().usuario.findUnique({ where: { id: atorId } });
  if (!ator?.flagFinanceiro) {
    throw new Error("Só o Financeiro pode lançar no controle de fundo fixo.");
  }
}

export type NovoLancamentoInput = {
  data: string; // yyyy-mm-dd
  descricao: string;
  valor: string; // positivo; o sentido decide o sinal
  sentido: "entrada" | "saida";
};

export async function criarLancamentoFundoFixo(input: NovoLancamentoInput, atorId: string) {
  await exigirFinanceiro(atorId);

  const data = parseDataCalendario(input.data);
  if (!data) {
    throw new Error("Informe uma data válida.");
  }
  const descricao = input.descricao.trim();
  if (!descricao) {
    throw new Error("A descrição é obrigatória.");
  }
  if (input.sentido !== "entrada" && input.sentido !== "saida") {
    throw new Error("Informe se o lançamento é uma entrada ou uma saída.");
  }
  const valor = paraDecimal(input.valor.trim().replace(",", "."), "O valor");
  if (!valor.isFinite() || valor.lte(0)) {
    throw new Error("O valor precisa ser maior que zero.");
  }

  return getDb().fundoFixoLancamento.create({
    data: {
      data,
      descricao,
      valor: input.sentido === "saida" ? valor.negated() : valor,
      criadoPorId: atorId,
    },
  });
}

export async function excluirLancamentoFundoFixo(id: string, atorId: string): Promise<void> {
  await exigirFinanceiro(atorId);
  const { count } = await getDb().fundoFixoLancamento.deleteMany({ where: { id } });
  if (count === 0) {
    throw new Error("Lançamento não encontrado. Atualize a página.");
  }
}
