import Link from "next/link";
import type { StatusSolicitacao } from "@prisma/client";
import { AcessoRestrito } from "../admin/_components/acesso-restrito";
import { getFinanceiroUsuario } from "@/lib/admin/guard";
import { listarDepartamentos } from "@/lib/departamentos";
import { listarTiposCompra } from "@/lib/tipos-compra";
import { listarEmpresas } from "@/lib/empresa";
import { lerFiltrosConsulta } from "@/lib/filtros-consulta";
import { listarSolicitacoesParaExportar } from "@/lib/workflow";
import { parseDataFiltro } from "@/lib/format";
import { STATUS_LEGIVEL } from "../solicitacoes/_components/status-legivel";
import { PainelConsultaSolicitacoes } from "../_components/painel-consulta-solicitacoes";

export default async function ConsultarPage({
  searchParams,
}: {
  searchParams: Promise<{
    departamentoId?: string;
    status?: string;
    tipoCompraId?: string;
    de?: string;
    ate?: string;
    empresaId?: string;
    descricao?: string;
    fornecedor?: string;
    solicitante?: string;
  }>;
}) {
  if (!(await getFinanceiroUsuario())) {
    return <AcessoRestrito />;
  }

  const params = await searchParams;
  const departamentoId = params.departamentoId || undefined;
  const tipoCompraId = params.tipoCompraId || undefined;
  const filtrosTexto = lerFiltrosConsulta((chave) => params[chave]);

  const statusParam = params.status || undefined;
  const statusInvalido = Boolean(statusParam && !(statusParam in STATUS_LEGIVEL));

  const de = parseDataFiltro(params.de ?? null, "inicio");
  const ate = parseDataFiltro(params.ate ?? null, "fim");
  const dataInvalida = de === null || ate === null;

  const [departamentos, tiposCompra, empresas, solicitacoes] = await Promise.all([
    listarDepartamentos(),
    listarTiposCompra(),
    listarEmpresas(),
    statusInvalido || dataInvalida
      ? Promise.resolve([])
      : listarSolicitacoesParaExportar({
          departamentoId,
          tipoCompraId,
          ...filtrosTexto,
          status: statusInvalido ? undefined : (statusParam as StatusSolicitacao | undefined),
          de: de ?? undefined,
          ate: ate ?? undefined,
          ordenacao: "desc",
        }),
  ]);

  return (
    <main className="shell">
      <div className="shell-inner" style={{ maxWidth: "76rem" }}>
        <PainelConsultaSolicitacoes
          titulo="Consultar solicitações"
          descricao="Todas as solicitações do sistema, com o status atual de cada uma."
          departamentos={departamentos}
          tiposCompra={tiposCompra}
          empresas={empresas}
          params={{
            departamentoId,
            status: statusParam,
            tipoCompraId,
            de: params.de,
            ate: params.ate,
            ...filtrosTexto,
          }}
          statusInvalido={statusInvalido}
          dataInvalida={dataInvalida}
          solicitacoes={solicitacoes}
        />

        <Link href="/" className="link">
          &larr; Voltar
        </Link>
      </div>
    </main>
  );
}
