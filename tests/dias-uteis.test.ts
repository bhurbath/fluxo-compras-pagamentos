import { describe, expect, it } from "vitest";
import { adicionarDiasUteis, feriadosDoAno, msUteisEntre } from "@/lib/dias-uteis";

describe("adicionarDiasUteis", () => {
  it("pula fins de semana ao somar dias úteis", () => {
    // 2026-09-14 é uma segunda-feira — 5 dias úteis depois cai na segunda
    // seguinte (ter, qua, qui, sex, seg), pulando o fim de semana no meio.
    const segunda = new Date("2026-09-14T00:00:00.000Z");

    const resultado = adicionarDiasUteis(segunda, 5);

    expect(resultado.toISOString().slice(0, 10)).toBe("2026-09-21");
  });

  it("pula o fim de semana quando a base já é sexta-feira", () => {
    const sexta = new Date("2026-09-18T00:00:00.000Z");

    const resultado = adicionarDiasUteis(sexta, 1);

    expect(resultado.toISOString().slice(0, 10)).toBe("2026-09-21");
  });

  it("normaliza a base para meia-noite UTC antes de somar", () => {
    // Um instante real (com horário), não uma data pura — o resultado deve
    // ser a mesma meia-noite UTC que adicionarDiasUteis(meia-noite, dias)
    // daria, não um dia a mais/a menos por causa do horário embutido.
    const comHorario = new Date("2026-09-14T23:59:00.000Z");
    const meiaNoite = new Date("2026-09-14T00:00:00.000Z");

    expect(adicionarDiasUteis(comHorario, 5).getTime()).toBe(
      adicionarDiasUteis(meiaNoite, 5).getTime()
    );
  });
});

describe("feriadosDoAno", () => {
  it("inclui os nacionais fixos e os móveis calculados pela Páscoa (2026: Páscoa em 5/4)", () => {
    const feriados = feriadosDoAno(2026);
    for (const data of [
      "2026-01-01",
      "2026-02-16", // segunda de Carnaval
      "2026-02-17", // terça de Carnaval
      "2026-04-03", // Sexta-feira Santa
      "2026-04-21",
      "2026-06-04", // Corpus Christi
      "2026-11-20", // Consciência Negra
      "2026-12-25",
    ]) {
      expect(feriados.has(data)).toBe(true);
    }
    expect(feriados.has("2026-02-18")).toBe(false); // Quarta de Cinzas é dia útil
  });

  it("calcula a Páscoa de outros anos (2025: 20/4 → Sexta-feira Santa 18/4)", () => {
    expect(feriadosDoAno(2025).has("2025-04-18")).toBe(true);
    expect(feriadosDoAno(2025).has("2025-03-04")).toBe(true); // terça de Carnaval
  });
});

describe("msUteisEntre", () => {
  const horas = (inicio: string, fim: string) =>
    msUteisEntre(new Date(inicio), new Date(fim)) / 3_600_000;

  it("conta o tempo corrido dentro de dias úteis", () => {
    // Segunda 9h → terça 9h (Brasília).
    expect(horas("2026-03-09T12:00:00Z", "2026-03-10T12:00:00Z")).toBeCloseTo(24);
  });

  it("descarta sábado e domingo", () => {
    // Sexta 17h → segunda 9h (Brasília): 7h + 9h.
    expect(horas("2026-03-06T20:00:00Z", "2026-03-09T12:00:00Z")).toBeCloseTo(16);
  });

  it("descarta feriados (Carnaval de 2026)", () => {
    // Sexta 13/2 9h → quarta 18/2 9h: sexta 15h + quarta 9h.
    expect(horas("2026-02-13T12:00:00Z", "2026-02-18T12:00:00Z")).toBeCloseTo(24);
  });

  it("usa o dia do relógio de Brasília, não o de UTC", () => {
    // Sexta 22h em Brasília já é sábado 01h em UTC — ainda conta como sexta.
    // Sexta 22h → segunda 1h: 2h + 1h.
    expect(horas("2026-03-07T01:00:00Z", "2026-03-09T04:00:00Z")).toBeCloseTo(3);
  });

  it("é zero quando tudo cai no fim de semana", () => {
    expect(horas("2026-03-07T12:00:00Z", "2026-03-08T20:00:00Z")).toBe(0);
  });
});
