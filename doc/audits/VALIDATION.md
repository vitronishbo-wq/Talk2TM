# VALIDATION — Relatório de Evidências & Integridade (L4)

> **Data/Hora UTC:** `2026-12-30T13:57:31Z` | **Ambiente:** `Linux 4.19.0-gvisor x86_64`, `Node v22.24.0`, `npm 10.9.9` | **`.git`:** `AUSENTE` | **Localização:** `doc/audits/VALIDATION.md`

## 1. Matriz de Execução & Estados Estritos

| Verificação / Caso | Comando / Método | Resultado | Notas / Evidência |
| :--- | :--- | :--- | :--- |
| TypeScript (`lint`) | `npm run lint` (`tsc --noEmit`) | **`PASS`** | `0` erros sobre `src/` e `tests/` (zero alterações de código nesta consolidação documental) |
| Suite Unitária & Crypto | `npm test` (`NODE_ENV=test tsx tests/talk2tm.test.ts`) | **`PASS`** | `73/73` síncronos + `8/8` Media Engine + `67/67` assíncronos |
| Bundle Produção (`build`) | `npm run build` / `compile_applet` | **`PASS`** | Saída em `dist/` presente; nomes/hashes voláteis de chunks omitidos intencionalmente (`DEC-004`) |
| Isolamento Local (`QA-P1-ISO-01/02`) | `npm test` (harness real contra `forgetAccountFromDevice`) | **`PASS`** | Provado em Node (`mockStorage` + `LocalMediaVault` RAM `memManifests`); browser real segue pendente em `QA-P1-ISO-03` |
| Outbox ACK Perdido (`DAT-001-F01`) | `npm test` (`writeMessageIdempotentlyOnLostAck`) | **`PASS`** | Provado com stubs em memória (`writeDoc`, `checkRemoteExistsOwnedBySender`); Emulator real pendente (`QA-P1-FS04`) |
| Bundle Secret Scan (`QA-P0-F06a`) | `grep -c "talk2tm.internal" dist/assets/index-*.js` | **`FAIL`** (conhecido) | `src/config.ts` inalterado (fora de escopo local — `SEC-001-F06` pendente de decisão humana) |
| Firestore Rules (`QA-P0-F06b`, `QA-P1-FS01..05`, `DAT-001-F06`) | `npm run test:rules` | **`NÃO EXECUTADO`** | `java: not found` (`NO_JAVA` — Firestore Emulator indisponível); `firestore.rules` fora de escopo |
| Supabase Edge / Deno (`QA-P2-SUP-01..03`) | `deno test` / `supabase functions serve` | **`NÃO EXECUTADO`** | `deno` e `supabase` CLI ausentes; Edge/migrations fora de escopo |
| Browser E2E Multi-Conta (`QA-P1-ISO-03`) | Browser headless | **`INCONCLUSIVO`** | Sem Chromium / Playwright no contentor |

## 2. Integridade Real em Disco — Artefactos Estáveis (`2026-12-30T13:57:31Z`)

*(Calculados com `sha256sum` e `wc -c` sobre ficheiros-fonte, configuração, testes e documentação em `doc/`; artefactos gerados em `dist/` omitidos por volatilidade de hash de chunk).*

| Ficheiro | Estado vs Baseline `INF/DOC-001` | Bytes | SHA-256 |
| :--- | :--- | ---: | :--- |
| `src/config.ts` | `INALTERADO` | `7413` | `ba53c265898357ef2b325bd7b076f1858102e8b1ba640e53c37abe5b56069c95` |
| `src/identity.ts` | `ALTERADO` (L3 prévio) | `120649` | `2f74b2c9f4bc590fa04f31fe69b9f352f5d59dfd2ed489beed1b07bacc01129f` |
| `src/app.ts` | `ALTERADO` (L3 prévio) | `189792` | `5d099d3837e17ceab57a8296505e6f84dae42d4612bc1d9fca466af704b811c4` |
| `src/dating.ts` | `ALTERADO` (L3 prévio) | `92926` | `ebf9d0e1f5f121dc9bb752f05d2e87cc0a7dbff10814d2360b2d913d572b2e56` |
| `src/activities.ts` | `ALTERADO` (L3 prévio) | `50624` | `d25e272fc4f8e84d20c1864fc4c0655a21e602f07481cc5ec7a6fd59aae03e6d` |
| `src/firebase/firestore.ts` | `ALTERADO` (L3 prévio) | `75663` | `b01820cc97eae4f2fdced7256ec8ceb71f1814a17cfc2910c66f45973c7d15e4` |
| `firestore.rules` | `INALTERADO` | `138321` | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` |
| `supabase/functions/dating-photo/index.ts` | `INALTERADO` | `30787` | `f9da46c96e3f068c1750da1c5992729e000e803d0f7952074f4f89a7216b5fdc` |
| `tests/talk2tm.test.ts` | `ALTERADO` (L3 prévio) | `443884` | `8b871ea9d989f40ea0750977853322fde50429ae5637c1fc25a4362d7634ed44` |
| `tests/firestore.rules.test.ts` | `INALTERADO` | `143992` | `bfbe725601c0f67029434c5c7e4b18474081c19e524e1620e80164332c144db3` |
| `package.json` | `INALTERADO` | `1470` | `416a60bd2ea4ac046c1bcc252670a7d3118d664bcdfbcb0cf8018c9b2c3c2230` |
| `package-lock.json` | `INALTERADO` | `87046` | `02b97d857c4905a82dd00b7d84b20792cc8e81645a54f8a4405263e85a48a4ae` |
| `bun.lock` | `INALTERADO` | `98592` | `1f8a89cf50419454ff2f720c968aed6a12318ba28d536e68aaf0cbf508034bbd` |
| `doc/architecture/ARCHITECTURE.md` | `CONSOLIDADO` | `3215` | `aec6b78aaa091fb61dd0924acce34ef48373b84dc766cc2218c979a6534b96cd` |
| `doc/architecture/DEPENDENCY-MAP.md` | `CONSOLIDADO` | `2585` | `ae8a37053ba59b59ad5802e36301acfca7184a529b69d5a8775ee39420787348` |
| `doc/architecture/TREE.md` | `CONSOLIDADO` | `4696` | `38a24ccb447ef0e027c724e55fe594c5e2cf922a9eb3a2c62936b665362a81af` |
| `doc/execution/CHANGELOG.md` | `CONSOLIDADO` | `3296` | `8b20af3a6fa287dfb47e513c860af1c86e6e2109615a0c3242634b10cdd45e70` |
| `doc/governance/DECISIONS.md` | `CONSOLIDADO` | `3811` | `51d1424158f62eac393d5a7e38e43658d73a7ed234a4800a675e9fa5916dccad` |
| `doc/planning/MASTER-PLAN.md` | `CONSOLIDADO` | `3049` | `f560f5bb821807cf2f1c7b60d5f244e02d968b50152d03058edec5935179364f` |
| `doc/planning/TASKS.md` | `CONSOLIDADO` | `3434` | `063d7515341be2f23d296e8fa13903f72281026d6a5e36e276cf2f2e2fb67608` |
