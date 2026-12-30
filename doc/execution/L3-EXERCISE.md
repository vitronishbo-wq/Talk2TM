# L3-EXERCISE — Exercício Controlado de Governação AEG (L0–L2)

> **Data UTC:** `2026-12-30` | **Base:** `GOVERNANCE-L0/L1/L2: PASS` | **`.git`:** `AUSENTE` | **Gate:** **`GOVERNANCE-L3: PASS`** | **Implementação geral:** **`LOCKED`**

---

## 1. Contrato do Exercício (`Implementação geral: LOCKED`)
- **Mandato:** validar a aplicação integrada de `L0–L2` num exercício documental isolado ponta-a-ponta, sem implementar funcionalidades nem tocar código, workflows, regras, secrets, dependências ou produção.
- **Whitelist exata:**
  1. `doc/execution/L3-EXERCISE.md` *(criado)*
  2. `doc/planning/TASKS.md` *(atualizado)*
  3. `doc/execution/CHANGELOG.md` *(atualizado)*
  4. `doc/audits/VALIDATION.md` *(atualizado)*
  5. `doc/architecture/TREE.md` *(atualizado para indexar `L3-EXERCISE.md`)*
- **Proibições absolutas:** zero edições em `src/`, `tests/`, `scripts/`, `public/`, `supabase/`, `firestore.rules`, `src/config.ts`, `package.json`, `.github/workflows/ci.yml`, `.gitignore`, lockfiles, `AGENTS.md`, `doc/governance/*`, `doc/planning/MASTER-PLAN.md`, secrets ou deploy.

---

## 2. Matriz de Evidências (Positivo, Negativo & Anti-Promoção)

| Critério | Tipo | Comando / Método | Resultado | Estado |
| :--- | :--- | :--- | :--- | :--- |
| Invariantes `doc/`, `TREE.md` e `.gitignore` | **Positivo** *(whitelist)* | `npm run check:governance` (`node scripts/check-governance.mjs`) | **`exit 0`** (`7/7` `INV-*` `PASS`; `ENV-GIT-CHECK`: `NÃO EXECUTADO`) | **`PASS`** |
| Mutação proibida fora da whitelist | **Negativo** *(simulado em `tmp`, limpo no fecho)* | `git init` + alteração simulada em `src/config.ts` + `--whitelist` L3 | **`exit 1`** (`[GOV-FAIL ENV-GIT-CHECK] fora da whitelist: src/config.ts` → `HOLD`) | **`PASS`** *(deteção `HOLD`)* |
| Ausência de `.git` sob `--strict-git` | **Anti-promoção** | `node scripts/check-governance.mjs --strict-git` | **`exit 2`** (`[GOV-HOLD ENV-GIT-CHECK] .git AUSENTE`) | **`INCONCLUSIVO`** |
| Firestore Security Rules Emulator | **Anti-promoção** | `which java` + `npm run test:rules` | `java` ausente (`NO_JAVA`) | **`NÃO EXECUTADO`** |
| Supabase Edge / Deno | **Anti-promoção** | `which deno supabase` | `deno` e `supabase` ausentes | **`NÃO EXECUTADO`** |
| Browser E2E Multi-Conta (`QA-P1-ISO-03`) | **Anti-promoção** | `which chromium playwright` | Sem browser / Playwright no contentor | **`INCONCLUSIVO`** |

---

## 3. Prova `sha256sum` Fora da Whitelist (Pré vs. Pós-Execução)

| Ficheiro Protegido (Fora da Whitelist L3) | SHA-256 Pré-Execução | SHA-256 Pós-Execução | Estado |
| :--- | :--- | :--- | :--- |
| `src/config.ts` | `ba53c265898357ef2b325bd7b076f1858102e8b1ba640e53c37abe5b56069c95` | `ba53c265898357ef2b325bd7b076f1858102e8b1ba640e53c37abe5b56069c95` | **`INALTERADO`** |
| `firestore.rules` | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` | **`INALTERADO`** |
| `scripts/check-governance.mjs` | `31641c7ccf3d9f7ed4e7069b16b21514fa9fd5669d4fd752c555924a3ba4aa64` | `31641c7ccf3d9f7ed4e7069b16b21514fa9fd5669d4fd752c555924a3ba4aa64` | **`INALTERADO`** |
| `package.json` | `a75d8bf0bd90733d025c5534250e95266cfab9c95e88886ee2c3dd7b9c8f9a5b` | `a75d8bf0bd90733d025c5534250e95266cfab9c95e88886ee2c3dd7b9c8f9a5b` | **`INALTERADO`** |
| `.github/workflows/ci.yml` | `6a9492e84e5706795f5daffb01f49a3e90e38d9735a9b3c173cdd5aa450b3c4d` | `6a9492e84e5706795f5daffb01f49a3e90e38d9735a9b3c173cdd5aa450b3c4d` | **`INALTERADO`** |
| `.gitignore` | `db691f14fcf678985362a42c6aedb581e42cd6bb99962ce1b44aea460fb2a4df` | `db691f14fcf678985362a42c6aedb581e42cd6bb99962ce1b44aea460fb2a4df` | **`INALTERADO`** |
| `package-lock.json` | `02b97d857c4905a82dd00b7d84b20792cc8e81645a54f8a4405263e85a48a4ae` | `02b97d857c4905a82dd00b7d84b20792cc8e81645a54f8a4405263e85a48a4ae` | **`INALTERADO`** |
| `bun.lock` | `1f8a89cf50419454ff2f720c968aed6a12318ba28d536e68aaf0cbf508034bbd` | `1f8a89cf50419454ff2f720c968aed6a12318ba28d536e68aaf0cbf508034bbd` | **`INALTERADO`** |
| `AGENTS.md` | `67f47772c70d129ae9cda201d3a72c68396ec24a7ea452647ca35771ed6c5143` | `67f47772c70d129ae9cda201d3a72c68396ec24a7ea452647ca35771ed6c5143` | **`INALTERADO`** |
| `tests/talk2tm.test.ts` | `8b871ea9d989f40ea0750977853322fde50429ae5637c1fc25a4362d7634ed44` | `8b871ea9d989f40ea0750977853322fde50429ae5637c1fc25a4362d7634ed44` | **`INALTERADO`** |
| `supabase/functions/dating-photo/index.ts` | `f9da46c96e3f068c1750da1c5992729e000e803d0f7952074f4f89a7216b5fdc` | `f9da46c96e3f068c1750da1c5992729e000e803d0f7952074f4f89a7216b5fdc` | **`INALTERADO`** |
| `doc/governance/AEG-CONSTITUTION.md` | `7077e4a43656d82be2e669f165c5da876b55a0b39469e14ec4f7193366553490` | `7077e4a43656d82be2e669f165c5da876b55a0b39469e14ec4f7193366553490` | **`INALTERADO`** |
| `doc/governance/OPERATING-PROTOCOL.md` | `a7e80a324655510d50acfff8d53c048a58454d4264cc14e75561763b53ca613e` | `a7e80a324655510d50acfff8d53c048a58454d4264cc14e75561763b53ca613e` | **`INALTERADO`** |
| `doc/governance/CONTROL-TRACEABILITY.md` | `14dc0aa1df0f2ce4d9afb933e58f22066a4f85b33eddd0cfe0628b94ffffe70f` | `14dc0aa1df0f2ce4d9afb933e58f22066a4f85b33eddd0cfe0628b94ffffe70f` | **`INALTERADO`** |
| `doc/governance/DECISIONS.md` | `b6b8d1a06e3b43ddfb872569bae7998adbae4684d3746f03a74f170bae858b8b` | `b6b8d1a06e3b43ddfb872569bae7998adbae4684d3746f03a74f170bae858b8b` | **`INALTERADO`** |
| `doc/planning/MASTER-PLAN.md` | `6377eb9a7afdc02a002d0c6b9d36d06f0d6252479a744d457079a828b49e09b5` | `6377eb9a7afdc02a002d0c6b9d36d06f0d6252479a744d457079a828b49e09b5` | **`INALTERADO`** |

---

## 4. Fecho & Limitações Preservadas
- **Limitações / escalações externas:** `.git AUSENTE` neste contentor, `NO_JAVA` (`npm run test:rules` `NÃO EXECUTADO`), ausência de `Deno`/`Supabase CLI` e ausência de `Chromium`/`Playwright` (`QA-P1-ISO-03` `INCONCLUSIVO`).
- **Pendências abertas:** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD`.
- **Gate final do exercício:** **`GOVERNANCE-L3: PASS`** · **`Implementação geral: LOCKED`**.
