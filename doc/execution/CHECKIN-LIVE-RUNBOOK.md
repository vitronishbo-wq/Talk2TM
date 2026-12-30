# CHECKIN-LIVE-RUNBOOK — Verificação em Runtime de `SEC-001-F07` (`activity-checkin`)

> **Escopo:** procedimento auditado e seguro para validar em runtime a Edge Function `supabase/functions/activity-checkin`, o rate limit persistente em Postgres (`20261230_activity_checkin_ratelimit.sql`) e a escrita privilegiada no Firestore via `FIREBASE_SERVICE_ACCOUNT_JSON`, usando duas contas de teste dedicadas.
> **Estado:** script blindado; **aguarda autorização humana explícita antes da execução live**.

## 1. Auditoria de `firestore.rules` (Cancelamento após `checkIn.verifiedBy` conter `uidB`)

Inspeção estática de `firestore.rules` (linhas `2000–2010`, `2113–2120`, `2196–2218`):

- **Resultado:** **SIM — a Conta A PODE cancelar** uma atividade `confirmed` mesmo após `checkIn.verifiedBy` conter `[uidB]`.
- **Condições exatas exigidas por `allow update` + `isValidActivityCancelUpdate`:**
  1. Conta A autenticada (não-anónima), `isCallerActive()` verdadeiro e `uidA in resource.data.participantIds`.
  2. `resource.data.status` em `['open', 'modified', 'confirmed']` (nunca `'cancelled'` ou `'completed'`).
  3. Apenas os campos `['status', 'checkIn', 'lastEditedByUid', 'updatedAt']` são alterados (`affectedKeys().hasOnly(...)`).
  4. `status == 'cancelled'`, `lastEditedByUid == uidA` e `updatedAt` do tipo `timestamp`.
  5. `checkIn.verifiedBy` zerado (`size() == 0`) e `checkIn.codeHash` rotacionado (`!= oldData.checkIn.codeHash`, 64 chars hex lowercase).
  6. `isValidActivityCheckInSelfVerify` retorna `false` e não é chamado em `allow update` (não interfere no cancelamento).
- **Eliminação física (`DELETE`):** **`allow delete: if false;`** impede sempre remoção física por clientes (A ou B). Apenas uma credencial administrativa (`FIREBASE_SERVICE_ACCOUNT_JSON` via REST API) pode apagar o documento.
- **Quando o fallback físico é acionado:** se o cancelamento via cliente falhar/for recusado (ex.: falha de rede, conta bloqueada ou estado inesperado) **ou** sempre que `FIREBASE_SERVICE_ACCOUNT_JSON` estiver presente no ambiente local (eliminando o documento residual).

## 2. Pré-requisitos (uma única vez)

1. `FIREBASE_SERVICE_ACCOUNT_JSON` configurado nos Secrets das Edge Functions da Supabase (JSON da conta de serviço com permissão de leitura/escrita em `activities`).
2. Migration `supabase/migrations/20261230_activity_checkin_ratelimit.sql` aplicada no projeto Supabase.
3. Duas contas **distintas e não-anónimas** de teste no Firebase Auth (ex.: Conta A e Conta B).

## 3. Execução via GitHub Actions (`Run workflow`)

O teste `tests/verify-live-checkin.ts` está acoplado ao workflow `.github/workflows/supabase-deploy.yml` no job `verify_live_checkin` (executado apenas em `workflow_dispatch`, após o job `deploy_supabase`):

1. Aceda a **GitHub → Actions → `Deploy Supabase (Edge Function & Migrations)` → `Run workflow`**.
2. Selecione a branch **`main`**.
3. Preencha os 4 campos opcionais com **duas contas de teste descartáveis e distintas**:
   - `email_a` / `pass_a` (Conta A — criadora da atividade temporária)
   - `email_b` / `pass_b` (Conta B — participante que executa o check-in)
   *(Se deixar os 4 campos vazios, apenas o deploy é executado e `verify_live_checkin` é ignorado. Preencher apenas parte dos campos falha com erro explícito.)*
4. Confirme **Run workflow**. O job instala dependências (`npm ci`), mascara as passwords nos logs (`::add-mask::`), usa os secrets já configurados no repositório (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`) e executa `npx tsx tests/verify-live-checkin.ts`.
5. Copie apenas as linhas `[AUDIT] {...}` (sem qualquer segredo) para `doc/audits/VALIDATION.md §18`.

> **Aviso de segurança:** os campos de `workflow_dispatch` não são encriptados como GitHub Secrets (ficam mascarados nos logs pelo passo `::add-mask::`, mas utilize sempre contas de teste descartáveis e altere/elimine as passwords após fechar `SEC-001-F07`).

### 3.1 Alternativa Local (variáveis protegidas, fora do histórico da shell)

```bash
read -rp "Email Conta A: " LIVE_CHECKIN_EMAIL_A
read -rsp "Password Conta A: " LIVE_CHECKIN_PASS_A; echo
read -rp "Email Conta B: " LIVE_CHECKIN_EMAIL_B
read -rsp "Password Conta B: " LIVE_CHECKIN_PASS_B; echo
read -rp "SUPABASE_URL: " SUPABASE_URL
read -rsp "SUPABASE_SERVICE_ROLE_KEY: " SUPABASE_SERVICE_ROLE_KEY; echo
read -rsp "FIREBASE_SERVICE_ACCOUNT_JSON (opcional, Enter para omitir): " FIREBASE_SERVICE_ACCOUNT_JSON; echo

LIVE_CHECKIN_EMAIL_A="$LIVE_CHECKIN_EMAIL_A" \
LIVE_CHECKIN_PASS_A="$LIVE_CHECKIN_PASS_A" \
LIVE_CHECKIN_EMAIL_B="$LIVE_CHECKIN_EMAIL_B" \
LIVE_CHECKIN_PASS_B="$LIVE_CHECKIN_PASS_B" \
SUPABASE_URL="$SUPABASE_URL" \
SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
FIREBASE_SERVICE_ACCOUNT_JSON="$FIREBASE_SERVICE_ACCOUNT_JSON" \
npx tsx tests/verify-live-checkin.ts

unset LIVE_CHECKIN_EMAIL_A LIVE_CHECKIN_PASS_A LIVE_CHECKIN_EMAIL_B LIVE_CHECKIN_PASS_B SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY FIREBASE_SERVICE_ACCOUNT_JSON
```

*(Opcional: `LIVE_CHECKIN_ENDPOINT` substitui o endpoint padrão `https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin`.)*

## 4. Isolamento de Rate Limit & Limpeza Garantida (`finally`)

- **`probeActivityId` e `activityId` únicos por execução:** gerados via `crypto.randomUUID()` (`act_live_rl_<uuid>` e `act_live_ck_<uuid>`), eliminando colisões no burst `429` entre execuções consecutivas ou paralelas.
- **Limpeza fail-loud (nunca engole erros):**
  1. Tenta sempre cancelar `activities/{activityId}` via Conta A (`status: 'cancelled'`, `codeHash` rotacionado, `verifiedBy: []`).
  2. Se o cancelamento falhar/for recusado — ou se `FIREBASE_SERVICE_ACCOUNT_JSON` estiver definida — executa `DELETE` físico no Firestore via conta de serviço.
  3. Limpa os registos temporários em `public.activity_checkin_attempts` via RPC `reset_activity_checkin_attempts` usando `SUPABASE_SERVICE_ROLE_KEY`.
  4. Em caso de falha ou credencial ausente para qualquer recurso pendente, o script **lista explicitamente todos os recursos não limpos** e sai com **código `1`**.

## 5. Logs Estruturados e Promoção de Gate

- O script emite linhas `[AUDIT] {...}` com timestamp UTC, evento, status HTTP, códigos de API, UIDs de teste (`uidA`/`uidB`), IDs temporários e erros sanitizados (redação automática de `Bearer`/`JWT`; zero senhas, chaves, segredos ou códigos de check-in em claro).
- **`SEC-001-F07`** e **`SEC-001`** mantêm-se em **`PARTIAL`** até existir registo real da execução verde em `doc/audits/VALIDATION.md §18`.
