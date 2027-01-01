# CHANGELOG — Entrega Autónoma Local & Consolidação Documental

> **Data:** `2026-12-30` | **Snapshot Base:** `2026-12-30` (`INF/DOC-001`) | **Git:** `.git` `AUSENTE` | **Localização:** `doc/execution/CHANGELOG.md`
> **Gates Atuais:** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · `Implementação funcional: LOCKED` · `L5: BLOQUEADO`.

## Alterações de Código & Testes (L3 prévio — inalterado nesta consolidação)
- **`src/dating.ts`**:
  - Adicionados `clearDatingSessionMemory()` e `clearLocalDatingCachesForUser(uid, storage?)` para limpar `partnerPhotoMemoryCache`, `memoryStorageFallback`, `talk2tm_partner_photos_v1` e chaves `talk2tm_dating_*_<uid>` (incl. `talk2tm_dating_passed_v1_<uid>`). (`QA-P1-ISO-02` / `DAT-001-F03`)
- **`src/activities.ts`**:
  - Adicionado `clearLocalActivitiesForUser(uid, storage?)` para purgar `memoryCodes`, `memoryActivitiesCache`, `memoryFeedbackFlags`, `memoryRateLimits` e chaves `talk2tm_act_{cache,code,fb,rl}_v1_<uid>*` preservando outros UIDs. (`QA-P1-ISO-02` / `DAT-001-F03`)
- **`src/identity.ts`**:
  - `removeAccountFromLocalVault()` alargado para remover `talk2tm_dating_passed_v1_<uid>`, `talk2tm_partner_photos_v1`, `talk2tm_privacy_v1_<uid>`, `talk2tm_act_cache_v1_<uid>` e chaves dinâmicas `talk2tm_act_{code,fb,rl}_v1_<uid>_*`.
  - `forgetAccountFromDevice()` e `deleteAccountPermanently()` agora limpam `clearLocalCachedUserPrivacy(uid)`, `deleteAccountVaultMemory(uid)`, `clearLocalActivitiesForUser(uid, storage)` e `clearLocalDatingCachesForUser(uid, storage)`. (`QA-P1-ISO-02` / `DAT-001-F03` / `SEC-001-F09`)
- **`src/app.ts`**:
  - `resetSessionStateForSwitch()` agora invoca `clearDatingSessionMemory()` na troca/saída de sessão. (`QA-P1-ISO-02`)
- **`src/firebase/firestore.ts`**:
  - Adicionados `isPermissionDeniedFirestoreError()` e `writeMessageIdempotentlyOnLostAck()`, integrados em `sendFirestoreMessage()` e `sendFirestoreConversationMessage()` para reconciliar ACK perdido via `getDocFromServer` sem loop infinito de outbox. (`DAT-001-F01`)
- **`tests/talk2tm.test.ts`**:
  - Adicionados 2 testes assíncronos de regressão (`QA-P1-ISO-02`/`DAT-001-F03`/`SEC-001-F09` e `DAT-001-F01`), elevando a suite assíncrona de `65/65` para `67/67`.

## Consolidação Documental & Governação `L0–L2` (`doc/`)
- Reorganizados os artefactos vivos sob subpastas temáticas sem duplicados na raiz (`doc/{architecture,audits,execution,governance,planning}/`) e sem hashes voláteis de `dist/assets/` em `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md`.
- Formalizados `doc/governance/AEG-CONSTITUTION.md` (`L0: PASS`), `doc/governance/OPERATING-PROTOCOL.md` (`L1: PASS`) e `doc/governance/CONTROL-TRACEABILITY.md` (`L2: PASS` | `GOV-L2-AUTO: PASS` | `Implementação: LOCKED`).

## Enforcement Programático `GOV-L2-AUTO` (Mandato `OPEN` → Fecho `LOCKED`)
- **`scripts/check-governance.mjs`**: implementado verificador Node ESM sem dependências (`INV-ROOT-MD`, `INV-DOC-NO-EMPTY`, `INV-DOC-ANCHORS`, `INV-NO-VOLATILE-DIST`, `INV-TREE-ROBUST`, `INV-LINKS-GATES`, `INV-GITIGNORE-GUARD`, `ENV-GIT-CHECK`), códigos `0`/`1`/`2` e recusa em mascarar `.git AUSENTE`.
- **`package.json` & `.github/workflows/ci.yml`**: adicionado script `"check:governance"` e passo read-only `node scripts/check-governance.mjs --strict-git` no CI.
- **`AGENTS.md`**: secção `>= 37` desduplicada apontando para `doc/governance/` e `doc/planning/TASKS.md` (linhas `1–34` preservadas intactas).
- **Zero alterações** em `src/`, `tests/`, `public/`, `supabase/`, `firestore.rules`, `src/config.ts`, `.gitignore`, dependências e lockfiles.

## Exercício Governado L3 (`GOV-L3-EXERCISE` — `Implementação geral: LOCKED`)
- **`doc/execution/L3-EXERCISE.md`**: executado ciclo completo documental L0–L2 em whitelist estrita (`L3-EXERCISE.md`, `TASKS.md`, `CHANGELOG.md`, `VALIDATION.md`, `TREE.md`), com prova negativa isolada em `tmp` (`exit 1` para edição fora da whitelist → `HOLD`), validação `check:governance` (`exit 0` local / `exit 2` em `--strict-git` sem `.git`), verificação `sha256sum` pré/pós e preservação anti-promoção (`test:rules`, Edge, E2E).

## Qualificação Operacional L4 (`GOV-L4-EXERCISE` — `GOVERNANCE-L4: PARTIAL` · `Implementação geral: LOCKED`)
- **`doc/execution/L4-EXERCISE.md`**: executados os cenários 1–7 em fixtures `tmp` isoladas (`TMP_CLEANED=true`) e inspeção read-only do repositório.
- **Divergências externas reais detetadas (pré-L4):** `package-lock.json` ausente em disco (`INV-TREE-ROBUST: FAIL` pré-sincronização), `bun.lock` com SHA-256 divergente (`1f8a89cf…` → `5feec51c…`) e `vite.config.ts` alterado pré-L4 (`95669050…`).
- **Lacunas do verificador registadas:** `scripts/check-governance.mjs` é stateless entre mandatos sucessivos, não deteta conflitos multi-mandato e sobrescreve silenciosamente flags `--whitelist` repetidas; sem `.git`, não deteta mutações em ficheiros existentes.
- **Sincronização documental:** atualizados `TREE.md`, `TASKS.md`, `CHANGELOG.md`, `VALIDATION.md` e criado `L4-EXERCISE.md`. Zero edições em código, workflows, regras, secrets ou dependências.

## Reconciliação Forense L4-R (`GOV-L4-R-FORENSICS` — `GOVERNANCE-L4-R: PASS` · `Implementação geral: LOCKED`)
- **`doc/execution/L4-R-FORENSICS.md`**: origem confirmada das 3 divergências pré-L4 (`package-lock.json` ausente no import/runtime, `bun.lock` regerado por `install_applet_dependencies`, `vite.config.ts` ajustado no turno de migração); impacto confirmado em `ci.yml:22,31` e `firebase-deploy.yml:27,36` (`npm ci` + `cache: 'npm'`).
- **Diagnóstico & desenho `L4-R-FIX` (não aplicado):** especificada rejeição de `--whitelist` repetida, deteção `--mandates`, continuidade por manifesto `--ledger`, taxonomia `env-first` para `exit 2` (`HOLD`) + emissão dupla em `stderr`/`--json`, e `--manifest-write/--manifest-verify` sem `.git`. Zero mutação fora de `doc/`.

## Correção Mínima do Verificador (`GOV-L4-R-FIX` — `GOV-L4-R-FIX: PASS` · `Implementação funcional: LOCKED`)
- **`scripts/check-governance.mjs`**: rejeita `--whitelist`/`--mandates` repetidas (`exit 2`) e curingas/travessia/caminhos absolutos; adiciona `INV-MANDATE-CONFLICT` (`--mandates`, sem continuidade implícita); corrige precedência `env-first` (`exit 2` sob `--strict-git`/`--whitelist` com `.git AUSENTE` mesmo se houver `FAIL` estrutural) e passa a imprimir `envIssues` + `failures` em `stderr` e `outcome`/`codes` em `--json`.
- **`scripts/check-governance.test.mjs`**: criada suite isolada em `scripts/` (`tests/` e `package.json` proibidos); `18/18 PASS` com limpeza `TMP_CLEANED=true`.
- **Fora de escopo:** ledger/manifesto mantidos como evolução futura opcional; zero alteração em `package.json`, `ci.yml`, `AGENTS.md`, lockfiles, `vite.config.ts`, `src/`, `tests/`, `firestore.rules`, `supabase/`.

## Reconciliação Documental Pós-`L4-FINAL` (`GOV-DOC-RECONCILIATION` — `L4: PARTIAL` · `L5: BLOQUEADO` · `FUNCIONAL: LOCKED`)
- **`doc/audits/VALIDATION.md`**: tabela `§3` (`14:30:00Z`) preservada e rotulada como *snapshot histórico pré-`L4-R-FIX`*; anexado `§4` snapshot pós-`L4-R-FIX` com hashes SHA-256 atuais (`check-governance.mjs`, `check-governance.test.mjs`, `TREE.md`, `CONTROL-TRACEABILITY.md`, `L4-R-FORENSICS.md`, `L4-R-FIX.md`, além de `CHANGELOG.md` e `TASKS.md` em hash pré-fecho).
- **`doc/execution/L4-R-FIX.md` & `doc/governance/DECISIONS.md` (`DEC-010`)**: declarado limite explícito de `sha256sum` sem `.git` (apenas integridade intra-sessão; não prova autoria, histórico nem `SEC-001`/`DAT-001`) e registados como pendentes de decisão humana `ARQ-002-F10` (`package-lock.json` / `bun.lock`), revisão `vite.config.ts` e pin `firebase-tools`.
- **`doc/planning/TASKS.md`**: reconciliado backlog humano/documental; encerrado escopo documental AEG desta fase sem promoção automática de gates (`SEC-001`/`DAT-001`/`INF/DOC-001` inalterados).

## Mensagem de Commit Preparada (para execução humana após `git init` / checkout)
```text
fix(isolation,outbox): purge cross-account caches on forget and reconcile lost-ACK writes

- Clear Dating photo/passed caches, privacy, activity codes/feedback/rate-limits, and RAM media vault in forgetAccountFromDevice/removeAccountFromLocalVault/resetSessionStateForSwitch (QA-P1-ISO-02, DAT-001-F03, SEC-001-F09)
- Reconcile permission-denied on duplicate outbox message writes when remote document already exists for senderId (DAT-001-F01)
- Add regression tests in tests/talk2tm.test.ts (67/67 async PASS) and organize AEG docs under doc/
```

## Automação Total de Migrations & Deploy no Push (`main`) (`INF-CI-AUTO` / `DEC-011`)
- **`.github/workflows/supabase-deploy.yml`**: reconfigurado para executar `ci_validate` → `deploy_supabase` automaticamente no `push` em `main` (aplicando `supabase db push --remote --include-all --yes` / `--db-url` para todas as migrations SQL e deploy de `activity-checkin` + `dating-photo` com `--no-verify-jwt --use-api --yes`), mantendo `workflow_dispatch` (`default: deploy_all`) e `verify_live_checkin` isolado.
- **`tests/talk2tm.test.ts`**: atualizado o contrato de `.github/workflows/supabase-deploy.yml` para validar migrations e deploy automático no `push` em `main`.
- **Governação & Plano (`AGENTS.md`, `AEG-CONSTITUTION.md`, `OPERATING-PROTOCOL.md`, `DECISIONS.md`, `MASTER-PLAN.md`, `TASKS.md`, `CHECKIN-LIVE-RUNBOOK.md`, `supabase/README.md`, `VALIDATION.md`):** eliminadas etapas manuais automatizáveis; humano limitado ao tecnicamente impossível à máquina (`git push`, gestão de `secrets`, `workflow_dispatch` apenas onde o deploy automático não cobre e decisão `LOCKED → OPEN`). `Implementação funcional` regressa a `LOCKED`.

## Deferimento Pós-Unlock, Modais Lazy (`PERF-001-F06/F07`) & Decomposição Modular (`ARQ-002-F11` / `DEC-012`)
- **`PERF-001-F06` (`src/app.ts`):**
  - Removidos `prefetchLocaleChunks()` do `constructor()` e `warmAdminIsolatedClient()` de `init()`.
  - `./firebase/admin` convertido em `import type` estático com `await import('./firebase/admin')` sob demanda em `handleAdminCameraTrigger()`, e `schedulePostUnlockWarmups()` agendado após desbloqueio dentro de `unlockWithLocalIdentity()`.
- **`PERF-001-F07` (`src/ui/dom.ts`):**
  - Removida a criação/anexação antecipada dos `9` modais pós-desbloqueio em `ChatUI.buildBaseDOM()`, substituída pelos construtores preguiçosos `ensure*Modal()` apenas na primeira abertura e guarda em `refreshLocale()`.
- **`ARQ-002-F11` (Decomposição de `dating-panel.ts`, `dom.ts` e `app.ts`):**
  - **`src/ui/dating/*`** (`types`, `avatar`, `photo-helpers`, `dom-builder`, `renderers`): `src/ui/dating-panel.ts` reduzido de `3917` para `2476` linhas.
  - **`src/ui/dom/*`** (`modals-core`, `modals-onboarding`, `profile-drawer`, `activity-modal`, `entry-views`, `connect-builder`, `chat-renderer`): `src/ui/dom.ts` reduzido de `10014` para `5022` linhas.
  - **`src/app/*`** (`auth-onboarding`, `connect-hub`, `dating-safety`, `media-notifications`): `src/app.ts` reduzido de `4969` para `3396` linhas mantendo contratos públicos e `QA-P1-ISO-03`.
- **Testes & Documentação (`tests/talk2tm.test.ts`, `doc/`):**
  - Adicionados `3` testes de regressão (`PERF-001-F06`, `PERF-001-F07`, `ARQ-002-F11`), elevando a suite assíncrona para `77/77` (`74/74` síncronos + `8/8` Media Engine + `77/77` assíncronos); atualizados `TREE.md`, `ARCHITECTURE.md`, `DEPENDENCY-MAP.md`, `DECISIONS.md` (`DEC-012`), `TASKS.md` e `VALIDATION.md` com regresso a `Implementação funcional: LOCKED`.
