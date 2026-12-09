import Link from "next/link";
import { AcessoRestrito } from "../admin/_components/acesso-restrito";
import { ExcluirButton } from "../admin/_components/excluir-button";
import { BotaoEnviar } from "../_components/botao-enviar";
import { ErroMensagem } from "../_components/erro-mensagem";
import { StatusPill } from "../solicitacoes/_components/status-pill";
import { getFinanceiroUsuario } from "@/lib/admin/guard";
import { formatarDataCalendario, formatarReais } from "@/lib/format";
import {
  obterControleFundoFixo,
  obterDemonstrativoRecarga,
  obterPadroesRecarga,
  parseDataCalendario,
  type MovimentoFundoFixo,
  type OrigemMovimento,
} from "@/lib/fundo-fixo";
import { listarEmpresas } from "@/lib/empresa";
import { SaldoDinheiroConta } from "./_components/saldo-dinheiro-conta";
import {
  criarLancamentoFundoFixoAction,
  excluirLancamentoFundoFixoAction,
  solicitarRecargaFundoFixoAction,
} from "./actions";

const ORIGEM_LEGIVEL: Record<OrigemMovimento, string> = {
  recarga: "Recarga",
  caixa_interno: "Caixa interno",
  lancamento: "Lançamento manual",
};

const reais = (centavos: number) => formatarReais(centavos / 100);

const numero = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;

function Card({ titulo, valor, nota, destaque }: { titulo: string; valor: number; nota?: string; destaque?: boolean }) {
  return (
    <div className="card-block" style={{ flex: "1 1 13rem" }}>
      <p className="muted" style={{ marginBottom: "0.35rem" }}>
        {titulo}
      </p>
      <p
        style={{
          ...numero,
          fontSize: destaque ? "1.6rem" : "1.25rem",
          fontWeight: 600,
          color: valor < 0 ? "var(--danger)" : undefined,
        }}
      >
        {reais(valor)}
      </p>
      {nota && <p className="muted-xs">{nota}</p>}
    </div>
  );
}

function LinkSolicitacao({ m }: { m: MovimentoFundoFixo }) {
  return m.solicitacaoId ? (
    <Link href={`/solicitacoes/${m.solicitacaoId}`} className="link">
      Ver
    </Link>
  ) : null;
}

export default async function FundoFixoPage({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string; erro?: string }>;
}) {
  if (!(await getFinanceiroUsuario())) {
    return <AcessoRestrito />;
  }

  const params = await searchParams;
  const de = parseDataCalendario(params.de);
  const ate = parseDataCalendario(params.ate);
  const dataInvalida = de === null || ate === null;

  const [controle, demonstrativo, padroes, empresas] = await Promise.all([
    obterControleFundoFixo(dataInvalida ? {} : { de: de ?? undefined, ate: ate ?? undefined }),
    obterDemonstrativoRecarga(),
    obterPadroesRecarga(),
    listarEmpresas(),
  ]);
  const { extrato } = controle;
  const temPeriodo = !dataInvalida && Boolean(de || ate);

  return (
    <main className="shell">
      <div className="shell-inner flex flex-col gap-4" style={{ maxWidth: "76rem" }}>
        <div>
          <h1 className="page-title">Controle de fundo fixo</h1>
          <p className="muted">
            Entradas: recargas pagas ({controle.tiposRecarga.join(", ") || "nenhum tipo marcado"})
            e lançamentos manuais. Saídas: prestações de contas de caixa interno confirmadas.
            Cada movimento entra na data da recarga ou da despesa.
          </p>
        </div>

        <ErroMensagem erro={params.erro} />

        <div className="flex flex-wrap gap-3">
          <Card
            titulo="Saldo atual"
            valor={controle.saldoAtualCentavos}
            nota="Só o que já foi confirmado pelo Financeiro."
            destaque
          />
          <Card
            titulo="Recargas pendentes"
            valor={controle.recargasPendentesCentavos}
            nota="Solicitadas, ainda não pagas."
          />
          <Card
            titulo="Prestações a confirmar"
            valor={-controle.despesasPendentesCentavos}
            nota="Caixa interno enviado, aguardando o Financeiro."
          />
          <Card
            titulo="Saldo projetado"
            valor={controle.saldoProjetadoCentavos}
            nota="Saldo atual + recargas pendentes − prestações a confirmar."
          />
        </div>

        <h2 className="section-title" style={{ marginTop: "0.5rem" }}>
          Solicitar recarga
        </h2>
        <div className="panel flex flex-col gap-3">
          <p className="muted">
            Gera o demonstrativo desde a última recarga (saldo inicial, despesas e saldo final),
            anexa em PDF e envia a solicitação de {padroes.tipo?.nome ?? "recarga"} para aprovação.
          </p>
          <dl className="flex flex-col gap-1" style={{ maxWidth: "34rem" }}>
            {(
              [
                [
                  "Última recarga",
                  demonstrativo.ultimaRecarga
                    ? `${formatarDataCalendario(demonstrativo.ultimaRecarga.data)} — ${reais(demonstrativo.ultimaRecarga.valorCentavos)}`
                    : "nenhuma ainda",
                ],
                ["Saldo inicial (logo após a última recarga)", reais(demonstrativo.saldoInicialCentavos)],
                [
                  "(−) Despesas do período",
                  `${reais(demonstrativo.despesasCentavos)}${
                    demonstrativo.despesasAguardandoCentavos
                      ? ` (${reais(demonstrativo.despesasAguardandoCentavos)} aguardando)`
                      : ""
                  }`,
                ],
                ...(demonstrativo.ajustesCentavos
                  ? [["(±) Ajustes", reais(demonstrativo.ajustesCentavos)]]
                  : []),
                ["Saldo final (projetado)", reais(demonstrativo.saldoFinalCentavos)],
              ] as [string, string][]
            ).map(([rotulo, valor]) => (
              <div key={rotulo} className="flex items-center justify-between gap-4">
                <dt className="muted">{rotulo}</dt>
                <dd style={{ ...numero, fontWeight: rotulo.startsWith("Saldo final") ? 600 : undefined }}>
                  {valor}
                </dd>
              </div>
            ))}
          </dl>

          {!padroes.tipo ? (
            <p className="error-text">
              {padroes.quantidadeTipos === 0
                ? "Nenhum tipo de compra está marcado como \"entra no controle de fundo fixo\" (Cadastros > Tipos de compra)."
                : "Mais de um tipo de compra está marcado como \"entra no controle de fundo fixo\" — deixe só um."}
            </p>
          ) : demonstrativo.recargaPendente ? (
            <p className="muted">
              Já existe uma recarga pedida e ainda não paga (veja em Pendentes, abaixo). Aguarde o
              pagamento dela antes de pedir outra.
            </p>
          ) : (
            <form
              action={solicitarRecargaFundoFixoAction}
              style={{ display: "flex", flexWrap: "wrap", gap: "0.85rem", alignItems: "flex-end" }}
            >
              <SaldoDinheiroConta saldoProjetadoCentavos={demonstrativo.saldoFinalCentavos} />
              <label className="field" style={{ minWidth: "9rem" }}>
                Valor da recarga (R$)
                <input
                  type="number"
                  name="valor"
                  required
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  className="input-field"
                />
              </label>
              <label className="field" style={{ minWidth: "9rem" }}>
                Vencimento
                <input type="date" name="dataVencimento" required className="input-field" />
              </label>
              <label className="field" style={{ minWidth: "14rem", flex: "1 1 14rem" }}>
                PIX para depósito
                <input
                  type="text"
                  name="pix"
                  required
                  defaultValue={padroes.pix}
                  className="input-field"
                />
              </label>
              {!padroes.tipo.empresaFixaId && (
                <label className="field" style={{ minWidth: "10rem" }}>
                  Empresa
                  <select
                    name="empresaId"
                    required
                    defaultValue={padroes.empresaId}
                    className="input-field"
                  >
                    <option value="">Selecione</option>
                    {empresas.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nome}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <BotaoEnviar labelPendente="Gerando e enviando…">Solicitar recarga</BotaoEnviar>
            </form>
          )}
          <div>
            <a href="/fundo-fixo/demonstrativo" target="_blank" rel="noopener" className="link">
              Ver prévia do demonstrativo (PDF)
            </a>
          </div>
        </div>

        <h2 className="section-title" style={{ marginTop: "0.5rem" }}>
          Extrato
        </h2>
        <form
          method="GET"
          className="panel"
          style={{ display: "flex", flexWrap: "wrap", gap: "0.85rem", alignItems: "flex-end" }}
        >
          <label className="field" style={{ minWidth: "9rem" }}>
            De
            <input type="date" name="de" defaultValue={params.de ?? ""} className="input-field" />
          </label>
          <label className="field" style={{ minWidth: "9rem" }}>
            Até
            <input type="date" name="ate" defaultValue={params.ate ?? ""} className="input-field" />
          </label>
          <button type="submit" className="btn-primary">
            Filtrar
          </button>
          {temPeriodo && (
            <Link href="/fundo-fixo" className="link">
              Ver tudo
            </Link>
          )}
        </form>
        {dataInvalida && <p className="error-text">Data inválida.</p>}

        {extrato.linhas.length === 0 && extrato.saldoAnteriorCentavos === 0 ? (
          <p className="muted">Nenhum movimento confirmado no período.</p>
        ) : (
          <div className="panel" style={{ padding: "0.5rem 1.25rem", overflowX: "auto" }}>
            <table className="table-base">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Origem</th>
                  <th>Descrição</th>
                  <th style={{ textAlign: "right" }}>Entrada</th>
                  <th style={{ textAlign: "right" }}>Saída</th>
                  <th style={{ textAlign: "right" }}>Saldo</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {temPeriodo && (
                  <tr>
                    <td colSpan={5} className="muted">
                      Saldo anterior ao período
                    </td>
                    <td style={{ ...numero, textAlign: "right", fontWeight: 600 }}>
                      {reais(extrato.saldoAnteriorCentavos)}
                    </td>
                    <td></td>
                  </tr>
                )}
                {extrato.linhas.map((l) => (
                  <tr key={`${l.origem}-${l.id}`}>
                    <td style={numero}>{formatarDataCalendario(l.data)}</td>
                    <td>{ORIGEM_LEGIVEL[l.origem]}</td>
                    <td>
                      {l.descricao}
                      {l.solicitante && <span className="muted-xs"> — {l.solicitante}</span>}
                    </td>
                    <td style={{ ...numero, textAlign: "right" }}>
                      {l.valorCentavos >= 0 ? reais(l.valorCentavos) : ""}
                    </td>
                    <td style={{ ...numero, textAlign: "right" }}>
                      {l.valorCentavos < 0 ? reais(-l.valorCentavos) : ""}
                    </td>
                    <td
                      style={{
                        ...numero,
                        textAlign: "right",
                        color: l.saldoCentavos < 0 ? "var(--danger)" : undefined,
                      }}
                    >
                      {reais(l.saldoCentavos)}
                    </td>
                    <td className="text-right">
                      <LinkSolicitacao m={l} />
                    </td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3} style={{ fontWeight: 600 }}>
                    Total do período
                  </td>
                  <td style={{ ...numero, textAlign: "right", fontWeight: 600 }}>
                    {reais(extrato.entradasCentavos)}
                  </td>
                  <td style={{ ...numero, textAlign: "right", fontWeight: 600 }}>
                    {reais(extrato.saidasCentavos)}
                  </td>
                  <td style={{ ...numero, textAlign: "right", fontWeight: 600 }}>
                    {reais(extrato.saldoFinalCentavos)}
                  </td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        <h2 className="section-title" style={{ marginTop: "0.5rem" }}>
          Pendentes (fora do saldo)
        </h2>
        {controle.pendentes.length === 0 ? (
          <p className="muted">Nada pendente.</p>
        ) : (
          <div className="panel" style={{ padding: "0.5rem 1.25rem", overflowX: "auto" }}>
            <table className="table-base">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Origem</th>
                  <th>Descrição</th>
                  <th style={{ textAlign: "right" }}>Valor</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {controle.pendentes.map((p) => (
                  <tr key={p.id}>
                    <td style={numero}>{formatarDataCalendario(p.data)}</td>
                    <td>{ORIGEM_LEGIVEL[p.origem]}</td>
                    <td>
                      {p.descricao}
                      {p.solicitante && <span className="muted-xs"> — {p.solicitante}</span>}
                    </td>
                    <td style={{ ...numero, textAlign: "right" }}>
                      {p.valorCentavos < 0 ? "− " : "+ "}
                      {reais(Math.abs(p.valorCentavos))}
                    </td>
                    <td>{p.status && <StatusPill status={p.status} />}</td>
                    <td className="text-right">
                      <LinkSolicitacao m={p} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h2 className="section-title" style={{ marginTop: "0.5rem" }}>
          Saldo inicial e ajustes
        </h2>
        <p className="muted">
          Para o que não vem de uma solicitação: o saldo inicial do fundo e diferenças encontradas
          na conferência do caixa.
        </p>
        <form
          action={criarLancamentoFundoFixoAction}
          className="panel"
          style={{ display: "flex", flexWrap: "wrap", gap: "0.85rem", alignItems: "flex-end" }}
        >
          <label className="field" style={{ minWidth: "9rem" }}>
            Data
            <input type="date" name="data" required className="input-field" />
          </label>
          <label className="field" style={{ minWidth: "16rem", flex: "1 1 16rem" }}>
            Descrição
            <input
              type="text"
              name="descricao"
              required
              placeholder="Ex.: Saldo inicial do fundo fixo"
              className="input-field"
            />
          </label>
          <label className="field" style={{ minWidth: "8rem" }}>
            Tipo
            <select name="sentido" defaultValue="entrada" className="input-field">
              <option value="entrada">Entrada</option>
              <option value="saida">Saída</option>
            </select>
          </label>
          <label className="field" style={{ minWidth: "9rem" }}>
            Valor (R$)
            <input
              type="number"
              name="valor"
              required
              min="0.01"
              step="0.01"
              inputMode="decimal"
              className="input-field"
            />
          </label>
          <BotaoEnviar labelPendente="Lançando…">Lançar</BotaoEnviar>
        </form>

        {controle.lancamentos.length > 0 && (
          <div className="panel" style={{ padding: "0.5rem 1.25rem", overflowX: "auto" }}>
            <table className="table-base">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th style={{ textAlign: "right" }}>Valor</th>
                  <th>Lançado por</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {controle.lancamentos.map((l) => (
                  <tr key={l.id}>
                    <td style={numero}>{formatarDataCalendario(l.data)}</td>
                    <td>{l.descricao}</td>
                    <td style={{ ...numero, textAlign: "right" }}>
                      {l.valorCentavos < 0 ? "− " : "+ "}
                      {reais(Math.abs(l.valorCentavos))}
                    </td>
                    <td>{l.criadoPor}</td>
                    <td className="text-right">
                      <ExcluirButton
                        action={excluirLancamentoFundoFixoAction.bind(null, l.id)}
                        confirmMessage={`Excluir o lançamento "${l.descricao}"? O saldo será recalculado.`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Link href="/" className="link">
          &larr; Voltar
        </Link>
      </div>
    </main>
  );
}
