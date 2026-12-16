import { BotaoEnviar } from "@/app/_components/botao-enviar";

// Última etapa do adiantamento com saldo (ver pagarSaldoAdiantamento em
// workflow.ts) — o Financeiro já confirmou a baixa e paga o saldo que o
// solicitante programou. Os dados do saldo (valor, vencimento, método) estão
// nos detalhes da solicitação, logo acima. Comprovante opcional: sem
// arquivo, é baixa do saldo sem comprovante.
export function PainelPagarSaldoAdiantamento({
  solicitacaoId,
  action,
}: {
  solicitacaoId: string;
  action: (id: string, formData: FormData) => Promise<void>;
}) {
  return (
    <div className="card-block">
      <h2 className="section-title">Pagar saldo do adiantamento (Financeiro)</h2>
      <form
        action={action.bind(null, solicitacaoId)}
        encType="multipart/form-data"
        className="flex flex-col gap-2"
      >
        <label className="field">
          Comprovante do pagamento do saldo (PDF, JPG ou PNG, pode selecionar mais de um
          arquivo — deixe vazio para dar baixa sem comprovante)
          <input
            type="file"
            name="comprovanteSaldo"
            accept=".pdf,.jpg,.jpeg,.png"
            multiple
            className="input-field"
          />
        </label>
        <BotaoEnviar labelPendente="Registrando…">Registrar pagamento do saldo</BotaoEnviar>
      </form>
    </div>
  );
}
