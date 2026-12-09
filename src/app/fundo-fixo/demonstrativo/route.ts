import { getFinanceiroUsuario } from "@/lib/admin/guard";
import { obterDemonstrativoRecarga } from "@/lib/fundo-fixo";
import { gerarPdfDemonstrativoRecarga } from "@/lib/fundo-fixo-pdf";

// Prévia do demonstrativo que vai anexado à solicitação de recarga (link
// "Ver prévia do demonstrativo" em /fundo-fixo). Só Financeiro. Sem valor
// nem vencimento — esses só existem quando a recarga é de fato pedida.
export async function GET() {
  const usuario = await getFinanceiroUsuario();
  if (!usuario) {
    return new Response("Acesso restrito ao Financeiro.", { status: 403 });
  }

  const pdf = await gerarPdfDemonstrativoRecarga(await obterDemonstrativoRecarga(), {
    solicitante: usuario.nome,
    geradoEm: new Date(),
  });

  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="previa-demonstrativo-fundo-fixo.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
