import type { Metadata } from "next";
import { Montserrat, Work_Sans } from "next/font/google";
import "./globals.css";
import { auth } from "@/lib/auth";
import { BotaoChamado } from "./_components/botao-chamado";

const montserrat = Montserrat({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700"],
});

const workSans = Work_Sans({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Fluxo de Compras e Pagamentos",
  description: "Solicitação, aprovação e pagamento de compras — Smell It / aromarketing",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Só quem está logado vê o botão de chamado (ver BotaoChamado).
  const session = await auth();
  return (
    <html
      lang="pt-BR"
      className={`${montserrat.variable} ${workSans.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        {session?.user && <BotaoChamado />}
      </body>
    </html>
  );
}
