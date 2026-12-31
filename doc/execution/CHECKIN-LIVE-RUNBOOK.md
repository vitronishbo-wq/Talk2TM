# CHECKIN-LIVE-RUNBOOK — Verificação em Runtime de `SEC-001-F07` (`activity-checkin`)

> **Escopo:** procedimento controlado para validar, publicar manualmente (função única) e testar em runtime a Edge Function `supabase/functions/activity-checkin`, o rate limit persistente em Postgres (`20261230_activity_checkin_ratelimit.sql`) e a escrita privilegiada no Firestore via service account.
> **Estado atual dos gates:** **`SEC-001` = `LOCKED`** · **`SEC-001-F07` = `PARTIAL / FAIL`** (aguarda autorização humana para commit/push, deploy isolado e prova live verde).

## 1. Histórico e Diagnóstico Confirmado

- **Falha anterior de auth (`auth/invalid-credential` + secrets vazios):**
  - Nenhum workflow usa `environment:`; todos os secrets são **repository-level** (`Settings > Secrets and variables > Actions`).
  - `firebase-deploy.yml` e `reset-accounts.yml` usam **`secrets.FIREBASE_SERVICE_ACCOUNT`**, enquanto a versão antiga de `verify_live_checkin` lia apenas `secrets.FIREBASE_SERVICE_ACCOUNT_JSON`.
  - O script `tests/verify-live-checkin.ts` usa Custom Tokens RS256 (`createCustomToken` + `signInWithCustomToken`), valida `serviceAccount.project_id === clientConfig.projectId` e limpa contas, docs Firestore e linhas de rate limit no `finally`.
- **Falha funcional posterior em produção (`HTTP 500` vazio):**
  - Run `act_live_ck_e49652d7-9ed2-43b1-9aa8-bc62ce983bc7` (`2026-12-31T02:37:51.581Z`): autenticação, rate limit, bloqueio de escrita direta e limpeza passaram; apenas `valid_checkin` devolveu `HTTP 500` sem body.
  - Causa raiz confirmada e corrigida localmente em `supabase/functions/activity-checkin/index.ts`: `.catch()` inexistente em `supabaseAdmin.rpc('reset_activity_checkin_attempts', ...)`, além de endurecimento posterior (`requestId`, `phase`, `extractSafeErrorName` por allowlist, omissão de `message`/`stack` no log interno, remoção do wildcard CORS `*.run.app` e classificação estruturada de HTTP `400` do Firestore).

## 2. Nova Arquitetura do Workflow (`.github/workflows/supabase-deploy.yml`)

| Trigger / Input | Jobs executados | Deploy? | Migrations (`db push`)? | Live test? |
|---|---|---|---|---|
| `push` em `main` (`supabase/**` ou este YAML) | `ci_validate` | **NÃO** | **NÃO** | **NÃO** |
| `workflow_dispatch` · `action=validate_only` | `ci_validate` | **NÃO** | **NÃO** | **NÃO** |
| `workflow_dispatch` · `action=deploy_function` · `target_function=none` *(default)* | `ci_validate` (`deploy_function` ignorado) | **NÃO** | **NÃO** | **NÃO** |
| `workflow_dispatch` · `action=deploy_function` · `target_function=activity-checkin\|dating-photo` | `ci_validate` → `deploy_function` | **SIM (apenas 1 função alvo)** | **NÃO** | **NÃO** |
| `workflow_dispatch` · `action=verify_live_checkin` | `verify_live_checkin` *(isolado)* | **NÃO** | **NÃO** | **SIM** |

- **`ci_validate`:** executa `npm run check:governance`, `npm run lint`, `npm test` e verificação `esbuild` de `activity-checkin` e `dating-photo` (sem deploy).
- **`deploy_function`:** exige `needs: ci_validate` e `target_function` explícito diferente de `none`; faz deploy **exclusivamente** da função escolhida (`activity-checkin` ou `dating-photo`, nunca ambas); usa concurrency por função; **não** executa `supabase db push`.
- **`verify_live_checkin`:** completamente isolado (**sem** `needs: deploy_function` nem `needs: ci_validate`); executa apenas `tests/verify-live-checkin.ts` após fail-fast de secrets.

## 3. Checklist de Secrets (Repository-Level — SEM `environment:`)

Em **GitHub → Settings → Secrets and variables → Actions → Repository secrets**:

- [ ] `SUPABASE_ACCESS_TOKEN` e `SUPABASE_PROJECT_REF` *(necessários apenas para `action=deploy_function`)*.
- [ ] `SUPABASE_URL` — URL do projeto Supabase (ex.: `https://<ref>.supabase.co`).
- [ ] `SUPABASE_SERVICE_ROLE_KEY` — chave `service_role` (limpeza de `public.activity_checkin_attempts` no `verify_live_checkin`).
- [ ] `FIREBASE_SERVICE_ACCOUNT` *(usado por `firebase-deploy.yml` e `reset-accounts.yml`)* **ou** `FIREBASE_SERVICE_ACCOUNT_JSON` — JSON da service account com `project_id === "gen-lang-client-0618196986"` e permissões de Firestore + Firebase Auth Admin.
- [ ] *(Opcional)* `VITE_ACTIVITY_CHECKIN_ENDPOINT` — sobrescreve o endpoint padrão (`https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin`).

Nos **Supabase Edge Function Secrets** (painel externo — não verificável localmente):

- [ ] `FIREBASE_SERVICE_ACCOUNT_JSON` configurado para `activity-checkin`.
- [ ] `ALLOWED_ORIGINS` revisado caso algum domínio de preview não estático (ex.: `*.run.app`) precise de CORS de browser após a remoção do wildcard.
- [ ] Migration `supabase/migrations/20261230_activity_checkin_ratelimit.sql` aplicada manualmente no SQL Editor da Supabase (não há `db push` automático neste workflow).

## 4. Sequência Operacional Recomendada (Mediante Autorização Humana)

1. **Validação local / CI (`push` ou `action=validate_only`):** confirmar `ci_validate` verde.
2. **Deploy isolado (`action=deploy_function`, `target_function=activity-checkin` — default é `none`):** só corre após `ci_validate` passar e se `target_function` for explicitamente `activity-checkin` ou `dating-photo`; publica exclusivamente a função escolhida (não altera a outra).
3. **Verificação live isolada (`action=verify_live_checkin`):** corre `tests/verify-live-checkin.ts` contra o endpoint real sem redeploy prévio.

### 4.1 Comando Manual Local (variáveis protegidas)

```bash
read -rp "SUPABASE_URL: " SUPABASE_URL
read -rsp "SUPABASE_SERVICE_ROLE_KEY: " SUPABASE_SERVICE_ROLE_KEY; echo
read -rsp "FIREBASE_SERVICE_ACCOUNT_JSON: " FIREBASE_SERVICE_ACCOUNT_JSON; echo

SUPABASE_URL="$SUPABASE_URL" \
SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
FIREBASE_SERVICE_ACCOUNT_JSON="$FIREBASE_SERVICE_ACCOUNT_JSON" \
npx tsx tests/verify-live-checkin.ts

unset SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY FIREBASE_SERVICE_ACCOUNT_JSON
```

*(Opcional: definir `LIVE_CHECKIN_ENDPOINT` para substituir `https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin`.)*

## 5. Riscos e Limitações Conhecidos

- **Contrato de teste alinhado:** a asserção em `tests/talk2tm.test.ts:5513–5527` já foi atualizada para o contrato atual (`target_function` com default `'none'`, `action`, `verify_live_checkin` isolado e ausência de `SUPABASE_DB_PASSWORD` / `supabase db push` automático); `npm test` passa localmente.
- **Operações reais em produção:** `tests/verify-live-checkin.ts` cria contas Auth descartáveis, docs Firestore e linhas em `public.activity_checkin_attempts`, limpando no `finally` em modo fail-loud (`process.exit(1)` em caso de resíduo/erro).
- **Escopo OAuth2 e colisão teórica:** o script live usa escopo `cloud-platform` (amplo) e `talk2tmId` com `crypto.randomInt(1000, 9999)` em `PATCH` sem `currentDocument.exists=false`.
- **Cobertura CORS:** `tests/verify-live-checkin.ts` não envia header `Origin`, logo não valida cabeçalhos CORS de browser.
- **Migrações manuais:** `supabase db push` foi removido; aplicar migrations exige ação humana direta no SQL Editor/CLI.
- **Cancelamento em `firestore.rules`:** a Conta A pode cancelar atividade `confirmed` mesmo após `checkIn.verifiedBy` conter `[uidB]` (desde que `status: 'cancelled'`, `lastEditedByUid: uidA`, `checkIn.verifiedBy: []`, `checkIn.codeHash` rotacionado com 64 hex chars e `updatedAt` timestamp); `allow delete: if false;` exige `DELETE` administrativo no `finally`.

## 6. Estado e Critério de Promoção de Gate

- **`SEC-001`:** **`LOCKED`**
- **`SEC-001-F07`:** **`PARTIAL / FAIL`**

Promoção depende de autorização humana, deploy isolado de `activity-checkin` e execução live verde registada em `doc/audits/VALIDATION.md §18`.
