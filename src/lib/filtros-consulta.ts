// Filtros extras das telas de consulta (/consultar, /departamento) e do CSV
// (/api/solicitacoes/exportar) — um lugar só para os quatro lerem os mesmos
// parâmetros da query string do mesmo jeito. Departamento, status, tipo e
// período continuam com a validação própria de cada tela.
export type FiltrosConsultaTexto = {
  empresaId?: string;
  descricao?: string;
  fornecedor?: string;
  solicitante?: string;
};

export const CHAVES_FILTROS_TEXTO = ["empresaId", "descricao", "fornecedor", "solicitante"] as const;

export function lerFiltrosConsulta(
  ler: (chave: (typeof CHAVES_FILTROS_TEXTO)[number]) => string | null | undefined
): FiltrosConsultaTexto {
  const filtros: FiltrosConsultaTexto = {};
  for (const chave of CHAVES_FILTROS_TEXTO) {
    const valor = ler(chave)?.trim();
    if (valor) {
      filtros[chave] = valor;
    }
  }
  return filtros;
}
