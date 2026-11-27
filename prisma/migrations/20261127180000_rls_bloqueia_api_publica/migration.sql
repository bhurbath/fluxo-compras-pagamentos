-- Fecha o acesso pela API de dados do Supabase (PostgREST/GraphQL) às tabelas
-- do app. Ver docs/seguranca/proposta-rls-2026-11-27.md.
--
-- O app nunca usa os papéis anon/authenticated: conecta como postgres (dono
-- das tabelas, BYPASSRLS) via Prisma e usa service_role (BYPASSRLS) no
-- Storage. A autorização por perfil (solicitante, gestor, comprador,
-- Financeiro) é feita no próprio app. Por isso a regra para anon e
-- authenticated é negar tudo: RLS ligado SEM políticas + permissões
-- removidas. Sem FORCE ROW LEVEL SECURITY, para o dono continuar com acesso.
--
-- Reversão: ver a seção 6 do documento acima.

-- 1) RLS ligado nas 13 tabelas (sem políticas = anon/authenticated não veem linha nenhuma).
ALTER TABLE "usuarios"                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "departamentos"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "faixas_alcada"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tipos_compra"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "matriz_comprador"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "centros_custo"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "centros_resultado"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contas_contabeis"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "empresas"                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "categorias_despesa_pessoal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "solicitacoes"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "solicitacao_historico"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations"         ENABLE ROW LEVEL SECURITY;

-- 2) Segunda camada: sem permissão nenhuma para anon/authenticated.
REVOKE ALL ON
  "usuarios", "departamentos", "faixas_alcada", "tipos_compra", "matriz_comprador",
  "centros_custo", "centros_resultado", "contas_contabeis", "empresas",
  "categorias_despesa_pessoal", "solicitacoes", "solicitacao_historico", "_prisma_migrations"
FROM anon, authenticated;

-- 3) Tabelas, sequências e funções NOVAS criadas pelo postgres (as migrations
-- do app) não nascem mais expostas. current_schema() para valer tanto em
-- public quanto no schema "test" dos testes automatizados.
DO $$
BEGIN
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON TABLES FROM anon, authenticated', current_schema());
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM anon, authenticated', current_schema());
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON FUNCTIONS FROM anon, authenticated', current_schema());
END $$;
