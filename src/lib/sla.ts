import { StatusSolicitacao } from "@prisma/client";
import { msUteisEntre } from "@/lib/dias-uteis";

// Cálculo de SLA por trecho do fluxo — nenhuma consulta ao banco aqui de
// propósito, só a lógica de "quanto tempo cada evento do histórico ficou
// esperando uma ação de quem" (ver categorizarEvento, abaixo), pra poder
// testar isoladamente sem precisar de fixtures de banco. Quem chama (ver
// src/app/relatorios/sla/page.tsx) já traz o histórico de
// listarSolicitacoesParaExportar, ordenado por criadoEm ascendente.

// Cada evento de histórico marca a ENTRADA num estado de espera — a
// categoria diz de quem é a bola até o próximo evento. null significa "não
// atribuível a ninguém" (ex.: rascunho_criado não tem espera antes dele;
// aprovado é seguido, na mesma chamada, pela designação automática ou pelo
// envio direto ao Financeiro — a janela real é de milissegundos, então
// contá-la a alguém só acrescentaria ruído).
export type CategoriaSla =
  | "aprovacaoGestor"
  | "designacaoManual"
  | "compradorExecutarCompra"
  | "compradorEnviarPagamento"
  | "financeiroRegistrarPagamento"
  | "financeiroAnexarComprovante"
  | "compradorPrestarContas"
  | "financeiroConfirmarBaixa"
  | "correcaoRejeicao"
  | "correcaoPagamentoRecusado";

const EVENTO_PARA_CATEGORIA: Record<string, CategoriaSla | null> = {
  rascunho_criado: null,
  enviado: "aprovacaoGestor",
  reenviado: "aprovacaoGestor",
  aguardando_nivel2: "aprovacaoGestor",
  editado_apos_rejeicao: null,
  aprovado: null,
  rejeitado: "correcaoRejeicao",
  encerrado_apos_rejeicao: null,
  comprador_designado: "compradorExecutarCompra",
  aguardando_designacao_manual: "designacaoManual",
  compra_confirmada: "compradorEnviarPagamento",
  enviado_para_pagamento: "financeiroRegistrarPagamento",
  reenviado_para_pagamento: "financeiroRegistrarPagamento",
  pagamento_recusado: "correcaoPagamentoRecusado",
  pagamento_recusado_encerrado: null,
  aguardando_comprovante: "financeiroAnexarComprovante",
  comprovante_anexado: "compradorPrestarContas",
  baixa_sem_comprovante: "compradorPrestarContas",
  prestacao_contas_adiantamento_enviada: "financeiroConfirmarBaixa",
  // A espera até pagar o saldo é ditada pelo vencimento combinado com o
  // fornecedor, não por demora de alguém — contá-la a uma fila distorceria o
  // SLA.
  baixa_confirmada_saldo_pendente: null,
  pago: null,
};

export const CATEGORIA_LEGIVEL: Record<CategoriaSla, string> = {
  aprovacaoGestor: "Aprovação (responsável/diretor)",
  designacaoManual: "Designação manual de comprador (Financeiro)",
  compradorExecutarCompra: "Comprador: executar a compra",
  compradorEnviarPagamento: "Comprador: enviar para pagamento",
  financeiroRegistrarPagamento: "Financeiro: registrar pagamento",
  financeiroAnexarComprovante: "Financeiro: anexar comprovante",
  compradorPrestarContas: "Comprador: prestar contas do adiantamento",
  financeiroConfirmarBaixa: "Financeiro: confirmar baixa do adiantamento",
  correcaoRejeicao: "Correção após rejeição (solicitante)",
  correcaoPagamentoRecusado: "Correção após pagamento recusado (comprador/solicitante)",
};

// As três categorias que compõem "SLA do Financeiro" — as únicas etapas em
// que a próxima ação é literalmente de alguém do Financeiro. Designação
// manual fica de fora do número principal (é uma tarefa administrativa
// pontual, não uma etapa de pagamento em si), mas é reportada à parte.
const CATEGORIAS_FINANCEIRO: CategoriaSla[] = [
  "financeiroRegistrarPagamento",
  "financeiroAnexarComprovante",
  "financeiroConfirmarBaixa",
];
const CATEGORIAS_COMPRADOR: CategoriaSla[] = [
  "compradorExecutarCompra",
  "compradorEnviarPagamento",
  "compradorPrestarContas",
];
const CATEGORIAS_CORRECAO: CategoriaSla[] = ["correcaoRejeicao", "correcaoPagamentoRecusado"];

export type AtorSla = { id: string; nome: string };

// ator: quem gravou o evento — só é usado para saber quem decidiu um
// intervalo (ver IntervaloSla.ator); ausente nos chamadores que não precisam.
export type EventoHistoricoSla = { evento: string; criadoEm: Date; ator?: AtorSla | null };

// Um trecho de espera: começa num evento de EVENTO_PARA_CATEGORIA e termina
// no evento seguinte do histórico. ator/eventoFim descrevem esse evento
// final — quem agiu (ex.: o gestor que aprovou) e o que aconteceu (ex.:
// aguardando_comprovante vs. pagamento_recusado) — e fim a data em que isso
// ocorreu, usada para atribuir o trecho a um mês.
export type IntervaloSla = {
  categoria: CategoriaSla;
  inicio: Date;
  fim: Date;
  ms: number;
  eventoFim: string;
  ator: AtorSla | null;
};

export function extrairIntervalos(historico: EventoHistoricoSla[]): IntervaloSla[] {
  const intervalos: IntervaloSla[] = [];
  for (let i = 0; i < historico.length - 1; i++) {
    const categoria = EVENTO_PARA_CATEGORIA[historico[i].evento];
    if (!categoria) continue;
    const proximo = historico[i + 1];
    const ms = proximo.criadoEm.getTime() - historico[i].criadoEm.getTime();
    if (ms < 0) continue; // defensivo — nunca deveria acontecer com criadoEm ascendente
    intervalos.push({
      categoria,
      inicio: historico[i].criadoEm,
      fim: proximo.criadoEm,
      ms,
      eventoFim: proximo.evento,
      ator: proximo.ator ?? null,
    });
  }
  return intervalos;
}

// Soma, por categoria, quanto tempo (ms) cada trecho do histórico desta
// solicitação específica ficou esperando uma ação — uma mesma categoria
// pode aparecer mais de uma vez (ex.: duas recusas de pagamento seguidas)
// e os tempos se somam. O último evento do histórico nunca gera intervalo
// (não há "próximo evento" para fechá-lo) — para uma solicitação ainda em
// aberto, isso é o esperado: o tempo em curso entra no relatório de "fila
// parada agora" (ver calcularFilaParada), não neste cálculo histórico.
export function calcularDuracoesPorCategoria(
  historico: EventoHistoricoSla[]
): Partial<Record<CategoriaSla, number>> {
  const duracoes: Partial<Record<CategoriaSla, number>> = {};
  for (const { categoria, ms } of extrairIntervalos(historico)) {
    duracoes[categoria] = (duracoes[categoria] ?? 0) + ms;
  }
  return duracoes;
}

function somarCategorias(
  duracoes: Partial<Record<CategoriaSla, number>>,
  categorias: CategoriaSla[]
): number {
  return categorias.reduce((total, cat) => total + (duracoes[cat] ?? 0), 0);
}

export type EstatisticasSla = {
  contagem: number;
  mediaHoras: number;
  medianaHoras: number;
  p90Horas: number;
  maxHoras: number;
};

const SEM_DADOS: EstatisticasSla = {
  contagem: 0,
  mediaHoras: 0,
  medianaHoras: 0,
  p90Horas: 0,
  maxHoras: 0,
};

// Só considera solicitações que de fato passaram pela categoria (duração >
// 0 no mapa) — uma Despesa de Pessoal nunca passa por "aprovacaoGestor", por
// exemplo, e não faz sentido contá-la como "0 horas" nessa média, o que
// puxaria o número pra baixo artificialmente.
function estatisticas(valoresMs: number[]): EstatisticasSla {
  if (valoresMs.length === 0) return SEM_DADOS;
  const horas = valoresMs.map((ms) => ms / 3_600_000).sort((a, b) => a - b);
  const soma = horas.reduce((a, b) => a + b, 0);
  const percentil = (p: number) => {
    const idx = Math.min(horas.length - 1, Math.ceil((p / 100) * horas.length) - 1);
    return horas[Math.max(0, idx)];
  };
  return {
    contagem: horas.length,
    mediaHoras: soma / horas.length,
    medianaHoras: percentil(50),
    p90Horas: percentil(90),
    maxHoras: horas[horas.length - 1],
  };
}

export type SolicitacaoParaSla = {
  id: string;
  tipoCompra: { nome: string };
  historico: EventoHistoricoSla[];
};

export type RelatorioSla = {
  // "Aprovado → Pago" literal, como pedido — soma de tudo entre o primeiro
  // "aprovado"/equivalente e "pago", incluindo tempo de comprador e eventuais
  // correções. Ver financeiro, abaixo, para o recorte que isola só a parte
  // do Financeiro.
  aprovadoAPago: EstatisticasSla;
  financeiro: EstatisticasSla;
  comprador: EstatisticasSla;
  aprovacaoGestor: EstatisticasSla;
  correcoes: EstatisticasSla;
  porCategoria: Record<CategoriaSla, EstatisticasSla>;
  porTipoCompra: { tipoCompra: string; financeiro: EstatisticasSla }[];
  porMes: { mes: string; financeiroMediaHoras: number; contagem: number }[];
};

// solicitacoesFechadas: só as que já chegaram a PAGO — métricas históricas
// não fazem sentido para uma solicitação ainda em andamento (ver
// calcularFilaParada para o presente). dataDoFechamento devolve a data do
// evento "pago" de cada uma, usada só para agrupar por mês.
export function construirRelatorioSla(
  solicitacoes: SolicitacaoParaSla[]
): RelatorioSla {
  const porCategoriaMs: Record<CategoriaSla, number[]> = {
    aprovacaoGestor: [],
    designacaoManual: [],
    compradorExecutarCompra: [],
    compradorEnviarPagamento: [],
    financeiroRegistrarPagamento: [],
    financeiroAnexarComprovante: [],
    compradorPrestarContas: [],
    financeiroConfirmarBaixa: [],
    correcaoRejeicao: [],
    correcaoPagamentoRecusado: [],
  };
  const aprovadoAPagoMs: number[] = [];
  const financeiroMs: number[] = [];
  const compradorMs: number[] = [];
  const aprovacaoGestorMs: number[] = [];
  const correcoesMs: number[] = [];
  const porTipoMap = new Map<string, number[]>();
  const porMesMap = new Map<string, number[]>();

  for (const solicitacao of solicitacoes) {
    const duracoes = calcularDuracoesPorCategoria(solicitacao.historico);
    for (const [categoria, ms] of Object.entries(duracoes) as [CategoriaSla, number][]) {
      porCategoriaMs[categoria].push(ms);
    }

    const financeiroTotal = somarCategorias(duracoes, CATEGORIAS_FINANCEIRO);
    const compradorTotal = somarCategorias(duracoes, CATEGORIAS_COMPRADOR);
    const aprovacaoTotal = somarCategorias(duracoes, ["aprovacaoGestor"]);
    const correcaoTotal = somarCategorias(duracoes, CATEGORIAS_CORRECAO);

    const primeiroAprovado = solicitacao.historico.find(
      (h) => h.evento === "aprovado"
    );
    const eventoPago = solicitacao.historico.find((h) => h.evento === "pago");
    if (primeiroAprovado && eventoPago) {
      const ms = eventoPago.criadoEm.getTime() - primeiroAprovado.criadoEm.getTime();
      if (ms >= 0) {
        aprovadoAPagoMs.push(ms);
      }
    }

    if (financeiroTotal > 0) financeiroMs.push(financeiroTotal);
    if (compradorTotal > 0) compradorMs.push(compradorTotal);
    if (aprovacaoTotal > 0) aprovacaoGestorMs.push(aprovacaoTotal);
    if (correcaoTotal > 0) correcoesMs.push(correcaoTotal);

    if (financeiroTotal > 0) {
      const lista = porTipoMap.get(solicitacao.tipoCompra.nome) ?? [];
      lista.push(financeiroTotal);
      porTipoMap.set(solicitacao.tipoCompra.nome, lista);
    }

    if (eventoPago && financeiroTotal > 0) {
      const mes = eventoPago.criadoEm.toISOString().slice(0, 7); // "yyyy-mm"
      const lista = porMesMap.get(mes) ?? [];
      lista.push(financeiroTotal);
      porMesMap.set(mes, lista);
    }
  }

  const porCategoria = Object.fromEntries(
    (Object.keys(porCategoriaMs) as CategoriaSla[]).map((categoria) => [
      categoria,
      estatisticas(porCategoriaMs[categoria]),
    ])
  ) as Record<CategoriaSla, EstatisticasSla>;

  const porTipoCompra = Array.from(porTipoMap.entries())
    .map(([tipoCompra, valores]) => ({ tipoCompra, financeiro: estatisticas(valores) }))
    .sort((a, b) => b.financeiro.mediaHoras - a.financeiro.mediaHoras);

  const porMes = Array.from(porMesMap.entries())
    .map(([mes, valores]) => ({
      mes,
      financeiroMediaHoras: estatisticas(valores).mediaHoras,
      contagem: valores.length,
    }))
    .sort((a, b) => a.mes.localeCompare(b.mes));

  return {
    aprovadoAPago: estatisticas(aprovadoAPagoMs),
    financeiro: estatisticas(financeiroMs),
    comprador: estatisticas(compradorMs),
    aprovacaoGestor: estatisticas(aprovacaoGestorMs),
    correcoes: estatisticas(correcoesMs),
    porCategoria,
    porTipoCompra,
    porMes,
  };
}

// --- Mensal e acumulado --------------------------------------------------

// Uma amostra de SLA: `chave` agrupa as linhas da tabela (ex.: o id do
// gestor — dois gestores com o mesmo nome continuam separados), `rotulo` é
// o que aparece, `mes` ("yyyy-mm", mesmo critério UTC de RelatorioSla.porMes)
// é a coluna.
type Amostra = { chave: string; rotulo: string; mes: string; ms: number };

export type LinhaMensal = {
  chave: string;
  rotulo: string;
  porMes: Record<string, EstatisticasSla>;
  // Todos os meses juntos — não uma média das médias mensais.
  acumulado: EstatisticasSla;
  // Por mês, de janeiro do mesmo ano até ele (inclusive), com todas as
  // amostras juntas — também não uma média das médias mensais.
  acumuladoNoAnoPorMes: Record<string, EstatisticasSla>;
};

export type TabelaMensal = { meses: string[]; linhas: LinhaMensal[] };

const CHAVE_TOTAL = "__total__";

// rotuloTotal: acrescenta, no topo, uma linha que soma todas as amostras
// (ex.: "Todos os tipos"). As demais ficam da mais lenta para a mais rápida
// no acumulado.
function montarTabelaMensal(amostras: Amostra[], rotuloTotal?: string): TabelaMensal {
  type Grupo = { rotulo: string; todas: number[]; porMes: Map<string, number[]> };
  const grupos = new Map<string, Grupo>();
  const adicionar = (chave: string, rotulo: string, amostra: Amostra) => {
    const grupo: Grupo = grupos.get(chave) ?? { rotulo, todas: [], porMes: new Map() };
    grupo.todas.push(amostra.ms);
    const doMes = grupo.porMes.get(amostra.mes) ?? [];
    doMes.push(amostra.ms);
    grupo.porMes.set(amostra.mes, doMes);
    grupos.set(chave, grupo);
  };
  for (const amostra of amostras) {
    adicionar(amostra.chave, amostra.rotulo, amostra);
    if (rotuloTotal) adicionar(CHAVE_TOTAL, rotuloTotal, amostra);
  }

  const meses = Array.from(new Set(amostras.map((a) => a.mes))).sort();
  const linhas = Array.from(grupos.entries()).map(([chave, grupo]): LinhaMensal => ({
    chave,
    rotulo: grupo.rotulo,
    porMes: Object.fromEntries(
      meses.map((mes) => [mes, estatisticas(grupo.porMes.get(mes) ?? [])])
    ),
    acumulado: estatisticas(grupo.todas),
    acumuladoNoAnoPorMes: Object.fromEntries(
      meses.map((mes) => {
        const ano = mes.slice(0, 4);
        const doAnoAteOMes = Array.from(grupo.porMes.entries())
          .filter(([outroMes]) => outroMes.startsWith(ano) && outroMes <= mes)
          .flatMap(([, valores]) => valores);
        return [mes, estatisticas(doAnoAteOMes)];
      })
    ),
  }));
  linhas.sort((a, b) => {
    if (a.chave === CHAVE_TOTAL) return -1;
    if (b.chave === CHAVE_TOTAL) return 1;
    return b.acumulado.mediaHoras - a.acumulado.mediaHoras;
  });
  return { meses, linhas };
}

export type SolicitacaoParaSlaMensal = {
  criadoEm: Date;
  tipoCompra: { nome: string };
  historico: EventoHistoricoSla[];
};

export type RelatorioMensal = {
  // Da criação da solicitação até o evento "pago" (status PAGO), por tipo de
  // compra; o mês é o do pagamento.
  solicitacaoAPagoPorTipo: TabelaMensal;
  // Do envio (ou da aprovação de nível 1, para o diretor) até a decisão —
  // aprovar ou rejeitar —, por quem decidiu; o mês é o da decisão.
  aprovacaoPorGestor: TabelaMensal;
  // De "aguardando pagamento" até "aguardando comprovante" (ou até "pago",
  // nos tipos que não exigem comprovante); o mês é o do registro. Recusas
  // de pagamento ficam de fora — não são um registro. Conta só o tempo em
  // dias úteis (sem sábados, domingos e feriados — ver msUteisEntre).
  registroFinanceiro: TabelaMensal;
};

const EVENTOS_REGISTRO_PAGAMENTO = ["aguardando_comprovante", "pago"];

// Diferente de construirRelatorioSla, não recebe só solicitações já pagas: o
// tempo de aprovação de um gestor e o registro do Financeiro existem mesmo
// quando a solicitação ainda não chegou a PAGO (ou nunca chega — rejeitada,
// cancelada), então quem chama traz todas as enviadas.
export function construirRelatorioMensal(
  solicitacoes: SolicitacaoParaSlaMensal[]
): RelatorioMensal {
  const aPago: Amostra[] = [];
  const aprovacao: Amostra[] = [];
  const registro: Amostra[] = [];

  for (const solicitacao of solicitacoes) {
    const pago = solicitacao.historico.find((h) => h.evento === "pago");
    if (pago) {
      const ms = pago.criadoEm.getTime() - solicitacao.criadoEm.getTime();
      if (ms >= 0) {
        aPago.push({
          chave: solicitacao.tipoCompra.nome,
          rotulo: solicitacao.tipoCompra.nome,
          mes: chaveMes(pago.criadoEm),
          ms,
        });
      }
    }

    for (const intervalo of extrairIntervalos(solicitacao.historico)) {
      const mes = chaveMes(intervalo.fim);
      if (intervalo.categoria === "aprovacaoGestor" && intervalo.ator) {
        aprovacao.push({
          chave: intervalo.ator.id,
          rotulo: intervalo.ator.nome,
          mes,
          ms: intervalo.ms,
        });
      }
      if (
        intervalo.categoria === "financeiroRegistrarPagamento" &&
        EVENTOS_REGISTRO_PAGAMENTO.includes(intervalo.eventoFim)
      ) {
        // Só aqui o tempo é em dias úteis: o Financeiro não trabalha em
        // sábados, domingos e feriados, então um pagamento chegado na sexta
        // à tarde não deve "custar" o fim de semana (ver msUteisEntre).
        registro.push({
          chave: "registro",
          rotulo: "Registro Financeiro",
          mes,
          ms: msUteisEntre(intervalo.inicio, intervalo.fim),
        });
      }
    }
  }

  return {
    solicitacaoAPagoPorTipo: montarTabelaMensal(aPago, "Todos os tipos"),
    aprovacaoPorGestor: montarTabelaMensal(aprovacao, "Todos os gestores"),
    registroFinanceiro: montarTabelaMensal(registro),
  };
}

function chaveMes(data: Date): string {
  return data.toISOString().slice(0, 7); // "yyyy-mm"
}

// --- Fila parada agora ---------------------------------------------------

export type DonoFila = "gestor" | "comprador" | "financeiro" | "solicitante";

export const DONO_LEGIVEL: Record<DonoFila, string> = {
  gestor: "Responsável/diretor",
  comprador: "Comprador",
  financeiro: "Financeiro",
  solicitante: "Solicitante",
};

// De quem é a bola AGORA, dado o status atual — não usa o histórico, só o
// status (e se há comprador designado), já que é sobre o presente, não
// sobre o que já aconteceu. RASCUNHO fica de fora (ainda nem foi enviada,
// não é fila de ninguém) e PAGO/REJEITADO/CANCELADO também (rejeitado só
// volta à fila quando o solicitante reenviar — até lá está com ele, mas isso
// já é coberto pela tela "Minhas solicitações" do próprio solicitante, não
// interessa a este relatório do Financeiro; cancelado é terminal, como
// pago).
export function donoAtual(
  status: StatusSolicitacao,
  compradorId: string | null
): DonoFila | null {
  switch (status) {
    case StatusSolicitacao.ENVIADO:
    case StatusSolicitacao.AGUARDANDO_NIVEL2:
      return "gestor";
    case StatusSolicitacao.APROVADO:
      return compradorId ? "comprador" : "financeiro";
    case StatusSolicitacao.COMPRA_CONFIRMADA:
      return "comprador";
    case StatusSolicitacao.AGUARDANDO_PAGAMENTO:
    case StatusSolicitacao.AGUARDANDO_COMPROVANTE:
    case StatusSolicitacao.AGUARDANDO_CONFIRMACAO_BAIXA:
    case StatusSolicitacao.AGUARDANDO_PAGAMENTO_SALDO:
      return "financeiro";
    case StatusSolicitacao.AGUARDANDO_PRESTACAO_CONTAS:
    case StatusSolicitacao.PAGAMENTO_RECUSADO:
      return "comprador";
    default:
      return null;
  }
}

export type ItemFilaParada = {
  id: string;
  descricao: string;
  status: StatusSolicitacao;
  dono: DonoFila;
  desdeQuando: Date;
  horasParada: number;
};

export type SolicitacaoParaFila = {
  id: string;
  descricao: string;
  status: StatusSolicitacao;
  compradorId: string | null;
  historico: EventoHistoricoSla[];
};

// agora: injetado (não Date.now() direto) só pra deixar testável sem mockar
// relógio global.
export function calcularFilaParada(
  solicitacoes: SolicitacaoParaFila[],
  agora: Date = new Date()
): ItemFilaParada[] {
  const itens: ItemFilaParada[] = [];
  for (const solicitacao of solicitacoes) {
    const dono = donoAtual(solicitacao.status, solicitacao.compradorId);
    if (!dono) continue;
    const ultimoEvento = solicitacao.historico.at(-1);
    if (!ultimoEvento) continue;
    const horasParada = (agora.getTime() - ultimoEvento.criadoEm.getTime()) / 3_600_000;
    itens.push({
      id: solicitacao.id,
      descricao: solicitacao.descricao,
      status: solicitacao.status,
      dono,
      desdeQuando: ultimoEvento.criadoEm,
      horasParada,
    });
  }
  return itens.sort((a, b) => b.horasParada - a.horasParada);
}
