"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Botão fixo no canto da tela, em todas as páginas de quem está logado (ver
// layout.tsx): abre um chamado de melhoria ou problema já sabendo em qual
// tela a pessoa estava. Some nas próprias telas de chamado.
export function BotaoChamado() {
  const pathname = usePathname();
  if (pathname.startsWith("/chamados")) return null;

  return (
    <Link
      href={`/chamados/novo?pagina=${encodeURIComponent(pathname)}`}
      className="btn-secondary"
      title="Sugerir uma melhoria ou informar um problema"
      style={{
        position: "fixed",
        right: "1.25rem",
        bottom: "1.25rem",
        zIndex: 50,
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.12)",
        background: "var(--panel)",
        fontSize: "0.85rem",
      }}
    >
      Melhoria ou problema?
    </Link>
  );
}
