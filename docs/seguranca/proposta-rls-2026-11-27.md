# Proposta de correção — "RLS Disabled in Public" (Supabase)

**Data da análise:** 27/11/2026
**Status:** aprovada e **aplicada em 27/11/2026**, pela migration `20261127180000_rls_bloqueia_api_publica`:
- schema `test`: aplicada, e a suíte completa passou (391/391);
- produção: aplicada. As 13 tabelas de `public` estão com RLS ligado, sem acesso de `anon`/`authenticated`, e o app continua lendo como `postgres`.

O teste de leitura anônima (itens 4.1/4.5) e a conferência de `flagFinanceiro` (item 5) **não foram feitos**, porque não foram autorizados.

## 1. O que foi verificado

Todas as consultas rodaram numa transação **somente leitura**, apenas sobre o catálogo do Postgres (permissões, RLS e políticas). Nenhum dado de solicitação foi lido e nenhum acesso anônimo foi testado.

### A 13ª tabela

É a **`usuarios`**, com 20 linhas: nome, e-mail, id do Microsoft Entra, departamento e a flag `flagFinanceiro`, que dá acesso de Financeiro dentro do sistema.

### Situação atual das 13 tabelas do schema `public`

| Item | Situação |
|---|---|
| RLS | **desativado** nas 13 tabelas |
| Políticas RLS | nenhuma |
| Permissões de `anon` e `authenticated` | **SELECT, INSERT, UPDATE, DELETE, TRUNCATE** em todas as 13 |
| Permissões padrão (default ACL) do schema `public` | dão as mesmas permissões a `anon` e `authenticated` em **toda tabela nova**: uma migration futura nasce exposta |
| Volume | `solicitacoes` ≈ 506, `solicitacao_historico` ≈ 2.703, `usuarios` = 20, cadastros |
| Schema `test` (testes automatizados) | **não exposto**: `anon` não tem acesso |
| Bucket `anexos-solicitacoes` | **privado** e sem políticas para `anon` em `storage.objects`: anexos protegidos |
| Supabase Auth (`auth.users`) | 0 usuários: o papel `authenticated` nunca é usado pelo sistema |
| Funções em `public` executáveis por `anon` | nenhuma |
| Realtime | nenhuma tabela publicada |

### Como o sistema acessa o banco

| Caminho | Papel no Postgres | RLS se aplica? |
|---|---|---|
| Prisma (Server Actions e páginas, no servidor da Vercel) via `DATABASE_URL` | `postgres` (dono das tabelas, `BYPASSRLS = true`) | **Não** |
| Supabase Storage (upload e URLs assinadas), no servidor, com `SUPABASE_SERVICE_ROLE_KEY` | `service_role` (`BYPASSRLS = true`) | **Não** |
| Navegador | nunca fala com o Supabase diretamente; não há chave do Supabase em `NEXT_PUBLIC_*` | — |

**Conclusão:** o sistema **não usa** os papéis `anon` e `authenticated`. As permissões deles são sobra do padrão do Supabase, não uma necessidade do app.

## 2. O que pode estar acessível sem autorização

A **API de dados do Supabase** (REST/PostgREST em `https://<projeto>.supabase.co/rest/v1/…`, e GraphQL) usa o papel `anon` para quem apresenta a **chave anon/publishable** do projeto. Com RLS desligado e as permissões acima, **quem tiver essa chave consegue, sem login**:

- **Ler tudo:** solicitações (valores, fornecedores, CNPJ/CPF, **dados de pagamento como chave PIX e dados bancários**, descrições), histórico, usuários (nomes e e-mails) e cadastros.
- **Alterar e apagar:** por exemplo, trocar os dados de pagamento de uma solicitação, apagar registros ou **marcar qualquer usuário como Financeiro** (`flagFinanceiro = true`), o que dá a essa pessoa poderes de Financeiro dentro do app.

**Qual a probabilidade?**
- O app não distribui a chave anon. Ela não está no código nem no navegador. Mas o Supabase trata essa chave como **pública por design**: ela fica no painel para qualquer membro do projeto, e é comum ela ser copiada para outras ferramentas. A proteção de verdade deveria ser o RLS e as permissões, não o sigilo da chave.
- O endereço do projeto (`<ref>.supabase.co`) **é conhecido de todos os usuários**, porque aparece nas URLs assinadas dos anexos (na página e nos e-mails de comprovante).
- **Não há confirmação de acesso indevido.** Isso só pode ser verificado nos logs da API no painel. Veja o item 5: a retenção desses logs é curta.

**Gravidade: alta.** Leitura de dados financeiros e pessoais, e possibilidade de fraude (trocar o PIX de um pagamento) e de ganho de privilégio (`flagFinanceiro`).

## 3. Proposta de correção

### Princípio

A autorização por perfil (solicitante, responsável, diretor, comprador, Financeiro) **já é feita no app**, em cada Server Action e página, com base no login do Microsoft Entra. O banco não sabe quem é cada pessoa: os usuários não existem no Supabase Auth, e o app sempre conecta como `postgres`. Por isso:

- **Não proponho políticas RLS por perfil.** Elas não teriam a quem se aplicar, porque nenhum usuário do sistema chega ao banco como `anon` ou `authenticated`. Políticas abertas (ex.: "anon pode ler") seriam justamente a falha que queremos fechar.
- A regra certa para `anon` e `authenticated` é **negar tudo**: RLS ligado sem nenhuma política, e as permissões removidas.

### Por perfil de acesso ao banco

| Papel | Hoje | Depois | Motivo |
|---|---|---|---|
| `postgres` (app via Prisma; migrations) | acesso total | **igual** (dono das tabelas + `BYPASSRLS`) | o app continua funcionando sem mudança de código |
| `service_role` (Storage no servidor) | acesso total | **igual** (`BYPASSRLS`) | uploads e URLs assinadas continuam |
| `anon` (API pública com a chave anon) | CRUD total | **nenhum acesso** | não é usado pelo sistema |
| `authenticated` (usuários do Supabase Auth) | CRUD total | **nenhum acesso** | não existem usuários no Supabase Auth |
| Perfis do app (solicitante, gestor, comprador, Financeiro) | regras no código | **igual** | autorização continua no app, como hoje |

### Mudanças propostas (SQL)

Seriam aplicadas como **uma migration do Prisma**, para ficar versionada e valer também para o schema `test`, rodando `npx prisma migrate deploy` manualmente. O build da Vercel **não** aplica migrations, então nada entra sozinho.

```sql
-- 1) Liga o RLS nas 13 tabelas. Sem políticas = anon/authenticated não veem nenhuma linha.
--    NÃO usa FORCE: o dono (postgres) e o service_role continuam com acesso normal.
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

-- 2) Segunda camada: remove as permissões de anon/authenticated nessas tabelas.
REVOKE ALL ON
  "usuarios", "departamentos", "faixas_alcada", "tipos_compra", "matriz_comprador",
  "centros_custo", "centros_resultado", "contas_contabeis", "empresas",
  "categorias_despesa_pessoal", "solicitacoes", "solicitacao_historico", "_prisma_migrations"
FROM anon, authenticated;

-- 3) Impede que tabelas, sequências e funções NOVAS criadas pelo postgres nasçam expostas.
DO $$
BEGIN
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON TABLES FROM anon, authenticated', current_schema());
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM anon, authenticated', current_schema());
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON FUNCTIONS FROM anon, authenticated', current_schema());
END $$;
```

Observações:
- O item 3 cobre só objetos criados pelo `postgres`, que é o caso das migrations do app. As permissões padrão do `supabase_admin` ficam como estão: o app não cria objetos com esse papel.
- Nenhuma mudança no código do app, nas variáveis de ambiente ou nas chaves.
- **Não proponho rotacionar o JWT secret.** Isso trocaria também a `SUPABASE_SERVICE_ROLE_KEY` e derrubaria os anexos até atualizar a Vercel. Se os logs (item 5) mostrarem acesso indevido, aí sim vale planejar a rotação.

### Ajuste opcional no painel (você faz, recomendado)

Como o app não usa a API de dados, dá para **tirar o schema `public` da API** em Project Settings → Data API ("Exposed schemas"), ou desligar a Data API. É uma camada extra, independente do SQL acima. **Antes, confirme que nenhuma outra ferramenta da empresa usa essa API**, por exemplo um Power BI ou uma automação conectada ao Supabase.

## 4. Plano de testes

**Antes de aplicar (opcional, precisa da sua autorização):**
1. Confirmar a exposição com uma leitura anônima mínima: `GET /rest/v1/usuarios?select=id&limit=1` com a chave anon. Esperado hoje: **200** com um id.

**Aplicação:**
2. Aplicar primeiro no schema **`test`** (`npm run db:migrate:test`) e rodar a suíte completa (`npm test`, ~30 min). Esperado: tudo verde. Os testes usam o mesmo papel `postgres` do app.
3. Aplicar em produção (`npx prisma migrate deploy`), de preferência fora do horário de pico.

**Depois de aplicar:**
4. Repetir a consulta de catálogo (somente leitura): `rls = true` nas 13 tabelas e **nenhuma** permissão de `anon`/`authenticated`.
5. Repetir a leitura anônima do item 1. Esperado: **401/permission denied**, ou lista vazia.
6. Security Advisor do Supabase: **0 erros** "RLS Disabled in Public".
7. Teste de fumaça no app em produção, com um usuário comum e um do Financeiro:
   - login e listagem "Minhas solicitações";
   - criar rascunho, editar, **enviar**, com e sem anexo;
   - aprovar e rejeitar (responsável/diretor);
   - confirmar compra e enviar para pagamento com nota fiscal;
   - registrar pagamento e anexar comprovante (Financeiro);
   - abrir um anexo (URL assinada);
   - relatório de SLA, consulta, exportação CSV e cadastros em /admin.
8. Conferir os logs da Vercel na primeira hora: nenhum erro `permission denied`/`42501`.

## 5. Verificação de acesso indevido (recomendado, antes de tudo)

Como `anon` podia **escrever**, vale checar:
- **Logs da API** no painel (Logs → API/Edge), filtrando por `/rest/v1/` e `/graphql/v1/`. O app nunca usa esses caminhos, então **qualquer** requisição ali é suspeita. A retenção é curta no plano gratuito (cerca de 1 dia), então olhe o quanto antes.
- **Usuários com `flagFinanceiro = true`:** conferir se são exatamente as pessoas esperadas. Posso fazer essa consulta, só leitura, se você quiser.
- **Dados de pagamento:** em caso de suspeita, conferir as chaves PIX/dados bancários das solicitações aguardando pagamento antes de pagar.

## 6. Como reverter

A reversão deixa o banco **exatamente como está hoje** (RLS desligado e permissões de volta). Só faz sentido se algo no app quebrar, o que não é esperado, porque o app não depende de `anon`/`authenticated`. Basta rodar no SQL Editor do Supabase:

```sql
ALTER TABLE "usuarios"                   DISABLE ROW LEVEL SECURITY;
ALTER TABLE "departamentos"              DISABLE ROW LEVEL SECURITY;
ALTER TABLE "faixas_alcada"              DISABLE ROW LEVEL SECURITY;
ALTER TABLE "tipos_compra"               DISABLE ROW LEVEL SECURITY;
ALTER TABLE "matriz_comprador"           DISABLE ROW LEVEL SECURITY;
ALTER TABLE "centros_custo"              DISABLE ROW LEVEL SECURITY;
ALTER TABLE "centros_resultado"          DISABLE ROW LEVEL SECURITY;
ALTER TABLE "contas_contabeis"           DISABLE ROW LEVEL SECURITY;
ALTER TABLE "empresas"                   DISABLE ROW LEVEL SECURITY;
ALTER TABLE "categorias_despesa_pessoal" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "solicitacoes"               DISABLE ROW LEVEL SECURITY;
ALTER TABLE "solicitacao_historico"      DISABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations"         DISABLE ROW LEVEL SECURITY;

GRANT ALL ON
  "usuarios", "departamentos", "faixas_alcada", "tipos_compra", "matriz_comprador",
  "centros_custo", "centros_resultado", "contas_contabeis", "empresas",
  "categorias_despesa_pessoal", "solicitacoes", "solicitacao_historico", "_prisma_migrations"
TO anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES    TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated;
```

Depois, criar uma migration de reversão no repositório para o histórico do Prisma continuar batendo com o banco. A reversão é segura de rodar mais de uma vez e não mexe em nenhum dado.

## 7. O que preciso de você

1. **Aprovação** para criar a migration e aplicar: primeiro em `test`, depois em produção.
2. Se autoriza o **teste de leitura anônima** (item 4.1 e 4.5), que usa a chave anon do painel.
3. Se quer que eu confira os **usuários com `flagFinanceiro`** (item 5).
