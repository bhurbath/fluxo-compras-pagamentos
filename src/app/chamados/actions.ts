"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withFinanceiro } from "@/lib/admin/guard";
import { comUsuarioAutenticado } from "@/lib/require-usuario";
import { redirectComErro } from "@/lib/redirect-with-error";
import { toFriendlyError } from "@/lib/prisma-errors";
import { abrirChamado, responderChamado } from "@/lib/chamados";

export const abrirChamadoAction = comUsuarioAutenticado(async (usuario, formData: FormData) => {
  let numero: number;
  try {
    const chamado = await abrirChamado(
      {
        tipo: String(formData.get("tipo") ?? ""),
        titulo: String(formData.get("titulo") ?? ""),
        descricao: String(formData.get("descricao") ?? ""),
        pagina: String(formData.get("pagina") ?? ""),
      },
      usuario
    );
    numero = chamado.numero;
  } catch (error) {
    redirectComErro("/chamados/novo", toFriendlyError(error));
  }

  revalidatePath("/chamados");
  redirect(`/chamados?aberto=${numero}`);
});

export const responderChamadoAction = withFinanceiro(
  async (usuario, id: string, formData: FormData) => {
    try {
      await responderChamado(id, String(formData.get("resposta") ?? ""), usuario);
    } catch (error) {
      redirectComErro("/chamados/log", toFriendlyError(error));
    }

    revalidatePath("/chamados/log");
    redirect("/chamados/log");
  }
);
