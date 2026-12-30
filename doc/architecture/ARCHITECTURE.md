# ARCHITECTURE — Talk2TM (L1 Fronteiras & Contratos)

> **Base:** Audit `ARQ-001`..`INF/DOC-001` + entrega L3 (`2026-12-30`) | **Localização:** `doc/architecture/ARCHITECTURE.md`.

## 1. Fronteiras do Sistema
| Camada | Módulos Principais | Dono de Estado & Contrato | Persistência / Egress |
| :--- | :--- | :--- | :--- |
| **Arranque & Shell** | `src/main.ts`, `src/ui/lockscreen.ts`, `src/config.ts` | Arranque React SPA (`startApp()`); PIN/atalhos locais desbloqueiam sessão optimisticamente antes da rede | `localStorage` (`talk2tm_settings`, cofre v2) |
| **Orquestração & Sessão** | `src/app.ts` (`Talk2TMApp`) | Dono único da sessão (`currentSession`, listeners, timers, `outboxRetryTimerId`, `activeSwitchNonce`); `resetSessionStateForSwitch()` limpa estado RAM | `sessionStorage`/`localStorage` + orquestração Firebase |
| **UI Imperativa / Componentes** | `src/ui/dom.ts`, `src/ui/dating-panel.ts`, `src/ui/admin.ts` | Espelha estado recebido e executa fluxos de UI (`FE-001-F01`: `dating-panel.ts` acopla upload/compressão e `pending_photo_uploads`) | DOM direto + eventos |
| **Identidade & Cofre** | `src/identity.ts`, `src/privacy.ts` | Cofre multi-conta `AES-256-GCM + PBKDF2(PIN)`; `forgetAccountFromDevice()` & `deleteAccountPermanently()` purgam caches `localStorage`, `IndexedDB` e RAM (`SEC-001-F09` / `QA-P1-ISO-02`) | `localStorage` (`talk2tm_vault_v2`) + Firebase Auth |
| **Dados Locais & Sync** | `src/storage/indexeddb.ts`, `src/firebase/firestore.ts`, `src/conversation.ts` | `9` object stores IndexedDB; `writeMessageIdempotentlyOnLostAck()` reconcilia `permission-denied` de 2.º `setDoc` via `getDocFromServer` (`DAT-001-F01`) | `IndexedDB` (`talk2tm_db`) + Firestore (`24` coleções) |
| **Domínio Social & Segurança** | `src/dating.ts`, `src/activities.ts`, `src/safety.ts`, `src/referral.ts`, `src/growth.ts` | Discovery finita (`5/dia`), check-in `codeHash` SHA-256 local-only, bloqueios/quotas e funil WAU | Firestore + caches UID-scoped (`clearLocalDatingCachesForUser`, `clearLocalActivitiesForUser`) |
| **Media Engine & Edge** | `src/media/engine/*`, `src/media/photo.ts`, `supabase/functions/dating-photo/index.ts` | WebRTC P2P primeiro; relay cifrado ECDH-ES+A256GCM; `deleteAccountVaultMemory(uid)` purga `memManifests`/`memChunks`/`memEcdhKeys` | `IndexedDB` (`vault_*`) + Supabase (`talk2tm-media`, `talk2tm-relay`) |
| **Governação & Documentação** | `doc/{governance,planning,architecture,execution,audits}/` | Documentação viva organizada por domínio sob `doc/` (`DEC-004`), sem duplicação na raiz | Markdown versionado em `doc/` |

## 2. Dívidas Arquiteturais Rastreadas (Não Refactorizadas)
- `ARQ-002-F08`: ciclo estático `src/i18n/index.ts` ↔ `src/utils/phone.ts` (mantido sob monitorização).
- `ARQ-002-F09` / `FE-001-F01` / `ARQ-002-F11`: acoplamento de domínio em `src/app.ts` (`189.8 kB`), `src/ui/dom.ts` e `src/ui/dating-panel.ts`.
- `PERF-001`: importação mista estática/dinâmica de `vault.ts` e criação antecipada de modais antes do unlock.
- `SEC-001-F09`: `vault_chunks` armazena chunks de média após decifragem no cofre local do dispositivo (mitigado por limpeza na troca/esquecimento/eliminação de conta).
