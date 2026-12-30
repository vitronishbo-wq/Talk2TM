# L4-R-FIX — Correção Mínima do Verificador AEG

> **Data UTC:** `2026-12-30` | **Base:** `GOVERNANCE-L4-R: PASS` · `GOVERNANCE-L4: PARTIAL` | **`.git`:** `AUSENTE` | **Gate:** **`GOV-L4-R-FIX: PASS`** | **Implementação funcional:** **`LOCKED`** | **`L5`: `BLOQUEADO`**
> **Gates Preservados:** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · `GOVERNANCE-L4: PARTIAL`

---

## 1. Whitelist & Ficheiros Alterados
- **Código do verificador:** `scripts/check-governance.mjs` *(atualizado)*
- **Testes isolados do verificador:** `scripts/check-governance.test.mjs` *(criado — localizado em `scripts/` porque `tests/` e `package.json` são proibidos neste mandato)*
- **Documentação viva:** `doc/governance/CONTROL-TRACEABILITY.md`, `doc/execution/CHANGELOG.md`, `doc/audits/VALIDATION.md`, `doc/planning/TASKS.md`, `doc/architecture/TREE.md`, `doc/execution/L4-R-FIX.md` *(criado)*
- **Zero alterações** em `package.json`, `.github/workflows/ci.yml`, `AGENTS.md`, `package-lock.json` (ausente), `bun.lock`, `vite.config.ts`, `src/`, `tests/`, `public/`, `supabase/`, `firestore.rules`, secrets ou deploy.

---

## 2. Diff Resumido (`scripts/check-governance.mjs`)
1. **Endurecimento de `--whitelist` (`normalizeSafePath` / `parsePathList` / `parseArgs`):** rejeita `--whitelist` repetida (`exit 2`), `--mandates` repetida (`exit 2`), listas vazias, caminhos absolutos, travessia `..`/`.`, raiz `.` e curingas (`*`, `?`, `[`, `]`).
2. **Conflitos explícitos entre mandatos (`--mandates <m1.json,m2.json>` → `INV-MANDATE-CONFLICT`):** valida contratos JSON read-only (`id`, `state`, `allow`, `forbid`), deteta `id` duplicado, autocolisão `ALLOW ∩ FORBID`, conflito cruzado `ALLOW ∩ FORBID` e sobreposição de dois mandatos `OPEN` (`exit 1`); ficheiros ausentes/inválidos → `INCONCLUSIVO` (`exit 2`). Zero estado implícito entre sessões.
3. **Precedência `HOLD`/`FAIL` e emissão dupla (`finalizeReport`):**
   - `PASS` (`exit 0`, `outcome: 'PASS'`, `codes: ['PASS']`): exige `failures.length === 0` **e** `envIssues.length === 0`.
   - `HOLD` (`exit 2`, `outcome: 'HOLD'`, `codes: ['HOLD', 'FAIL']` se coexistirem): prevalece sob `--strict-git` ou `--whitelist` quando há `envIssues`.
   - `FAIL` (`exit 1`, `outcome: 'FAIL'`, `codes: ['FAIL']` ou `['FAIL', 'HOLD']`): violação determinística comprovada.
   - `stderr` imprime **sempre** `envIssues` e `failures` quando `exitCode !== 0`; `--json` inclui `exitCode`, `outcome`, `codes`, `results`, `failures`, `envIssues`, `warnings`.
4. **Ledger / Manifesto:** **não implementado** (mantido fora deste mandato mínimo; registado como evolução futura opcional — nunca concede autoridade nem substitui `.git`).

---

## 3. Suite Isolada (`node scripts/check-governance.test.mjs`)
- **Resultado:** **`18/18` aprovados** (`exit 0`, `TMP_CLEANED=true`):
  - Positivos: `.git` + `--strict-git` (`exit 0`); sem `.git` local (`exit 0` com aviso explícito); `--mandates` compatíveis (`exit 0`).
  - Negativos: `--whitelist` repetida (`exit 2`); `7` padrões de glob/bypass (`*`, `src/**`, `.`, `../src/config.ts`, `/etc/passwd`, `,`, `doc/*.md` → `exit 2`); flags inválidas/repetidas (`exit 2`); `--mandates` `ALLOW`/`FORBID` incompatíveis (`exit 1`); dois `OPEN` sobrepostos (`exit 1`); mandato ausente/JSON inválido (`exit 2`); mutação fora da whitelist (`exit 1`).
  - Crítico/anti-promoção: `--strict-git` sem `.git` + `EXTRA.md` (`exit 2`, `outcome: 'HOLD'`, `codes: ['HOLD','FAIL']`, ambos presentes em `stderr` e JSON); `--strict-git` sem `.git` nunca retorna `PASS`.

---

## 4. Limitações Preservadas & Fecho
- **Não resolvidos por este mandato (fora de escopo / humanos):** `package-lock.json` ausente (`ARQ-002-F10` / quebra `npm ci` no CI), `bun.lock` (`5feec51c…`), `vite.config.ts` (`95669050…`), `firebase-tools@latest` em `ci.yml:43`, `.git AUSENTE`, `NO_JAVA`, `Deno`/`Supabase CLI` e `Chromium`/`Playwright`.
- **Limite de confiança sem `.git`:** neste contentor sem `.git`, os hashes `sha256sum` pré/pós provam **apenas integridade intra-sessão** — **não** provam autoria, histórico, remoto nem encerramento de `SEC-001`/`DAT-001`.
- **Evolução futura opcional:** ledger/manifesto SHA-256 pré/pós sem `.git` (sempre consultivo; não concede autoridade).
- **Decisões humanas pendentes:** `ARQ-002-F10` (`package-lock.json` / `bun.lock`), revisão de `vite.config.ts` e pin de `firebase-tools` (`ci.yml:43`, `firebase-deploy.yml:45,72`).
- **Fecho:** **`GOV-L4-R-FIX: PASS`** · `GOVERNANCE-L4: PARTIAL` · `L5: BLOQUEADO` · `Implementação funcional: LOCKED`.
