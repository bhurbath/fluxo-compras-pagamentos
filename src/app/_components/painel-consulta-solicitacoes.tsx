import Link from "next/link";
import { formatarReais, formatarData, formatarDataCalendario } from "@/lib/format";
import type { FiltrosConsultaTexto } from "@/lib/filtros-consulta";
import { STATUS_LEGIVEL } from "../solicitacoes/_components/status-legivel";
import { StatusPill } from "../solicitacoes/_components/status-pill";

type Lista = { id: string; nome: string };

type SolicitacaoConsulta = {
  id: string;
  criadoEm: Date;
  descricao: string;
  valor: number | string | { toString(): string };
  status: string;
  solicitante: { nome: string };
  departamento: { nome: string };
  tipoCompra: { nome: string };
  // Preenchida pelo Financeiro na primeira etapa da confirmação de
  // pagamento (ver registrarPagamento em src/lib/workflow.ts) — null até
  // lá (ex.: enquanto ainda está aguardando aprovação/compra/pagamento).
  dataPrevistaPagamento: Date | null;
};

// Compartilhado por /consultar (Financeiro, vê todos os departamentos) e
// /departamento (gestor, vê só os departamentos onde é responsável e/ou
// diretor) — mesmo filtro e mesma tabela, só o que muda entre as duas
// telas é a lista de departamentos e as próprias solicitações já filtradas,
// que cada página resolve à sua maneira (a restrição por departamento do
// gestor é decidida na query da página, não aqui — ver src/app/departamento
// /page.tsx).
export function PainelConsultaSolicitacoes({
  titulo,
  descricao,
  departamentos,
  mostrarFiltroDepartamento = true,
  tiposCompra,
  empresas,
  params,
  statusInvalido,
  dataInvalida,
  solicitacoes,
}: {
  titulo: string;
  descricao: string;
  departamentos: Lista[];
  mostrarFiltroDepartamento?: boolean;
  // Sem a lista, o filtro por tipo de compra não aparece.
  tiposCompra?: Lista[];
  // Sem a lista, o filtro por empresa não aparece.
  empresas?: Lista[];
  params: {
    departamentoId?: string;
    status?: string;
    tipoCompraId?: string;
    de?: string;
    ate?: string;
  } & FiltrosConsultaTexto;
  statusInvalido: boolean;
  dataInvalida: boolean;
  solicitacoes: SolicitacaoConsulta[];
}) {
  return (
    <>
      <h1 className="page-title">{titulo}</h1>
      <p className="muted">{descricao}</p>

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
        {mostrarFiltroDepartamento && (
          <label className="field" style={{ minWidth: "12rem" }}>
            Departamento
            <select
              name="departamentoId"
              defaultValue={params.departamentoId ?? ""}
              className="input-field"
            >
              <option value="">Todos</option>
              {departamentos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field" style={{ minWidth: "12rem" }}>
          Status
          <select name="status" defaultValue={params.status ?? ""} className="input-field">
            <option value="">Todos</option>
            {Object.entries(STATUS_LEGIVEL).map(([valor, legivel]) => (
              <option key={valor} value={valor}>
                {legivel}
              </option>
            ))}
          </select>
        </label>
        {tiposCompra && (
          <label className="field" style={{ minWidth: "12rem" }}>
            Tipo de compra
            <select
              name="tipoCompraId"
              defaultValue={params.tipoCompraId ?? ""}
              className="input-field"
            >
              <option value="">Todos</option>
              {tiposCompra.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        {empresas && (
          <label className="field" style={{ minWidth: "10rem" }}>
            Empresa
            <select name="empresaId" defaultValue={params.empresaId ?? ""} className="input-field">
              <option value="">Todas</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field" style={{ minWidth: "12rem" }}>
          Descrição
          <input
            type="search"
            name="descricao"
            defaultValue={params.descricao ?? ""}
            placeholder="Trecho da descrição"
            className="input-field"
          />
        </label>
        <label className="field" style={{ minWidth: "12rem" }}>
          Fornecedor
          <input
            type="search"
            name="fornecedor"
            defaultValue={params.fornecedor ?? ""}
            placeholder="Trecho do nome"
            className="input-field"
          />
        </label>
        <label className="field" style={{ minWidth: "12rem" }}>
          Solicitante
          <input
            type="search"
            name="solicitante"
            defaultValue={params.solicitante ?? ""}
            placeholder="Trecho do nome"
            className="input-field"
          />
        </label>
        <button type="submit" className="btn-primary">
          Filtrar
        </button>
        {/* "?" volta para a mesma tela sem nenhum filtro. */}
        <Link href="?" className="link" style={{ alignSelf: "center" }}>
          Limpar filtros
        </Link>
      </form>

      {(statusInvalido || dataInvalida) && (
        <p className="error-text">
          {statusInvalido ? "Status inválido. " : ""}
          {dataInvalida ? "Data inválida." : ""}
        </p>
      )}

      {!statusInvalido && !dataInvalida && (
        <>
          <p className="muted">
            {solicitacoes.length}{" "}
            {solicitacoes.length === 1 ? "solicitação encontrada" : "solicitações encontradas"}
          </p>
          {solicitacoes.length === 0 ? (
            <p className="muted">Nenhuma solicitação corresponde a esses filtros.</p>
          ) : (
            <div className="panel" style={{ padding: "0.5rem 1.25rem", overflowX: "auto" }}>
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Data de pagamento</th>
                    <th>Descrição</th>
                    <th>Solicitante</th>
                    <th>Departamento</th>
                    <th>Tipo de compra</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {solicitacoes.map((s) => (
                    <tr key={s.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{formatarData(s.criadoEm)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {s.dataPrevistaPagamento
                          ? formatarDataCalendario(s.dataPrevistaPagamento)
                          : "—"}
                      </td>
                      <td>{s.descricao}</td>
                      <td>{s.solicitante.nome}</td>
                      <td>{s.departamento.nome}</td>
                      <td>{s.tipoCompra.nome}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                        {formatarReais(s.valor)}
                      </td>
                      <td>
                        <StatusPill status={s.status} />
                      </td>
                      <td className="text-right">
                        <Link href={`/solicitacoes/${s.id}`} className="link">
                          Ver
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
