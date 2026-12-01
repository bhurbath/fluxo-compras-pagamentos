import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUsuarioAutenticado } from "@/lib/require-usuario";
import { ManualAjuda } from "./_components/manual-ajuda";

// Exige login só porque o sistema é interno — o manual não depende de papel,
// todo mundo vê todas as seções.

export const metadata: Metadata = {
  title: "Ajuda — Fluxo de Compras e Pagamentos",
};

export default async function AjudaPage() {
  const usuario = await getUsuarioAutenticado();
  if (!usuario) {
    redirect("/");
  }
  return <ManualAjuda />;
}
