import { BotaoEnviar } from "@/app/_components/botao-enviar";
import { METODO_PAGAMENTO_LEGIVEL } from "./metodo-pagamento-legivel";

// Terceira etapa, exclusiva do adiantamento em "Compras pelo solicitante"
// (ver submeterPrestacaoContasAdiantamento em workflow.ts) — só aparece para
// o comprador designado (= o próprio solicitante) depois que o Financeiro já
// anexou o comprovante do adiantamento. Aceita mais de um arquivo (ex.: nota
// fiscal + boleto do saldo). "Há saldo a pagar" abre os campos do saldo
// (ex.: adiantamento de 50% e o restante contra a NF); os campos só são
// exigidos no servidor quando a caixa está marcada, por isso não têm
// `required` aqui.
export function PainelPrestacaoContasAdiantamento({
  solicitacaoId,
  action,
}: {
  solicitacaoId: string;
  action: (id: string, formData: FormData) => Promise<void>;
}) {
  return (
    <div className="card-block">
      <h2 className="section-title">Anexar documentação de baixa do adiantamento</h2>
      <form
        action={action.bind(null, solicitacaoId)}
        encType="multipart/form-data"
        className="flex flex-col gap-2"
      >
        <label className="field">
          Documentação de baixa (notas fiscais, recibos, boleto do saldo etc. — PDF, JPG ou
          PNG, pode selecionar mais de um arquivo)
          <input
            type="file"
            name="documentacaoBaixa"
            accept=".pdf,.jpg,.jpeg,.png"
            multiple
            required
            className="input-field"
          />
        </label>

        {/* peer (não group-has) porque a <option> selecionada do método de
            pagamento também casa com :checked e abriria os campos sozinha. */}
        <div className="flex flex-wrap items-center gap-2">
          <input type="checkbox" id="temSaldo" name="temSaldo" className="peer" />
          <label htmlFor="temSaldo">
            Há saldo a pagar (o adiantamento cobriu só parte da compra)
          </label>
          <div className="hidden w-full flex-col gap-2 peer-checked:flex">
            <label className="field">
              Valor do saldo (R$)
              <input
                name="valorSaldo"
                type="number"
                step="0.01"
                min="0.01"
                className="input-field"
              />
            </label>
            <label className="field">
              Vencimento do saldo
              <input name="saldoDataVencimento" type="date" className="input-field" />
            </label>
            <label className="field">
              Método de pagamento do saldo
              <select name="saldoMetodoPagamento" defaultValue="" className="input-field">
                <option value="">Selecione</option>
                {Object.entries(METODO_PAGAMENTO_LEGIVEL).map(([valor, legivel]) => (
                  <option key={valor} value={valor}>
                    {legivel}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Dados de pagamento do saldo (chave PIX ou conta; obrigatório para PIX e TED — o
              boleto vai anexado acima)
              <textarea name="saldoDadosPagamento" rows={2} className="input-field" />
            </label>
          </div>
        </div>

        <BotaoEnviar labelPendente="Enviando…">Enviar documentação</BotaoEnviar>
      </form>
    </div>
  );
}
