type Lista = { id: string; nome: string };

export function TipoCompraForm({
  defaultValues,
  empresas,
  action,
  submitLabel,
}: {
  defaultValues?: {
    nome: string;
    compradorEhSolicitante: boolean;
    despesaPessoal: boolean;
    exigePrevisaoChegada: boolean;
    dispensaFornecedorForma: boolean;
    empresaFixaId: string | null;
    rdv: boolean;
    caixaInterno: boolean;
    fundoFixo: boolean;
    adiantamentoIndustrial: boolean;
    entraNoFundoFixo: boolean;
  };
  empresas: Lista[];
  action: (formData: FormData) => Promise<void>;
  submitLabel: string;
}) {
  return (
    <form action={action} className="flex flex-col gap-3" style={{ maxWidth: "24rem" }}>
      <label className="field">
        Nome
        <input
          name="nome"
          defaultValue={defaultValues?.nome}
          required
          className="input-field"
        />
      </label>
      <label className="field-inline">
        <input
          name="compradorEhSolicitante"
          type="checkbox"
          defaultChecked={defaultValues?.compradorEhSolicitante}
        />
        O comprador é o próprio solicitante (pula a matriz de comprador e a designação
        manual — quem pediu é quem executa a contratação)
      </label>
      <label className="field-inline">
        <input
          name="despesaPessoal"
          type="checkbox"
          defaultChecked={defaultValues?.despesaPessoal}
        />
        É despesa de pessoal (salários, encargos, benefícios, taxas — formulário reduzido,
        sem aprovação nem etapa de compra, direto para pagamento)
      </label>
      <label className="field-inline">
        <input
          name="exigePrevisaoChegada"
          type="checkbox"
          defaultChecked={defaultValues?.exigePrevisaoChegada}
        />
        Exige previsão de chegada ao confirmar a compra (ex.: Mercado Livre, cartão de
        crédito) — e o envio da nota fiscal depois avisa só o Financeiro, não o solicitante
      </label>
      <label className="field-inline">
        <input
          name="dispensaFornecedorForma"
          type="checkbox"
          defaultChecked={defaultValues?.dispensaFornecedorForma}
        />
        Dispensa fornecedor e forma de pagamento (o link da compra já traz essa informação
        — ex.: Mercado Livre)
      </label>
      <label className="field">
        Empresa fixa (opcional)
        <select
          name="empresaFixaId"
          defaultValue={defaultValues?.empresaFixaId ?? ""}
          className="input-field"
        >
          <option value="">— nenhuma (o solicitante escolhe) —</option>
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nome}
            </option>
          ))}
        </select>
        <span className="muted-xs">
          Quando definida, toda solicitação desse tipo usa sempre essa empresa — o campo
          some do formulário de solicitação.
        </span>
      </label>
      <label className="field-inline">
        <input
          name="rdv"
          type="checkbox"
          defaultChecked={defaultValues?.rdv}
        />
        É RDV (prestação de contas de reembolso, já aprovada pelo gestor em outro sistema —
        formulário próprio, sem aprovação nem etapa de compra, direto para pagamento)
      </label>
      <label className="field-inline">
        <input
          name="caixaInterno"
          type="checkbox"
          defaultChecked={defaultValues?.caixaInterno}
        />
        É Caixa Interno (prestação de contas de despesa já paga pelo caixa interno —
        formulário próprio, mantém centro de custo/resultado/conta contábil, sem aprovação
        nem etapa de compra, direto para o Financeiro confirmar sem exigir comprovante)
      </label>
      <label className="field-inline">
        <input
          name="fundoFixo"
          type="checkbox"
          defaultChecked={defaultValues?.fundoFixo}
        />
        É Recarga ONFLY ou Fundo Fixo (formulário próprio — data de vencimento, valor total,
        PIX para depósito e anexo opcional; passa pela aprovação normal de nível 1/2, mas
        sem etapa de compra nem comprovante de pagamento do Financeiro)
      </label>
      <label className="field-inline">
        <input
          name="entraNoFundoFixo"
          type="checkbox"
          defaultChecked={defaultValues?.entraNoFundoFixo}
        />
        Entra no controle de fundo fixo como recarga (cada solicitação paga desse tipo soma no
        saldo do fundo fixo — ex.: Recarga Fundo Fixo; não marque na Recarga ONFLY)
      </label>
      <label className="field-inline">
        <input
          name="adiantamentoIndustrial"
          type="checkbox"
          defaultChecked={defaultValues?.adiantamentoIndustrial}
        />
        É Adiantamento para Compras Industriais (formulário próprio — fornecedor, CNPJ,
        valor, data de vencimento, nº do pedido, descrição e cotação opcional; passa pela
        aprovação normal de nível 1/2, sem etapa de compra, mas exige comprovante de
        pagamento do Financeiro)
      </label>
      <button type="submit" className="btn-primary">
        {submitLabel}
      </button>
    </form>
  );
}
