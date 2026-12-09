"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withFinanceiro } from "@/lib/admin/guard";
import { redirectComErro } from "@/lib/redirect-with-error";
import { toFriendlyError } from "@/lib/prisma-errors";
import { criarLancamentoFundoFixo, excluirLancamentoFundoFixo } from "@/lib/fundo-fixo";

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
