# DEPENDENCY-MAP — Talk2TM

> **Base:** Inspeção estática e output de `vite build` (`436 modules`) em `2026-12-30` | **Localização:** `doc/architecture/DEPENDENCY-MAP.md`.

## 1. Grafo de Dependências Críticas (Core Runtime)
- `index.html` → `src/main.ts` → `src/app.ts` (`Talk2TMApp`)
- `src/app.ts` → `src/identity.ts`, `src/firebase/firestore.ts`, `src/storage/indexeddb.ts`, `src/dating.ts`, `src/activities.ts`, `src/safety.ts`, `src/privacy.ts`, `src/growth.ts`, `src/referral.ts`, `src/media/engine/index.ts`, `src/ui/{dom,dating-panel,admin,lockscreen,media-exchange-modal,pwa-prompt}.ts`
- `src/identity.ts` → `src/privacy.ts`, `src/firebase/firestore.ts`, `src/storage/indexeddb.ts`, `src/utils/phone.ts`, `src/config.ts` + imports dinâmicos (`./media/engine/vault`, `./activities`, `./dating`) para evitar ciclos estáticos no `forgetAccountFromDevice` / `deleteAccountPermanently`
- `src/dating.ts` → `src/identity.ts` (`isProtectedLegacyUid`), `src/firebase/firestore.ts`, `src/safety.ts`, `src/media/photo.ts`, `src/utils/phone.ts`
- `src/activities.ts` → `src/firebase/firestore.ts`, `src/utils/sanitize.ts`, `src/utils/phone.ts`, `src/types.ts`

## 2. Ciclos & Acoplamentos Conhecidos
- **`ARQ-002-F08` (Ciclo Estático):** `src/i18n/index.ts` ↔ `src/utils/phone.ts` (resolução mútua de metadados/países).
- **Imports Mistos Estático+Dinâmico (`vite build` warnings):**
  - `src/activities.ts`: dinâmico em `src/identity.ts`, estático em `src/app.ts`, `src/ui/dating-panel.ts`, `src/ui/dom.ts`.
  - `src/dating.ts`: dinâmico em `src/identity.ts`, estático em `src/app.ts`, `src/privacy.ts`, `src/ui/dating-panel.ts`, `src/ui/dom.ts`, `src/ui/google-onboarding-wizard.ts`.
  - `src/media/engine/vault.ts`: dinâmico em `src/identity.ts`, estático em `src/media/engine/{coordinator,index,transport}.ts`.
  *(Efeito: Vite mantém os 3 módulos no chunk principal sem duplicação).*

## 3. Dependências de Ferramentas, Lockfiles & Infraestrutura
- **Node/NPM (`AGENTS.md`):** `package.json` (`react@19`, `firebase@12.18.0`, `@sentry/react@10.75.1`, `@google/genai@2.4.0`, `vite@6.2.3`, `tsx@4.21.0`) + `package-lock.json` (`87046` bytes).
- **Divergência (`ARQ-002-F10`):** `bun.lock` (`98592` bytes) ainda presente na raiz sem uso em CI (`.github/workflows/ci.yml` usa `npm ci`).
- **Serviços Externos & CLI Ausentes no Contentor:**
  - `JDK 25` + Firebase Firestore Emulator (`tests/firestore.rules.test.ts`).
  - `Deno` + `Supabase CLI` (`supabase/functions/dating-photo/index.ts`).
  - `Chromium` / `Playwright` (`QA-P1-ISO-03`).
