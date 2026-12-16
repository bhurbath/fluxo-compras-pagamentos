import { NextRequest } from "next/server";
import { enviarAlertasAprovacao } from "@/lib/alertas-aprovacao";

// Chamada pelo agendamento do Vercel (vercel.json, "crons") todo dia de
// semana às 8h de Brasília. O Vercel envia "Authorization: Bearer
// <CRON_SECRET>" quando a variável CRON_SECRET existe no projeto — sem ela
// configurada a rota recusa tudo, para ninguém disparar e-mails em massa
// pela URL pública. Feriados são filtrados dentro de enviarAlertasAprovacao.
export async function GET(request: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return new Response("Não autorizado.", { status: 401 });
  }

  const resultado = await enviarAlertasAprovacao();
  return Response.json(resultado);
}
