"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withFinanceiro } from "@/lib/admin/guard";
import { redirectComErro } from "@/lib/redirect-with-error";
import { toFriendlyError } from "@/lib/prisma-errors";
import { criarLancamentoFundoFixo, excluirLancamentoFundoFixo } from "@/lib/fundo-fixo";
import { solicitarRecargaFundoFixo } from "@/lib/fundo-fixo-recarga";

// Saldo inicial e ajustes do controle de fundo fixo (ver src/lib/fundo-fixo.ts).
export const criarLancamentoFundoFixoAction = withFinanceiro(
  async (usuario, formData: FormData) => {
    try {
      await criarLancamentoFundoFixo(
        {
          data: String(formData.get("data") ?? ""),
          descricao: String(formData.get("descricao") ?? ""),
          valor: String(formData.get("valor") ?? ""),
          sentido: formData.get("sentido") === "saida" ? "saida" : "entrada",
        },
        usuario.id
      );
    } catch (error) {
      redirectComErro("/fundo-fixo", toFriendlyError(error));
    }

    revalidatePath("/fundo-fixo");
    redirect("/fundo-fixo");
  }
);

// Botão "Solicitar recarga": cria a solicitação de recarga já com o
// demonstrativo anexado e envia para aprovação (ver
// src/lib/fundo-fixo-recarga.ts). Leva para a página da solicitação criada.
export const solicitarRecargaFundoFixoAction = withFinanceiro(
  async (usuario, formData: FormData) => {
    let resultado: Awaited<ReturnType<typeof solicitarRecargaFundoFixo>>;
    try {
      resultado = await solicitarRecargaFundoFixo(
        {
          valor: String(formData.get("valor") ?? ""),
          dataVencimento: String(formData.get("dataVencimento") ?? ""),
          pix: String(formData.get("pix") ?? ""),
          empresaId: String(formData.get("empresaId") ?? ""),
          saldoDinheiro: String(formData.get("saldoDinheiro") ?? ""),
        },
        usuario
      );
    } catch (error) {
      redirectComErro("/fundo-fixo", toFriendlyError(error));
    }

    revalidatePath("/fundo-fixo");
    if (resultado.erroEnvio) {
      // Criada, mas ficou em rascunho: a página dela mostra o motivo e
      // permite corrigir e enviar.
      redirectComErro(`/solicitacoes/${resultado.solicitacaoId}`, new Error(resultado.erroEnvio));
    }
    redirect(`/solicitacoes/${resultado.solicitacaoId}`);
  }
);

export const excluirLancamentoFundoFixoAction = withFinanceiro(
  // formData só para casar com a assinatura que ExcluirButton espera.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async (usuario, id: string, _formData: FormData) => {
    try {
      await excluirLancamentoFundoFixo(id, usuario.id);
    } catch (error) {
      redirectComErro("/fundo-fixo", toFriendlyError(error));
    }

    revalidatePath("/fundo-fixo");
    redirect("/fundo-fixo");
  }
);
