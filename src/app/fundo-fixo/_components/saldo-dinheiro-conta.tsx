"use client";

import { useState } from "react";

// Dentro do formulário "Solicitar recarga" (ver /fundo-fixo): quem pede
// informa quanto do saldo está em dinheiro; o resto do saldo projetado está
// em conta. O cálculo aqui é só para mostrar na hora — o servidor refaz a
// conta ao criar a solicitação (ver solicitarRecargaFundoFixo).
export function SaldoDinheiroConta({ saldoProjetadoCentavos }: { saldoProjetadoCentavos: number }) {
  const [dinheiro, setDinheiro] = useState("");
  const dinheiroCentavos = Math.round(Number(dinheiro.replace(",", ".")) * 100);
  const valido = dinheiro.trim() !== "" && Number.isFinite(dinheiroCentavos);
  const emContaCentavos = saldoProjetadoCentavos - (valido ? dinheiroCentavos : 0);
  const reais = (c: number) =>
    (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  return (
    <>
      <label className="field" style={{ minWidth: "9rem" }}>
        Saldo em dinheiro (R$)
        <input
          type="number"
          name="saldoDinheiro"
          required
          step="0.01"
          inputMode="decimal"
          value={dinheiro}
          onChange={(e) => setDinheiro(e.target.value)}
          className="input-field"
        />
      </label>
      <div className="field" style={{ minWidth: "9rem" }}>
        Valor em conta
        <output
          className="input-field"
          style={{
            fontVariantNumeric: "tabular-nums",
            background: "var(--panel-2)",
            color: emContaCentavos < 0 ? "var(--danger)" : undefined,
          }}
          title="Saldo projetado menos o saldo em dinheiro"
        >
          {valido ? reais(emContaCentavos) : "—"}
        </output>
      </div>
    </>
  );
}
