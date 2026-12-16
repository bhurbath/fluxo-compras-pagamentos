@AGENTS.md

# Decisões do projeto (Sistema de Compras)

Combinados com a dona do projeto. Valem para qualquer agente (Claude, Codex etc.). Documentação geral: `README-Sistema-de-Compras.md` e `SETUP.md`.

## Forma de trabalhar

- **Nunca fazer `git push` sem confirmação explícita** da dona do projeto, a cada envio. Depois do push, confirmar o deploy pelo status do commit no GitHub (`pending` → `success`), ver README seção 9.
- **Migrações:** o schema `public` é produção. Migração que só acrescenta (tabela/coluna nova) é aplicada com `npx prisma migrate deploy` **antes** do push; remoção/renomeação segue as duas etapas da seção 7 do README.
- **Uma ferramenta por vez no projeto.** Claude e Codex não trabalham ao mesmo tempo nos mesmos arquivos. Antes de começar, conferir `git status` e se há alguma execução de testes em andamento.
- **Nunca rodar duas suítes de testes ao mesmo tempo:** todas usam o mesmo schema `test` e truncam as tabelas a cada teste, então execuções simultâneas geram falhas falsas (ex.: violação de chave estrangeira).
- Mudou `src/lib/workflow.ts` → rodar a suíte completa (~20 min) em segundo plano, gravando num arquivo, antes do commit.
- **Commitar só os arquivos da tarefa.** `README-Sistema-de-Compras.md` e `docs/seguranca/diagnostico-pos-correcao-2026-11-28.md` ficam fora dos commits até a dona decidir o contrário.
- Commits em português, no estilo `feat:` / `fix:` / `chore:`.

## Regras de negócio decididas

- **Diretor dispensa aprovação (nov/2026):** quem é diretor de pelo menos um departamento (cadastro em `/admin/departamentos`) tem a solicitação aprovada no envio e segue direto para compra ou pagamento, em qualquer departamento. Escolha deliberada: regra automática por cargo, **não** uma marcação por pessoa. Para diretor, a alçada não é consultada. Implementação: `resolverEstadoInicial` em `src/lib/workflow.ts`.
- **SLA Registro Financeiro em dias úteis (nov/2026):** desconta sábados, domingos, feriados nacionais e Carnaval (segunda e terça), mais Sexta-feira Santa e Corpus Christi, calculados no código pela Páscoa (`src/lib/dias-uteis.ts`, `msUteisEntre`). Usa o horário de Brasília (UTC-3 fixo) e conta 24h por dia útil, sem horário de expediente. **Não** há cadastro de feriados (municipais/estaduais ficam de fora). As demais tabelas do SLA continuam em tempo corrido.
- O prazo mínimo de **5 dias úteis** do vencimento em "Compras pelo solicitante" (`adicionarDiasUteis`) **continua ignorando feriados**: só fins de semana. Mudar só se a dona pedir.
- **Links de comprovante por e-mail valem 30 dias** (`DIAS_VALIDADE_LINK_COMPROVANTE`).
- **Saldo do adiantamento (dez/2026):** em "Compras pelo solicitante" com Adiantamento, o solicitante informa o saldo junto com a NF; o Financeiro paga na mesma solicitação, **sem nova aprovação**. `valor` continua sendo o adiantamento; tela e CSV mostram Saldo e Valor total.
- **Lembrete de aprovação pendente (dez/2026):** após **3 dias corridos** na fila do responsável/diretor, e-mail-resumo ao aprovador com **cópia ao solicitante**, repetido **todo dia útil** (8h, cron do Vercel em `vercel.json`) até a decisão. Exige a variável `CRON_SECRET` no Vercel. Implementação: `src/lib/alertas-aprovacao.ts`.
- **Filtros de consulta (dez/2026):** Consultar, Meu departamento e Exportar CSV filtram também por empresa e por trecho de descrição, fornecedor e nome do solicitante (`src/lib/filtros-consulta.ts`).

## Manual do sistema (`/ajuda`)

- Conteúdo em `src/app/ajuda/_components/manual-ajuda.tsx`, escrito à mão com os rótulos exatos da tela. **Quando uma regra ou o texto de um botão mudar, atualizar o manual no mesmo commit.**
- Os valores das faixas de alçada não são citados no manual, para ele não desatualizar quando o Financeiro mudar as faixas.
- `tests/manual-ajuda.test.ts` falha se surgir um status sem explicação no manual ou se o índice apontar para uma seção que não existe.

## Chamados de melhoria e problema (`/chamados`, dez/2026)

- Botão fixo "Melhoria ou problema?" em todas as telas de quem está logado. Cada chamado é numerado (#N) e o TI recebe um e-mail na hora.
- Destinatário padrão: `ti@aromarketing.com.br`; dá para trocar pela variável `EMAIL_CHAMADOS` no Vercel, sem mudar código.
- Cada pessoa acompanha os seus em `/chamados`. O **Financeiro** vê todos e responde em `/chamados/log`; a resposta vai por e-mail para quem abriu.
- Comunicado aos colaboradores já redigido (15/12/2026); o envio fica com a dona do projeto.
