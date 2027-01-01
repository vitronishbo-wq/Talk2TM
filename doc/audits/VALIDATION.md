# VALIDATION — Relatório de Evidências & Integridade (L4)

> **Data/Hora UTC (validação atual):** `2026-12-31T19:26:00Z` | **Ambiente:** `Linux 4.19.0-gvisor x86_64`, `Node v22.24.0`, `npm 10.9.9` | **`.git`:** `AUSENTE` | **Localização:** `doc/audits/VALIDATION.md`
> **Escopo (`DEC-013` / `GOV-STREAMLINE`):** registo cronológico **apenas de marcos e auditorias relevantes**; o estado vivo dos gates e tarefas reside exclusivamente em `doc/planning/TASKS.md`.

## 1. Evidências Atuais (Execução Directa — `GOV-L4-EXERCISE`, `GOV-L3-EXERCISE` & `GOV-L2-AUTO`)

| Verificação / Caso | Comando / Método | Resultado Atual | Notas / Escopo |
| :--- | :--- | :--- | :--- |
| Suite Isolada `GOV-L4-R-FIX` | `node scripts/check-governance.test.mjs` | **`PASS`** *(`18/18`)* | Positivos, negativos (`--whitelist` repetida/curingas, conflito `ALLOW/FORBID`, `OPEN` sobreposto), `exit 2` dual (`HOLD`+`FAIL`), mutação fora da whitelist e anti-promoção. `TMP_CLEANED=true`. |
| Reconciliação Forense L4-R & Desenho `L4-R-FIX` | Auditoria read-only (`doc/execution/L4-R-FORENSICS.md`) | **`PASS`** *(zero código)* | Origem confirmada (`package-lock.json`/`bun.lock`/`vite.config.ts`), impacto `npm ci` (`ci.yml`/`firebase-deploy.yml`) e causa raiz dos 3 bugs de `check-governance.mjs` documentados. |
| Qualificação L4 (Cenários 1–7) | Fixtures isoladas em `tmp` + auditoria read-only (`doc/execution/L4-EXERCISE.md`) | **`PARTIAL`** | S1/S2/S5/S7 `PASS`; S3/S4/S6 `PARTIAL` (drift `package-lock.json`/`bun.lock`/`vite.config.ts` e lacunas multi-mandato/`--whitelist` repetida em `check-governance.mjs`). `TMP_CLEANED=true`. |
| Verificador de Governação (`local`) | `npm run check:governance` (`node scripts/check-governance.mjs`) | **`PASS`** *(pós-sync, exit `0`)* | Pré-L4 falhou (`exit 1` — `package-lock.json` ausente em disco vs `TREE.md`); pós-sync `TREE.md` + `L4-EXERCISE.md` → `7/7 INV-* PASS`; `ENV-GIT-CHECK`: `NÃO EXECUTADO`. |
| Verificador Estrito (`--strict-git` no contentor) | `node scripts/check-governance.mjs --strict-git` | **`INCONCLUSIVO`** *(pós-sync, exit `2`)* | Pré-L4 devolveu `exit 1` (`INV-TREE-ROBUST` mascarou `exit 2`); pós-sync devolve `exit 2` (`[GOV-HOLD ENV-GIT-CHECK] .git AUSENTE`). |
| Prova Negativa L3 (alteração fora da whitelist) | Simulação isolada em `tmp` com `git init` (`src/config.ts`) | **`PASS`** *(deteção `HOLD`, exit `1`)* | `[GOV-FAIL ENV-GIT-CHECK] fora da whitelist: src/config.ts`; diretório temporário removido no fecho. |
| Suite Isolada `INV-*` (`GOV-L2-AUTO`) | Execução isolada em `tmp` (`13/13`, limpa no fecho) | **`PASS`** *(`13/13`)* | `12/12` cenários base + `1/1` `.git/info/exclude` (`exit 1`). |
| TypeScript (`lint`) | `npm run lint` (`tsc --noEmit`) | **`PASS`** | `0` erros sobre `src/` e `tests/`. |
| Suite Unitária & Crypto | `npm test` (`NODE_ENV=test tsx tests/talk2tm.test.ts`) | **`PASS`** | `73/73` síncronos + `8/8` Media Engine + `67/67` assíncronos. |
| Bundle Produção (`build`) | `npm run build` (`vite build`) | **`PASS`** | `436 modules transformed` (`dist/` gerado sem referências nominais voláteis em `doc/`). |
| Isolamento Local (`QA-P1-ISO-01/02`) | `npm test` (harness real contra `forgetAccountFromDevice`) | **`PASS`** | Provado em Node (`mockStorage` + `LocalMediaVault` RAM `memManifests`); browser real pendente (`QA-P1-ISO-03`). |
| Outbox ACK Perdido (`DAT-001-F01`) | `npm test` (`writeMessageIdempotentlyOnLostAck`) | **`PASS`** | Provado com stubs em memória; Emulator real pendente (`QA-P1-FS04`). |
| Firestore Rules (`QA-P0-F06b`, `QA-P1-FS01..05`, `DAT-001-F06`) | `npm run test:rules` | **`NÃO EXECUTADO`** | `java: not found` (`NO_JAVA` — Firestore Emulator indisponível); `firestore.rules` inalterado. |
| Supabase Edge / Deno (`QA-P2-SUP-01..03`) | `deno test` / `supabase functions serve` | **`NÃO EXECUTADO`** | `deno` e `supabase` CLI ausentes; `supabase/` inalterado. |
| Browser E2E Multi-Conta (`QA-P1-ISO-03`) | Browser headless | **`INCONCLUSIVO`** | Sem Chromium / Playwright no contentor. |

## 2. Registo Histórico (Fases Anteriores)

| Fase / Caso | Data UTC | Resultado Histórico | Evidência / Observação |
| :--- | :--- | :--- | :--- |
| `INF/DOC-001` (Baseline Snapshot) | `2026-12-30T13:33:11Z` | **`HOLD`** | Âncora SHA-256 pré-L3; `.git` `AUSENTE`, `NO_JAVA`, sem Deno/Playwright. |
| Bundle Secret Scan (`QA-P0-F06a`) | `2026-12-30T13:49:38Z` (`DIFF-CHECK`) | **`FAIL`** *(conhecido)* | `src/config.ts` e `AGENTS.md:24-27` inalterados (`SEC-001-F06` escalado ao humano). |

## 3. Integridade Real em Disco — Snapshot Histórico Pré-`L4-R-FIX` (`2026-12-30T14:30:00Z`)

*(Registo histórico preservado sem reescrita; os hashes de `scripts/check-governance.mjs`, `TREE.md`, `CHANGELOG.md`, `CONTROL-TRACEABILITY.md` e `TASKS.md` nesta secção refletem o estado anterior a `GOV-L4-R-FIX`. Artefactos em `dist/` omitidos por volatilidade).*

| Ficheiro | Escopo `GOV-L2-AUTO` | SHA-256 |
| :--- | :--- | :--- |
| `src/config.ts` | Fora da whitelist (`INALTERADO`) | `ba53c265898357ef2b325bd7b076f1858102e8b1ba640e53c37abe5b56069c95` |
| `firestore.rules` | Fora da whitelist (`INALTERADO`) | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` |
| `.gitignore` | Fora da whitelist (`INALTERADO`) | `db691f14fcf678985362a42c6aedb581e42cd6bb99962ce1b44aea460fb2a4df` |
| `package-lock.json` | Fora da whitelist L4 (**`DRIFT EXTERNO: AUSENTE`**) | `AUSENTE` *(baseline L3: `02b97d857c4905a82dd00b7d84b20792cc8e81645a54f8a4405263e85a48a4ae`)* |
| `bun.lock` | Fora da whitelist L4 (**`DRIFT EXTERNO pré-L4`**) | `5feec51c55ab9abfaeb730cb286b597d64c8a658b1902646d31dacc25c8ea71a` |
| `vite.config.ts` | Fora da whitelist L4 (**`DRIFT EXTERNO pré-L4`**) | `95669050c3080d6461bed7501f4a36e077ab2efd1aeef8933def93f0c622fbeb` |
| `tests/talk2tm.test.ts` | Fora da whitelist (`INALTERADO`) | `8b871ea9d989f40ea0750977853322fde50429ae5637c1fc25a4362d7634ed44` |
| `supabase/functions/dating-photo/index.ts` | Fora da whitelist (`INALTERADO`) | `f9da46c96e3f068c1750da1c5992729e000e803d0f7952074f4f89a7216b5fdc` |
| `scripts/check-governance.mjs` | Whitelist (`CRIADO`) | `31641c7ccf3d9f7ed4e7069b16b21514fa9fd5669d4fd752c555924a3ba4aa64` |
| `package.json` | Whitelist (`ATUALIZADO — script check:governance`) | `a75d8bf0bd90733d025c5534250e95266cfab9c95e88886ee2c3dd7b9c8f9a5b` |
| `.github/workflows/ci.yml` | Whitelist (`ATUALIZADO — passo read-only`) | `6a9492e84e5706795f5daffb01f49a3e90e38d9735a9b3c173cdd5aa450b3c4d` |
| `AGENTS.md` | Whitelist (`ATUALIZADO — secção >= 37`) | `67f47772c70d129ae9cda201d3a72c68396ec24a7ea452647ca35771ed6c5143` |
| `doc/architecture/ARCHITECTURE.md` | Whitelist (`doc/`) | `aec6b78aaa091fb61dd0924acce34ef48373b84dc766cc2218c979a6534b96cd` |
| `doc/architecture/DEPENDENCY-MAP.md` | Whitelist (`doc/`) | `ae8a37053ba59b59ad5802e36301acfca7184a529b69d5a8775ee39420787348` |
| `doc/architecture/TREE.md` | Whitelist L3 (`ATUALIZADO`) | `aafec2b12f83107f36aa4ad0a52419751e99b2325a895f92f0116a24b3e1e6af` |
| `doc/execution/CHANGELOG.md` | Whitelist L3 (`ATUALIZADO`) | `14316eaa8d56298bdd76c272f01ab00de6aa8d2938fd78500b78b991a784e994` |
| `doc/execution/L3-EXERCISE.md` | Whitelist L3 (`CRIADO`) | `12ff303a2fc50d582b0a57825a35f89cbd8b038b96ca3acee7cecced284cc5bd` |
| `doc/governance/AEG-CONSTITUTION.md` | Fora da whitelist L3 (`INALTERADO`) | `7077e4a43656d82be2e669f165c5da876b55a0b39469e14ec4f7193366553490` |
| `doc/governance/OPERATING-PROTOCOL.md` | Fora da whitelist L3 (`INALTERADO`) | `a7e80a324655510d50acfff8d53c048a58454d4264cc14e75561763b53ca613e` |
| `doc/governance/CONTROL-TRACEABILITY.md` | Fora da whitelist L3 (`INALTERADO`) | `14dc0aa1df0f2ce4d9afb933e58f22066a4f85b33eddd0cfe0628b94ffffe70f` |
| `doc/governance/DECISIONS.md` | Fora da whitelist L3 (`INALTERADO`) | `b6b8d1a06e3b43ddfb872569bae7998adbae4684d3746f03a74f170bae858b8b` |
| `doc/planning/MASTER-PLAN.md` | Fora da whitelist L3 (`INALTERADO`) | `6377eb9a7afdc02a002d0c6b9d36d06f0d6252479a744d457079a828b49e09b5` |
| `doc/planning/TASKS.md` | Whitelist L3 (`ATUALIZADO`) | `19c4e90cc0cfc0f3747429dfc7870a492bb5854965fb32e158e04032e7ca8e8a` |

## 4. Snapshot Pós-`L4-R-FIX` (`GOV-DOC-RECONCILIATION` — `2026-12-30T15:19:00Z`)

> **Limite de confiança sem `.git`:** neste contentor sem `.git`, `sha256sum` prova **apenas integridade intra-sessão** — **não** prova autoria, histórico, origem anterior, sincronia remota nem `SEC-001`/`DAT-001`.

| Ficheiro | Tipo / Nota | SHA-256 Pós-`L4-R-FIX` |
| :--- | :--- | :--- |
| `scripts/check-governance.mjs` | Verificador (`GOV-L4-R-FIX`) | `9aae0f950eb4891c3e43c706613626b5fe319c2f39c1b6ab1b94e5de3d589f51` |
| `scripts/check-governance.test.mjs` | Suite isolada (`18/18 PASS`) | `6db63b5c7f5f5fc0e62534141722f4cddb02989a56395694b7582802897fe742` |
| `doc/architecture/TREE.md` | Índice sincronizado (`15` ficheiros) | `3a6da27082be3996edb2a7cc14a3bc5c7ce0913db85d33861151b50eb86e857f` |
| `doc/governance/CONTROL-TRACEABILITY.md` | Contrato CLI atualizado (`§6.1`) | `91c98a5c95a67e3cc1bf506caed8c19b0f391f2a86b0c6d632761715b256da0e` |
| `doc/execution/L4-R-FORENSICS.md` | Forense L4-R (`INALTERADO`) | `c1c1bd40f6653b5d79e1d4d212e3f667449f62f2839c0d8a757a757f354b145a` |
| `doc/execution/L4-R-FIX.md` | Relatório pós-reconciliação | `a7c744cfa3844abe5efc17cbfa51acf3f2b18b50b8c8fb6958bccb0b6748dd7b` |
| `doc/governance/DECISIONS.md` | `DEC-010` anexada | `0d98dbc2167ce72eb1036c4393a9e1b9361310220e44d0d4502cc217a45e9d11` |
| `doc/execution/CHANGELOG.md` | Hash pós-edição *(pré-fecho sem circularidade; pré-reconciliação: `2bc671de…`)* | `5ce60850a037565359a2d24210b736e0519f3fa7dda76ddf21a76ffcdc674a59` |
| `doc/planning/TASKS.md` | Hash pós-edição *(pré-fecho sem circularidade; pré-reconciliação: `e91b964a…`)* | `39a881d1deaaf801bf2b3e9b54d302231ca6419c23271bdfb79039eed727a72b` |

- **Pendentes de decisão humana (`DEC-010`):** `ARQ-002-F10` (`package-lock.json` ausente / `bun.lock` `5feec51c…`), revisão `vite.config.ts` (`95669050…`), pin `firebase-tools` (`ci.yml:43`, `firebase-deploy.yml:45,72`).
- **Gates preservados (zero promoção):** `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED` · `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD`.

## 5. Fecho Local `SEC-001-F06` — Expurgo Legado no Cliente & Scan `dist/` (`2026-12-30T16:42:04Z`)

> **Limite de confiança sem `.git`:** neste contentor sem `.git`, `sha256sum` prova **apenas integridade intra-sessão** — **não** prova autoria, histórico, sincronia remota nem fecho de `SEC-001`/`DAT-001` em produção.
> **Gates preservados (zero promoção):** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

- **Escopo concluído (cliente & testes):** removidos credenciais, fluxos de login e migração legados em `16` ficheiros (`src/config.ts`, `src/app.ts`, `src/ui/lockscreen.ts`, `src/ui/dom.ts`, `src/identity.ts`, `src/types.ts`, `src/firebase/firestore.ts`, `src/firebase/diagnostic.ts`, `src/firebase/admin.ts`, `src/growth.ts`, `src/privacy.ts`, `src/observability.ts`, **`src/dating.ts`**, **`src/ui/dating-panel.ts`**, `tests/talk2tm.test.ts`, `tests/verify-live-authz.ts`), sem stubs mortos.
- **Preservados intactos:** `plan = 'Base Orgânico'` e contas `u_<hash>@talk2tm.internal` (`src/utils/phone.ts`), bem como `firestore.rules`, `scripts/reset-accounts.mjs`, `.github/workflows/reset-accounts.yml`, `package.json`, `package-lock.json`, `bun.lock`, `vite.config.ts` e `AGENTS.md`.
- **Varredura de segredos legados (`src/` e `dist/`):** **`0` ocorrências** em código-fonte `src/` e artefactos compilados em `dist/` (sem referências nominais a chunks voláteis).

### 5.1 Resultados de Verificação (`SEC-001-F06`)

| Verificação | Comando | Resultado | Nota |
| :--- | :--- | :--- | :--- |
| Governação (`local`) | `npm run check:governance` | **`PASS`** *(exit `0`)* | `7/7 INV-* PASS`; `ENV-GIT-CHECK`: não executado (`.git` ausente). |
| TypeScript (`lint`) | `npm run lint` (`tsc --noEmit`) | **`PASS`** *(exit `0`)* | `0` erros em `src/` e `tests/`. |
| Suite Unitária & Crypto | `npm test` | **`PASS`** *(exit `0`)* | `73/73` síncronos + `8/8` Media Engine + `67/67` assíncronos. |
| Build Produção (`build`) | `npm run build` | **`PASS`** *(exit `0`)* | Bundle compilado em `dist/` sem erros. |
| Scan Legado `src/` + `dist/` | Verificação regex sobre `src/` e `dist/` | **`PASS`** *(`0` hits)* | Zero credenciais/helpers legados no bundle cliente. |

### 5.2 Snapshot SHA-256 Pós-`SEC-001-F06`

| Ficheiro | Estado `SEC-001-F06` | SHA-256 |
| :--- | :--- | :--- |
| `src/config.ts` | Modificado (`EXPURGO LEGADO`) | `56f8da6bffb1f7affe12875222d78c953e185f38db08c213c78dbd7def6a386b` |
| `src/app.ts` | Modificado (`EXPURGO LEGADO`) | `8230ec63fed30b5722a11129be9960929a21271c8efa0bc3f1ef133bf250795c` |
| `src/ui/lockscreen.ts` | Modificado (`EXPURGO LEGADO`) | `1522248b8dfa6c9a6ee93fad0f5b7594dc0eba6ea7012488ed5a7cbb3d4df933` |
| `src/ui/dom.ts` | Modificado (`EXPURGO LEGADO`) | `eee8b5e5c476d2e2a50bbff9d17013cbe751c0be413f7bbe3e15a667d7425524` |
| `src/identity.ts` | Modificado (`EXPURGO LEGADO`) | `905afb61ab2a20aa614b2229a6ff97953ec8f65bdd599cfa24369b0e76210c73` |
| `src/types.ts` | Modificado (`EXPURGO LEGADO`) | `998b4e3c8cce57a2998710307b800ecc6e42713802039825c1358d6aae4e3d63` |
| `src/firebase/firestore.ts` | Modificado (`EXPURGO LEGADO`) | `bdef3b100d1004de51531181db4ee2c9c46d9247e001be44d295460ce4cccb56` |
| `src/firebase/diagnostic.ts` | Modificado (`EXPURGO LEGADO`) | `4bfa011afed4833a8585b594aab991c85582a6b42edc095bf9f1babd753f2c98` |
| `src/firebase/admin.ts` | Modificado (`EXPURGO LEGADO`) | `64e77717dc3d05a2062255fcfa847783aec7fe05ec23489a973f9b706007d08a` |
| `src/growth.ts` | Modificado (`EXPURGO LEGADO`) | `354e1711579b9b6fe799232533aeb76ba0bd3ef146441c9b9dad1ced71403f23` |
| `src/privacy.ts` | Modificado (`EXPURGO LEGADO`) | `65b35717171a75eb20308a31906ccdb2e9a819cd10464041e365890dc9257bac` |
| `src/observability.ts` | Modificado (`EXPURGO LEGADO`) | `e84b35f0f2bde3a695aff967e014afef532600f151df2aa54ad2d0f3b80db0ff` |
| `src/dating.ts` | Modificado (`EXPURGO LEGADO — import/uso isProtectedLegacyUid`) | `e9a752fd66ba2f50863061f9daada01b3604cd9e806a866d01b123565be6ae75` |
| `src/ui/dating-panel.ts` | Modificado (`EXPURGO LEGADO — import/uso isProtectedLegacyUid`) | `de01925393a443aeeaba3cb55a7702b199f741dd1e53ff59522d920c52089618` |
| `tests/talk2tm.test.ts` | Modificado (`ALINHADO SEC-001-F06`) | `ce020acb99e992c6159e0e7e05dd9d04d61e95696526a7826ab5f2c5be40265b` |
| `tests/verify-live-authz.ts` | Modificado (`ENV VARS LIVE_AUTHZ_*`) | `02447d8f5f1c3c3f26e6de5d97eefe686731c3feb2844c9feec618346f4276fb` |
| `src/utils/phone.ts` | Protegido (`INTACTO — u_<hash>`) | `f976c1b9642f4951f47c8de4b8046905b6918c129889b864cedcacb04eb7c493` |
| `firestore.rules` | Protegido (`INTACTO`) | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` |
| `scripts/reset-accounts.mjs` | Protegido (`INTACTO`) | `26288b85ae06e1b07ff65c59b551e43dbcc64c7b0d69b70aa49ef4881186c07b` |
| `.github/workflows/reset-accounts.yml` | Protegido (`INTACTO`) | `de62921ac3a7fbe0b336bd8f78799454726b3b0588d7b5a6f948e3996494e416` |
| `package.json` | Protegido (`INTACTO`) | `a75d8bf0bd90733d025c5534250e95266cfab9c95e88886ee2c3dd7b9c8f9a5b` |
| `package-lock.json` | Protegido (`INTACTO — lockfileVersion 3`) | `752dbc23061514fc3cb65a245e7829548314b2e56ca3f4ba7a96723a17bc9ba4` |
| `bun.lock` | Protegido (`INTACTO`) | `5feec51c55ab9abfaeb730cb286b597d64c8a658b1902646d31dacc25c8ea71a` |
| `vite.config.ts` | Protegido (`INTACTO`) | `95669050c3080d6461bed7501f4a36e077ab2efd1aeef8933def93f0c622fbeb` |
| `AGENTS.md` | Protegido (`INTACTO`) | `67f47772c70d129ae9cda201d3a72c68396ec24a7ea452647ca35771ed6c5143` |

- **Pendentes fora da WL / ação humana:** rotação e limpeza de contas no Firebase Auth/Firestore de produção, `firestore.rules`, `scripts/reset-accounts.mjs`, `.github/workflows/reset-accounts.yml`, `AGENTS.md`, `.github/copilot-instructions.md`, revisão de `tests/test-realtime.ts:39` e execução de `npm run test:rules` (`NO_JAVA`).
- **Fronteira operacional:** sem `.git` no contentor; `git push` e conferência de logs no GitHub Actions (`ci.yml`, `firebase-deploy.yml`) pertencem ao utilizador.

## 6. `SEC-001-F06-FECHO` — Expurgo de Resíduos e Endurecimento de Regras (`2026-12-30T16:58:04Z`)

> **Limite de confiança sem `.git`:** neste contentor sem `.git`, `sha256sum` prova **apenas integridade intra-sessão** — **não** prova autoria, histórico, origem anterior, sincronia remota nem estado de `SEC-001`/`DAT-001` em produção.
> **Gates preservados (zero promoção):** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.
> **Veredicto deste mandato:** **`BLOQUEADO`** — `npm test` falha em asserções legadas de `tests/talk2tm.test.ts` (fora da WL de `8` ficheiros).

- **Resíduos removidos (6 ficheiros na WL):**
  - `firestore.rules`: removidos helpers/fluxos legados (`isLegacyPairEmail`, `legacyDisplayNameForEmail`, `isProtectedLegacyUid`, `isRoomParticipant`, `canJoinOrRecoverLegacyRoom`, `isVerifiedLegacyBridgePair` e checagens associadas); `/rooms/{roomId}` e `/messages/{messageId}` de topo fechados (`allow read, write: if false;`); `isAdmin()` preservado.
  - `firestore.rules` (`SEC-001-F01`): `userBlocks/{blockId}` `allow delete` exige `resource.data.blockerUid == request.auth.uid`.
  - `firestore.rules` (`SEC-001-F02`): `formatUtcDayKey`/`isServerDayKey` vinculam `dayKey` em `userRateLimits` a `request.time` (UTC ±1 dia para tolerar fuso horário local do cliente sem falsificação arbitrária).
  - `firestore.rules` (`SEC-001-F07`): `isValidActivityCheckInSelfVerify` exige janela `[scheduledAt - 15m, expiresAt]` mantendo `codeHash` imutável e `verifiedBy` append-only *(nota: prova criptográfica do segredo no servidor exige Cloud Function / backend dedicada)*.
  - `scripts/reset-accounts.mjs`: removidos e-mails preservados fixos; aceita lista opcional em `RESET_PRESERVED_EMAILS`, mantendo `--confirm-reset`.
  - `.github/workflows/reset-accounts.yml`: removidos nomes/e-mails/PINs legados; adicionado input opcional `preserved_emails` ligado a `RESET_PRESERVED_EMAILS`, mantendo `RESETAR_CONTAS` e `FIREBASE_SERVICE_ACCOUNT`.
  - `AGENTS.md` e `.github/copilot-instructions.md`: removidos referências de modo calculadora e códigos/PINs fixos; atualizados para autenticação direta Talk2TM (`Governação AEG` e `Ordem Estrita` preservados).
  - `tests/test-realtime.ts`: removido fallback de configuração/chave de API hardcoded (exige `firebase-applet-config.json` ou as `6` variáveis `VITE_FIREBASE_*`) e identificadores legados.
- **Scan residual e sintaxe:** **`0` ocorrências** de nomes/PINs/helpers legados ou chaves de API nos `6` ficheiros editados; balanço estrutural `{}`/`()` em `firestore.rules` = `0`/`0` (sem validação semântica do emulador por `NO_JAVA`).

### 6.1 Resultados de Verificação (`SEC-001-F06-FECHO`)

| Verificação | Comando | Resultado | Exit Code | Nota |
| :--- | :--- | :--- | :--- | :--- |
| TypeScript | `npx tsc --noEmit` | **`PASS`** | `0` | `0` erros em `src/` e `tests/`. |
| Governação (`local`) | `npm run check:governance` | **`PASS`** | `0` | `7/7 INV-* PASS`; `ENV-GIT-CHECK`: não executado (`.git` ausente). |
| TypeScript (`lint`) | `npm run lint` | **`PASS`** | `0` | `0` erros em `src/` e `tests/`. |
| Suite Unitária | `npm test` | **`FAIL`** | `1` | Bloqueado fora da WL: `tests/talk2tm.test.ts:1480` (`Mensagens legadas em /messages devem exigir senderId == request.auth.uid`); demais asserções legadas nas linhas `1497-1503`, `1555`, `1725-1728`, `1803`, `1812`. |
| Build Produção | `npm run build` | **`PASS`** | `0` | Artefactos gerados em `dist/` (sem nomes de chunks voláteis em `doc/`). |
| Firestore Emulator | `npm run test:rules` | **`NÃO EXECUTADO`** | — | `NO_JAVA` (`fora de escopo`); alerta CI: `tests/firestore.rules.test.ts:105` e casos legados da sala `/rooms` requerem atualização na WL antes do CI passar. |

### 6.2 Snapshot SHA-256 (`SEC-001-F06-FECHO`)

| Ficheiro | Estado | SHA-256 |
| :--- | :--- | :--- |
| `firestore.rules` | Modificado (WL) | `65276254909e047bf2465c692595d719c62ed1312130675d31cc0b649060f428` |
| `scripts/reset-accounts.mjs` | Modificado (WL) | `966a5c4707165e6601690195087b43c87a239bd557437d847178fd7fb904b58f` |
| `.github/workflows/reset-accounts.yml` | Modificado (WL) | `9c594c95d240168c759d6964744738aef05c03e4d170f7925bd7446f51494aec` |
| `AGENTS.md` | Modificado (WL) | `79ed56e07c858d5fc380a8e3c5596252eb35f6ff0defe0fc2f3e7d3954685cf2` |
| `.github/copilot-instructions.md` | Modificado (WL) | `06bf14002a967d6b95d635e32d06e844c5e2905bd2f46c3528dfe8a500adc7e4` |
| `tests/test-realtime.ts` | Modificado (WL) | `a5b4f77918414b33cdd77d0911ecde4353ed1f6e4bc29da95a73144d6ca327a1` |
| `tests/talk2tm.test.ts` | Fora da WL (`INTACTO`) | `ce020acb99e992c6159e0e7e05dd9d04d61e95696526a7826ab5f2c5be40265b` |
| `tests/firestore.rules.test.ts` | Fora da WL (`INTACTO`) | `bfbe725601c0f67029434c5c7e4b18474081c19e524e1620e80164332c144db3` |

- **Pedido mínimo de expansão de WL:** `tests/talk2tm.test.ts` e `tests/firestore.rules.test.ts` (alinhar asserções às regras pós-expurgo e adicionar regressões `SEC-001-F01`/`F02`/`F07`).
- **Ações humanas pós-push:** confirmar CI (`npm run test:rules` em Java disponível), limpar contas legadas em Auth/Firestore de produção *(concluído em `§7`)*, publicar regras (`firebase deploy --only firestore:rules`) e executar `git push`.

## 7. Limpeza Seletiva em Produção — Contas Não-Google (Auth + Firestore) (`2026-12-30T17:46:32Z`)

> **Fonte:** relatório JSON gerado em runtime pelo workflow `.github/workflows/reset-accounts.yml` (GitHub Actions, executado pelo operador humano).
> **Gates preservados (zero promoção):** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

- **Projeto:** `gen-lang-client-0618196986`
- **Executado em (UTC):** `2026-12-30T17:46:32.719Z`
- **Modo:** `execute` (`dry_run: false`)
- **Regra aplicada:** preservar contas com `providerId === 'google.com'` (independentemente do plano); `extraPreservedEmailsCount: 0`; expurgar o restante.
- **Firebase Auth:** `totalBefore: 23` · **`preservedCount: 4`** *(UIDs Google preservados, omitidos por minimização)* · **`deletedCount: 19`** · `errorsCount: 0`.
- **Firestore (resumo):** **`320` docs raiz eliminados** *(de `348`; `28` mantidos)* + **`60` subdocs eliminados** *(de `60`; `0` mantidos)* = **`380` docs eliminados** (incluindo legadas `rooms: 1` e `messages: 96`).
- **Verificação de referências órfãs (`orphanCheck`):** `executed: true` · **`passed: true`** · **`count: 0`** · `samples: []`.

### 7.1 Detalhe por Coleção & Subcoleção

| Coleção / Subcoleção | Modo | Total | Mantidos | Eliminados |
| :--- | :--- | ---: | ---: | ---: |
| `rooms` *(legado)* | `purge_all` | 1 | 0 | 1 |
| `messages` *(legado)* | `purge_all` | 96 | 0 | 96 |
| `users` | `owner` | 20 | 3 | 17 |
| `userProfiles` | `owner` | 20 | 3 | 17 |
| `phoneLookup` | `owner` | 19 | 2 | 17 |
| `usernames` | `owner` | 15 | 3 | 12 |
| `userPrivacy` | `owner` | 16 | 3 | 13 |
| `publicDirectory` | `owner` | 15 | 2 | 13 |
| `loginDirectory` | `owner` | 37 | 4 | 33 |
| `userRateLimits` | `owner` | 7 | 0 | 7 |
| `referralLinks` | `owner` | 16 | 2 | 14 |
| `referralStats` | `owner` | 3 | 0 | 3 |
| `growthTelemetry` | `owner` | 16 | 2 | 14 |
| `mediaKeys` | `owner` | 7 | 2 | 5 |
| `datingProfiles` | `owner` | 9 | 2 | 7 |
| `conversations` | `bilateral` | 13 | 0 | 13 |
| `conversationInvites` | `bilateral` | 17 | 0 | 17 |
| `datingLikes` | `bilateral` | 15 | 0 | 15 |
| `datingMatches` | `bilateral` | 3 | 0 | 3 |
| `userBlocks` | `bilateral` | 0 | 0 | 0 |
| `moderationReports` | `bilateral` | 0 | 0 | 0 |
| `referralAttributions` | `bilateral` | 2 | 0 | 2 |
| `mediaTransfers` | `bilateral` | 1 | 0 | 1 |
| `activities` | `activity` | 0 | 0 | 0 |
| `conversations/*/messages` *(sub)* | `subcollection` | 45 | 0 | 45 |
| `datingProfiles/*/evaluations` *(sub)* | `subcollection` | 15 | 0 | 15 |

### 7.2 SHA-256 dos Artefactos de Limpeza Atualizados

| Ficheiro | Estado | SHA-256 |
| :--- | :--- | :--- |
| `scripts/reset-accounts.mjs` | Atualizado (`google.com` + Firestore 24+3 + órfãos) | `96d71b4fbb318398a05497c279d2cd10e5b27199fbbbdb283741236d8e355544` |
| `.github/workflows/reset-accounts.yml` | Atualizado (`dry_run` + delegação ao script + summary JSON) | `6e1200f6817fc2b8e3f861f1b4edd6fd5bd89fe0a0eb60c129628e9682a300ac` |

## 8. Verificação de Alinhamento dos Testes & Tentativa de Deploy de `firestore.rules` (`2026-12-30T17:54:00Z`)

> **Gates preservados (zero promoção):** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

- **Testes já alinhados em disco (nenhuma edição necessária):**
  - `tests/talk2tm.test.ts` (`4fd997e94adfad5ea5b5cfdfd5ce97ccb878a317aedebf9673781c98f36e9805`): `npm test` → **`PASS`** (`74/74` síncronos + `8/8` Media Engine + `67/67` assíncronos), cobrindo `/rooms` e `/messages` fechados, `reset-accounts.mjs` e `SEC-001-F01`/`F02`/`F07`.
  - `tests/firestore.rules.test.ts` (`ca32cb2b6a4456f06aad055d5d2b0f44f5f139e5b33c4407d8f3c44a359d3c4e`): `0` referências a helpers/contas legadas; cobre `/rooms`/`/messages` fechados (cenários `9`, `10`, `12`, `13`, `16`), `SEC-001-F01` (linha `1806–1808`), `SEC-001-F02` (linha `1976–2015`) e `SEC-001-F07` (linha `3364–3405`); `npx tsc --noEmit` → **`PASS`** (`0` erros).
  - `firestore.rules` (`65276254909e047bf2465c692595d719c62ed1312130675d31cc0b649060f428`): inalterado.
- **Execução Emulator local (`npm run test:rules`):** **`NÃO EXECUTADO`** (`NO_JAVA`).
- **Deploy de `firestore.rules` via ferramenta AI Studio (`deploy_firebase`):** **`BLOQUEADO`** — erro `The caller does not have permission`.
- **Ação humana final:** executar o workflow `.github/workflows/firebase-deploy.yml` no GitHub Actions (`push` em `main` ou `workflow_dispatch`), que corre Java 25 + `tests/firestore.rules.test.ts` no Emulator e publica `firestore:rules,firestore:indexes` com o secret `FIREBASE_SERVICE_ACCOUNT` (ou localmente via `npm run deploy:firestore`).

## 9. Fecho Firebase `#112` (`f3bce75`) & Endurecimento Edge `SEC-001-F04/05/08` (`2026-12-30T18:05:00Z`)

> **Gates preservados (zero promoção indevida):** `SEC-001: PARTIAL` *(aguarda deploy Supabase de `F04/05/08` e prova criptográfica backend de `F07`)* · `DAT-001: PARTIAL` *(aguarda E2E browser `QA-P1-ISO-03`)* · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

### 9.1 Fecho de Deploy Firebase (`#112` / `f3bce75`)
- **Workflow:** `Deploy to Firebase (Hosting, Firestore Rules & Indexes)` (`#112`), disparado por push `f3bce75`, estado **`Success`** (`1m 30s`, reportado pelo operador).
- **Itens encerrados / atualizados em `TASKS.md`:** `SEC-001-F06` (`DONE (PRODUÇÃO)`), `SEC-001-F01` (`DONE (PRODUÇÃO)`), `SEC-001-F02` (`DONE (PRODUÇÃO)`), `DAT-001-F06` (`DONE (CI)`), e `SEC-001-F07` (`PARTIAL (REGRA EM PRODUÇÃO)` — resta prova criptográfica backend futura).

### 9.2 Endurecimento Local `SEC-001-F04/05/08` (`dating-photo` Edge Function + Cliente)
- **`SEC-001-F04` (JWT anónimo & algoritmo):** `jwtVerify` em `supabase/functions/dating-photo/index.ts` agora fixa `algorithms: ['RS256']` e rejeita tokens com `firebase.sign_in_provider === 'anonymous'`.
- **`SEC-001-F05` (`relay-health` autenticado):** `GET ?action=relay-health` exige Firebase ID Token válido (não anónimo), e `SupabaseRelayHttpAdapter.probeQuota(idToken?)` em `src/media/engine/transport.ts` passa `Authorization: Bearer <token>` (encaminhando `params.idToken` quando fornecido).
- **`SEC-001-F08` (posse `relay_objects`, `relay-ack`, `Cache-Control` e fuga de erros):**
  - `POST ?action=relay-chunk` verifica `existingRows` em `relay_objects` antes de escrever no Storage ou fazer `upsert` — devolve `403 STORAGE_PERMISSION_DENIED` se `sender_uid`/`recipient_uid` não coincidirem e `409 RELAY_TRANSFER_MISMATCH` se `total_chunks` divergir.
  - `DELETE ?action=relay-ack` passou de `rows.some(...)` para `rows.every(...)`.
  - Upload de fotos WebP ajustado de `cacheControl: '31536000'` (1 ano) para `cacheControl: '300'` (5 min).
  - Removida exposição de `detail: *.message` interno nas respostas de erro de Storage/Postgres (`keepalive`, `health`, `relay-health`, `relay-chunk`, upload de foto).
- **Verificações executadas:**
  - `npm test` → **`PASS`** (`74/74` síncronos + `8/8` Media Engine incl. novas asserções `SEC-001-F04/05/08` + `67/67` assíncronos).
  - `npm run lint` (`tsc --noEmit`) → **`PASS`** (`0` erros).
  - `npm run build` (`vite build`) → **`PASS`**.
  - Sintaxe Edge (`esbuild --format=esm --target=es2022`) → **`PASS`** *(runtime Deno/Supabase CLI indisponível no contentor)*.
- **Pendente humano:** executar `git push` e deploy da Edge Function via `.github/workflows/supabase-deploy.yml`.

### 9.3 Snapshot SHA-256 (`SEC-001-F04/05/08`)

| Ficheiro | Estado | SHA-256 |
| :--- | :--- | :--- |
| `supabase/functions/dating-photo/index.ts` | Modificado (`SEC-001-F04/05/08`) | `959c74c7dedd675ceff301047d0d7764f91fe99e44116fb813e7f165b3069ad2` |
| `src/media/engine/transport.ts` | Modificado (`Bearer` em `relay-health`) | `61cc173f2409dea1fa0669ade26beff3cfd7aa7a17eb0340fdf2a92067f8d0bc` |
| `src/media/engine/types.ts` | Modificado (`idToken?` em `probeQuota`) | `53ada6ea9e1cde1c3fc4b1b42570d54ce70fb2209060dbcb304bd3f8f832cf38` |
| `tests/media-engine.test.ts` | Modificado (asserções `SEC-001-F04/05/08`) | `92a90beddd97856c39cc64c04fc162af2f16e2b3f574a26c3dc6ef713f760abc` |

## 10. Fecho em Produção Supabase `SEC-001-F04/05/08` (`2026-12-30T18:26:00Z`)

> **Gates preservados (zero promoção indevida):** `SEC-001: PARTIAL` *(apenas `SEC-001-F07` prova criptográfica backend futura em aberto)* · `DAT-001: PARTIAL` *(aguarda E2E browser `QA-P1-ISO-03`)* · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

- **Workflow:** `.github/workflows/supabase-deploy.yml` (execuções **`#6`** e **`#7`**, commit `2905f14`), estado **`Success`** (reportado pelo operador).
- **Correção pré-deploy aplicada:** `supabase db push --remote --yes` em `.github/workflows/supabase-deploy.yml` (SHA-256: `5cd927c4a789034f80269b105cb247d91fcb90f28e7d45f55d0ddb0ce4947703`) para compatibilidade com Supabase CLI `latest` contra o projeto remoto `talk2tm` (`ekdwlfdtddquremiuoxc`).
- **Itens encerrados em `TASKS.md`:** `SEC-001-F04`, `SEC-001-F05` e `SEC-001-F08` (`QA-P2-SUP-01..03`) → **`DONE (PRODUÇÃO)`**.

## 11. Limpeza `ARQ-002-F10` / `ARQ-001` & Pin `INF-CI-PIN` (`2026-12-30T18:29:00Z`)

> **Gates preservados (zero promoção indevida):** `SEC-001: PARTIAL` *(apenas `F07` prova backend futura)* · `DAT-001: PARTIAL` *(aguarda `QA-P1-ISO-03`)* · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

- **`ARQ-002-F10` / `ARQ-001`:**
  - Removidos `eliminar.tsx` (`0` bytes) e `app.ts` legado da raiz (zero referências em `src/`, `tests/` e configs).
  - Atualizado `README.md` para refletir a arquitetura atual (Talk2TM direto, chat bilateral, Dating/Atividades, Media Engine, Supabase Edge Function e `doc/`).
  - Sincronizado `doc/architecture/TREE.md` removendo `app.ts` e `eliminar.tsx`.
  - Nota de lockfile: `bun.lock` é mantido pelo runtime do contentor AI Studio; `package-lock.json` reside no repositório GitHub (usado por `npm ci` nos workflows).
- **`INF-CI-PIN`:**
  - Fixado `firebase-tools@16.0.1` (substituindo `@latest`) em `.github/workflows/ci.yml:43` e `.github/workflows/firebase-deploy.yml:45,72`.
  - `CFG-VITE-REV` (`vite.config.ts`) mantido intacto para decisão humana.
- **Verificações executadas:**
  - `npm run check:governance` → **`PASS`** (`7/7 INV-* PASS`).
  - `node scripts/check-governance.test.mjs` → **`PASS`** (`18/18`).
  - `npm test` → **`PASS`** (`74/74 + 8/8 + 67/67`).
  - `npm run lint` (`tsc --noEmit`) → **`PASS`** (`0` erros).
  - `npm run build` (`vite build`) → **`PASS`**.

### 11.1 Snapshot SHA-256

| Ficheiro | Estado | SHA-256 |
| :--- | :--- | :--- |
| `README.md` | Atualizado (`ARQ-001`) | `b9c1eb68bb06d97a920b46296eaa2543e13bc8533b1be9bfc89b9070ac7eb9d1` |
| `.github/workflows/ci.yml` | Modificado (`firebase-tools@16.0.1`) | `cfb1967122bcb3e1a7cf5e3f8843e3fee77a97558a83023c3a1a06aa2125fa4f` |
| `.github/workflows/firebase-deploy.yml` | Modificado (`firebase-tools@16.0.1`) | `e7441ace5278b68d18bbe435ceb28d54ed87c254561e6a5679d8d75e0531ed07` |
| `doc/architecture/TREE.md` | Sincronizado (`-app.ts`, `-eliminar.tsx`) | `3d1bafeaea5892c198dc9070167b6b45c53dbe7277c6c0c95d6c8968491cac8b` |
| `app.ts` / `eliminar.tsx` | Removidos | — |

## 12. Endurecimento de Isolamento Multi-Conta (`QA-P1-ISO-03` — `PARTIAL` histórico; promovido em `§13`)

> **Gates preservados (zero promoção indevida):** `QA-P1-ISO-03: PARTIAL` *(histórico pré-CI; promovido para `DONE / PASS` em `§13`)* · `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `L4-FINAL: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

- **4 correções aplicadas sem enfraquecer asserções E2E nem `firestore.rules`:**
  1. **`src/firebase/firestore.ts`:** adicionado `clearFirestorePersistenceAndReset()` (`terminate(db)` → `clearIndexedDbPersistence(db)` → varredura defensiva de `firestore/[DEFAULT]/...` → `deleteApp([DEFAULT])` preservando `talk2tm-admin` → recriação limpa serializada via `initFirebase()`); ligação a emuladores estritamente opt-in (`VITE_FIREBASE_USE_EMULATORS === 'true'` + loopback).
  2. **`src/app.ts` (`leaveSession()`):** passou a invocar `clearAccountRuntimeAndCaches(prevUid)` (`stopBackgroundMonitor`, `clearReloadDraft`, `clearMonitorContext` e caches RAM/storage por UID), `signOut(auth)` + `syncAuthState(null)` e `clearFirestorePersistenceAndReset({ reinit: true })`, removendo reinício automático de `syncPendingOutbox()` e `startBackgroundMonitor()`.
  3. **`src/app.ts` (`closeCurrentSessionBeforeAccountChange()`, `handleForgetDeviceAccount()` e troca rápida em `unlockWithLocalIdentity()`):** passam a purgar `talk2tm_monitor_v1`, `talk2tm_reload_draft_v1`, caches privados em memória/storage do UID anterior e persistência Firestore antes de permitir entrada da Conta B.
  4. **`public/sw.js`:** excluídas rotas `/firebase-applet-config.json`, `/__/`, `/api/`, `/auth/`, `/firestore/`, `/functions/`, `/supabase/`; catch-all restrito a allowlist estática (`.svg`, `.png`, `.jpg/.jpeg`, `.webp`, `.ico`, `.woff/.woff2`, `.css`, `.js`, `/manifest.json`) validando `response.type === 'basic'` e rejeitando `Cache-Control: no-store/private`.
- **Verificação:** regressão adicionada em `tests/talk2tm.test.ts`; suite Playwright `tests/e2e/account-isolation.spec.ts` preservada integralmente (`A-1`..`D-2` / `ISO-08`). Execução local de `npm run test:e2e:isolation` permanece indisponível no contentor (sem Java/Chromium) — promoção depende do job `e2e_isolation` no CI.

## 13. Fecho CI E2E Multi-Conta `QA-P1-ISO-03` & `INF-CI-LOCK` (`2026-12-30T19:19:00Z`)

> **Fonte:** resultados do GitHub Actions reportados pelo operador humano (contentor local sem `.git`, Java ou Chromium).
> **Gates preservados (zero promoção não autorizada):** `QA-P1-ISO-03: DONE / PASS` · `INF-CI-LOCK: DONE` · `SEC-001: PARTIAL` *(prova criptográfica backend de `SEC-001-F07` futura)* · `DAT-001: PARTIAL` *(pronto para revisão humana de fecho; pendente apenas decisão sobre `QA-P1-FS04` / gate humano)* · `INF/DOC-001: HOLD` *(`CFG-VITE-REV` em decisão humana / `.git AUSENTE` local)* · `GOVERNANCE-L4: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

### 13.1 Execuções Verdes no GitHub Actions

| Workflow / Execução | Commit | Duração | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI — Lint, Test, Rules & Build #119` | `fb057c4` | — | **`PASS`** | 1.ª execução consecutiva verde (`ISO-01`..`ISO-08` em Chromium + Firebase Emulators) |
| `CI — Lint, Test, Rules & Build #120` | `6b8405f` | `2m 6s` | **`PASS`** | 2.ª execução consecutiva verde — jobs `validate` e `e2e_isolation` (`ISO-01`..`ISO-08`) |
| `Deploy to Firebase #124` | `6b8405f` | `1m 31s` | **`PASS`** | Correções publicadas em produção |
| `Sync package-lock.json #1` + `workflow_run` | — | — | **`PASS`** | Encadeamento automático `sync-lockfile.yml` → `ci.yml` (`INF-CI-LOCK`) |

### 13.2 Promoções Aplicadas & Hardening Local Adicional

- **`QA-P1-ISO-03`:** promovido de `PARTIAL (AGUARDA CI)` → **`DONE / PASS (CI & PRODUÇÃO)`** (8/8 checks `ISO-01`..`ISO-08` verdes em 2 runs consecutivos).
- **`INF-CI-LOCK`:** promovido de `DONE (LOCAL)` → **`DONE (CI)`** (`Sync package-lock.json #1` + `workflow_run` verde).
- **Hardening local adicional validado em Node/build (fora do escopo de `6b8405f`, pendente de `git push`):**
  - `src/app.ts`: validação defensiva em `persistMonitorContext()` (ignora campos inválidos e `room_tm_*`), descarte de `MonitorContext` com UID divergente em `init()`, `startBackgroundMonitor()`, `handleAppWakeUp()` e `unlockWithLocalIdentity()` (incl. efémero), e proteção em `init()` contra corrida de login rápido durante `await initFirebase()`/`await restoreAuthSession()`.
  - `tests/talk2tm.test.ts`: regressões unitárias adicionadas para os 4 invariantes acima (`74/74 + 8/8 + 68/68 PASS`, `tsc --noEmit` `0` erros, `vite build` `PASS`).

### 13.3 Snapshot SHA-256 Local (`§13`)

| Ficheiro | Estado | SHA-256 |
| :--- | :--- | :--- |
| `src/app.ts` | Hardening local pós-`6b8405f` | `75ca7cf16021525328c8e29d430746db6175948a94b7d7f68ba246797c4c5a82` |
| `tests/talk2tm.test.ts` | Regressões adicionadas | `3cbe0c72176c357dea05fdf92a49c6b544b4753398c3291f0140c47fd43c0aa5` |
| `src/firebase/firestore.ts` | Isolamento `clearFirestorePersistenceAndReset` | `ef8395857de143492e17f835320e68116328e5ca847e189156353042415c357f` |
| `public/sw.js` | Allowlist estática SW | `c2116032f607369620333ae4985ec114caa0912524997057e651a572a46eacdb` |

## 14. Confirmação Remota `6b8405f` / `162518a` & Adição Local `QA-P1-FS04` (`DAT-001-F01`) (`2026-12-30T19:31:00Z`)

> **Gates preservados (zero promoção indevida):** `QA-P1-ISO-03: DONE / PASS` · `INF-CI-LOCK: DONE` · `DAT-001: PARTIAL` *(aguarda execução verde do cenário `QA-P1-FS04` no CI com Java Emulator)* · `SEC-001: PARTIAL` · `INF/DOC-001: HOLD` · `GOVERNANCE-L4: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

- **Confirmação remota `main` (reportada pelo operador):**
  - `6b8405f` (*"fix(app): harden monitor context validation and auth state checks"*): `CI #120` **`PASS`** (`2m 6s`), `Deploy to Firebase #124` **`PASS`** (`1m 31s`).
  - `162518a` (*"docs: update validation audit and task status for multi-account isolation"*): `CI #121` **`PASS`** (`5m 8s`), `Deploy to Firebase #125` **`PASS`** (`1m 30s`).
- **`DAT-001-F01` / `QA-P1-FS04` (teste real de Firestore Emulator adicionado em `tests/firestore.rules.test.ts`):**
  - Usa `writeMessageIdempotentlyOnLostAck()` e `isPermissionDeniedFirestoreError()` diretamente sobre `setDoc` + `getDocFromServer` reais do Emulator em `conversations/{convAB}/messages/{msgId}`:
    1. 1.ª escrita retorna `'written'`.
    2. 2.ª escrita idêntica (ACK perdido) é negada por `firestore.rules` (`permission-denied`) e reconciliada como `'already_synced'`.
    3. Retry após soft-delete próprio (`deletedFor: arrayUnion(uidA)`) também reconcilia como `'already_synced'`.
    4. Negativos: tentativa de `B` sobre `messageId` de `A`, acesso de terceiro `C` e payload inválido (`text: ''`) em documento inexistente propagam `permission-denied`.
  - **Nota de ambiente local:** `NO_JAVA` neste contentor — execução real de `npm run test:rules` (`QA-P1-FS04`) aguarda `git push` e CI no GitHub Actions.

## 15. Fecho CI Emulator `QA-P1-FS04` (`DAT-001-F01`) & Gate `DAT-001: DONE / PASS` (`2026-12-30T19:51:00Z`)

> **Fonte:** resultados do GitHub Actions reportados pelo operador humano (commit `648bcc2`).
> **Gates Atuais:** `QA-P1-ISO-03: DONE / PASS` · `INF-CI-LOCK: DONE` · `DAT-001-F01 / QA-P1-FS04: DONE / PASS` · **`DAT-001: DONE / PASS`** · `SEC-001: PARTIAL` *(prova criptográfica backend de `SEC-001-F07`)* · `INF/DOC-001: HOLD` *(`CFG-VITE-REV` em decisão humana / `.git AUSENTE` local)* · `GOVERNANCE-L4: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.

### 15.1 Execuções Verdes (`648bcc2`)

| Workflow / Execução | Commit | Duração | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI — Lint, Test, Rules & Build #122` | `648bcc2` | `2m 26s` | **`PASS`** | `npm run test:rules` (incl. `QA-P1-FS04` / `DAT-001-F01` no Firestore Emulator) e `e2e_isolation` verdes |
| `Deploy to Firebase #126` | `648bcc2` | `1m 16s` | **`PASS`** | Publicação concluída em produção |

### 15.2 Promoções Aplicadas

- **`DAT-001-F01` (`QA-P1-FS04`):** promovido de `DONE (LOCAL) · AGUARDANDO CI` → **`DONE / PASS (CI & PRODUÇÃO)`**.
- **`DAT-001`:** promovido de `PARTIAL` → **`DONE / PASS`** (reconciliação idempotente de ACK perdido validada no Firestore Emulator, regras em produção via `#112` e `#126`, e isolamento multi-conta E2E validado via `#119`/`#120`/`#121`).

## 16. Confirmação `f381ccc` (`CI #123` / `Deploy #127`) & Implementação Local `SEC-001-F07` (`2026-12-30T21:08:00Z`)

> **Fonte (`f381ccc`):** resultados do GitHub Actions reportados pelo operador humano.
> **Gates preservados (zero promoção prematura):** `SEC-001: PARTIAL` *(implementação local concluída; promoção aguarda deploy da Edge Function `activity-checkin`, migration SQL, secret `FIREBASE_SERVICE_ACCOUNT_JSON` na Supabase e execução verde do CI Emulator/Deploy)* · `DAT-001: DONE / PASS` · `INF/DOC-001: HOLD` · `GOVERNANCE-L4: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED` *(exceção `SEC-001-F07` autorizada pelo operador humano)*.

### 16.1 Execuções Verdes (`f381ccc`)

| Workflow / Execução | Commit | Duração | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI — Lint, Test, Rules & Build #123` | `f381ccc` | `2m 19s` | **`PASS`** | Documentação de `DAT-001` validada (`docs: update validation report and task backlog for DAT-001 pass`) |
| `Deploy to Firebase #127` | `f381ccc` | `1m 34s` | **`PASS`** | Publicação concluída em produção |

### 16.2 Arquitetura Implementada Localmente para `SEC-001-F07`

- **Migration SQL (`supabase/migrations/20261230_activity_checkin_ratelimit.sql`):**
  - Tabela `public.activity_checkin_attempts` com chave `(uid, activity_id)`, `ENABLE ROW LEVEL SECURITY` e zero políticas públicas/autenticadas (acesso exclusivo via `service_role`).
  - RPCs atómicas `SECURITY DEFINER` (`SET search_path = public`): `record_activity_checkin_failure(...)` e `reset_activity_checkin_attempts(...)` com `REVOKE ALL` de `PUBLIC`/`anon`/`authenticated` e `GRANT EXECUTE` apenas para `service_role`.
- **Edge Function (`supabase/functions/activity-checkin/index.ts`):**
  - Validação criptográfica de Firebase Auth ID Token (`RS256`, JWKS Google, rejeição de sessões `anonymous`).
  - Allowlist explícita de CORS (sem wildcard `*`), validação estrita de `activityId`/`code` e limite de corpo JSON (`2048` bytes).
  - Consulta de bloqueio persistente por `(uid, activityId)` antes de validar o código e antes de aceder ao Firestore (`fail-closed` com `503` se o rate limit estiver indisponível).
  - Leitura de `activities/{activityId}` via Firestore REST API usando OAuth2 minted da conta de serviço (`FIREBASE_SERVICE_ACCOUNT_JSON` nos Secrets do servidor, cacheado em RAM).
  - Verificação de participação, estado `confirmed`, janela temporal `[scheduledAt - 15m, expiresAt]`, hash exato `talk2tm:activity-checkin:v1:<activityId>:<normalizedCode>` (SHA-256 hex) e comparação em tempo constante (`constantTimeEquals`).
  - Escrita privilegiada exclusiva de `checkIn.verifiedBy` e `updatedAt` via `PATCH` com `updateMask.fieldPaths` e pré-condição otimista `currentDocument.updateTime`.
- **Regras Firestore (`firestore.rules`):**
  - `isValidActivityCheckInSelfVerify` bloqueado (`return false;`) e removido de `allow update` em `/activities/{activityId}` — nenhum cliente pode auto-escrever `checkIn.verifiedBy`.
- **Cliente (`src/activities.ts`, `.env.example`, `render.yaml`, `src/vite-env.d.ts`):**
  - `getActivityCheckInEndpoint()` suporta `VITE_ACTIVITY_CHECKIN_ENDPOINT`, derivação automática de `VITE_PHOTO_STORAGE_ENDPOINT` e fallback padrão `https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/activity-checkin`.
  - `verifyActivityCheckIn()` envia `POST` com `Authorization: Bearer <idToken>` sem fallback de escrita direta no Firestore.
- **Deploy (`supabase/config.toml`, `.github/workflows/supabase-deploy.yml`):**
  - Registo `[functions.activity-checkin]` (`verify_jwt = false`) e deploy automático junto com `dating-photo`.
- **Testes:**
  - `tests/firestore.rules.test.ts`: escrita direta do cliente em `checkIn.verifiedBy` deve falhar antes, dentro e após a janela; escrita privilegiada via `withSecurityRulesDisabled` funciona e permanece imutável aos clientes.
  - `tests/talk2tm.test.ts`: invariantes de bloqueio em `firestore.rules`, paridade exata do hash `v1`, RLS/RPC `service_role`, CORS sem wildcard, `getActivityCheckInEndpoint()` e ausência de `runTransaction`/`tx.update` em `verifyActivityCheckIn()`.
- **Passos humanos obrigatórios para ativação e fecho de `SEC-001`:**
  1. Configurar o secret `FIREBASE_SERVICE_ACCOUNT_JSON` (JSON da conta de serviço com permissão de leitura/escrita em Firestore) nos Secrets das Edge Functions da Supabase.
  2. Aplicar a migration `supabase/migrations/20261230_activity_checkin_ratelimit.sql` (automático via `supabase-deploy.yml` se `SUPABASE_DB_PASSWORD` estiver configurado, ou manualmente no SQL Editor).
  3. Efetuar `git push` para disparar `supabase-deploy.yml`, `ci.yml` (`npm run test:rules` com Java Emulator) e `firebase-deploy.yml`.

## 17. Evidência Real CI #125 & Deploys (`af29972`) e Reavaliação `SEC-001-F07` (`2026-12-30T22:02:00Z`)

> **Fonte:** resultados reais do GitHub Actions reportados pelo operador humano (`main`, commit `af29972`).
> **Nota de escopo:** registo puramente documental e validação; zero alteração funcional; `Implementação funcional: LOCKED` preservado.

### 17.1 Execuções Verdes (`af29972`)

| Workflow / Execução | Run ID | Commit | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI #125` | `52846554640` | `af29972` | **`PASS`** | Pipeline completo verde |
| `Validation, Rules Emulator & Build` | `52846554640` | `af29972` | **`PASS`** | Lint/testes unitários, Firestore Rules Emulator (incl. bloqueio direto `SEC-001-F07`) e build de produção |
| `E2E Multi-Account Isolation` | `52846554640` | `af29972` | **`PASS`** | `ISO-01` a `ISO-08` aprovados em Chromium + Firebase Emulators |
| `Deploy Supabase #9` | — | `af29972` | **`PASS`** | Pin `supabase/setup-cli@v1` (`version: '3.6.0'`) e deploy das Edge Functions (`dating-photo`, `activity-checkin`) |
| `Deploy Firebase #129` | — | `af29972` | **`PASS`** | Regras `firestore.rules` (bloqueio direto `checkIn.verifiedBy`) e Hosting publicados em produção |

*(Nota histórica: em `f3dc788`, `CI #124` e `Deploy to Firebase #128` passaram verdes, enquanto `Deploy Supabase #8` falhou por rate limit em `version: latest` — resolvido pelo pin `3.6.0` confirmado em `Deploy Supabase #9`.)*

### 17.2 Verificação de Evidência E2E do Check-in Autenticado

- **Inspeção factual de `tests/e2e/`:** **0 ocorrências** de `activity-checkin`, `verifyActivityCheckIn`, `checkIn`, `checkin` ou `check-in`.
- **O que está provado em CI/produção:**
  - Bloqueio negativo nas regras do Firestore (`tests/firestore.rules.test.ts` no Emulator: cliente não escreve `checkIn.verifiedBy` antes, dentro ou após a janela; escrita privilegiada via `withSecurityRulesDisabled` permanece imutável aos clientes).
  - Isolamento multi-conta E2E (`ISO-01`..`ISO-08`).
  - Deploy concluído da Edge Function `activity-checkin` (`Deploy Supabase #9`) e das regras `firestore.rules` (`Deploy Firebase #129`).
- **O que ainda NÃO está provado:**
  - Teste E2E autenticado ponta-a-ponta contra a Edge Function `activity-checkin` em execução (código válido, código inválido, cooldown/rate limit persistente em Postgres, rejeição de não-participante/fora da janela e confirmação em runtime do secret `FIREBASE_SERVICE_ACCOUNT_JSON` e da migration `20261230_activity_checkin_ratelimit.sql`).

### 17.3 Reavaliação de Gates

- **`SEC-001-F07`:** **`PARTIAL`** *(CI Emulator + deploy Supabase/Firebase verdes em `af29972`; **sem evidência E2E específica do check-in autenticado** — não promovido a `DONE`).*
- **`SEC-001`:** **`PARTIAL`** *(bloqueado enquanto `SEC-001-F07` não tiver evidência E2E autenticada do endpoint em runtime).*
- **`DAT-001`:** **`DONE / PASS`**.
- **`QA-P1-ISO-03`:** **`DONE / PASS (CI & PRODUÇÃO)`** *(reconfirmado em `CI #125`, `ISO-01`..`ISO-08`).*
- **`INF-CI-LOCK`:** **`DONE (CI)`**.
- **`INF-CI-PIN`:** **`DONE (CI)`** *(pin `firebase-tools 16.0.1` validado em `CI #125` / `Deploy #129` e pin Supabase CLI `3.6.0` validado em `Deploy Supabase #9`).*
- **`INF/DOC-001`:** **`HOLD`** *(`CFG-VITE-REV` em decisão humana; `.git AUSENTE` local).*
- **`GOVERNANCE-L4`:** **`PARTIAL`** · **`GOVERNANCE-L4-R`:** **`PASS`** · **`GOV-L4-R-FIX`:** **`PASS`**.
- **`Implementação funcional`:** **`LOCKED`** · **`L5`:** **`BLOQUEADO`**.

### 17.4 Script de Verificação em Runtime Preparado (`SEC-001-F07` segue `PARTIAL`)

- Criado `tests/verify-live-checkin.ts` (padrão análogo a `tests/verify-live-authz.ts`, zero alteração em código de produção) e documentado em `doc/execution/CHECKIN-LIVE-RUNBOOK.md`.
- Cobertura em runtime contra o endpoint real da Supabase (`activity-checkin`): `401` (sem token / token inválido), `400` + `429 CHECKIN_COOLDOWN` persistente (`Retry-After`), bloqueio direto em `firestore.rules`, `403` (código errado válido), `200` com confirmação via `getDocFromServer` em `checkIn.verifiedBy`, idempotência (`alreadyVerified: true`) e limpeza segura em `finally`.
- **`SEC-001-F07` e `SEC-001` permanecem `PARTIAL`** até registo da execução real verde deste script pelo operador.

## 18. Evidência Real em Produção & Encerramento — `tests/verify-live-checkin.ts` (`SEC-001-F07` & `SEC-001`)

> **Estado:** **`DONE / PASS`** *(evidência runtime real reportada pelo operador humano — zero segredos, tokens ou credenciais registados)*.
> **Workflow:** `Supabase CI, Manual Deploy & Live Verification #20` (`main`, commit **`2268f54`**, **`2026-12-31T12:47:11Z` → `2026-12-31T12:47:31Z`**), executado de forma isolada após o deploy cirúrgico **`#19`** de `activity-checkin`.
> **IDs de teste descartáveis:** `activityId`: `act_live_ck_c04ca56a-b210-4a5c-a457-7d9241c1a0bb` · `probeActivityId`: `act_live_rl_2e7a733e-e094-4b06-9900-bf60079f1a9c`.
> **Regras inspecionadas (`firestore.rules`):** `isValidActivityCancelUpdate` (`2113–2120`) permite à Conta A cancelar a atividade `confirmed` mesmo após `checkIn.verifiedBy` conter `[uidB]`, desde que envie `status: 'cancelled'`, `lastEditedByUid: uidA`, `checkIn.verifiedBy: []`, `checkIn.codeHash` rotacionado (`64` hex chars) e `updatedAt` timestamp; `allow delete: if false` bloqueia remoção física por clientes (exigindo limpeza administrativa via service account no `finally`).
> **Proibição estrita:** nenhum token JWT, password, service account JSON, `SUPABASE_SERVICE_ROLE_KEY` ou código de check-in em claro é armazenado neste registo.

### 18.1 Resultados Auditados (`[AUDIT]` — Run `#20` / `2268f54`)

| Evento `[AUDIT]` | Status HTTP | Código / Resultado | ID de Referência | Veredicto |
| :--- | :--- | :--- | :--- | :--- |
| `no_token_probe` | `401` | `AUTH_REQUIRED` | `act_live_rl_2e7a733e-e094-4b06-9900-bf60079f1a9c` | **`PASS`** |
| `bad_token_probe` | `401` | `AUTH_REQUIRED` | `act_live_rl_2e7a733e-e094-4b06-9900-bf60079f1a9c` | **`PASS`** |
| `ratelimit_attempt_1..4` | `400` | `CHECKIN_INVALID_CODE` *(rate limit persistente)* | `act_live_rl_2e7a733e-e094-4b06-9900-bf60079f1a9c` | **`PASS`** |
| `ratelimit_lock_attempt_5` | `429` | `CHECKIN_COOLDOWN` (`retryAfterSec=60`) | `act_live_rl_2e7a733e-e094-4b06-9900-bf60079f1a9c` | **`PASS`** |
| `ratelimit_blocked_attempt_6` | `429` | `CHECKIN_COOLDOWN` (`retryAfterSec=60`) | `act_live_rl_2e7a733e-e094-4b06-9900-bf60079f1a9c` | **`PASS`** |
| `direct_client_write_blocked` | — | `PERMISSION_DENIED` (`blocked=true`) | `act_live_ck_c04ca56a-b210-4a5c-a457-7d9241c1a0bb` | **`PASS`** |
| `wrong_valid_code` | `403` | `CHECKIN_INVALID_CODE` | `act_live_ck_c04ca56a-b210-4a5c-a457-7d9241c1a0bb` | **`PASS`** |
| `valid_checkin` | `200` | `OK` (`alreadyVerified=false`) | `act_live_ck_c04ca56a-b210-4a5c-a457-7d9241c1a0bb` | **`PASS`** |
| `firestore_server_verified` | — | `verifiedBy_contains_uidB=true`, `codeHash_intact=true` | `act_live_ck_c04ca56a-b210-4a5c-a457-7d9241c1a0bb` | **`PASS`** |
| `idempotent_checkin` | `200` | `OK` (`alreadyVerified=true`) | `act_live_ck_c04ca56a-b210-4a5c-a457-7d9241c1a0bb` | **`PASS`** |
| `run_passed` *(limpeza `finally`)* | `204` *(rate limit)* | `activityCancelled=true`, `firestoreDocsCleaned=5`, `authUsersCleaned=2` | ambos os IDs descartáveis | **`PASS`** |

### 18.2 Verificação Integral dos Subgates de `SEC-001` & Promoção

| Subgate | Escopo | Evidência Consolidada | Estado |
| :--- | :--- | :--- | :--- |
| `SEC-001-F01` | `userBlocks/{blockId}` `allow delete` em `firestore.rules` | Emulator Java 25 + `Deploy to Firebase #112` (`f3bce75`, `§9`) | **`DONE (PRODUÇÃO)`** |
| `SEC-001-F02` | `userRateLimits.dayKey` UTC ±1 dia em `firestore.rules` | Emulator Java 25 + `Deploy to Firebase #112` (`f3bce75`, `§9`) | **`DONE (PRODUÇÃO)`** |
| `SEC-001-F04/05/08` (`QA-P2-SUP-01..03`) | Edge `dating-photo` (`RS256`, sem anónimo, `relay-health` autenticado, posse `relay_objects`, `every()`, `cacheControl: '300'`, sem fuga de `detail`) | `tests/media-engine.test.ts` + `supabase-deploy.yml #6/#7` (`2905f14`, `§10`) | **`DONE (PRODUÇÃO)`** |
| `SEC-001-F06` (`QA-P0-F06a..b`) | Expurgo legado cliente/bundle + limpeza Auth/Firestore (`380` docs, `orphanCheck: PASS (0)`) + regras fechando `/rooms` e `/messages` | `§5`, `§6`, `§7` + `Deploy to Firebase #112` (`f3bce75`, `§9`) | **`DONE (PRODUÇÃO)`** |
| `SEC-001-F07` | Edge `activity-checkin` + rate limit Postgres RLS + bloqueio direto `firestore.rules` + prova live E2E ponta-a-ponta | `CI #125` (`af29972`, `§17`) + Deploy `#19` + Live Verification **`#20`** (`2268f54`, `run_passed`, `§18.1`) | **`DONE / PASS`** |
| `SEC-001-F09` (`QA-P1-ISO-02`) | Purga de caches locais/RAM em esquecimento/troca de conta | Coberto em `tests/talk2tm.test.ts` + confirmado em browser E2E multi-conta `QA-P1-ISO-03` (`#119`/`#120`/`#121`/`#125`, `§13`, `§17`) | **`DONE (LOCAL) · E2E PASS`** |

- **Decisão de Gate:** nenhum subgate de `SEC-001` permanece pendente; **`SEC-001-F07` → `DONE / PASS`** e **`SEC-001` → `DONE / PASS`**.
- **Demais gates preservados sem alteração:** `DAT-001: DONE / PASS` · `INF/DOC-001: HOLD` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · `Implementação funcional: LOCKED` · `L5: BLOQUEADO`.
- *(Nota documental: tabelas históricas pré-execução em `AEG-CONSTITUTION.md` `L0` e `OPERATING-PROTOCOL.md` `L1` permanecem preservadas como snapshot normativo; o estado vivo dos gates reside em `doc/planning/TASKS.md` e nesta secção.)*

## 19. Evidência Real CI & Produção & Encerramento — `UX-AUTH-01` (`Opção A` + `PinPad6`)

> **Estado:** **`DONE / PASS (CI & PRODUÇÃO)`** *(evidências de CI, deploy e validação funcional reportadas pelo responsável humano — registo puramente documental; zero alteração de código funcional)*.
> **Nota de escopo:** `§1–§18` preservadas integralmente; `Implementação funcional: LOCKED` mantido; zero promoção automática de `INF/DOC-001`, `GOVERNANCE-L4` ou `L5`.
> **Limite de verificação local (`.git AUSENTE`):** neste contentor, `.git` está ausente, pelo que a verificação de whitelist/diff Git (`ENV-GIT-CHECK` / `--whitelist`) **não foi executada localmente**; `npm run check:governance` valida apenas os invariantes estruturais de `doc/`, `TREE.md` e `.gitignore`.

### 19.1 Commits, CI & Deploys Reportados (`main`)

| Commit | Descrição | Pipeline CI | Deploy | Veredicto |
| :--- | :--- | :--- | :--- | :--- |
| `230c95e` | *improve Google authentication and onboarding flow* | `CI #129` (**`PASS`**) | `Deploy #133` (**`PASS`**) | **`PASS`** |
| `08c2633` | *add passwordless email sign-in support* | `CI #130` (**`PASS`**) | `Deploy #134` (**`PASS`**) | **`PASS`** |
| `20cd426` | *add disabled button styles and fix pin pad state cleanup* | `CI #131` (**`PASS`**, `2m 16s`, unit tests + `test:rules` + Playwright `ISO-01..08`) | `Deploy Firebase Hosting #135` (**`PASS`**, `1m 22s`) | **`PASS`** |

### 19.2 Validação Funcional em Produção & Consolidação

- **Produção (`talk2tm.web.app`):** fluxo completo de subscrição, autenticação (Email Link passwordless / Google OAuth) e definição/confirmação de PIN local (`PinPad6`) validado no browser pelo responsável humano.
- **Alinhamento estrutural:** `src/vault-provider.ts` adicionado a `doc/architecture/TREE.md` sob `src/` e `UX-AUTH-01` registado em `doc/planning/TASKS.md`.
- **Decisão de Gate:** **`UX-AUTH-01` → `DONE / PASS (CI & PRODUÇÃO)`**.
- **Demais gates preservados sem alteração:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `INF/DOC-001: HOLD` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · `Implementação funcional: LOCKED` · `L5: BLOQUEADO`.

## 20. Decisão Humana & Encerramento — `DEC-010` (`CFG-VITE-REV`) & `INF/DOC-001`

> **Estado:** **`CFG-VITE-REV: DONE`** · **`INF/DOC-001: DONE / PASS`** *(decisão humana — registo puramente documental; zero alteração de código ou configuração)*.
> **Nota de escopo:** `§1–§19` preservadas integralmente; zero alteração em `vite.config.ts`, `src/`, `tests/`, `firestore.rules`, `supabase/` ou `.github/`; `Implementação funcional: LOCKED`, `GOVERNANCE-L4: PARTIAL` e `L5: BLOQUEADO` mantidos.

### 20.1 Decisão Registada (`2026-12-31`)

- **`CFG-VITE-REV` (`DEC-010`):** **manter** `host: '0.0.0.0'`, `port: 3000` e `allowedHosts: true` no bloco `server` de `vite.config.ts`.
- **Justificação:** configuração necessária ao preview do ambiente AI Studio; aplica-se apenas ao servidor de desenvolvimento e não afeta o artefacto de produção (`dist/`).
- **Consolidação de `INF/DOC-001`:** com `INF-CI-LOCK` (`DONE (CI)`), `INF-CI-PIN` (`DONE (CI)`), `ARQ-002-F10` / `ARQ-001` (`DONE (LOCAL) · LOCKFILE REMOTO`) e agora `CFG-VITE-REV` (`DONE`), todos os pendentes de `DEC-010` estão resolvidos e **`INF/DOC-001`** transiciona de `HOLD` para **`DONE / PASS`**.
- **Limite local mantido:** `.git` permanece `AUSENTE` neste contentor (`ENV-GIT-CHECK` / whitelist Git não executados localmente); `npm run check:governance` valida os invariantes estruturais de `doc/`, `TREE.md` e `.gitignore`.
- **Gates atuais após `§20`:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `UX-AUTH-01: DONE / PASS (CI & PRODUÇÃO)` · `INF/DOC-001: DONE / PASS` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · `Implementação funcional: LOCKED` · `L5: BLOQUEADO`.

## 21. Automação Total de Migrations & Deploy no Push (`main`) & Alinhamento de Gate/Mandator (`INF-CI-AUTO` / `DEC-011`)

> **Estado:** **`INF-CI-AUTO: DONE (LOCAL) · AGUARDANDO PUSH`** *(registo local validado; promoção a `DONE (CI)` depende do `git push` para `main` e da execução verde de `.github/workflows/supabase-deploy.yml`)*.
> **Nota de escopo:** `§1–§20` preservadas integralmente; zero alteração de código funcional em `src/` ou `firestore.rules`; `Implementação funcional: LOCKED` preservado no fecho.

- **Alterações aplicadas sob mandato explícito:**
  - `.github/workflows/supabase-deploy.yml`: substituído o fluxo manual (`target_function` default `none`, sem `db push`) por pipeline automático no `push` em `main` (`ci_validate` → `deploy_supabase`: `supabase db push --remote --include-all --yes` ou `--db-url` + `supabase functions deploy` de `activity-checkin` e `dating-photo`), preservando `workflow_dispatch` (`default: deploy_all`) e `verify_live_checkin` isolado.
  - `tests/talk2tm.test.ts`: atualizado o teste de contrato do workflow Supabase para refletir `supabase db push`, `SUPABASE_DB_PASSWORD`, `default: 'deploy_all'` e publicação de ambas as Edge Functions no `push` em `main`.
  - Alinhamento documental e de mandator (`DEC-011`): atualizados `AGENTS.md`, `doc/governance/AEG-CONSTITUTION.md`, `doc/governance/OPERATING-PROTOCOL.md`, `doc/governance/DECISIONS.md`, `doc/planning/MASTER-PLAN.md`, `doc/planning/TASKS.md`, `doc/execution/CHECKIN-LIVE-RUNBOOK.md`, `doc/execution/CHANGELOG.md` e `supabase/README.md` para restringir o papel humano ao que é tecnicamente impossível à máquina (`git push`, `secrets`, `workflow_dispatch` quando o deploy automático não cobre e abertura de mandato `LOCKED → OPEN`).
- **Verificações locais pós-edição:**
  - `npm run check:governance` → **`PASS`** (`exit 0`, `7/7 INV-* PASS`; `ENV-GIT-CHECK`: `NÃO EXECUTADO` por `.git AUSENTE`).
  - `npm run lint` (`tsc --noEmit`) → **`PASS`** (`0` erros).
  - `npm test` → **`PASS`** (`74/74` síncronos + `8/8` Media Engine + `74/74` assíncronos).
  - `npm run build` (`vite build`) → **`PASS`**.
- **Pendência humana irredutível:** executar `git push` para `main` (e garantir o secret `SUPABASE_DB_PASSWORD` ou `SUPABASE_DB_URL` em GitHub Actions) para validar em CI a execução real de `supabase-deploy.yml`.
- **Gates atuais após `§21`:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `UX-AUTH-01: DONE / PASS (CI & PRODUÇÃO)` · `INF/DOC-001: DONE / PASS` · `INF-CI-AUTO: DONE (LOCAL) · AGUARDANDO PUSH` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · `Implementação funcional: LOCKED` · `L5: BLOQUEADO`.

## 22. Fecho `INF-CI-AUTO`/`DEC-011` (`00b7307`) & Abertura `PERF-001-F06/F07` + `ARQ-002-F11`

> **Base:** `INF-CI-AUTO` / `DEC-011` fechado em `main` (`00b7307`, CI/CD verde reportado pelo operador).
> **Mandatos Abertos (`LOCKED → OPEN`):** `PERF-001-F06/F07` (P2) e `ARQ-002-F11` (P2) — zero alterações em `.github/workflows/*`, `firestore.rules`, `supabase/`, `package.json` ou `vite.config.ts`.

### 22.1 Plano Mínimo (Whitelist & Critérios de Sucesso)
- **Whitelist funcional e de testes:**
  - `src/app.ts` e submódulos coesos em `src/app/*`
  - `src/ui/dom.ts` e submódulos coesos em `src/ui/dom/*`
  - `src/ui/dating-panel.ts` e submódulos coesos em `src/ui/dating/*`
  - `tests/talk2tm.test.ts` (testes de regressão para deferimento pré-unlock, criação preguiçosa de modais e contratos modulares)
  - `doc/{architecture,audits,execution,governance,planning}/*`
- **Critérios de Sucesso:**
  1. **`PERF-001-F06/F07`:** `Talk2TMApp` não executa `prefetchLocaleChunks()` nem `warmAdminIsolatedClient()` antes do desbloqueio (movidos para warmup pós-unlock com `import('./firebase/admin')` dinâmico); `ChatUI.buildBaseDOM()` não instancia nem anexa os 9 modais pós-unlock no arranque (inicialização lazy via `ensure*Modal()` apenas na abertura).
  2. **`ARQ-002-F11`:** Redução substancial dos monolitos `src/app.ts`, `src/ui/dom.ts` e `src/ui/dating-panel.ts` por extração de módulos coesos sem regressão funcional, mantendo integridade dos seletores E2E (`ISO-01..08`) e API pública.
  3. **Verificação:** `npm run check:governance` (`PASS`), `npm run lint` (`PASS`), `npm test` (`PASS`), `npm run build` (`PASS`), e regresso final de `Implementação funcional` para `LOCKED`.

### 22.2 Fecho Local `PERF-001-F06/F07` & `ARQ-002-F11` (`DEC-012` — `2026-12-31T17:15:00Z`)

> **Estado:** **`PERF-001-F06/F07: DONE (LOCAL)`** · **`ARQ-002-F11: DONE (LOCAL)`** · **`Implementação funcional: LOCKED`** *(validação Playwright `ISO-01..08` em browser CI pendente apenas do `git push` em `main`; zero alteração em `.github/workflows/*`, `firestore.rules`, `supabase/`, `package.json`, `vite.config.ts` ou `scripts/check-governance*`)*.

- **Alterações executadas sob whitelist:**
  - **`PERF-001-F06` (`src/app.ts`):** removidos `prefetchLocaleChunks()` do `constructor()` e `warmAdminIsolatedClient()` de `init()`; `./firebase/admin` passado a `import type` estático com `await import('./firebase/admin')` sob demanda em `handleAdminCameraTrigger()`; `schedulePostUnlockWarmups()` agendado após desbloqueio dentro de `unlockWithLocalIdentity()` (e confirmado chunk separado de admin em `dist/assets/`).
  - **`PERF-001-F07` (`src/ui/dom.ts`):** os `9` modais pós-desbloqueio deixam de ser instanciados/anexados em `ChatUI.buildBaseDOM()` e passam a usar construtores preguiçosos `ensureSettingsModal()`, `ensureReportModal()`, `ensureShareSheetModal()`, `ensureBlockedDoneModal()`, `ensureAccountPickerModal()`, `ensureEmailActivationGateModal()`, `ensureCompleteRegistrationModal()`, `ensurePublicProfileModal()` e `ensureActivityProposalModal()`, com guardas condicionais em `refreshLocale()`.
  - **`ARQ-002-F11` (`16` novos submódulos):**
    - `src/ui/dating/{types,avatar,photo-helpers,dom-builder,renderers}.ts` (`src/ui/dating-panel.ts`: `3917 → 2476` linhas).
    - `src/ui/dom/{modals-core,modals-onboarding,profile-drawer,activity-modal,entry-views,connect-builder,chat-renderer}.ts` (`src/ui/dom.ts`: `10014 → 5022` linhas).
    - `src/app/{auth-onboarding,connect-hub,dating-safety,media-notifications}.ts` (`src/app.ts`: `4969 → 3396` linhas; preservados contratos públicos e assinaturas exigidas por `QA-P1-ISO-03`).
  - **Regressões (`tests/talk2tm.test.ts`):** adicionados `3` testes específicos para `PERF-001-F06`, `PERF-001-F07` e `ARQ-002-F11` + leitura modular via `readModuleBundle()`.
  - **Documentação (`doc/`):** atualizados `TREE.md`, `ARCHITECTURE.md`, `DEPENDENCY-MAP.md`, `DECISIONS.md` (`DEC-012`), `CHANGELOG.md`, `TASKS.md` e `VALIDATION.md`.
- **Resultados individuais de verificação pós-edição:**
  - `npm run check:governance` → **`PASS`** (`exit 0`, `7/7 INV-* PASS`; `ENV-GIT-CHECK`: `NÃO EXECUTADO` por `.git AUSENTE`).
  - `npm run lint` (`tsc --noEmit`) → **`PASS`** (`exit 0`, `0` erros).
  - `npm test` (`NODE_ENV=test tsx tests/talk2tm.test.ts`) → **`PASS`** (`74/74` síncronos + `8/8` Media Engine + `77/77` assíncronos).
  - `npm run build` (`vite build`) → **`PASS`** (`454 modules transformed`, chunks lazy de admin separados do bundle inicial).
- **Gates finais após `§22.2`:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `UX-AUTH-01: DONE / PASS (CI & PRODUÇÃO)` · `INF/DOC-001: DONE / PASS` · `INF-CI-AUTO: DONE (CI & PRODUÇÃO)` · `PERF-001-F06/F07: DONE (LOCAL)` · `ARQ-002-F11: DONE (LOCAL)` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · **`Implementação funcional: LOCKED`** · `L5: BLOQUEADO`.

## 23. Evidência Pós-Push & Fecho — Correção `forgetCurrentAccountViaUi` (`9e71407` / `QA-P1-ISO-03`)

> **Estado:** **`DONE / PASS (CI & PRODUÇÃO)`** *(evidências de CI e deploy reportadas pelo operador humano — registo puramente documental; zero alteração em código, regras ou testes)*.
> **Nota de escopo:** `§1–§22` preservadas integralmente; zero promoção não autorizada de outros gates (`PERF-001-F06/F07`, `ARQ-002-F11`, `GOVERNANCE-L4`, `L5`); `Implementação funcional: LOCKED` mantido.
> **Limite local (`.git AUSENTE`):** neste contentor, `.git` está ausente, pelo que `ENV-GIT-CHECK` / whitelist Git não são executados localmente; `npm run check:governance` valida os invariantes estruturais de `doc/`, `TREE.md` e `.gitignore`.

### 23.1 Execuções Verdes Reportadas (`main`, commit `9e71407`)

| Workflow / Execução | Commit | Duração | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI — Lint, Test, Rules & Build #138` | `9e71407` | `1m 55s` | **`PASS`** | Validações completas em ambiente remoto com Java/Emulador/Playwright em exit `0` (incl. correção de `forgetCurrentAccountViaUi` em `src/ui/dom/chat-renderer.ts` e `src/ui/dom.ts`) |
| `Deploy to Firebase (Hosting, Firestore Rules & Indexes) #142` | `9e71407` | `1m 19s` | **`PASS`** | Hosting, regras `firestore.rules` e índices publicados em produção sem erros |

### 23.2 Resumo da Correção Fechada (`9e71407` — `fix(ui): reset other device removal confirmations on new request`)

- **Causa raiz corrigida:** `renderDeviceAccountsCardDom` (`src/ui/dom/chat-renderer.ts`) lia um snapshot `opts.removeConfirmUid` capturado no render (`null`), fazendo o 2.º clique em `removeBtn` reentrar em confirmação em vez de disparar `onConfirmForgetAccount` e exibir `#ttm-lock-screen`.
- **Correção aplicada em produção:** leitura dinâmica via `getRemoveConfirmUid()` em `src/ui/dom/chat-renderer.ts` e passagem de `() => this.removeConfirmUid` + reset visual de outros botões `.ttm-device-remove-btn.is-confirming` em `src/ui/dom.ts`.
- **Gates após `§23`:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `UX-AUTH-01: DONE / PASS (CI & PRODUÇÃO)` · `INF/DOC-001: DONE / PASS` · `INF-CI-AUTO: DONE (CI & PRODUÇÃO)` · `QA-P1-ISO-03: DONE / PASS (CI & PRODUÇÃO)` · `PERF-001-F06/F07: DONE (LOCAL)` · `ARQ-002-F11: DONE (LOCAL)` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · **`Implementação funcional: LOCKED`** · `L5: BLOQUEADO`.

## 24. Promoção Pós-CI — `PERF-001-F06`, `PERF-001-F07` & `ARQ-002-F11` (`FECHO-DOC-PERF-ARQ`)

> **Estado:** **`PERF-001-F06/F07: DONE / PASS (CI & PRODUÇÃO)`** · **`ARQ-002-F11: DONE / PASS (CI & PRODUÇÃO)`** *(evidências remotas reportadas pelo operador humano — registo puramente documental; zero alteração em código, regras, scripts ou testes)*.
> **Nota de escopo:** `§1–§23` preservadas integralmente; `GOVERNANCE-L4: PARTIAL`, `L5: BLOQUEADO` e `Implementação funcional: LOCKED` mantidos sem promoção indevida.
> **Limite local (`.git AUSENTE`):** neste contentor, `.git` está ausente, pelo que `ENV-GIT-CHECK` / whitelist Git não são executados localmente; `npm run check:governance` valida os invariantes estruturais de `doc/`, `TREE.md` e `.gitignore`.

### 24.1 Execuções Verdes Consolidadas em `main`

| Workflow / Execução | Commit | Duração | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI — Lint, Test, Rules & Build #138` | `9e71407` | `1m 55s` | **`PASS`** | Lint, testes unitários, Firestore Emulator, Playwright E2E multi-conta e build em exit `0` |
| `Deploy to Firebase #142` | `9e71407` | `1m 19s` | **`PASS`** | Hosting, regras e índices publicados em produção |
| `CI — Lint, Test, Rules & Build #139` | `30e523a` | `2m 29s` | **`PASS`** | Revalidação completa pós-`docs: update validation report and task planning records` em exit `0` |
| `Deploy to Firebase #143` | `30e523a` | `1m 0s` | **`PASS`** | Publicação de produção concluída em exit `0` |

### 24.2 Promoções Aplicadas & Requisitos Restantes de `GOVERNANCE-L4`

- **Itens promovidos de `DONE (LOCAL)` → `DONE / PASS (CI & PRODUÇÃO)`:** `PERF-001-F06` (warmups pós-unlock + `import()` dinâmico de admin), `PERF-001-F07` (9 modais lazy `ensure*Modal()`) e `ARQ-002-F11` (decomposição em 16 submódulos sob `src/ui/dating/`, `src/ui/dom/` e `src/app/`).
- **Requisitos pendentes para fechar `GOVERNANCE-L4` (`PARTIAL → PASS`):**
  1. Implementar ledger/manifesto SHA-256 pré/pós consultivo em `scripts/check-governance.mjs` (com testes em `scripts/check-governance.test.mjs`) para cenários sem `.git`, sem substituir `.git` nem conceder autoridade.
  2. Registar decisão humana formal sobre `ARQ-002-F10` (política de convivência `package-lock.json` remoto para `npm ci` vs `bun.lock` do contentor).
  3. Validar `check-governance.mjs --strict-git` em ambiente com `.git` ativo (CI ou clone local), já que no contentor atual `.git` está ausente (`ENV-GIT-CHECK: NÃO EXECUTADO`).
- **Gates finais após `§24`:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `UX-AUTH-01: DONE / PASS (CI & PRODUÇÃO)` · `INF/DOC-001: DONE / PASS` · `INF-CI-AUTO: DONE (CI & PRODUÇÃO)` · `QA-P1-ISO-03: DONE / PASS (CI & PRODUÇÃO)` · `PERF-001-F06/F07: DONE / PASS (CI & PRODUÇÃO)` · `ARQ-002-F11: DONE / PASS (CI & PRODUÇÃO)` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · **`Implementação funcional: LOCKED`** · `L5: BLOQUEADO`.

## 25. `GOV-L4-FECHO` — Ledger SHA-256 Consultivo & Decisão Formal `ARQ-002-F10` (`2026-12-31`)

> **Estado:** **`ARQ-002-F10: DONE`** · **`GOV-L4-FECHO: DONE (LOCAL) · AGUARDANDO CI`** *(zero alteração em código de aplicação, regras ou testes de produto; `GOVERNANCE-L4: PARTIAL`, `L5: BLOQUEADO` e `Implementação funcional: LOCKED` preservados até validação pós-push em runner com `.git` ativo)*.

### 25.1 Evidências Remotas Pré-Mandato (`main`, commit `60c98f8`)

| Workflow / Execução | Commit | Duração | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI — Lint, Test, Rules & Build #140` | `60c98f8` | `2m 26s` | **`PASS`** | Exit `0` em runner remoto com **`.git` ativo** (`docs: update validation report and task backlog gates`) |
| `Deploy to Firebase #144` | `60c98f8` | `1m 42s` | **`PASS`** | Exit `0` — publicação em produção concluída |

### 25.2 Ledger/Manifesto SHA-256 Consultivo (`scripts/check-governance.mjs`)

- **Flags adicionadas (zero dependências externas; `node:crypto`):**
  - `--write-manifest <file.json>`: gera snapshot determinístico com chaves ordenadas (`schema: 'talk2tm-aeg-manifest/v1'`, ignorando `.git`, `node_modules`, `dist` e o próprio manifesto), marcado explicitamente com `advisoryOnly: true`, `replacesGit: false` e `grantsAuthority: false`.
  - `--compare-manifest <file.json>`: compara o estado atual contra o manifesto pré-sessão (`added`, `removed`, `modified` e `outsideWhitelist` quando combinado com `--whitelist`). **Nunca substitui `.git` nem concede autoridade**: sem `.git`, `--strict-git` ou `--whitelist` continuam a devolver `HOLD` (`exit 2`), mesmo com `0` alterações no manifesto.
- **Validações negativas e testes (`scripts/check-governance.test.mjs`):** adicionados `3` novos casos (total `21/21 PASS`) cobrindo escrita/comparação limpa sem `.git` + anti-promoção (`--strict-git` mantém `exit 2 HOLD`), deteção `added`/`modified`/`removed` + `outsideWhitelist` com `codes: ['HOLD', 'FAIL']` e rejeição de manifesto ausente/inválido ou flags repetidas (`exit 2`).

### 25.3 Decisão Humana Formal — `ARQ-002-F10`

- **Decisão:** **manter convivência dual** entre lockfiles:
  - **`bun.lock`** como fonte no ambiente de desenvolvimento / Render.
  - **`package-lock.json`** mantido sincronizado automaticamente pelo workflow CI `Sync package-lock.json` (`.github/workflows/sync-lockfile.yml`) para execução determinística de `npm ci` nos pipelines GitHub Actions.
- **Efeito:** **`ARQ-002-F10` → `DONE`**.
- **Limite local mantido:** `.git` permanece `AUSENTE` neste contentor; `--strict-git` não é executado localmente e será validado no CI após `git push`.
- **Gates após `§25`:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `UX-AUTH-01: DONE / PASS (CI & PRODUÇÃO)` · `INF/DOC-001: DONE / PASS` · `INF-CI-AUTO: DONE (CI & PRODUÇÃO)` · `QA-P1-ISO-03: DONE / PASS (CI & PRODUÇÃO)` · `PERF-001-F06/F07: DONE / PASS (CI & PRODUÇÃO)` · `ARQ-002-F11: DONE / PASS (CI & PRODUÇÃO)` · `ARQ-002-F10: DONE` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · **`Implementação funcional: LOCKED`** · `L5: BLOQUEADO`.

## 26. Encerramento `GOVERNANCE-L4: PASS` & Desbloqueio (`PROMOVER-GOV-L4-PASS` — `a7d3cb4`)

> **Estado:** **`GOVERNANCE-L4: PASS`** · **`Implementação funcional: UNLOCKED`** *(evidências remotas reportadas pelo operador humano — registo puramente documental; zero alteração em código, regras, scripts ou testes; `L5: BLOQUEADO` preservado)*.
> **Nota de escopo:** `§1–§25` preservadas integralmente como histórico normativo e de auditoria; documentos permanentes `AEG-CONSTITUTION.md`, `OPERATING-PROTOCOL.md` e `CONTROL-TRACEABILITY.md` mantidos inalterados.

### 26.1 Evidências Remotas Confirmadas (`main`, commit `a7d3cb4`)

| Workflow / Execução | Commit | Duração | Resultado | Escopo Validado |
| :--- | :--- | :--- | :--- | :--- |
| `CI — Lint, Test, Rules & Build #141` | `a7d3cb4` | `1m 55s` | **`PASS`** | Exit `0` em runner remoto com **`.git` ativo** (`feat(governance): add SHA-256 pre/post advisory manifest support`) |
| `Deploy to Firebase #145` | `a7d3cb4` | `1m 33s` | **`PASS`** | Exit `0` — publicação em produção concluída |

### 26.2 Promoção Aplicada

- **Critérios de fecho cumpridos integralmente:**
  1. Ledger/manifesto SHA-256 pré/pós consultivo implementado em `scripts/check-governance.mjs` (`--write-manifest`/`--compare-manifest`, `advisoryOnly: true`, `replacesGit: false`, `grantsAuthority: false`) com `21/21 PASS` em `scripts/check-governance.test.mjs`.
  2. Decisão humana formal de `ARQ-002-F10` registada (`DONE` — convivência dual `bun.lock` dev/Render + `package-lock.json` via `Sync package-lock.json` para `npm ci`).
  3. Validação remota em runner com `.git` ativo aprovada em `CI #141` (`a7d3cb4`, `1m 55s`, `PASS`) e `Deploy #145` (`a7d3cb4`, `1m 33s`, `PASS`).
- **Decisão de Gate:** **`GOVERNANCE-L4` → `PASS`** · **`Implementação funcional` → `UNLOCKED`**.
- **Gates finais após `§26`:** `SEC-001: DONE / PASS` · `DAT-001: DONE / PASS` · `UX-AUTH-01: DONE / PASS (CI & PRODUÇÃO)` · `INF/DOC-001: DONE / PASS` · `INF-CI-AUTO: DONE (CI & PRODUÇÃO)` · `QA-P1-ISO-03: DONE / PASS (CI & PRODUÇÃO)` · `PERF-001-F06/F07: DONE / PASS (CI & PRODUÇÃO)` · `ARQ-002-F11: DONE / PASS (CI & PRODUÇÃO)` · `ARQ-002-F10: DONE` · **`GOVERNANCE-L4: PASS`** · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · **`Implementação funcional: UNLOCKED`** · `L5: BLOQUEADO`.

## 27. Marco `GOV-STREAMLINE` — CI Docs-Only & Fonte Única de Estado (`DEC-013`)

> **Marco:** simplificação do ritual AEG após fecho de `GOVERNANCE-L4: PASS` (`c0b38ae`, `CI #142 PASS`, `Deploy #146 PASS`; `237a9a9`, `CI #143 PASS`, `Deploy #147 PASS`).

- **Fonte única (`DEC-013`):** `doc/planning/TASKS.md` passa a ser o único ficheiro com estado vivo de gates; `doc/planning/MASTER-PLAN.md` retém apenas visão/fases/prioridades; `doc/audits/VALIDATION.md` regista apenas marcos e auditorias relevantes (execuções CI rotineiras ficam no GitHub Actions Summary).
- **Automação otimizada:**
  - `package.json`: scripts `gov:pre` e `gov:post` para manifesto SHA-256 consultivo (`/tmp/talk2tm-gov-pre.json`).
  - `.github/workflows/ci.yml`: deteção fail-safe de commits exclusivamente `doc/**`, preservando `check-governance.mjs --strict-git`, `scripts/check-governance.test.mjs` (`21/21`) e `Verify Clean Working Tree` em todos os pushes, e saltando Java/Emulator/Playwright/build quando só `doc/**` muda.
  - `.github/workflows/firebase-deploy.yml`: `paths-ignore: ['doc/**']` em `on.push` (mantendo `workflow_dispatch` ativo).
- **Ritual 1-commit:** `AGENTS.md` e `.github/copilot-instructions.md` atualizados com fluxo 1-commit e template curto `ALVO | WL | TESTES | DEPLOY?`.

## 28. Auditoria `HYG-AUDIT-01` — Higiene & Código Morto (`doc/architecture/TREE.md`, `2026-12-31`)

> **Escopo:** auditoria estática **read-only** sobre o índice canónico `doc/architecture/TREE.md` (`src/`, `tests/`, `scripts/`, `supabase/`), com `0` alterações em código ou testes. Tarefas priorizadas registadas em `doc/planning/TASKS.md` (`HYG-UNUSED-LOCALS-01`, `HYG-DEAD-EXPORTS-01`, `HYG-IMPORTS-01`, `HYG-ORPHAN-01`, `HYG-EXPORT-SURFACE-01`).

### 28.1 Ficheiros Órfãos (`HYG-ORPHAN-01` — P3)
- **`src/utils/color.ts` (test-only):** `0` callers em `src/`; importado apenas em `tests/talk2tm.test.ts:19` (`extractAmbientRgbFromDataUrl`, `getFallbackAmbientRgb`).
- **`src/style.css`:** ativo via side-effect `import './style.css'` em `src/main.ts:8` (não é órfão).
- **`scripts/` e `tests/`:** `0` ficheiros órfãos (`check-governance.mjs`, `check-governance.test.mjs`, `reset-accounts.mjs`, `sync-phone-metadata.mjs` e todos os testes estão referenciados em `package.json`, workflows ou testes).

### 28.2 Exports Mortos & Superfície Pública (`HYG-DEAD-EXPORTS-01` P2 / `HYG-EXPORT-SURFACE-01` P3)
- **`16` funções exportadas sem uso** (`0` refs externas, `selfRefs <= 1`):
  - `src/utils/phone.ts:331` `findCountryByDialCode`
  - `src/safety.ts:403` `unblockUserConnection`
  - `src/activities.ts:1178` `completeActivityProposal`, `:1434` `leaveActivityProposal`, `:1517` `getOwnActivityPrivateFeedback`
  - `src/storage/indexeddb.ts:502` `saveLocalConversationMessage`, `:519` `getLocalConversationMessages`, `:523` `getOlderLocalConversationMessages`
  - `src/conversation.ts:64` `sendChannelMessage`, `:112` `deleteChannelMessagesLocally`, `:126` `loadChannelHistory`
  - `src/media/photo.ts:666` `getCachedStorageAvailability`
  - `src/dating.ts:655` `isDiscoveryCandidateBaseEligible`, `:1765` `upsertOwnDatingProfile`
  - `src/privacy.ts:601` `clearExplorableProfileCache`
  - `src/identity.ts:2221` `findProfileByPhone`
- **`2` interfaces exportadas sem uso:** `src/media/engine/types.ts:133` `EphemeralPublicKeyBundle`, `:174` `ChunkAckCheckpoint`.
- **`68` value exports só-internos** (`0` refs externas, `selfRefs > 1`): candidatos a encapsulamento (ex.: `src/dating.ts`, `src/activities.ts`, `src/safety.ts`, `src/media/engine/*`).

### 28.3 Locais, Imports & Campos Não Usados (`HYG-UNUSED-LOCALS-01` — P2)
- `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` detetou **`28` `TS6133`**:
  - **`24` em `src/`:** `src/app.ts` (`5`: `getDefaultUserPrivacy`, `loadUserPrivacySettings`, `currentPrivacySettings`, `userId`, `syncBlockedStateAcrossViews`), `src/firebase/diagnostic.ts` (`1`: `serverTimestamp`), `src/firebase/firestore.ts` (`2`: `signInWithEmailAndPassword`, `serverTimestamp`), `src/identity.ts` (`1`: `verifyBeforeUpdateEmail`), `src/ui/dating-panel.ts` (`7`: `DatingLikeResult`, `pendingBlockCandidateUid`, `quotaSegmentsEl`, `profileBtn`, `activitiesHeadEl`, `profileFormEl`, `photoFileInput`), `src/ui/dom.ts` (`5`: `DatingIntent`, `getWebNotificationPermission`, `getLocalDateKey`, `publicDirUnavailable`, `currentPrivacyState`), `src/ui/dom/chat-renderer.ts` (`2`: `buildPickerAccountSummary`, `ReportReason`), `src/ui/media-exchange-modal.ts` (`1`: `MediaEngineKind`).
  - **`4` em `tests/`:** `tests/media-engine.test.ts:9` (`deriveChunkIv`), `tests/talk2tm.test.ts` (`:186` `phoneHashToInternalEmail`, `:251` `isExactDiscoveryMatch`, `:490` `userName`).

### 28.4 Imports Duplicados e Mistos Estático + Dinâmico (`HYG-IMPORTS-01` — P2)
- **Import estático duplicado no mesmo ficheiro:** `src/media/engine/index.ts:15-16` importa `./processor` em 2 instruções separadas (`detectMediaEngineCapabilities` e `processMediaForExchange`).
- **Mistos estático-valor + dinâmico no mesmo ficheiro:**
  - `src/app.ts` importa `./dating` estaticamente (`:58`) e dinamicamente (`:1516`).
  - `src/app/connect-hub.ts` importa `../dating` estaticamente (`:15`) e dinamicamente (`:396`).
- **Mistos estático-valor + dinâmico entre ficheiros** (correspondentes aos avisos de chunking do Vite):
  - `src/dating.ts` (`11` estáticos + dinâmicos em `src/app.ts`, `src/app/connect-hub.ts`, `src/identity.ts`).
  - `src/activities.ts` (`7` estáticos + dinâmico em `src/identity.ts`).
  - `src/media/engine/vault.ts` (`4` estáticos + dinâmico em `src/identity.ts`).
  - `src/safety.ts` (`6` estáticos + dinâmico em `src/app.ts:1485`).
- **Lazy-split correto (sem ação):** `src/firebase/admin.ts` usa apenas `import type` em `src/app.ts:128`, `import()` dinâmico em `src/app.ts:678,939`, e import estático apenas em `src/ui/admin.ts:38` (carregado via `import('./ui/admin')` em `src/app.ts:961`). Os `import()` em `src/identity.ts` preservam a quebra de ciclos estáticos (`DEC-001`).

### 28.5 `TODO` / `FIXME` / `HACK` / `XXX`
- **`0` ocorrências reais** em `src/`, `tests/`, `scripts/` e `supabase/` (apenas falsos positivos lexicais: `TODOS` em comentário PT, formato `TM-XXXX-XXXX` e guarda `'XXXXXX'` em `scripts/check-governance.mjs`).





