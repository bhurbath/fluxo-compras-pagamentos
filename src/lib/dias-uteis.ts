// Considera só fins de semana (sábado/domingo) — sem calendário de feriados
// por enquanto. Usado para a regra de vencimento mínimo de "Compras pelo
// solicitante" (ver TipoCompra.compradorEhSolicitante em workflow.ts): a
// data de vencimento precisa ser pelo menos N dias úteis após a data de
// criação da solicitação. Normaliza `data` para meia-noite UTC antes de
// somar — mesma convenção de dataVencimento e afins (guardados como meia-
// noite UTC do dia escolhido, sem horário real associado — ver
// formatarDataCalendario em src/lib/format.ts). Sem isso, comparar o
// resultado com uma dessas datas horas depois no mesmo dia dá um falso
// negativo.
export function adicionarDiasUteis(data: Date, dias: number): Date {
  const resultado = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate()));
  let restantes = dias;
  while (restantes > 0) {
    resultado.setUTCDate(resultado.getUTCDate() + 1);
    const diaDaSemana = resultado.getUTCDay();
    if (diaDaSemana !== 0 && diaDaSemana !== 6) {
      restantes -= 1;
    }
  }
  return resultado;
}

// --- Feriados e tempo útil (usado no SLA Registro Financeiro) -------------

// Brasília (America/Sao_Paulo) é UTC-3 fixo desde o fim do horário de verão
// em 2019 — o histórico do sistema é todo posterior, então um deslocamento
// fixo basta e evita depender da base de fusos do ambiente (Vercel roda em
// UTC). O "dia" de um evento é o dia no relógio de Brasília, não em UTC:
// um registro às 22h de sexta (01h de sábado em UTC) ainda é sexta.
const DESLOCAMENTO_BRASILIA_MS = -3 * 3_600_000;
const DIA_MS = 86_400_000;

// Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário
// gregoriano), como meia-noite UTC — base dos feriados móveis.
function domingoDePascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

function chaveDia(data: Date): string {
  return data.toISOString().slice(0, 10);
}

const cacheFeriados = new Map<number, Set<string>>();

// Feriados nacionais + segunda e terça de Carnaval (decisão da empresa:
// Carnaval e Corpus Christi são ponto facultativo pela lei, mas não há
// expediente). Municipais/estaduais e emendas ficam de fora — não há
// cadastro de feriados no sistema. Consciência Negra (20/11) é nacional
// desde 2024. Retorna chaves "yyyy-mm-dd".
export function feriadosDoAno(ano: number): Set<string> {
  const emCache = cacheFeriados.get(ano);
  if (emCache) return emCache;
  const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "12-25"];
  if (ano >= 2024) fixos.push("11-20");
  const feriados = new Set(fixos.map((mmdd) => `${ano}-${mmdd}`));
  const pascoa = domingoDePascoa(ano).getTime();
  for (const deslocamentoDias of [-48, -47, -2, 60]) {
    // -48/-47: segunda e terça de Carnaval; -2: Sexta-feira Santa;
    // +60: Corpus Christi.
    feriados.add(chaveDia(new Date(pascoa + deslocamentoDias * DIA_MS)));
  }
  cacheFeriados.set(ano, feriados);
  return feriados;
}

// `dia`: meia-noite UTC representando um dia de calendário.
function ehDiaUtil(dia: Date): boolean {
  const diaDaSemana = dia.getUTCDay();
  if (diaDaSemana === 0 || diaDaSemana === 6) return false;
  return !feriadosDoAno(dia.getUTCFullYear()).has(chaveDia(dia));
}

// Quanto do intervalo [inicio, fim) caiu em dias úteis (horário de
// Brasília), em ms. Conta o dia útil inteiro (24h) — não há horário de
// expediente; só sábados, domingos e feriados deixam de contar. Ex.: um
// pagamento chegado sexta 17h e registrado segunda 9h conta 7h + 9h = 16h.
export function msUteisEntre(inicio: Date, fim: Date): number {
  // Trabalha no "relógio de Brasília": desloca os instantes para que a
  // meia-noite UTC dos valores deslocados seja a meia-noite em Brasília.
  const ini = inicio.getTime() + DESLOCAMENTO_BRASILIA_MS;
  const fin = fim.getTime() + DESLOCAMENTO_BRASILIA_MS;
  if (fin <= ini) return 0;
  let total = 0;
  let inicioDoDia = Math.floor(ini / DIA_MS) * DIA_MS;
  while (inicioDoDia < fin) {
    const fimDoDia = inicioDoDia + DIA_MS;
    if (ehDiaUtil(new Date(inicioDoDia))) {
      total += Math.min(fimDoDia, fin) - Math.max(inicioDoDia, ini);
    }
    inicioDoDia = fimDoDia;
  }
  return total;
}

// Se o dia de `agora`, no relógio de Brasília, é dia útil (sem fim de
// semana nem feriado de feriadosDoAno). Usado para os alertas de aprovação
// pendente só saírem em dia útil (ver src/lib/alertas-aprovacao.ts).
export function ehDiaUtilBrasilia(agora: Date): boolean {
  const diaBrasilia = new Date(agora.getTime() + DESLOCAMENTO_BRASILIA_MS);
  const diaDaSemana = diaBrasilia.getUTCDay();
  if (diaDaSemana === 0 || diaDaSemana === 6) {
    return false;
  }
  return !feriadosDoAno(diaBrasilia.getUTCFullYear()).has(chaveDia(diaBrasilia));
}
