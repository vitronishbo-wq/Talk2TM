# DEPENDENCY-MAP — Talk2TM

> **Base:** Inspeção estática e output de `vite build` (`454 modules`) em `2026-12-31` | **Localização:** `doc/architecture/DEPENDENCY-MAP.md`.

## 1. Grafo de Dependências Críticas (Core Runtime)
- `index.html` → `src/main.ts` → `src/app.ts` (`Talk2TMApp`)
- `src/app.ts` → `src/app/{auth-onboarding,connect-hub,dating-safety,media-notifications}.ts`, `src/identity.ts`, `src/firebase/firestore.ts`, `src/storage/indexeddb.ts`, `src/dating.ts`, `src/activities.ts`, `src/safety.ts`, `src/privacy.ts`, `src/growth.ts`, `src/referral.ts`, `src/media/engine/index.ts`, `src/ui/{dom,dating-panel,lockscreen,media-exchange-modal,pwa-prompt}.ts` + imports dinâmicos (`./firebase/admin`, `./ui/admin`) carregados apenas após desbloqueio (`PERF-001-F06`, chunks separados no `vite build`).
- `src/ui/dom.ts` → `src/ui/dom/{modals-core,modals-onboarding,profile-drawer,activity-modal,entry-views,connect-builder,chat-renderer}.ts` (construtores dos `9` modais pós-desbloqueio invocados lazily via `ensure*Modal()`, `PERF-001-F07`).
- `src/ui/dating-panel.ts` → `src/ui/dating/{types,avatar,photo-helpers,dom-builder,renderers}.ts`
- `src/identity.ts` → `src/privacy.ts`, `src/vault-provider.ts`, `src/firebase/firestore.ts`, `src/storage/indexeddb.ts`, `src/utils/phone.ts`, `src/config.ts` + imports dinâmicos (`./media/engine/vault`, `./activities`, `./dating`) para evitar ciclos estáticos no `forgetAccountFromDevice` / `deleteAccountPermanently`
- `src/dating.ts` → `src/identity.ts` (`isProtectedLegacyUid`), `src/firebase/firestore.ts`, `src/safety.ts`, `src/media/photo.ts`, `src/utils/phone.ts`
- `src/activities.ts` → `src/firebase/firestore.ts`, `src/utils/sanitize.ts`, `src/utils/phone.ts`, `src/types.ts`

## 2. Ciclos & Acoplamentos Conhecidos
- **`ARQ-002-F08` (Ciclo Estático):** `src/i18n/index.ts` ↔ `src/utils/phone.ts` (resolução mútua de metadados/países).
- **Chunks Lazy (`PERF-001-F06`):** `src/firebase/admin.ts` e `src/ui/admin.ts` passam a ser emitidos em chunks próprios separados do bundle inicial e só carregam no acionamento administrativo ou warmup pós-unlock (`schedulePostUnlockWarmups()`).
- **Imports Mistos Estático+Dinâmico (`vite build` warnings):**
  - `src/activities.ts`: dinâmico em `src/identity.ts`, estático em `src/app.ts`, `src/app/dating-safety.ts`, `src/ui/dating-panel.ts`, `src/ui/dating/renderers.ts`, `src/ui/dom.ts`, `src/ui/dom/{activity-modal,profile-drawer}.ts`.
  - `src/dating.ts`: dinâmico em `src/app.ts`, `src/app/connect-hub.ts`, `src/identity.ts`; estático em `src/app.ts`, `src/app/{connect-hub,dating-safety,media-notifications}.ts`, `src/privacy.ts`, `src/ui/dating-panel.ts`, `src/ui/dating/{dom-builder,renderers}.ts`, `src/ui/dom.ts`, `src/ui/dom/profile-drawer.ts`, `src/ui/google-onboarding-wizard.ts`.
  - `src/safety.ts`: dinâmico em `src/app.ts`, estático em `src/app/{connect-hub,dating-safety}.ts`, `src/dating.ts`, `src/firebase/firestore.ts`, `src/identity.ts`, `src/ui/dom/modals-core.ts`.
  - `src/media/engine/vault.ts`: dinâmico em `src/identity.ts`, estático em `src/app.ts`, `src/media/engine/{coordinator,index,transport}.ts`.
  *(Efeito: Vite mantém esses módulos no chunk principal sem duplicação).*

## 3. Dependências de Ferramentas, Lockfiles & Infraestrutura
- **Node/NPM (`AGENTS.md`):** `package.json` (`react@19`, `firebase@12.18.0`, `@sentry/react@10.75.1`, `@google/genai@2.4.0`, `vite@6.2.3`, `tsx@4.21.0`) + `package-lock.json` (`87046` bytes).
- **Divergência (`ARQ-002-F10`):** `bun.lock` (`98592` bytes) ainda presente na raiz sem uso em CI (`.github/workflows/ci.yml` usa `npm ci`).
- **Serviços Externos & CLI Ausentes no Contentor:**
  - `JDK 25` + Firebase Firestore Emulator (`tests/firestore.rules.test.ts`).
  - `Deno` + `Supabase CLI` (`supabase/functions/dating-photo/index.ts`).
  - `Chromium` / `Playwright` (`QA-P1-ISO-03`).
