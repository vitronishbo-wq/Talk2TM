# CHECKIN-LIVE-RUNBOOK — Verificação em Runtime de `SEC-001-F07` (`activity-checkin`)

> **Escopo:** procedimento de verificação em runtime da Edge Function `supabase/functions/activity-checkin`, do rate limit persistente em Postgres (`20261230_activity_checkin_ratelimit.sql`) e da escrita privilegiada no Firestore via service account.
> **Estado atual dos gates:** **`SEC-001: DONE / PASS`** · **`SEC-001-F07: DONE / PASS`** *(validado em produção via Run `#20` / `2268f54` em `doc/audits/VALIDATION.md §18`)* · **`INF-CI-AUTO: DONE (LOCAL) · AGUARDANDO PUSH`** · **`Implementação funcional: LOCKED`**.

## 1. Histórico e Diagnóstico Confirmado

- **Falha anterior de auth (`auth/invalid-credential` + secrets vazios):**
  - Nenhum workflow usa `environment:`; todos os secrets são **repository-level** (`Settings > Secrets and variables > Actions`).
  - `firebase-deploy.yml` e `reset-accounts.yml` usam **`secrets.FIREBASE_SERVICE_ACCOUNT`**, enquanto a versão antiga de `verify_live_checkin` lia apenas `secrets.FIREBASE_SERVICE_ACCOUNT_JSON`.
  - O script `tests/verify-live-checkin.ts` usa Custom Tokens RS256 (`createCustomToken` + `signInWithCustomToken`), valida `serviceAccount.project_id === clientConfig.projectId` e limpa contas, docs Firestore e linhas de rate limit no `finally`.
- **Falha funcional posterior em produção (`HTTP 500` vazio — corrigida e encerrada em `#19`/`#20`):**
  - Run `act_live_ck_e49652d7-9ed2-43b1-9aa8-bc62ce983bc7` (`2026-12-31T02:37:51.581Z`): autenticação, rate limit, bloqueio de escrita direta e limpeza passaram; apenas `valid_checkin` devolveu `HTTP 500` sem body.
  - Causa raiz confirmada e corrigida em `supabase/functions/activity-checkin/index.ts` (`.catch()` inexistente em `supabaseAdmin.rpc('reset_activity_checkin_attempts', ...)`, endurecimento de logs e remoção do wildcard CORS `*.run.app`) e validada `PASS` no Run `#20`.

## 2. Arquitetura Automatizada do Workflow (`.github/workflows/supabase-deploy.yml`)

| Trigger / Input | Jobs executados | Deploy? | Migrations (`db push`)? | Live test? |
|---|---|---|---|---|
| `push` em `main` (`supabase/**` ou este YAML) | `ci_validate` → `deploy_supabase` | **SIM (todas: `activity-checkin` + `dating-photo`)** | **SIM (automático via `supabase db push`)** | **NÃO** |
| `workflow_dispatch` · `action=deploy_all` *(default)* | `ci_validate` → `deploy_supabase` | **SIM (todas)** | **SIM (automático via `supabase db push`)** | **NÃO** |
| `workflow_dispatch` · `action=validate_only` | `ci_validate` | **NÃO** | **NÃO** | **NÃO** |
| `workflow_dispatch` · `action=deploy_function` · `target_function=all\|activity-checkin\|dating-photo` | `ci_validate` → `deploy_supabase` | **SIM (alvo)** | **NÃO** | **NÃO** |
| `workflow_dispatch` · `action=verify_live_checkin` | `verify_live_checkin` *(isolado)* | **NÃO** | **NÃO** | **SIM** |

- **`ci_validate`:** executa `npm run check:governance`, `npm run lint`, `npm test` e verificação `esbuild` de `activity-checkin` e `dating-photo` antes de qualquer deploy.
- **`deploy_supabase`:** exige `needs: ci_validate`; no `push` em `main` (ou `action=deploy_all`) aplica todas as migrations em `supabase/migrations/*.sql` via `supabase db push` e publica automaticamente `activity-checkin` e `dating-photo` com `--no-verify-jwt --use-api --yes`.
- **`verify_live_checkin`:** isolado em `workflow_dispatch` (`action=verify_live_checkin`) para execução sob demanda sem poluir cada push com utilizadores descartáveis em produção.

## 3. Checklist de Secrets (Repository-Level — SEM `environment:`)

Em **GitHub → Settings → Secrets and variables → Actions → Repository secrets**:

- [x] `SUPABASE_ACCESS_TOKEN` e `SUPABASE_PROJECT_REF` *(ou `SUPABASE_URL` / `VITE_PHOTO_STORAGE_ENDPOINT`)*.
- [ ] `SUPABASE_DB_PASSWORD` *(ou `SUPABASE_DB_URL`)* — obrigatório para `supabase db push` automático no `push` em `main`.
- [x] `SUPABASE_URL` — URL do projeto Supabase (ex.: `https://<ref>.supabase.co`).
- [x] `SUPABASE_SERVICE_ROLE_KEY` — chave `service_role` (limpeza de `public.activity_checkin_attempts` no `verify_live_checkin`).
- [x] `FIREBASE_SERVICE_ACCOUNT` *(ou `FIREBASE_SERVICE_ACCOUNT_JSON`)* — JSON da service account com `project_id === "gen-lang-client-0618196986"`.
- [ ] *(Opcional)* `VITE_ACTIVITY_CHECKIN_ENDPOINT` — sobrescreve o endpoint padrão (`https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin`).

Nos **Supabase Edge Function Secrets**:
- `FIREBASE_SERVICE_ACCOUNT_JSON` configurado para `activity-checkin`.

## 4. Fluxo Operacional (`DEC-011` — Zero Passos Manuais Automatizáveis)

1. **`git push` para `main`:** o pipeline valida, aplica todas as migrations SQL (`supabase db push`) e publica `activity-checkin` e `dating-photo` automaticamente.
2. **Contingência / Verificação sob demanda (`workflow_dispatch`):** utilizado apenas quando o trigger automático não cobre (ex.: `action=verify_live_checkin` após alteração de secrets ou incidente em runtime).

## 5. Riscos e Limitações Conhecidos

- **Contrato de teste alinhado:** a asserção em `tests/talk2tm.test.ts:5536–5552` valida o contrato automatizado (`supabase db push`, `SUPABASE_DB_PASSWORD`, deploy de `dating-photo` e `activity-checkin` no `push` em `main`, `default: 'deploy_all'` e `verify_live_checkin` isolado).
- **Operações reais em produção:** `tests/verify-live-checkin.ts` cria contas Auth descartáveis, docs Firestore e linhas em `public.activity_checkin_attempts`, limpando no `finally` em modo fail-loud (`process.exit(1)` em caso de resíduo/erro).
- **Cobertura CORS:** `tests/verify-live-checkin.ts` não envia header `Origin`, logo não valida cabeçalhos CORS de browser.
- **Cancelamento em `firestore.rules`:** a Conta A pode cancelar atividade `confirmed` mesmo após `checkIn.verifiedBy` conter `[uidB]` (desde que `status: 'cancelled'`, `lastEditedByUid: uidA`, `checkIn.verifiedBy: []`, `checkIn.codeHash` rotacionado com 64 hex chars e `updatedAt` timestamp); `allow delete: if false;` exige `DELETE` administrativo no `finally`.

## 6. Estado dos Gates

- **`SEC-001`:** **`DONE / PASS`**
- **`SEC-001-F07`:** **`DONE / PASS`** *(Run `#20` / `2268f54` em `doc/audits/VALIDATION.md §18`)*
- **`INF-CI-AUTO`:** **`DONE (LOCAL) · AGUARDANDO PUSH`** *(aguarda `git push` em `main` para evidência CI verde)*
