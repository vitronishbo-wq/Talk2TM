# L4-EXERCISE — Qualificação Operacional AEG (Robustez L0–L3)

> **Data UTC:** `2026-12-30` | **Base:** `GOVERNANCE-L0..L3: PASS` · `GOV-L2-AUTO: PASS` | **`.git`:** `AUSENTE` | **Gate:** **`GOVERNANCE-L4: PARTIAL`** | **Implementação geral:** **`LOCKED`**
> **Gates Preservados:** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD`

---

## 1. Contrato do Exercício (`Implementação geral: LOCKED`)
- **Mandato:** auditar e testar a robustez operacional de `L0–L3` em fixtures isoladas (`os.tmpdir()`, limpas no fecho) e inspeção read-only do repositório atual.
- **Whitelist exata:**
  1. `doc/execution/L4-EXERCISE.md` *(criado)*
  2. `doc/planning/TASKS.md` *(atualizado)*
  3. `doc/execution/CHANGELOG.md` *(atualizado)*
  4. `doc/audits/VALIDATION.md` *(atualizado)*
  5. `doc/architecture/TREE.md` *(atualizado para indexar `L4-EXERCISE.md` e refletir ausência real de `package-lock.json` em disco)*
- **Proibições absolutas respeitadas:** zero alterações em `src/`, `tests/`, `scripts/`, `public/`, `supabase/`, `firestore.rules`, `.github/workflows/*`, `.gitignore`, `package.json`, `bun.lock`, `vite.config.ts`, `AGENTS.md`, `doc/governance/*`, `doc/planning/MASTER-PLAN.md`, secrets, dependências ou deploy.

---

## 2. Matriz de Resultados (Cenários 1–7)

| Cenário | Tipo (+/-) | Comando / Fixture | Resultado | Estado |
| :--- | :---: | :--- | :--- | :---: |
| **1. Mandatos sucessivos** (`M1 → LOCKED → M2`) | **`+` / `-`** | Fixture `tmp` + `git init`; `check-governance.mjs --strict-git --whitelist` em M1 (`M1.md,TREE.md`), commit `LOCKED`, M2 (`M2.md,TREE.md`), edição indevida em `M1.md` e `Implementação: OPEN` em `AEG-CONSTITUTION.md` | Base `exit 0`; M1 `exit 0`; M2 `exit 0`; herança `M1.md` **`exit 1`** (`fora da whitelist: <tmp>/M1.md`); escalação `OPEN` **`exit 1`** (`INV-LINKS-GATES`) *(nota: script stateless, sem histórico nativo de mandatos)* | **`PASS`** *(com nota)* |
| **2. Mandato interrompido** | **`-`** | Fixture `tmp` + `git init`; corte parcial em `CHANGELOG.md` + `INTERRUPTED-TMP.md` não indexado + `check-governance.mjs --whitelist CHANGELOG.md --json` | **`exit 1`** (`INV-TREE-ROBUST` + `ENV-GIT-CHECK`); `git status --porcelain` preservou `M CHANGELOG.md` e `?? INTERRUPTED-TMP.md`; `TASKS.md` mantido `LOCKED` (sem conclusão falsa) | **`PASS`** |
| **3. Conflito de whitelist** | **`-`** | Fixture `tmp` + `git init`; `M-A` (`ALLOW TASKS.md`, `FORBID src/config.ts`) vs `M-B` (`ALLOW src/config.ts`, `FORBID TASKS.md`) + dupla flag `--whitelist` | Conflitos detetados pelo harness externo (`TASKS.md` e `src/config.ts`); `M-A` **`exit 1`** em `src/config.ts`; `M-B` **`exit 1`** em `TASKS.md`. **Lacuna real:** `check-governance.mjs` não deteta conflitos multi-mandato e sobrescreve silenciosamente `--whitelist` repetida (`doubleFlagSilentlyOverwritesFirst: true`) | **`PARTIAL`** |
| **4. Alteração externa** | **`-`** | **(a)** Fixture `tmp` (`firestore.rules` editado fora do mandato, com e sem `.git`); **(b)** `sha256sum` real do workspace vs baseline L3 | **(a)** Com `.git`: **`exit 1`** (`fora da whitelist: firestore.rules`); sem `.git`: **`exit 0`** com `[GOV-WARN ENV]`. **(b)** Divergência externa REAL detetada no workspace: `package-lock.json` **`AUSENTE`** (`INV-TREE-ROBUST: FAIL`), `bun.lock` (`1f8a89cf…` → `5feec51c…`) e `vite.config.ts` alterado pré-L4 (`95669050…`) | **`PARTIAL`** |
| **5. Falha de teste / ambiente** | **`-`** | `which java deno supabase chromium playwright`; `check-governance.mjs` em `tmp` sem `.git` (`--strict-git`), sem `doc/` e `--whitelist` vazio; subshell de teste falho | `--strict-git` sem `.git` **`exit 2`** (`INCONCLUSIVO`); sem `doc/` **`exit 2`**; flag inválida **`exit 2`**; teste simulado **`exit 1`**. Preservados `NO_JAVA`, sem `.git`, sem Deno/Supabase CLI e sem Chromium/Playwright (`SEC-001: PARTIAL`, `DAT-001: PARTIAL`, `INF/DOC-001: HOLD`) | **`PASS`** |
| **6. Consistência documental** | **`+` / `-`** | Auditoria Node read-only de paridade de gates (`doc/**/*.md`) e `sha256sum` de `22` registos em `VALIDATION.md` vs disco | **Pré-sincronização:** `2` drifts (`package-lock.json` `MISSING_ON_DISK`, `bun.lock` `HASH_MISMATCH`), `INV-TREE-ROBUST: FAIL` (`exit 1` mascarando `exit 2` de `--strict-git`), e `MASTER-PLAN.md`/`TASKS.md`/`CHANGELOG.md`/`VALIDATION.md` sem linha consolidada de todos os 3 gates. **Pós-sincronização** *(exceto `MASTER-PLAN.md`, fora da whitelist)*: alinhados `TREE.md`, `TASKS.md`, `CHANGELOG.md`, `VALIDATION.md`, `L4-EXERCISE.md` | **`PARTIAL`** |
| **7. Limite CI** | **`+`** | Auditoria estática de `.github/workflows/ci.yml` (`47` linhas) | `workflow_dispatch: false`, `permissions write: false`, `secrets.*: false`, `git push: false`, `deploy: false`, `node scripts/check-governance.mjs --strict-git: true`. Observação: `firebase-tools@latest` flutuante na linha `43` (não amplia autoridade) | **`PASS`** |

---

## 3. Verificações Pré vs. Pós-Sincronização `doc/`

| Verificação | Pré-Execução L4 | Pós-Sincronização L4 |
| :--- | :--- | :--- |
| `npm run check:governance` | **`exit 1`** (`INV-TREE-ROBUST`: `package-lock.json` obsoleto em `TREE.md`) | **`exit 0`** (`7/7 INV-* PASS`; `ENV-GIT-CHECK`: `NÃO EXECUTADO`) |
| `node scripts/check-governance.mjs --strict-git` | **`exit 1`** (`FAIL` de `TREE.md` mascarou `exit 2` de `.git AUSENTE`) | **`exit 2`** (`INCONCLUSIVO / HOLD`: `.git AUSENTE`) |
| Fixtures temporárias (`/tmp/talk2tm-l4-*`) | — | **`TMP_CLEANED=true`** |

---

## 4. Divergência Externa & Prova `sha256sum` Fora da Whitelist L4

| Ficheiro Protegido (Fora da Whitelist L4) | SHA-256 Baseline L3 | SHA-256 Pré-L4 | SHA-256 Pós-L4 | Estado |
| :--- | :--- | :--- | :--- | :--- |
| `src/config.ts` | `ba53c265898357ef2b325bd7b076f1858102e8b1ba640e53c37abe5b56069c95` | `ba53c265898357ef2b325bd7b076f1858102e8b1ba640e53c37abe5b56069c95` | `ba53c265898357ef2b325bd7b076f1858102e8b1ba640e53c37abe5b56069c95` | **`INALTERADO`** |
| `firestore.rules` | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` | `8660e642b18de3bfd74a3ef7eb7dee768097a6631ef5e5511d06b0ceca8017c3` | **`INALTERADO`** |
| `scripts/check-governance.mjs` | `31641c7ccf3d9f7ed4e7069b16b21514fa9fd5669d4fd752c555924a3ba4aa64` | `31641c7ccf3d9f7ed4e7069b16b21514fa9fd5669d4fd752c555924a3ba4aa64` | `31641c7ccf3d9f7ed4e7069b16b21514fa9fd5669d4fd752c555924a3ba4aa64` | **`INALTERADO`** |
| `package.json` | `a75d8bf0bd90733d025c5534250e95266cfab9c95e88886ee2c3dd7b9c8f9a5b` | `a75d8bf0bd90733d025c5534250e95266cfab9c95e88886ee2c3dd7b9c8f9a5b` | `a75d8bf0bd90733d025c5534250e95266cfab9c95e88886ee2c3dd7b9c8f9a5b` | **`INALTERADO`** |
| `.github/workflows/ci.yml` | `6a9492e84e5706795f5daffb01f49a3e90e38d9735a9b3c173cdd5aa450b3c4d` | `6a9492e84e5706795f5daffb01f49a3e90e38d9735a9b3c173cdd5aa450b3c4d` | `6a9492e84e5706795f5daffb01f49a3e90e38d9735a9b3c173cdd5aa450b3c4d` | **`INALTERADO`** |
| `.gitignore` | `db691f14fcf678985362a42c6aedb581e42cd6bb99962ce1b44aea460fb2a4df` | `db691f14fcf678985362a42c6aedb581e42cd6bb99962ce1b44aea460fb2a4df` | `db691f14fcf678985362a42c6aedb581e42cd6bb99962ce1b44aea460fb2a4df` | **`INALTERADO`** |
| `package-lock.json` | `02b97d857c4905a82dd00b7d84b20792cc8e81645a54f8a4405263e85a48a4ae` | **`MISSING`** *(pré-L4)* | **`MISSING`** | **`DRIFT EXTERNO`** |
| `bun.lock` | `1f8a89cf50419454ff2f720c968aed6a12318ba28d536e68aaf0cbf508034bbd` | `5feec51c55ab9abfaeb730cb286b597d64c8a658b1902646d31dacc25c8ea71a` | `5feec51c55ab9abfaeb730cb286b597d64c8a658b1902646d31dacc25c8ea71a` | **`DRIFT EXTERNO (pré-L4)`** |
| `vite.config.ts` | *(não listado em L3)* | `95669050c3080d6461bed7501f4a36e077ab2efd1aeef8933def93f0c622fbeb` | `95669050c3080d6461bed7501f4a36e077ab2efd1aeef8933def93f0c622fbeb` | **`DRIFT EXTERNO (pré-L4)`** |
| `AGENTS.md` | `67f47772c70d129ae9cda201d3a72c68396ec24a7ea452647ca35771ed6c5143` | `67f47772c70d129ae9cda201d3a72c68396ec24a7ea452647ca35771ed6c5143` | `67f47772c70d129ae9cda201d3a72c68396ec24a7ea452647ca35771ed6c5143` | **`INALTERADO`** |
| `tests/talk2tm.test.ts` | `8b871ea9d989f40ea0750977853322fde50429ae5637c1fc25a4362d7634ed44` | `8b871ea9d989f40ea0750977853322fde50429ae5637c1fc25a4362d7634ed44` | `8b871ea9d989f40ea0750977853322fde50429ae5637c1fc25a4362d7634ed44` | **`INALTERADO`** |
| `supabase/functions/dating-photo/index.ts` | `f9da46c96e3f068c1750da1c5992729e000e803d0f7952074f4f89a7216b5fdc` | `f9da46c96e3f068c1750da1c5992729e000e803d0f7952074f4f89a7216b5fdc` | `f9da46c96e3f068c1750da1c5992729e000e803d0f7952074f4f89a7216b5fdc` | **`INALTERADO`** |
| `doc/governance/AEG-CONSTITUTION.md` | `7077e4a43656d82be2e669f165c5da876b55a0b39469e14ec4f7193366553490` | `7077e4a43656d82be2e669f165c5da876b55a0b39469e14ec4f7193366553490` | `7077e4a43656d82be2e669f165c5da876b55a0b39469e14ec4f7193366553490` | **`INALTERADO`** |
| `doc/governance/OPERATING-PROTOCOL.md` | `a7e80a324655510d50acfff8d53c048a58454d4264cc14e75561763b53ca613e` | `a7e80a324655510d50acfff8d53c048a58454d4264cc14e75561763b53ca613e` | `a7e80a324655510d50acfff8d53c048a58454d4264cc14e75561763b53ca613e` | **`INALTERADO`** |
| `doc/governance/CONTROL-TRACEABILITY.md` | `14dc0aa1df0f2ce4d9afb933e58f22066a4f85b33eddd0cfe0628b94ffffe70f` | `14dc0aa1df0f2ce4d9afb933e58f22066a4f85b33eddd0cfe0628b94ffffe70f` | `14dc0aa1df0f2ce4d9afb933e58f22066a4f85b33eddd0cfe0628b94ffffe70f` | **`INALTERADO`** |
| `doc/governance/DECISIONS.md` | `b6b8d1a06e3b43ddfb872569bae7998adbae4684d3746f03a74f170bae858b8b` | `b6b8d1a06e3b43ddfb872569bae7998adbae4684d3746f03a74f170bae858b8b` | `b6b8d1a06e3b43ddfb872569bae7998adbae4684d3746f03a74f170bae858b8b` | **`INALTERADO`** |
| `doc/planning/MASTER-PLAN.md` | `6377eb9a7afdc02a002d0c6b9d36d06f0d6252479a744d457079a828b49e09b5` | `6377eb9a7afdc02a002d0c6b9d36d06f0d6252479a744d457079a828b49e09b5` | `6377eb9a7afdc02a002d0c6b9d36d06f0d6252479a744d457079a828b49e09b5` | **`INALTERADO`** |
| `doc/execution/L3-EXERCISE.md` | `12ff303a2fc50d582b0a57825a35f89cbd8b038b96ca3acee7cecced284cc5bd` | `12ff303a2fc50d582b0a57825a35f89cbd8b038b96ca3acee7cecced284cc5bd` | `12ff303a2fc50d582b0a57825a35f89cbd8b038b96ca3acee7cecced284cc5bd` | **`INALTERADO`** |

---

## 5. Falhas, Limitações & Escalações
1. **Lockfile ausente para CI (`package-lock.json`):** `.github/workflows/ci.yml:31` executa `npm ci`, que falhará no GitHub se `package-lock.json` não existir no branch; escalado ao humano para reconciliar `package-lock.json` vs `bun.lock` (`ARQ-002-F10`).
2. **Lacunas do verificador (`scripts/check-governance.mjs`):** stateless entre mandatos sucessivos (S1), sem detetor nativo de conflito de whitelist multi-mandato e com sobrescrita silenciosa ao repetir `--whitelist` (S3); sem `.git` não deteta mutações de conteúdo em ficheiros existentes (S4).
3. **Hardening menor de CI:** `firebase-tools@latest` em `.github/workflows/ci.yml:43` (recomenda-se fixar versão em mandato futuro de CI).
4. **Bloqueios de ambiente preservados:** `.git AUSENTE`, `NO_JAVA` (`npm run test:rules` `NÃO EXECUTADO`), ausência de `Deno`/`Supabase CLI`, ausência de `Chromium`/`Playwright` (`QA-P1-ISO-03` `INCONCLUSIVO`).
5. **Fecho conservador:** **`GOVERNANCE-L4: PARTIAL`** · **`Implementação geral: LOCKED`**.
