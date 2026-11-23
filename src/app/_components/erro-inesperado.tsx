"use client";

// Shared body for every route segment's error.tsx boundary — Next.js
// requires error.tsx itself to exist per segment that needs one, but the
// content doesn't need to be reimplemented at each.
//
// codigo: o `digest` que o Next.js gera para o erro em produção — o mesmo
// código aparece junto do erro completo em Vercel > Logs, então quem reportar
// o problema pode mandar esse código para achar a causa.
export function ErroInesperado({ reset, codigo }: { reset: () => void; codigo?: string }) {
  return (
    <div className="shell" style={{ justifyContent: "center" }}>
      <div className="panel flex flex-col items-center gap-4" style={{ maxWidth: "24rem" }}>
        <p>Ocorreu um erro inesperado.</p>
        {codigo && <p className="muted-xs">Código do erro: {codigo}</p>}
        <button onClick={() => reset()} className="btn-secondary">
          Tentar de novo
        </button>
      </div>
    </div>
  );
}
