# VALIDATION — Relatório de Evidências & Integridade (L4)

> **Data/Hora UTC (validação atual):** `2026-12-30T15:13:00Z` | **Ambiente:** `Linux 4.19.0-gvisor x86_64`, `Node v22.24.0`, `npm 10.9.9` | **`.git`:** `AUSENTE` | **Localização:** `doc/audits/VALIDATION.md`
> **Gates Atuais:** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `GOVERNANCE-L4: PARTIAL` · `GOVERNANCE-L4-R: PASS` · `GOV-L4-R-FIX: PASS` · `Implementação funcional: LOCKED` · `L5: BLOQUEADO`.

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
