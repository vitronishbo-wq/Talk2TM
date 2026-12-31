# CHECKIN-LIVE-RUNBOOK — Verificação em Runtime de `SEC-001-F07` (`activity-checkin`)

> **Escopo:** procedimento auditado e seguro para validar em runtime a Edge Function `supabase/functions/activity-checkin`, o rate limit persistente em Postgres (`20261230_activity_checkin_ratelimit.sql`) e a escrita privilegiada no Firestore via service account.
> **Estado:** workflow corrigido; **aguarda configuração dos secrets e autorização humana explícita antes da execução live**.

## 1. Diagnóstico da Falha Anterior (`auth/invalid-credential` + secrets vazios)

- Nenhum workflow do repositório usa `environment:`; todos os secrets são **repository-level** (`Settings > Secrets and variables > Actions`).
- `firebase-deploy.yml` e `reset-accounts.yml` usam **`secrets.FIREBASE_SERVICE_ACCOUNT`**, enquanto `verify_live_checkin` lia apenas `secrets.FIREBASE_SERVICE_ACCOUNT_JSON` (resultando em variável vazia).
- `SUPABASE_SERVICE_ROLE_KEY` não é usado em nenhum outro workflow (estava ausente nos Actions secrets).
- O uso de `signInWithEmailAndPassword` com inputs manuais foi **removido**: o script agora cria contas descartáveis via Custom Tokens RS256 (`createCustomToken` + `signInWithCustomToken`), valida `serviceAccount.project_id === clientConfig.projectId` e limpa contas, docs Firestore e linhas de rate limit no `finally`.

## 2. Checklist de Secrets (Repository-Level — SEM `environment:`)

Em **GitHub → Settings → Secrets and variables → Actions → Repository secrets**:

- [ ] `SUPABASE_URL` — URL do projeto Supabase (ex.: `https://<ref>.supabase.co`).
- [ ] `SUPABASE_SERVICE_ROLE_KEY` — chave `service_role` do projeto Supabase (para limpeza de `public.activity_checkin_attempts`).
- [ ] `FIREBASE_SERVICE_ACCOUNT` *(já usado por `firebase-deploy.yml` e `reset-accounts.yml`)* **ou** `FIREBASE_SERVICE_ACCOUNT_JSON` — JSON da conta de serviço com `project_id === "gen-lang-client-0618196986"` e permissões de Firestore + Firebase Auth Admin.
- [ ] Confirmado também nos **Supabase Edge Function Secrets**: `FIREBASE_SERVICE_ACCOUNT_JSON` configurado (usado pela função `activity-checkin` em runtime) e migration `20261230_activity_checkin_ratelimit.sql` aplicada.

## 3. Auditoria de `firestore.rules` (Cancelamento após `checkIn.verifiedBy`)

- **SIM — a Conta A pode cancelar** uma atividade `confirmed` mesmo após `checkIn.verifiedBy` conter `[uidB]`, desde que envie `status: 'cancelled'`, `lastEditedByUid: uidA`, `checkIn.verifiedBy: []`, `checkIn.codeHash` rotacionado (`64` hex chars) e `updatedAt` timestamp (e `isCallerActive()` seja verdadeiro).
- **`allow delete: if false;`** impede sempre eliminação física por clientes; o `finally` executa sempre `DELETE` administrativo via service account para `activities/*`, `users/*` e `userProfiles/*`.

## 4. Execução via GitHub Actions (`Run workflow`)

1. Aceda a **GitHub → Actions → `Deploy Supabase (Edge Function & Migrations)` → `Run workflow`**.
2. Selecione a branch **`main`**.
3. Marque **`run_live_checkin: true`** (nenhuma password é pedida).
4. O job `verify_live_checkin` corre após `deploy_supabase`, faz **fail-fast** se algum secret obrigatório estiver vazio (sem imprimir valores), instala dependências (`npm ci`) e executa `npx tsx tests/verify-live-checkin.ts`.

### 4.1 Comando Manual Futuro (local, variáveis protegidas)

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

*(Opcional: `LIVE_CHECKIN_ENDPOINT` substitui o endpoint padrão `https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin`.)*

## 5. Promoção de Gate

- **`SEC-001-F07`** mantém-se **`PARTIAL`** (inconclusivo) e **`SEC-001`** permanece **`LOCKED` / `PARTIAL`** até existir registo real da execução verde em `doc/audits/VALIDATION.md §18`.
