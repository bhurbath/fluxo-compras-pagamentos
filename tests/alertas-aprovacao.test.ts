import { beforeEach, describe, expect, it } from "vitest";
import { StatusSolicitacao } from "@prisma/client";
import { resetDb, testDb } from "./helpers/db";
import { setEmailSender, type EmailMessage } from "@/lib/email";
import { ehDiaUtilBrasilia } from "@/lib/dias-uteis";
import { aguardandoDesde, enviarAlertasAprovacao, estaAtrasada } from "@/lib/alertas-aprovacao";

class FakeEmailSender {
  sent: EmailMessage[] = [];
  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }
}

const DIA_MS = 86_400_000;
// Quarta-feira, 16/12/2026, 8h de Brasília (11h UTC) — dia útil.
const QUARTA = new Date("2026-12-16T11:00:00Z");

describe("alertas de aprovação: regras puras", () => {
  it("conta a espera a partir da última chegada na fila do aprovador atual", () => {
    const criadoEm = new Date("2026-12-01T12:00:00Z");
    const historico = [
      { evento: "enviado", criadoEm: new Date("2026-12-01T12:00:00Z") },
      { evento: "rejeitado", criadoEm: new Date("2026-12-02T12:00:00Z") },
      { evento: "reenviado", criadoEm: new Date("2026-12-10T12:00:00Z") },
      { evento: "editado_antes_aprovacao", criadoEm: new Date("2026-12-11T12:00:00Z") },
    ];
    expect(aguardandoDesde({ status: StatusSolicitacao.ENVIADO, criadoEm, historico })).toEqual(
      new Date("2026-12-10T12:00:00Z")
    );

    const nivel2 = [...historico, { evento: "aguardando_nivel2", criadoEm: new Date("2026-12-12T12:00:00Z") }];
    expect(
      aguardandoDesde({ status: StatusSolicitacao.AGUARDANDO_NIVEL2, criadoEm, historico: nivel2 })
    ).toEqual(new Date("2026-12-12T12:00:00Z"));
  });

  it("atrasada a partir de 3 dias corridos (fim de semana conta)", () => {
    expect(estaAtrasada(new Date(QUARTA.getTime() - 3 * DIA_MS), QUARTA)).toBe(true);
    expect(estaAtrasada(new Date(QUARTA.getTime() - 3 * DIA_MS + 60_000), QUARTA)).toBe(false);
  });

  it("dia útil no relógio de Brasília, sem fim de semana nem feriado", () => {
    expect(ehDiaUtilBrasilia(QUARTA)).toBe(true);
    expect(ehDiaUtilBrasilia(new Date("2026-12-19T11:00:00Z"))).toBe(false); // sábado
    expect(ehDiaUtilBrasilia(new Date("2026-12-25T11:00:00Z"))).toBe(false); // Natal
    // Sexta 22h em Brasília ainda é sexta, embora já seja sábado em UTC.
    expect(ehDiaUtilBrasilia(new Date("2026-12-19T01:00:00Z"))).toBe(true);
  });
});

describe("alertas de aprovação: envio", () => {
  let fake: FakeEmailSender;

  beforeEach(async () => {
    await resetDb();
    fake = new FakeEmailSender();
    setEmailSender(fake);
  });

  async function cenario() {
    const usuario = (s: string) =>
      testDb.usuario.create({
        data: { nome: `Pessoa ${s}`, email: `${s}@empresa.com.br`, idEntra: `entra-${s}` },
      });
    const [responsavel, diretor, solicitante] = await Promise.all([
      usuario("resp"),
      usuario("dir"),
      usuario("sol"),
    ]);
    const departamento = await testDb.departamento.create({
      data: { nome: "Depto alertas", responsavelId: responsavel.id, diretorId: diretor.id },
    });
    const tipo = await testDb.tipoCompra.create({ data: { nome: "Tipo alertas" } });
    const empresa = await testDb.empresa.create({ data: { nome: "Empresa alertas" } });

    async function solicitacao(
      descricao: string,
      status: StatusSolicitacao,
      evento: string,
      diasAtras: number
    ) {
      const quando = new Date(QUARTA.getTime() - diasAtras * DIA_MS);
      return testDb.solicitacao.create({
        data: {
          solicitanteId: solicitante.id,
          departamentoId: departamento.id,
          tipoCompraId: tipo.id,
          empresaId: empresa.id,
          descricao,
          valor: "100",
          status,
          criadoEm: quando,
          historico: { create: [{ evento, criadoEm: quando }] },
        },
      });
    }

    return { responsavel, diretor, solicitante, solicitacao };
  }

  it("avisa o aprovador de cada nível com um resumo e manda cópia ao solicitante", async () => {
    const { responsavel, diretor, solicitante, solicitacao } = await cenario();
    await solicitacao("Parada nível 1 A", StatusSolicitacao.ENVIADO, "enviado", 4);
    await solicitacao("Parada nível 1 B", StatusSolicitacao.ENVIADO, "enviado", 3);
    await solicitacao("Recente nível 1", StatusSolicitacao.ENVIADO, "enviado", 2);
    await solicitacao("Parada nível 2", StatusSolicitacao.AGUARDANDO_NIVEL2, "aguardando_nivel2", 5);
    await solicitacao("Já aprovada", StatusSolicitacao.APROVADO, "enviado", 10);

    const resultado = await enviarAlertasAprovacao(QUARTA);

    expect(resultado).toEqual({ diaUtil: true, solicitacoes: 3, aprovadores: 2 });

    const paraResponsavel = fake.sent.filter((m) => m.to === responsavel.email);
    expect(paraResponsavel).toHaveLength(1);
    expect(paraResponsavel[0].subject).toContain("2 solicitações");
    expect(paraResponsavel[0].html).toContain("Parada nível 1 A");
    expect(paraResponsavel[0].html).toContain("Parada nível 1 B");
    expect(paraResponsavel[0].html).not.toContain("Recente nível 1");

    const paraDiretor = fake.sent.filter((m) => m.to === diretor.email);
    expect(paraDiretor).toHaveLength(1);
    expect(paraDiretor[0].html).toContain("Parada nível 2");

    expect(fake.sent.filter((m) => m.to === solicitante.email)).toHaveLength(3);
  });

  it("não envia nada fora de dia útil", async () => {
    const { solicitacao } = await cenario();
    await solicitacao("Parada", StatusSolicitacao.ENVIADO, "enviado", 6);

    const sabado = new Date("2026-12-19T11:00:00Z");
    const resultado = await enviarAlertasAprovacao(sabado);

    expect(resultado.diaUtil).toBe(false);
    expect(fake.sent).toHaveLength(0);
  });
});
