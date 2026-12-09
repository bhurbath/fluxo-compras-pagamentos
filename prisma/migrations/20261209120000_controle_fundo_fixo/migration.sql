-- Controle de fundo fixo (/fundo-fixo, só Financeiro). Ver src/lib/fundo-fixo.ts.

-- 1) Marca quais tipos de compra contam como recarga do fundo fixo.
ALTER TABLE "tipos_compra" ADD COLUMN "entraNoFundoFixo" BOOLEAN NOT NULL DEFAULT false;

-- 2) Lançamentos manuais: saldo inicial e ajustes (valor com sinal).
CREATE TABLE "fundo_fixo_lancamentos" (
    "id" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "descricao" TEXT NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "criadoPorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fundo_fixo_lancamentos_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "fundo_fixo_lancamentos" ADD CONSTRAINT "fundo_fixo_lancamentos_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Mesma regra das demais tabelas do app (ver 20261127180000_rls_bloqueia_api_publica):
-- nenhum acesso pela API pública do Supabase; o app acessa como dono.
ALTER TABLE "fundo_fixo_lancamentos" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "fundo_fixo_lancamentos" FROM anon, authenticated;

-- 3) Separa "Recarga ONFLY / Fundo Fixo" em dois tipos. Só tem efeito onde o
-- tipo antigo existe (produção); nos demais bancos não faz nada.
--    - o tipo antigo passa a se chamar "Recarga ONFLY";
--    - um tipo novo "Recarga Fundo Fixo", com as mesmas configurações, entra
--      no controle de fundo fixo;
--    - as recargas já feitas que NÃO foram por PIX copia-e-cola (o payload
--      de PIX copia-e-cola sempre começa com "000201") eram do fundo fixo e
--      passam para o tipo novo. As por copia-e-cola eram ONFLY e ficam.
DO $$
DECLARE
  tipo_antigo TEXT;
  tipo_novo   TEXT := 'tc_' || replace(gen_random_uuid()::text, '-', '');
BEGIN
  SELECT "id" INTO tipo_antigo FROM "tipos_compra" WHERE "nome" = 'Recarga ONFLY / Fundo Fixo';
  IF tipo_antigo IS NULL THEN
    RETURN;
  END IF;

  UPDATE "tipos_compra" SET "nome" = 'Recarga ONFLY', "atualizadoEm" = CURRENT_TIMESTAMP
  WHERE "id" = tipo_antigo;

  INSERT INTO "tipos_compra" (
    "id", "nome", "criadoEm", "atualizadoEm", "compradorEhSolicitante", "despesaPessoal",
    "exigePrevisaoChegada", "dispensaFornecedorForma", "empresaFixaId", "rdv", "caixaInterno",
    "fundoFixo", "adiantamentoIndustrial", "entraNoFundoFixo"
  )
  SELECT
    tipo_novo, 'Recarga Fundo Fixo', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, "compradorEhSolicitante",
    "despesaPessoal", "exigePrevisaoChegada", "dispensaFornecedorForma", "empresaFixaId", "rdv",
    "caixaInterno", "fundoFixo", "adiantamentoIndustrial", true
  FROM "tipos_compra" WHERE "id" = tipo_antigo;

  UPDATE "solicitacoes" SET "tipoCompraId" = tipo_novo
  WHERE "tipoCompraId" = tipo_antigo
    AND coalesce("dadosPagamento", '') NOT LIKE '000201%';
END $$;
