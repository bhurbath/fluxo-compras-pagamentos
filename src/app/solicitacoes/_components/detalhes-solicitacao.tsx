import { formatarData, formatarDataCalendario, formatarReais } from "@/lib/format";
import { ehAdiantamentoCompradorSolicitante, type obterSolicitacao } from "@/lib/workflow";
import { StatusSolicitacao } from "@prisma/client";
import { METODO_PAGAMENTO_LEGIVEL } from "./metodo-pagamento-legivel";
import { StatusPill } from "./status-pill";
import { LinhaDoTempo } from "./linha-do-tempo";

const FORMA_PAGAMENTO_LEGIVEL: Record<string, string> = {
  ADIANTAMENTO: "Adiantamento",
  A_VISTA: "À vista",
  PARCELADO: "Parcelado",
};

export function DetalhesSolicitacao({
  solicitacao,
  notaFiscalUrlsAssinadas,
  comprovantePagamentoUrlsAssinadas,
  cotacaoUrlsAssinadas,
  documentacaoBaixaAdiantamentoUrlsAssinadas,
  saldoComprovanteUrlsAssinadas,
}: {
  solicitacao: NonNullable<Awaited<ReturnType<typeof obterSolicitacao>>>;
  // URLs temporárias (Supabase Storage é privado) para baixar os anexos,
  // geradas pelo Server Component pai a partir dos caminhos guardados em
  // solicitacao.notaFiscalUrls/comprovantePagamentoUrls/cotacaoUrls/
  // documentacaoBaixaAdiantamentoUrls (que não são URLs utilizáveis
  // diretamente) — ver src/lib/storage.ts. Cada entrada de
  // notaFiscalUrlsAssinadas/comprovantePagamentoUrlsAssinadas/
  // cotacaoUrlsAssinadas/documentacaoBaixaAdiantamentoUrlsAssinadas
  // corresponde, na mesma posição, a uma entrada de
  // solicitacao.notaFiscalUrls/comprovantePagamentoUrls/cotacaoUrls/
  // documentacaoBaixaAdiantamentoUrls; null quando a URL não pôde ser gerada.
  notaFiscalUrlsAssinadas?: (string | null)[];
  comprovantePagamentoUrlsAssinadas?: (string | null)[];
  cotacaoUrlsAssinadas?: (string | null)[];
  documentacaoBaixaAdiantamentoUrlsAssinadas?: (string | null)[];
  // Mesma convenção, para solicitacao.saldoComprovanteUrls.
  saldoComprovanteUrlsAssinadas?: (string | null)[];
}) {
  return (
    <>
      <dl className="flex flex-col gap-2">
        <div>
          <dt className="muted">Status</dt>
          <dd style={{ marginTop: "0.2rem", display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <StatusPill status={solicitacao.status} />
            {solicitacao.semCompra && (
              <span className="status-pill">Sem etapa de compra</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="muted">Data da solicitação</dt>
          <dd>{formatarData(solicitacao.criadoEm)}</dd>
        </div>
        <div>
          <dt className="muted">Descrição</dt>
          <dd>{solicitacao.descricao}</dd>
        </div>
        <div>
          <dt className="muted">
            {solicitacao.tipoCompra.rdv ||
            solicitacao.tipoCompra.caixaInterno ||
            solicitacao.tipoCompra.fundoFixo
              ? "Valor total"
              : "Valor"}
          </dt>
          <dd>{formatarReais(solicitacao.valor)}</dd>
        </div>
        {solicitacao.valorReembolsar != null && (
          <div>
            <dt className="muted">Valor a reembolsar</dt>
            <dd>{formatarReais(solicitacao.valorReembolsar)}</dd>
          </div>
        )}
        <div>
          <dt className="muted">Departamento</dt>
          <dd>{solicitacao.departamento.nome}</dd>
        </div>
        <div>
          <dt className="muted">Tipo de compra</dt>
          <dd>{solicitacao.tipoCompra.nome}</dd>
        </div>
        {solicitacao.fornecedor && (
          <div>
            <dt className="muted">Fornecedor</dt>
            <dd>{solicitacao.fornecedor}</dd>
          </div>
        )}
        {solicitacao.formaPagamento && (
          <div>
            <dt className="muted">Forma de pagamento</dt>
            <dd>
              {FORMA_PAGAMENTO_LEGIVEL[solicitacao.formaPagamento] ??
                solicitacao.formaPagamento}
            </dd>
          </div>
        )}
        {solicitacao.centroCusto && (
          <div>
            <dt className="muted">Centro de custo</dt>
            <dd>{solicitacao.centroCusto.nome}</dd>
          </div>
        )}
        {solicitacao.centroResultado && (
          <div>
            <dt className="muted">Centro de resultado</dt>
            <dd>{solicitacao.centroResultado.nome}</dd>
          </div>
        )}
        {solicitacao.contaContabil && (
          <div>
            <dt className="muted">Conta contábil</dt>
            <dd>{solicitacao.contaContabil.nome}</dd>
          </div>
        )}
        <div>
          <dt className="muted">Empresa</dt>
          <dd>{solicitacao.empresa.nome}</dd>
        </div>
        {solicitacao.categoriaDespesaPessoal && (
          <div>
            <dt className="muted">Categoria da despesa</dt>
            <dd>{solicitacao.categoriaDespesaPessoal.nome}</dd>
          </div>
        )}
        {solicitacao.numeroPedido && (
          <div>
            <dt className="muted">Nº do pedido</dt>
            <dd>{solicitacao.numeroPedido}</dd>
          </div>
        )}
        {solicitacao.dataVencimento && (
          <div>
            <dt className="muted">Data de vencimento</dt>
            <dd>{formatarDataCalendario(solicitacao.dataVencimento)}</dd>
          </div>
        )}
        {solicitacao.dataDespesa && (
          <div>
            <dt className="muted">Data da despesa</dt>
            <dd>{formatarDataCalendario(solicitacao.dataDespesa)}</dd>
          </div>
        )}
        {solicitacao.dataRdv && (
          <div>
            <dt className="muted">Data da RDV</dt>
            <dd>{formatarDataCalendario(solicitacao.dataRdv)}</dd>
          </div>
        )}
        {solicitacao.numeroRdv && (
          <div>
            <dt className="muted">Nº da RDV</dt>
            <dd>{solicitacao.numeroRdv}</dd>
          </div>
        )}
        {solicitacao.nomeColaboradorRdv && (
          <div>
            <dt className="muted">Nome do colaborador</dt>
            <dd>{solicitacao.nomeColaboradorRdv}</dd>
          </div>
        )}
        {solicitacao.valorCartaoOnfly != null && (
          <div>
            <dt className="muted">Valor pago no Cartão ONFLY</dt>
            <dd>{formatarReais(solicitacao.valorCartaoOnfly)}</dd>
          </div>
        )}
        {solicitacao.possuiAdiantamento != null && (
          <div>
            <dt className="muted">Possui adiantamento</dt>
            <dd>{solicitacao.possuiAdiantamento ? "Sim" : "Não"}</dd>
          </div>
        )}
        {solicitacao.linkCompra && (
          <div>
            <dt className="muted">Link da compra</dt>
            <dd>
              <a
                href={solicitacao.linkCompra}
                target="_blank"
                rel="noopener noreferrer"
                className="link"
                style={{ overflowWrap: "anywhere", wordBreak: "break-word" }}
              >
                {solicitacao.linkCompra}
              </a>
            </dd>
          </div>
        )}
        {solicitacao.informacoesComplementares && (
          <div>
            <dt className="muted">Informações complementares</dt>
            <dd>{solicitacao.informacoesComplementares}</dd>
          </div>
        )}
        {solicitacao.cotacaoUrls.length > 0 && (
          <div>
            <dt className="muted">Cotação/orçamento</dt>
            <dd className="flex flex-col gap-1">
              {solicitacao.cotacaoUrls.map((_url, indice) => {
                const urlAssinada = cotacaoUrlsAssinadas?.[indice];
                return (
                  <span key={indice}>
                    {urlAssinada ? (
                      <a
                        href={urlAssinada}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="link"
                      >
                        Baixar cotação{solicitacao.cotacaoUrls.length > 1 ? ` ${indice + 1}` : ""}
                      </a>
                    ) : (
                      "Link indisponível no momento — atualize a página."
                    )}
                  </span>
                );
              })}
            </dd>
          </div>
        )}
        {solicitacao.motivoRejeicao && (
          <div>
            <dt className="muted">Motivo da rejeição</dt>
            <dd>{solicitacao.motivoRejeicao}</dd>
          </div>
        )}
        {solicitacao.motivoRecusaPagamento && (
          <div>
            <dt className="muted">Motivo da recusa do pagamento</dt>
            <dd>{solicitacao.motivoRecusaPagamento}</dd>
          </div>
        )}
        {solicitacao.status === StatusSolicitacao.PAGAMENTO_RECUSADO &&
          ehAdiantamentoCompradorSolicitante(solicitacao) && (
            <div>
              <dd className="muted">
                Esse adiantamento não tem correção/reenvio — abra uma nova solicitação, ou
                encerre esta.
              </dd>
            </div>
          )}
        {solicitacao.comprador && (
          <div>
            <dt className="muted">Comprador</dt>
            <dd>{solicitacao.comprador.nome}</dd>
          </div>
        )}
        {solicitacao.previsaoChegada && (
          <div>
            <dt className="muted">Previsão de chegada</dt>
            <dd>{formatarDataCalendario(solicitacao.previsaoChegada)}</dd>
          </div>
        )}
        {solicitacao.notaFiscalUrls.length > 0 && (
          <div>
            <dt className="muted">Nota fiscal/comprovante</dt>
            <dd className="flex flex-col gap-1">
              {solicitacao.notaFiscalUrls.map((_url, indice) => {
                const urlAssinada = notaFiscalUrlsAssinadas?.[indice];
                return (
                  <span key={indice}>
                    {urlAssinada ? (
                      <a
                        href={urlAssinada}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="link"
                      >
                        Baixar anexo{solicitacao.notaFiscalUrls.length > 1 ? ` ${indice + 1}` : ""}
                      </a>
                    ) : (
                      "Link indisponível no momento — atualize a página."
                    )}
                  </span>
                );
              })}
            </dd>
          </div>
        )}
        {solicitacao.fornecedorDocumento && (
          <div>
            <dt className="muted">CNPJ/CPF do fornecedor</dt>
            <dd>{solicitacao.fornecedorDocumento}</dd>
          </div>
        )}
        {solicitacao.metodoPagamento && (
          <div>
            <dt className="muted">Método de pagamento</dt>
            <dd>
              {METODO_PAGAMENTO_LEGIVEL[solicitacao.metodoPagamento] ??
                solicitacao.metodoPagamento}
            </dd>
          </div>
        )}
        {solicitacao.dadosPagamento && (
          <div>
            <dt className="muted">
              {solicitacao.tipoCompra.fundoFixo ? "PIX para depósito" : "Dados de pagamento"}
            </dt>
            <dd>{solicitacao.dadosPagamento}</dd>
          </div>
        )}
        {solicitacao.dataPrevistaPagamento && (
          <div>
            <dt className="muted">Data prevista do pagamento</dt>
            <dd>{formatarDataCalendario(solicitacao.dataPrevistaPagamento)}</dd>
          </div>
        )}
        {solicitacao.comprovantePagamentoUrls.length > 0 && (
          <div>
            <dt className="muted">Comprovante de pagamento</dt>
            <dd className="flex flex-col gap-1">
              {solicitacao.comprovantePagamentoUrls.map((_url, indice) => {
                const urlAssinada = comprovantePagamentoUrlsAssinadas?.[indice];
                return (
                  <span key={indice}>
                    {urlAssinada ? (
                      <a
                        href={urlAssinada}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="link"
                      >
                        Baixar comprovante
                        {solicitacao.comprovantePagamentoUrls.length > 1 ? ` ${indice + 1}` : ""}
                      </a>
                    ) : (
                      "Link indisponível no momento — atualize a página."
                    )}
                  </span>
                );
              })}
            </dd>
          </div>
        )}
        {solicitacao.documentacaoBaixaAdiantamentoUrls.length > 0 && (
          <div>
            <dt className="muted">Documentação de baixa do adiantamento</dt>
            <dd className="flex flex-col gap-1">
              {solicitacao.documentacaoBaixaAdiantamentoUrls.map((_url, indice) => {
                const urlAssinada = documentacaoBaixaAdiantamentoUrlsAssinadas?.[indice];
                return (
                  <span key={indice}>
                    {urlAssinada ? (
                      <a
                        href={urlAssinada}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="link"
                      >
                        Baixar documento
                        {solicitacao.documentacaoBaixaAdiantamentoUrls.length > 1
                          ? ` ${indice + 1}`
                          : ""}
                      </a>
                    ) : (
                      "Link indisponível no momento — atualize a página."
                    )}
                  </span>
                );
              })}
            </dd>
          </div>
        )}
        {solicitacao.valorSaldo && (
          <>
            <div>
              <dt className="muted">Saldo a pagar</dt>
              <dd>{formatarReais(solicitacao.valorSaldo)}</dd>
            </div>
            <div>
              <dt className="muted">Valor total (adiantamento + saldo)</dt>
              <dd>{formatarReais(solicitacao.valor.add(solicitacao.valorSaldo))}</dd>
            </div>
            {solicitacao.saldoDataVencimento && (
              <div>
                <dt className="muted">Vencimento do saldo</dt>
                <dd>{formatarDataCalendario(solicitacao.saldoDataVencimento)}</dd>
              </div>
            )}
            {solicitacao.saldoMetodoPagamento && (
              <div>
                <dt className="muted">Método de pagamento do saldo</dt>
                <dd>
                  {METODO_PAGAMENTO_LEGIVEL[solicitacao.saldoMetodoPagamento] ??
                    solicitacao.saldoMetodoPagamento}
                </dd>
              </div>
            )}
            {solicitacao.saldoDadosPagamento && (
              <div>
                <dt className="muted">Dados de pagamento do saldo</dt>
                <dd>{solicitacao.saldoDadosPagamento}</dd>
              </div>
            )}
          </>
        )}
        {solicitacao.saldoComprovanteUrls.length > 0 && (
          <div>
            <dt className="muted">Comprovante do pagamento do saldo</dt>
            <dd className="flex flex-col gap-1">
              {solicitacao.saldoComprovanteUrls.map((_url, indice) => {
                const urlAssinada = saldoComprovanteUrlsAssinadas?.[indice];
                return (
                  <span key={indice}>
                    {urlAssinada ? (
                      <a
                        href={urlAssinada}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="link"
                      >
                        Baixar comprovante do saldo
                        {solicitacao.saldoComprovanteUrls.length > 1 ? ` ${indice + 1}` : ""}
                      </a>
                    ) : (
                      "Link indisponível no momento — atualize a página."
                    )}
                  </span>
                );
              })}
            </dd>
          </div>
        )}
      </dl>
      <LinhaDoTempo historico={solicitacao.historico} />
    </>
  );
}
