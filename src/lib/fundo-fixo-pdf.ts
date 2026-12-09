import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatarDataCalendario, formatarDataHora, formatarReais } from "@/lib/format";
import type { DemonstrativoRecarga } from "@/lib/fundo-fixo";

// PDF anexado à solicitação de recarga do fundo fixo: saldo logo após a
// última recarga, despesas e ajustes desde então, saldo final e o valor
// pedido. Ver montarDemonstrativoRecarga em src/lib/fundo-fixo.ts.

export type DadosPedidoRecarga = {
  solicitante: string;
  // Ausentes na prévia (link "Ver prévia do demonstrativo"): o PDF sai
  // marcado como prévia e o valor/vencimento como "a definir".
  valorRecargaCentavos?: number;
  dataVencimento?: Date; // data de calendário (meia-noite UTC)
  // Quanto do saldo final está em dinheiro; o resto está em conta. Ausente
  // na prévia.
  saldoDinheiroCentavos?: number;
  geradoEm: Date;
};

const A4 = { largura: 595.28, altura: 841.89 };
const MARGEM = 48;
const COR_TEXTO = rgb(0.13, 0.13, 0.13);
const COR_SUAVE = rgb(0.42, 0.42, 0.42);
const COR_LINHA = rgb(0.85, 0.85, 0.85);

const reais = (centavos: number) => formatarReais(centavos / 100);

// As fontes padrão do PDF só cobrem o Latin-1 (WinAnsi). Troca o que é comum
// em textos digitados por um equivalente e o resto por "?", em vez de deixar
// a geração inteira falhar por um caractere.
const TROCAS: Record<string, string> = {
  "−": "-", // sinal de menos
  "‐": "-",
  "‑": "-",
  " ": " ",
  " ": " ",
};
function texto(valor: string, fonte: PDFFont): string {
  const trocado = [...valor].map((c) => TROCAS[c] ?? c).join("");
  try {
    fonte.encodeText(trocado);
    return trocado;
  } catch {
    return [...trocado]
      .map((c) => {
        try {
          fonte.encodeText(c);
          return c;
        } catch {
          return "?";
        }
      })
      .join("");
  }
}

// Quebra o texto em linhas que caibam na largura da coluna — o texto sempre
// aparece inteiro, a linha da tabela é que fica mais alta. Palavra maior que
// a coluna inteira (ex.: um código longo) é quebrada no meio.
export function quebrarLinhas(
  valor: string,
  fonte: PDFFont,
  tamanho: number,
  largura: number
): string[] {
  const cabe = (t: string) => fonte.widthOfTextAtSize(t, tamanho) <= largura;
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of texto(valor, fonte).split(/\s+/).filter(Boolean)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (cabe(tentativa)) {
      atual = tentativa;
      continue;
    }
    if (atual) linhas.push(atual);
    atual = "";
    let resto = palavra;
    while (!cabe(resto)) {
      let corte = resto.length - 1;
      while (corte > 1 && !cabe(resto.slice(0, corte))) corte--;
      linhas.push(resto.slice(0, corte));
      resto = resto.slice(corte);
    }
    atual = resto;
  }
  if (atual) linhas.push(atual);
  return linhas.length ? linhas : [""];
}

export async function gerarPdfDemonstrativoRecarga(
  demonstrativo: DemonstrativoRecarga,
  pedido: DadosPedidoRecarga
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Demonstrativo para recarga do fundo fixo");
  pdf.setCreator("Fluxo de Compras e Pagamentos");
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);

  let pagina: PDFPage = pdf.addPage([A4.largura, A4.altura]);
  let y = A4.altura - MARGEM;

  const escrever = (
    t: string,
    x: number,
    opts: { fonte?: PDFFont; tamanho?: number; cor?: ReturnType<typeof rgb>; direita?: number } = {}
  ) => {
    const fonte = opts.fonte ?? normal;
    const tamanho = opts.tamanho ?? 10;
    const conteudo = texto(t, fonte);
    const xFinal =
      opts.direita !== undefined ? opts.direita - fonte.widthOfTextAtSize(conteudo, tamanho) : x;
    pagina.drawText(conteudo, { x: xFinal, y, size: tamanho, font: fonte, color: opts.cor ?? COR_TEXTO });
  };
  const linha = (espessura = 0.6) => {
    pagina.drawLine({
      start: { x: MARGEM, y },
      end: { x: A4.largura - MARGEM, y },
      thickness: espessura,
      color: COR_LINHA,
    });
  };
  const novaPaginaSePreciso = (altura: number) => {
    if (y - altura < MARGEM) {
      pagina = pdf.addPage([A4.largura, A4.altura]);
      y = A4.altura - MARGEM;
      return true;
    }
    return false;
  };

  // Cabeçalho
  const previa = pedido.valorRecargaCentavos === undefined;
  escrever(
    previa ? "Demonstrativo para recarga do fundo fixo (prévia)" : "Demonstrativo para recarga do fundo fixo",
    MARGEM,
    { fonte: negrito, tamanho: 16 }
  );
  y -= 18;
  escrever(
    `Gerado em ${formatarDataHora(pedido.geradoEm)} por ${pedido.solicitante}`,
    MARGEM,
    { tamanho: 9, cor: COR_SUAVE }
  );
  y -= 22;

  // Resumo
  const resumo: [string, string, boolean?][] = [
    [
      "Última recarga",
      demonstrativo.ultimaRecarga
        ? `${formatarDataCalendario(demonstrativo.ultimaRecarga.data)} - ${reais(demonstrativo.ultimaRecarga.valorCentavos)}`
        : "nenhuma recarga paga ainda (período desde o início)",
    ],
    [
      demonstrativo.ultimaRecarga ? "Saldo inicial (logo após a última recarga)" : "Saldo inicial",
      reais(demonstrativo.saldoInicialCentavos),
      true,
    ],
    [
      "(-) Despesas de caixa interno confirmadas",
      reais(demonstrativo.despesasCentavos - demonstrativo.despesasAguardandoCentavos),
    ],
    ["(-) Despesas de caixa interno aguardando confirmação", reais(demonstrativo.despesasAguardandoCentavos)],
    ...(demonstrativo.ajustesCentavos !== 0
      ? [["(+/-) Ajustes manuais", reais(demonstrativo.ajustesCentavos)] as [string, string]]
      : []),
    ["Saldo final (projetado)", reais(demonstrativo.saldoFinalCentavos), true],
    ...(pedido.saldoDinheiroCentavos === undefined
      ? []
      : ([
          ["     Em dinheiro", reais(pedido.saldoDinheiroCentavos)],
          ["     Em conta", reais(demonstrativo.saldoFinalCentavos - pedido.saldoDinheiroCentavos)],
        ] as [string, string][])),
    ...(pedido.valorRecargaCentavos === undefined
      ? [["Valor da recarga solicitada", "a definir"] as [string, string]]
      : [
          ["Valor da recarga solicitada", reais(pedido.valorRecargaCentavos), true] as [string, string, boolean],
          [
            "Saldo após a recarga",
            reais(demonstrativo.saldoFinalCentavos + pedido.valorRecargaCentavos),
            true,
          ] as [string, string, boolean],
        ]),
    ["Vencimento pedido", pedido.dataVencimento ? formatarDataCalendario(pedido.dataVencimento) : "a definir"],
  ];
  linha();
  y -= 16;
  for (const [rotulo, valor, destaque] of resumo) {
    const fonte = destaque ? negrito : normal;
    escrever(rotulo, MARGEM, { fonte, tamanho: 10.5 });
    escrever(valor, 0, { fonte, tamanho: 10.5, direita: A4.largura - MARGEM });
    y -= 17;
  }
  y += 5;
  linha();
  y -= 28;

  // Detalhamento
  escrever("Movimentos desde a última recarga", MARGEM, { fonte: negrito, tamanho: 12 });
  y -= 18;

  const colunas = {
    data: MARGEM,
    descricao: MARGEM + 58,
    solicitante: MARGEM + 58 + 230,
    situacao: MARGEM + 58 + 230 + 105,
    valorDireita: A4.largura - MARGEM,
  };
  const larguras = { descricao: 222, solicitante: 98, situacao: 70 };

  const cabecalhoTabela = () => {
    escrever("Data", colunas.data, { fonte: negrito, tamanho: 9 });
    escrever("Descrição", colunas.descricao, { fonte: negrito, tamanho: 9 });
    escrever("Solicitante", colunas.solicitante, { fonte: negrito, tamanho: 9 });
    escrever("Situação", colunas.situacao, { fonte: negrito, tamanho: 9 });
    escrever("Valor", 0, { fonte: negrito, tamanho: 9, direita: colunas.valorDireita });
    y -= 6;
    linha();
    y -= 13;
  };
  cabecalhoTabela();

  if (demonstrativo.itens.length === 0) {
    escrever("Nenhuma despesa ou ajuste no período.", MARGEM, { tamanho: 9.5, cor: COR_SUAVE });
    y -= 14;
  }
  const ALTURA_LINHA_TEXTO = 11;
  const ESPACO_ENTRE_LINHAS = 6;
  for (const item of demonstrativo.itens) {
    const situacao =
      item.origem === "lancamento"
        ? "ajuste"
        : item.situacao === "confirmada"
          ? "confirmada"
          : "aguardando";
    // Descrição e solicitante quebram em quantas linhas precisarem; a linha
    // da tabela tem a altura da coluna mais alta.
    const linhasDescricao = quebrarLinhas(item.descricao, normal, 9, larguras.descricao);
    const linhasSolicitante = quebrarLinhas(item.solicitante ?? "-", normal, 9, larguras.solicitante);
    const qtdLinhas = Math.max(linhasDescricao.length, linhasSolicitante.length);
    const alturaLinha = qtdLinhas * ALTURA_LINHA_TEXTO + ESPACO_ENTRE_LINHAS;
    if (novaPaginaSePreciso(alturaLinha)) cabecalhoTabela();

    escrever(formatarDataCalendario(item.data), colunas.data, { tamanho: 9 });
    escrever(situacao, colunas.situacao, { tamanho: 9, cor: COR_SUAVE });
    escrever(reais(item.valorCentavos), 0, { tamanho: 9, direita: colunas.valorDireita });
    linhasDescricao.forEach((t, i) => {
      pagina.drawText(t, {
        x: colunas.descricao, y: y - i * ALTURA_LINHA_TEXTO, size: 9, font: normal, color: COR_TEXTO,
      });
    });
    linhasSolicitante.forEach((t, i) => {
      pagina.drawText(t, {
        x: colunas.solicitante, y: y - i * ALTURA_LINHA_TEXTO, size: 9, font: normal, color: COR_TEXTO,
      });
    });

    // Fio fino separando as linhas, para ficar claro onde cada uma termina.
    const yFio = y - (qtdLinhas - 1) * ALTURA_LINHA_TEXTO - 4;
    pagina.drawLine({
      start: { x: MARGEM, y: yFio },
      end: { x: A4.largura - MARGEM, y: yFio },
      thickness: 0.3,
      color: COR_LINHA,
    });
    y -= alturaLinha + 4;
  }

  novaPaginaSePreciso(40);
  y -= 2;
  linha();
  y -= 14;
  escrever("Total de despesas do período", MARGEM, { fonte: negrito, tamanho: 9.5 });
  escrever(reais(-demonstrativo.despesasCentavos), 0, {
    fonte: negrito,
    tamanho: 9.5,
    direita: colunas.valorDireita,
  });
  y -= 24;
  escrever(
    "Valores negativos são saídas do fundo. Despesas \"aguardando\" já saíram do caixa, mas ainda não foram confirmadas pelo Financeiro.",
    MARGEM,
    { tamanho: 8, cor: COR_SUAVE }
  );

  return pdf.save();
}
