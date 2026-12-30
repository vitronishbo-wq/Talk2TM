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

## Consolidação Documental (`doc/`)
- Reorganizados os 8 artefactos vivos sob subpastas temáticas (sem duplicados na raiz nem em `doc/`):
  - `doc/governance/DECISIONS.md`
  - `doc/planning/MASTER-PLAN.md`
  - `doc/planning/TASKS.md`
  - `doc/architecture/ARCHITECTURE.md`
  - `doc/architecture/DEPENDENCY-MAP.md`
  - `doc/architecture/TREE.md`
  - `doc/execution/CHANGELOG.md`
  - `doc/audits/VALIDATION.md`
- Removida a dependência de nomes/hashes voláteis de `dist/assets/` em `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md`.

## Mensagem de Commit Preparada (para execução humana após `git init` / checkout)
```text
fix(isolation,outbox): purge cross-account caches on forget and reconcile lost-ACK writes

- Clear Dating photo/passed caches, privacy, activity codes/feedback/rate-limits, and RAM media vault in forgetAccountFromDevice/removeAccountFromLocalVault/resetSessionStateForSwitch (QA-P1-ISO-02, DAT-001-F03, SEC-001-F09)
- Reconcile permission-denied on duplicate outbox message writes when remote document already exists for senderId (DAT-001-F01)
- Add regression tests in tests/talk2tm.test.ts (67/67 async PASS) and organize AEG docs under doc/
```
