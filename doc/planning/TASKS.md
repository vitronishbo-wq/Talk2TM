# TASKS — Talk2TM Backlog & Estado AEG (L2)

> **Legenda de Estados:** `DONE (LOCAL)` | `ESCALADO (HUMANO)` | `BLOQUEADO (AMBIENTE)` | `PENDENTE` | **Localização:** `doc/planning/TASKS.md`.

| ID | Prioridade | Descrição & Evidência | Estado | Dependência / Gate |
| :--- | :--- | :--- | :--- | :--- |
| `QA-P1-ISO-02` / `DAT-001-F03` / `SEC-001-F09` | **P1** | Purgar `talk2tm_partner_photos_v1`, `talk2tm_dating_passed_v1_<uid>`, `talk2tm_privacy_v1_<uid>`, `talk2tm_act_*_<uid>` e `memManifests`/`memChunks`/`memEcdhKeys` em `forgetAccountFromDevice`, `removeAccountFromLocalVault` e `resetSessionStateForSwitch` | **`DONE (LOCAL)`** | Coberto em `tests/talk2tm.test.ts` (ver `doc/audits/VALIDATION.md`) |
| `DAT-001-F01` | **P1** | Reconciliar escrita idempotente (`writeMessageIdempotentlyOnLostAck`) em `sendFirestoreMessage` e `sendFirestoreConversationMessage` para evitar loop infinito de `PERMISSION_DENIED` após ACK perdido | **`DONE (LOCAL)`** | Coberto em `tests/talk2tm.test.ts`; Emulator pendente (`QA-P1-FS04`) |
| `AEG-DOC-ORG` | **P1** | Consolidar documentação AEG em `doc/{governance,planning,architecture,execution,audits}`, remover duplicados e eliminar referências voláteis de `dist/` em `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md` | **`DONE (LOCAL)`** | Ver `doc/governance/DECISIONS.md` (`DEC-004`) |
| `SEC-001-F06` / `QA-P0-F06a..b` | **P0** | Remover/rodar credenciais e segredos legados expostos no bundle cliente (`src/config.ts` → `dist/assets/index-*.js`) | **`ESCALADO (HUMANO)`** | Fora de escopo local (`secrets`, Auth produção, `test:rules`) |
| `SEC-001-F01` | **P1** | Impedir `blockedUid` de apagar `userBlocks/{blockId}` em `firestore.rules:1639-1643` + adicionar regressão em `tests/firestore.rules.test.ts` | **`ESCALADO (HUMANO)`** | Fora de escopo (`regras`) + `NO_JAVA` (`QA-P1-FS01`) |
| `SEC-001-F02` | **P1** | Vincular validação de `dayKey` em `userRateLimits` a `request.time` em `firestore.rules` + regressão Emulator | **`ESCALADO (HUMANO)`** | Fora de escopo (`regras`) + `NO_JAVA` (`QA-P1-FS02`) |
| `SEC-001-F07` | **P1** | Restringir auto-verificação de `activities.checkIn` por janela `scheduledAt` / prova no servidor | **`ESCALADO (HUMANO)`** | Fora de escopo (`regras`) + `NO_JAVA` (`QA-P1-FS03`) |
| `DAT-001-F06` / `QA-P1-FS05` | **P1** | Executar `npm run test:rules` integral (Cenários 1–30 + regressões) | **`BLOQUEADO (AMBIENTE)`** | `NO_JAVA` (`java: not found` no contentor) |
| `QA-P1-ISO-03` | **P1** | Teste E2E multi-conta real em browser (IndexedDB + DOM + Service Worker) | **`BLOQUEADO (AMBIENTE)`** | Sem Chromium / Playwright no contentor |
| `SEC-001-F04/05/08` (`QA-P2-SUP-01..03`) | **P2** | Endurecer `dating-photo` Edge Function (rejeitar JWT anónimo, autenticar `relay-health`, validar posse `sender_uid` em `relay_objects`, ajustar `Cache-Control`) | **`ESCALADO (HUMANO)`** | Fora de escopo (`Edge`/`migrations`/`deploy`) + sem Deno/Supabase CLI |
| `ARQ-002-F10` / `ARQ-001` | **P2** | Limpar `bun.lock`, `eliminar.tsx`, `app.ts` (raiz) e atualizar `README.md` se obsoletos | **`PENDENTE`** | Confirmar política de remoção de ficheiros legados |
| `PERF-001-F06/F07` / `ARQ-002-F11` | **P2** | Diferir `warmAdminIsolatedClient()`, `prefetchLocaleChunks()` e modais pós-unlock; quebrar monolito `app.ts`/`dom.ts`/`dating-panel.ts` | **`PENDENTE`** | Implementação bloqueada até fecho de governação |
