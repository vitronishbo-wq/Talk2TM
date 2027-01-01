# DECISIONS — Registo de Decisões Técnicas (L0–L5)

> **Localização:** `doc/governance/DECISIONS.md` | **Regra Permanente AEG:** Documentação de governação organizada por domínio sob `doc/`.

## DEC-001 — Isolamento Completo de Conta via Imports Dinâmicos + Purga Multi-Camada (`QA-P1-ISO-02` / `DAT-001-F03` / `SEC-001-F09`)
- **Contexto:** `src/dating.ts` já importa `src/identity.ts` (`isProtectedLegacyUid`). Importar `dating.ts` estaticamente em `identity.ts` criaria um novo ciclo estático. Além disso, `forgetAccountFromDevice()` não invocava `deleteAccountVaultMemory(uid)`, deixava `talk2tm_partner_photos_v1`, `talk2tm_dating_passed_v1_<uid>`, `talk2tm_privacy_v1_<uid>` e chaves `talk2tm_act_*_<uid>` para trás, e `resetSessionStateForSwitch()` não limpava `partnerPhotoMemoryCache`.
- **Decisão:** Exportar `clearDatingSessionMemory()` + `clearLocalDatingCachesForUser()` (`src/dating.ts`) e `clearLocalActivitiesForUser()` (`src/activities.ts`); limpar chaves estáticas e prefixadas diretamente em `removeAccountFromLocalVault()`, limpar `clearDatingSessionMemory()` em `resetSessionStateForSwitch()` (`src/app.ts`) e invocar `deleteAccountVaultMemory(uid)`, `clearLocalActivitiesForUser` e `clearLocalDatingCachesForUser` via `import()` dinâmico dentro de `forgetAccountFromDevice()` e `deleteAccountPermanently()`.
- **Alternativas descartadas:** Importação estática bidirecional (geraria ciclo `identity ↔ dating`); mover todas as chaves globais agora sem migração (poderia invalidar caches em sessões ativas).

## DEC-002 — Reconciliação Idempotente no Cliente para ACK Perdido (`DAT-001-F01`)
- **Contexto:** `firestore.rules` permite `create` e proíbe `update` em `messages/{messageId}` e `conversations/{cid}/messages/{messageId}`. Se a rede cair após o commit remoto mas antes do ACK, a segunda tentativa via `setDoc` na fila `outbox` recebe `permission-denied` e entra em loop infinito.
- **Decisão:** Introduzir `writeMessageIdempotentlyOnLostAck()` em `src/firebase/firestore.ts`, aplicada a `sendFirestoreMessage` e `sendFirestoreConversationMessage`. Ao capturar `permission-denied`, consulta `getDocFromServer(docRef)` e reconcilia como `'already_synced'` apenas quando o documento remoto existe e pertence ao `effectiveSenderId` e `msg.messageId`.
- **Vantagem:** Resolve o loop no cliente respeitando o limite de imutabilidade em `firestore.rules` sem alterar regras de segurança.

## DEC-003 — Limite Estrito sobre `firestore.rules`, `supabase/migrations` e `src/config.ts`
- **Decisão:** Manter `firestore.rules`, `supabase/migrations/`, `tests/firestore.rules.test.ts` e `src/config.ts` (`SEC-001-F06`) intactos e fora do escopo autónomo local.
- **Justificativa (L0 + L4):** `regras`, `migrations`, `secrets` e `deploy` pertencem à fronteira de escalação humana e o contentor não possui `JDK 25`, `Deno`, `Supabase CLI` nem `.git` para validação em Emulator.

## DEC-004 — Organização Estrutural da Documentação AEG em `doc/`
- **Contexto:** Os 8 artefactos vivos foram inicialmente gerados na raiz e depois movidos para `doc/` plano. A consolidação organizacional requer separação por finalidade sem duplicados nem pastas vazias.
- **Decisão:** Adotar estrutura tipada sob `doc/`:
  - `doc/governance/` (`AEG-CONSTITUTION.md`, `OPERATING-PROTOCOL.md`, `CONTROL-TRACEABILITY.md`, `DECISIONS.md`)
  - `doc/planning/` (`MASTER-PLAN.md`, `TASKS.md`)
  - `doc/architecture/` (`ARCHITECTURE.md`, `DEPENDENCY-MAP.md`, `TREE.md`)
  - `doc/execution/` (`CHANGELOG.md`)
  - `doc/audits/` (`VALIDATION.md`)
  - Subpasta `doc/reference/` omitida enquanto não houver documentos de referência autónomos fora de `doc/architecture/`.
- **Referências estáveis:** `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md` não devem depender de nomes ou hashes voláteis de chunks Vite em `dist/assets/`.

## DEC-005 — Formalização da Constituição Operacional AEG (L0) & Gate Duplo
- **Decisão:** Consolidar em `doc/governance/AEG-CONSTITUTION.md` a matriz de autoridade Agente vs. Humano (incluindo cláusula de que YAML/CI nunca ampliam autoridade), o protocolo de gate duplo (`Especialidade` + `Implementação`), os estados estritos (`CONFIRMADO` | `PARCIAL` | `NÃO EXECUTADO` | `INCONCLUSIVO`), a preservação de IDs históricos e o registo explícito de que `SEC-001` (`PARTIAL`), `DAT-001` (`PARTIAL`) e `INF/DOC-001` (`HOLD`) continuam abertos.
- **Alinhamento raiz:** `AGENTS.md` referencia `doc/governance/` e `doc/` como raiz única de documentação de governação.

## DEC-006 — Protocolo Operacional Executável AEG (L1)
- **Decisão:** Traduzir a Constituição L0 em protocolo executável em `doc/governance/OPERATING-PROTOCOL.md` contendo: template mínimo de Contrato de Mandato, ciclo padrão L3/L4 em 6 etapas, gatilhos automáticos de `HOLD`/`LOCKED`, critérios objetivos para `LOCKED → OPEN` sem auto-aprovação, matriz de atualização automática em `doc/` e preservação explícita de `SEC-001` (`PARTIAL`), `DAT-001` (`PARTIAL`) e `INF/DOC-001` (`HOLD`).
- **Alinhamento:** Referenciado em `AGENTS.md`, `doc/planning/MASTER-PLAN.md` e `doc/planning/TASKS.md` mantendo `Implementação: LOCKED`.

## DEC-007 — Auditoria de Controlo & Mecanismo Mínimo de Rastreabilidade (L2)
- **Decisão:** Registar em `doc/governance/CONTROL-TRACEABILITY.md` a classificação dos controlos (`executável` vs. `textual` vs. `inexistente`), a coerência e tensões de `AGENTS.md` face a `L0`/`L1`, o protocolo imediato check-in/check-out por `sha256sum` (sem `.git`) e a especificação mínima do futuro validador `scripts/check-governance.mjs` + passo em `.github/workflows/ci.yml` (`GOV-L2-AUTO`).
- **Gate:** `GOVERNANCE-L2: PARTIAL` | `Implementação: LOCKED` (sem promoção indevida enquanto não existir imposição programática em CI/tooling).

## DEC-008 — Design do Verificador Programático & Fronteira `.git`/`.gitignore`/CI (`GOV-L2-AUTO-DESIGN`)
- **Decisão:** Definir em `doc/governance/CONTROL-TRACEABILITY.md §6` o contrato completo de `scripts/check-governance.mjs` (saídas `0`/`1`/`2`), a regra de que `.git AUSENTE` nunca prova ausência de alterações, a guarda `INV-GITIGNORE-GUARD` (diagnóstico de `.gitignore` provando que `doc/`, `AGENTS.md` e `scripts/` não estão ignorados enquanto `dist/` e `.env*` permanecem excluídos + `git check-ignore --no-index` quando `.git` existir), a validação por invariantes de `TREE.md`, a fronteira passiva do CI, o plano de desduplicação `AGENTS.md` ↔ `doc/governance/` e o tratamento redigido de `AGENTS.md:24-27` sob `SEC-001-F06`.
- **Gate:** `GOV-L2-AUTO-DESIGN: PASS` | `GOVERNANCE-L2: PARTIAL` | `Implementação: LOCKED`.

## DEC-009 — Execução do Enforcement Programático & Regresso a `LOCKED` (`GOV-L2-AUTO`)
- **Decisão:** Implementar `scripts/check-governance.mjs`, adicionar `"check:governance"` em `package.json` e o passo read-only `node scripts/check-governance.mjs --strict-git` em `.github/workflows/ci.yml`, desduplicar `AGENTS.md` (`>= 37`) preservando linhas `1–34` (incluindo `SEC-001-F06` intacto) e sincronizar `doc/architecture/TREE.md` e `doc/`.
- **Evidência & Gate:** `13/13` testes isolados em `tmp` (`PASS`), `npm run check:governance` (`0` local / `2` em `--strict-git` sem `.git`), `lint` + `test` + `build` (`PASS`), zero mutação fora da whitelist provada via `sha256sum`. **Gate:** `GOV-L2-AUTO: PASS` · `GOVERNANCE-L2: PASS` · `Implementação: LOCKED`.

## DEC-010 — Decisões Humanas Pós-`L4-FINAL` & Limite de SHA-256 Sem `.git` (`GOV-DOC-RECONCILIATION`) — **FECHADA**
- **Contexto:** Após `L4-FINAL` (read-only), permaneciam itens estruturais fora do escopo autónomo de governação documental.
- **Pendentes originais de decisão humana (registo histórico):**
  1. **`ARQ-002-F10` (`package-lock.json` / `bun.lock`):** `package-lock.json` ausente (quebra `cache: 'npm'` e `npm ci` em `.github/workflows/ci.yml:22,31` e `.github/workflows/firebase-deploy.yml:27,36`) e `bun.lock` divergente (`5feec51c…` vs baseline L3 `1f8a89cf…`).
  2. **Revisão `vite.config.ts` (`95669050…`):** confirmar no GitHub se `host: '0.0.0.0'`, `port: 3000` e `allowedHosts: true` (`server`) devem permanecer.
  3. **Pin `firebase-tools`:** substituir `firebase-tools@latest` por versão fixa em `.github/workflows/ci.yml:43` e `.github/workflows/firebase-deploy.yml:45,72`.
- **Limite explícito sem `.git`:** hashes `sha256sum` provam apenas integridade intra-sessão — não provam autoria, histórico, origem anterior nem `SEC-001`/`DAT-001`.
- **Snapshot histórico pré-fecho:** `GOVERNANCE-L4: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED` · `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD`.
- **Resolução & Fecho (`2026-12-31`, decisão humana — doc-only):**
  1. **`ARQ-002-F10` (`package-lock.json` / `bun.lock`):** resolvido anteriormente em `INF-CI-LOCK` (`sync-lockfile.yml` no GitHub mantendo `bun.lock` no contentor AI Studio — `DONE (CI)`).
  2. **`CFG-VITE-REV` (`vite.config.ts`):** **`DONE`** — decisão humana de **manter** `host: '0.0.0.0'`, `port: 3000` e `allowedHosts: true` no bloco `server`, necessário ao preview AI Studio e sem impacto em `dist/` (zero alteração em `vite.config.ts`).
  3. **Pin `firebase-tools`:** resolvido anteriormente em `INF-CI-PIN` (`firebase-tools 16.0.1` e Supabase CLI `3.6.0` — `DONE (CI)`).
- **Decisão de Gate:** **`DEC-010`: FECHADA** · **`CFG-VITE-REV`: `DONE`** · **`INF/DOC-001`: `DONE / PASS`** *(evidência consolidada em `doc/audits/VALIDATION.md §20`; preservados `GOVERNANCE-L4: PARTIAL`, `Implementação funcional: LOCKED` e `L5: BLOQUEADO`).*

## DEC-011 — Automação Total de Migrations & Deploy no Push (`main`) e Reajuste da Fronteira Humana (`INF-CI-AUTO`)
- **Contexto:** `.github/workflows/supabase-deploy.yml` mantinha `deploy_function` manual por `workflow_dispatch` (default `none`) e desativava `supabase db push`, exigindo aplicação manual de SQL no painel Supabase e seleção manual de cada Edge Function. Entretanto, `firebase-deploy.yml`, `ci.yml`, `sync-lockfile.yml` e `render.yaml` já automatizavam o restante no `push` em `main`.
- **Decisão:**
  1. Reajustar `.github/workflows/supabase-deploy.yml` para executar automaticamente no `push` em `main` (`ci_validate` → `deploy_supabase`: `supabase db push --remote --include-all --yes` ou `--db-url` + `supabase functions deploy` de `activity-checkin` e `dating-photo`), preservando `workflow_dispatch` (`default: deploy_all`) e `verify_live_checkin` isolado.
  2. Alinhar o teste de contrato em `tests/talk2tm.test.ts` e a documentação (`AGENTS.md`, `AEG-CONSTITUTION.md`, `OPERATING-PROTOCOL.md`, `MASTER-PLAN.md`, `TASKS.md`, `CHECKIN-LIVE-RUNBOOK.md`, `supabase/README.md`).
  3. Reajustar a fronteira humano-máquina: nada automatizável é executado manualmente; o operador humano limita-se ao tecnicamente impossível à máquina (`git push` em `main`, gestão de `secrets`, `workflow_dispatch` quando o trigger automático não cobre — ex. `reset-accounts.yml` / `verify_live_checkin` — e decisão de abertura de gate `LOCKED → OPEN`).
- **Decisão de Gate:** **`INF-CI-AUTO`: `DONE (LOCAL) · AGUARDANDO PUSH`** *(evidência CI pendente do `git push` para `main`; `Implementação funcional` regressa a `LOCKED`, `GOVERNANCE-L4: PARTIAL` e `L5: BLOQUEADO` preservados).*

## DEC-012 — Deferimento Pós-Unlock, Modais Lazy (`PERF-001-F06/F07`) & Decomposição Modular (`ARQ-002-F11`)
- **Contexto:** Com `INF-CI-AUTO` / `DEC-011` fechado em `main` (`00b7307`), os dois mandatos P2 abertos (`PERF-001-F06/F07` e `ARQ-002-F11`) visavam eliminar trabalho e importações desnecessárias antes do desbloqueio e decompor os três monolitos de cliente (`src/ui/dating-panel.ts`, `src/ui/dom.ts`, `src/app.ts`) sem alterar contratos públicos, seletores E2E (`ISO-01..08`), workflows CI, regras do Firestore ou Supabase.
- **Decisão:**
  1. **`PERF-001-F06` (`src/app.ts`):** remover `prefetchLocaleChunks()` do `constructor()` e `warmAdminIsolatedClient()` de `init()`, converter `./firebase/admin` em `import type` no topo + `await import('./firebase/admin')` sob demanda em `handleAdminCameraTrigger()`, e agendar ambos os warmups apenas pós-desbloqueio via `schedulePostUnlockWarmups()` dentro de `unlockWithLocalIdentity()` (`requestIdleCallback` / `setTimeout(..., 0)`).
  2. **`PERF-001-F07` (`src/ui/dom.ts`):** retirar a criação e anexação antecipada dos `9` modais pós-desbloqueio de `ChatUI.buildBaseDOM()`, introduzindo construtores preguiçosos `ensureSettingsModal()`, `ensureReportModal()`, `ensureShareSheetModal()`, `ensureBlockedDoneModal()`, `ensureAccountPickerModal()`, `ensureEmailActivationGateModal()`, `ensureCompleteRegistrationModal()`, `ensurePublicProfileModal()` e `ensureActivityProposalModal()` com guarda condicional em `refreshLocale()` para nunca instanciar modais fechados.
  3. **`ARQ-002-F11`:** extrair `16` submódulos coesos mantendo APIs públicas, seletores E2E e corpos estruturais exigidos por `QA-P1-ISO-03` e `tests/talk2tm.test.ts`: `src/ui/dating/{types,avatar,photo-helpers,dom-builder,renderers}.ts` (`dating-panel.ts`: `3917 → 2476` linhas), `src/ui/dom/{modals-core,modals-onboarding,profile-drawer,activity-modal,entry-views,connect-builder,chat-renderer}.ts` (`dom.ts`: `10014 → 5022` linhas) e `src/app/{auth-onboarding,connect-hub,dating-safety,media-notifications}.ts` (`app.ts`: `4969 → 3396` linhas).
- **Decisão de Gate:** **`PERF-001-F06/F07`: `DONE (LOCAL)`** · **`ARQ-002-F11`: `DONE (LOCAL)`** · **`Implementação funcional`: regressa a `LOCKED`** *(preservando `GOVERNANCE-L4: PARTIAL` e `L5: BLOQUEADO`; validação em browser CI pendente apenas do `git push` para `main`).*

## DEC-013 — Simplificação do Ritual AEG, CI Docs-Only & Fonte Única de Estado (`GOV-STREAMLINE`)
- **Contexto:** Após o fecho de `GOVERNANCE-L4: PASS` e o desbloqueio (`Implementação funcional: UNLOCKED`), commits puramente documentais (`doc/**`) estavam a disparar ciclos completos de Firestore Emulator, Playwright Chromium e Firebase Deploy, além de gerar drift semântico entre `MASTER-PLAN.md`, `TASKS.md` e `VALIDATION.md`.
- **Decisão:**
  1. **Fonte única de estado:** `doc/planning/TASKS.md` é a única fonte de verdade para estado vivo de tarefas/gates; `doc/planning/MASTER-PLAN.md` mantém apenas visão/fases/prioridades; `doc/audits/VALIDATION.md` regista apenas marcos e auditorias relevantes (logs rotineiros vivem no GitHub Actions Summary).
  2. **Ritual 1-commit + template curto:** mudanças de código atualizam `doc/` no mesmo commit (sem commits separados apenas para copiar Run IDs), usando o template `ALVO | WL | TESTES | DEPLOY?` em `AGENTS.md` e `.github/copilot-instructions.md`.
  3. **Atalhos npm de manifesto SHA-256:** adicionados `gov:pre` (`--write-manifest /tmp/talk2tm-gov-pre.json`) e `gov:post` (`--compare-manifest /tmp/talk2tm-gov-pre.json`) em `package.json` para sessões locais sem `.git` (sempre consultivos).
  4. **CI Docs-Only:** `.github/workflows/ci.yml` executa sempre `check-governance.mjs --strict-git`, `node --test scripts/check-governance.test.mjs` e `Verify Clean Working Tree`, mas salta `Setup Java 25`, `npm ci`, `lint`, `test`, Emulator, `build` e `e2e_isolation` quando o diff do commit altera exclusivamente `doc/**` (fail-safe: qualquer dúvida corre tudo); `.github/workflows/firebase-deploy.yml` aplica `paths-ignore: ['doc/**']` em `on.push`.
- **Nota de caminho:** registado no ficheiro canónico `doc/governance/DECISIONS.md` (conforme `DEC-004`, evitando criar duplicado sob `doc/planning/`).

## DEC-014 — Endpoints Supabase de Discovery & Liveness: Derivação Automática, Zero-GPS & Burn-After-Review (`FEAT-DAT-GEO-01` / `FEAT-SEC-LIVENESS-01`)
- **Contexto:** Com o fecho local de `FEAT-DAT-GEO-01` (`dating-discovery` + `src/geo.ts` + `20270101_dating_geo_discovery.sql`) e `FEAT-SEC-LIVENESS-01` (`liveness-verify` + `src/liveness.ts` + `20270102_liveness_verification.sql`), os pipelines de build de Hosting e Render ainda declaravam apenas `VITE_PHOTO_STORAGE_ENDPOINT` (e `VITE_ACTIVITY_CHECKIN_ENDPOINT` no Render), além de `TREE.md` não refletir os novos ficheiros.
- **Decisão:**
  1. **Variáveis públicas explícitas + fallback automático sem segredos:** declarar `VITE_ACTIVITY_CHECKIN_ENDPOINT`, `VITE_DATING_DISCOVERY_ENDPOINT` e `VITE_LIVENESS_VERIFY_ENDPOINT` em `.github/workflows/firebase-deploy.yml` (via `secrets.*`, sem valores fixos) e em `render.yaml` (`sync: false`). Quando omitidas, `src/geo.ts` e `src/liveness.ts` derivam automaticamente `https://<PROJECT_REF>.supabase.co/functions/v1/<funcao>` a partir de `VITE_PHOTO_STORAGE_ENDPOINT`, preservando fallback local/Firestore caso o endpoint esteja offline ou inativo.
  2. **Política Zero-GPS (`FEAT-DAT-GEO-01`):** proibido aceitar, persistir ou devolver coordenadas exatas (`lat`/`lng`/`latitude`/`longitude`/`coords`). O índice `public.dating_discovery_index` (RLS estrita, `service_role` apenas) armazena apenas célula geohash grossa de `4–5` caracteres (`~4.9–39 km`), e o cliente recebe apenas bandas amplas (`nearby`, `metro`, `region`, `same_city`, `same_country`, `global`) sem distância exata. A sincronização lê sempre `datingProfiles/{uid}` diretamente no Firestore via Service Account.
  3. **Política Zero-Cost & Burn-After-Review (`FEAT-SEC-LIVENESS-01`):** sem SDK biométrico pago. Desafios CSPRNG (`10 min`, máx. `3` submissões/`24h`) gravam selfies WebP (`<= 200 KB`, validadas por magic bytes) no bucket privado `talk2tm-liveness` (zero URL público). A fila humana `Liveness` em `src/ui/admin.ts` exige JWT Firebase RS256 não-anónimo com `email_verified` igual a `ADMIN_EMAIL` e links assinados de `120s`; ao aprovar, rejeitar ou cancelar, o ficheiro é apagado imediatamente do Storage (`storage_path = NULL`).
  4. **Zero mutação em `package.json` / `firestore.rules` e promoção de estado:** estado vivo permanece em `doc/planning/TASKS.md` como **`DONE (LOCAL)`** até confirmação de workflows verdes no GitHub Actions após `git push origin main` (`DEC-013`).
