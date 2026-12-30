# Runbook E2E — Isolamento Multi-Conta (`QA-P1-ISO-03` / `ISO-08`)

> **Localização:** `doc/execution/E2E-ISOLATION-RUNBOOK.md`
> **Escopo:** Executar e diagnosticar `tests/e2e/account-isolation.spec.ts` contra o Firebase Emulator Suite (`auth:9099`, `firestore:8080`) sem nunca tocar em produção.

---

## 1. Pré-requisitos Locais

- **Node.js 22+** e `npm ci` (ou `npm install`) concluído.
- **Java (Temurin 21/25)** instalado para o Firebase Firestore Emulator.
- **Chromium do Playwright:**
  ```bash
  npx playwright install chromium
  ```
- **Firebase CLI fixada (`16.0.1`):** disponível via `npx -y firebase-tools@16.0.1`.

> **Guarda de segurança:** `src/firebase/firestore.ts` e `tests/e2e/helpers/emulator-admin.ts` só se ligam a emuladores quando `VITE_FIREBASE_USE_EMULATORS=true` **e** o host é estritamente loopback (`127.0.0.1` / `localhost` / `::1`).

---

## 2. Execução Completa (Local)

```bash
npx -y firebase-tools@16.0.1 emulators:exec --only auth,firestore \
  "npx playwright test tests/e2e/account-isolation.spec.ts"
```

Atalho via `package.json`:

```bash
npm run test:e2e:isolation
```

O `playwright.config.ts` constrói o bundle (`vite build`) e inicia `vite preview --host 127.0.0.1 --port 4173 --strictPort` com `VITE_FIREBASE_USE_EMULATORS=true`.

---

## 3. Matriz dos 8 Checks Validados

| ID | Cenário | Verificação |
| :--- | :--- | :--- |
| **`A-1`** | A | Login real da Conta A via UI (`#ttm-login-identifier` + `#ttm-login-pin`), abre conversa privada semeada e confirma canário no DOM |
| **`A-2`** | A | Snapshot de linha de base (`DOM`, `localStorage`, `sessionStorage`, `IndexedDB`, `ServiceWorker`, `CacheStorage`) anexado ao relatório |
| **`B-1`** | B | Logout real via UI (`Conta -> Meus Dispositivos -> Remover` com confirmação em 2 cliques) limpa `talk2tm_session`, `talk2tm_monitor_v1`, `talk2tm_reload_draft_v1` e retorna ao ecrã de bloqueio |
| **`B-2`** | B | Zero fugas de marcadores privados de A em storage/IDB/CacheStorage ou em tráfego de rede após logout |
| **`C-1`** | C | Login real da Conta B via UI; DOM, `localStorage`, `sessionStorage`, `IndexedDB` e `CacheStorage` livres de marcadores de A |
| **`C-2`** | C | Leitura REST direta com `idToken` real da Conta B (e sem autenticação) a `users/{uidA}`, `userPrivacy/{uidA}`, `conversations/{convA}` e `conversations/{convA}/messages/{msgA}` retorna `403 / PERMISSION_DENIED` |
| **`D-1`** | D | Reload completo (`ISO-08`): app abre bloqueada, `talk2tm_session` ausente e zero ressurgimento de dados privados de A |
| **`D-2`** | D | Service Worker (`/sw.js`) e `CacheStorage` guardam apenas shell estático (zero URLs de Firestore/Auth/API/Supabase) |

---

## 4. Artefactos e Diagnóstico

- Em caso de falha (ou no CI quando o job executa), o Playwright gera:
  - `playwright-report/` — relatório HTML interativo com anexos JSON (`snapshot-A-summary.json`, `scenario-B-logout-audit.json`, `scenario-C-accountB-hits.json`, `scenario-D-reload-sw-audit.json`).
  - `test-results/` — `trace.zip`, screenshots, vídeo e `e2e-report.json`.
- Para inspecionar um trace local:
  ```bash
  npx playwright show-trace test-results/<pasta>/trace.zip
  ```

---

## 5. Risco Conhecido Detectado na Auditoria (Pré-Correção)

- Se `B-2`, `C-1` ou `D-1` falharem com hits em `IndexedDB` sob `firestore/[DEFAULT]/...`, trata-se da persistência local do SDK do Firestore (`persistentLocalCache`) que não é limpa em `forgetAccountFromDevice()` nem em `closeCurrentSessionBeforeAccountChange()`. **Não relaxar a asserção** — corrigir a limpeza de persistência no código de aplicação em mandato próprio.
- `leaveSession()` (cadeado do cabeçalho) não chama `signOut(auth)` para sessões persistentes e mantém `startBackgroundMonitor()` ativo; o teste usa `forgetCurrentAccountViaUi` para exercitar o fluxo de saída de conta do dispositivo.
