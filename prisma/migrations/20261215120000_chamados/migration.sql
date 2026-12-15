-- Chamados de melhoria/problema (/chamados). Ver src/lib/chamados.ts.

-- CreateEnum
CREATE TYPE "TipoChamado" AS ENUM ('MELHORIA', 'PROBLEMA');

-- CreateEnum
CREATE TYPE "StatusChamado" AS ENUM ('ABERTO', 'RESPONDIDO');

-- CreateTable
CREATE TABLE "chamados" (
    "id" TEXT NOT NULL,
    "numero" SERIAL NOT NULL,
    "tipo" "TipoChamado" NOT NULL,
    "titulo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "pagina" TEXT,
    "status" "StatusChamado" NOT NULL DEFAULT 'ABERTO',
    "solicitanteId" TEXT NOT NULL,
    "resposta" TEXT,
    "respondidoPorId" TEXT,
    "respondidoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chamados_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chamados_numero_key" ON "chamados"("numero");

-- AddForeignKey
ALTER TABLE "chamados" ADD CONSTRAINT "chamados_solicitanteId_fkey" FOREIGN KEY ("solicitanteId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chamados" ADD CONSTRAINT "chamados_respondidoPorId_fkey" FOREIGN KEY ("respondidoPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Mesma regra das demais tabelas do app (ver 20261127180000_rls_bloqueia_api_publica):
-- nenhum acesso pela API pública do Supabase; o app acessa como dono.
ALTER TABLE "chamados" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "chamados" FROM anon, authenticated;
REVOKE ALL ON SEQUENCE "chamados_numero_seq" FROM anon, authenticated;
