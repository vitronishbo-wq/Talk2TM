# ARCHITECTURE — Talk2TM (L1 Fronteiras & Contratos)

> **Base:** Audit `ARQ-001`..`INF/DOC-001` + entregas `INF-CI-AUTO` / `PERF-001-F06/F07` / `ARQ-002-F11` (`2026-12-31`) | **Localização:** `doc/architecture/ARCHITECTURE.md`.

## 1. Fronteiras do Sistema
| Camada | Módulos Principais | Dono de Estado & Contrato | Persistência / Egress |
| :--- | :--- | :--- | :--- |
| **Arranque & Shell** | `src/main.ts`, `src/ui/lockscreen.ts`, `src/config.ts` | Arranque React SPA (`startApp()`); PIN/atalhos locais desbloqueiam sessão optimisticamente antes da rede (`PERF-001-F06`: sem prefetch de locales/admin antes do unlock) | `localStorage` (`talk2tm_settings`, cofre v2) |
| **Orquestração & Sessão** | `src/app.ts` (`Talk2TMApp`) + `src/app/{auth-onboarding,connect-hub,dating-safety,media-notifications}.ts` | Dono único da sessão (`currentSession`, listeners, timers, `outboxRetryTimerId`, `activeSwitchNonce`); `resetSessionStateForSwitch()` limpa estado RAM; `schedulePostUnlockWarmups()` difere locales e `./firebase/admin` para pós-unlock | `sessionStorage`/`localStorage` + orquestração Firebase |
| **UI Imperativa / Componentes** | `src/ui/dom.ts` + `src/ui/dom/*` (`7` submódulos), `src/ui/dating-panel.ts` + `src/ui/dating/*` (`5` submódulos), `src/ui/admin.ts` | Espelha estado recebido e delega renderização/construtores aos submódulos; `ChatUI` instancia os `9` modais pós-desbloqueio apenas sob demanda (`ensure*Modal()`, `PERF-001-F07`) | DOM direto + eventos |
| **Identidade & Cofre** | `src/identity.ts`, `src/privacy.ts`, `src/vault-provider.ts` | Cofre multi-conta `AES-256-GCM + PBKDF2(PIN)` + Email Link passwordless / Google OAuth; `forgetAccountFromDevice()` & `deleteAccountPermanently()` purgam caches `localStorage`, `IndexedDB` e RAM (`SEC-001-F09` / `QA-P1-ISO-02`) | `localStorage` (`talk2tm_vault_v2`) + Firebase Auth |
| **Dados Locais & Sync** | `src/storage/indexeddb.ts`, `src/firebase/firestore.ts`, `src/conversation.ts` | `9` object stores IndexedDB; `writeMessageIdempotentlyOnLostAck()` reconcilia `permission-denied` de 2.º `setDoc` via `getDocFromServer` (`DAT-001-F01`) | `IndexedDB` (`talk2tm_db`) + Firestore (`24` coleções) |
| **Domínio Social & Segurança** | `src/dating.ts`, `src/activities.ts`, `src/safety.ts`, `src/referral.ts`, `src/growth.ts` | Discovery finita (`5/dia`), check-in via Edge `activity-checkin` (`SEC-001-F07`), bloqueios/quotas e funil WAU | Firestore + Edge + caches UID-scoped (`clearLocalDatingCachesForUser`, `clearLocalActivitiesForUser`) |
| **Media Engine & Edge** | `src/media/engine/*`, `src/media/photo.ts`, `supabase/functions/dating-photo/index.ts` | WebRTC P2P primeiro; relay cifrado ECDH-ES+A256GCM; `deleteAccountVaultMemory(uid)` purga `memManifests`/`memChunks`/`memEcdhKeys` | `IndexedDB` (`vault_*`) + Supabase (`talk2tm-media`, `talk2tm-relay`) |
| **Governação & Documentação** | `doc/{governance,planning,architecture,execution,audits}/` | Documentação viva organizada por domínio sob `doc/` (`DEC-004`), sem duplicação na raiz | Markdown versionado em `doc/` |

## 2. Dívidas Arquiteturais Rastreadas & Resolvidas
- `ARQ-002-F08`: ciclo estático `src/i18n/index.ts` ↔ `src/utils/phone.ts` (mantido sob monitorização).
- `ARQ-002-F11` (**`DONE (LOCAL)`**): decomposição modular de `src/app.ts` (`3396` linhas + `4` submódulos), `src/ui/dom.ts` (`5022` linhas + `7` submódulos) e `src/ui/dating-panel.ts` (`2476` linhas + `5` submódulos), mantendo contratos públicos e seletores E2E `ISO-01..08` intactos (`DEC-012`).
- `PERF-001-F06/F07` (**`DONE (LOCAL)`**): warmups de locales e `src/firebase/admin.ts` movidos para pós-desbloqueio com `import()` dinâmico; os `9` modais pós-unlock em `ChatUI` migrados para instanciação lazy via `ensure*Modal()` (`DEC-012`).
- `PERF-001` (residual): importação mista estática/dinâmica de `src/media/engine/vault.ts`, `src/activities.ts`, `src/dating.ts` e `src/safety.ts` mantida no chunk principal para evitar ciclos estáticos com `src/identity.ts`.
- `SEC-001-F09`: `vault_chunks` armazena chunks de média após decifragem no cofre local do dispositivo (mitigado por limpeza na troca/esquecimento/eliminação de conta).
