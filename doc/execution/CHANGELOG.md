# CHANGELOG — Entrega Autónoma Local & Consolidação Documental

> **Data:** `2026-12-30` | **Snapshot Base:** `2026-12-30` (`INF/DOC-001`) | **Git:** `.git` `AUSENTE` | **Localização:** `doc/execution/CHANGELOG.md`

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

## Mensagem de Commit Preparada (para execução humana após `git init` / checkout)
```text
fix(isolation,outbox): purge cross-account caches on forget and reconcile lost-ACK writes

- Clear Dating photo/passed caches, privacy, activity codes/feedback/rate-limits, and RAM media vault in forgetAccountFromDevice/removeAccountFromLocalVault/resetSessionStateForSwitch (QA-P1-ISO-02, DAT-001-F03, SEC-001-F09)
- Reconcile permission-denied on duplicate outbox message writes when remote document already exists for senderId (DAT-001-F01)
- Add regression tests in tests/talk2tm.test.ts (67/67 async PASS) and organize AEG docs under doc/
```
