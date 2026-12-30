# L4-R-FORENSICS — Reconciliação Forense & Desenho `L4-R-FIX`

> **Data UTC:** `2026-12-30` | **Base:** `GOVERNANCE-L4: PARTIAL` | **`.git`:** `AUSENTE` | **Gate:** **`GOVERNANCE-L4-R: PARTIAL`** | **Implementação geral:** **`LOCKED`** | **`L5`: `BLOQUEADO`**
> **Gates Preservados:** `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD`

---

## 1. Contrato & Limites (`zero mutação de código/lockfiles`)
- **Escopo:** apenas investigação forense read-only e desenho técnico de correção, registados exclusivamente sob `doc/`.
- **Proibições absolutas respeitadas:** zero alterações ou restaurações em `package-lock.json`, `bun.lock`, `vite.config.ts`, `scripts/check-governance.mjs`, `src/`, `tests/`, `.github/workflows/*`, `firestore.rules`, `supabase/`, `package.json`, `AGENTS.md`, secrets ou produção.

---

## 2. Fase 1 — Investigação Forense das Divergências

| Ficheiro | Estado / SHA-256 Atual vs. L3 | Origem | Impacto CI / Build | Evidência |
| :--- | :--- | :--- | :--- | :--- |
| **`package-lock.json`** | `AUSENTE` em disco *(L3 registou `02b97d857c4905a82dd00b7d84b20792cc8e81645a54f8a4405263e85a48a4ae`)* | **Confirmada (ambiente de importação/runtime pré-L4)** — snapshot importado trouxe `bun.lock` sem `package-lock.json`; `install_applet_dependencies` não gera lockfile npm. | **Crítico no CI:** quebra `cache: 'npm'` e `npm ci` em `.github/workflows/ci.yml:22,31` e `.github/workflows/firebase-deploy.yml:27,36` (bloqueia `check-governance`, `lint`, `test`, `test:rules`, `build`). `render.yaml` usa `npm install` (não quebra, mas perde determinismo). Build local funciona enquanto `node_modules/` existir. | `ls -la` (`MISSING`), `grep -rnIE 'package-lock|npm ci'` |
| **`bun.lock`** | `97118 B`, mtime `2026-12-30T14:46:57.570Z`, SHA-256 `5feec51c…` *(L3: `1f8a89cf…`)* | **Confirmada (ferramenta do runtime pré-L4)** — removido no turno `github-import-migration` e regerado/restaurado logo após por `install_applet_dependencies` (`lockfileVersion: 2`); `package.json` manteve hash intacto (`a75d8bf0…`). | **Baixo no build local, médio multi-ambiente:** não é consumido por `ci.yml`, `firebase-deploy.yml` nem `render.yaml`, mas cria drift de lockfile face a `AGENTS.md:10` e `.github/copilot-instructions.md:6` (`ARQ-002-F10`). | `ls -la --time-style=full-iso bun.lock`, `head -n 20 bun.lock`, `sha256sum package.json` |
| **`vite.config.ts`** | `3831 B`, mtime `2026-12-30T14:46:56.086Z`, SHA-256 `95669050…` *(não constava da tabela L3)* | **Confirmada (execução prévia — turno `github-import-migration`)** — adição de `host: '0.0.0.0'`, `port: 3000`, `allowedHosts: true` em `server` (`linhas 96–105`), preservando `hmr` e `watch`. Zero alteração durante L4 ou L4-R. | **Sem quebra de build/CI:** apenas configuração do dev server Vite; requer revisão humana ao sincronizar com GitHub para confirmar se `allowedHosts: true` deve permanecer no repositório canónico. | `nl -ba vite.config.ts` (`90–107`), `ls -la --time-style=full-iso vite.config.ts` |

---

## 3. Diagnóstico do Verificador (`scripts/check-governance.mjs`)

1. **`--whitelist` repetida (sobrescrita silenciosa):** em `parseArgs` (`linhas 64–73`), cada ocorrência executa `opts.whitelist = next.split(...)`, substituindo a lista anterior sem erro nem aviso. Um invocador com `--whitelist A --whitelist B` avalia silenciosamente apenas `B`.
2. **Conflitos multi-mandato e continuidade stateless:** o verificador aceita somente uma lista plana (`--whitelist`) e não persiste estado nem lê contratos `{ id, state, allow, forbid }`. Não consegue detetar colisões `ALLOW ∩ FORBID` / `ALLOW_A ∩ ALLOW_B` entre dois mandatos, nem provar fecho de `M1` antes da abertura de `M2` sem disciplina externa do operador.
3. **`INV-TREE-ROBUST` mascarando `exit 2` (`HOLD`) como `exit 1` (`FAIL`):**
   - Em `linhas 482–487`: `if (failures.length > 0) exitCode = 1; else if (envIssues.length > 0) exitCode = 2;`.
   - Em `linhas 516–520`: quando `exitCode === 1`, apenas `failures` é impresso em `stderr` — os itens de `envIssues` (`[GOV-HOLD ENV-GIT-CHECK]`) são **omitidos**.
   - Quando `.git` está `AUSENTE` (`--strict-git` deveria retornar `2` / `INCONCLUSIVO`), qualquer `FAIL` concomitante em `INV-TREE-ROBUST` (ex.: `package-lock.json` ausente listado em `TREE.md`, `linhas 308–312`) suprime o código `2` e oculta o estado `HOLD` do ambiente em `stderr`.

---

## 4. Fase 2 — Desenho de Correção `L4-R-FIX` (Proposta — **Não Aplicada**)

### 4.1 Endurecimento de `--whitelist` & Conflitos Multi-Mandato
- Em `parseArgs`: se `opts.whitelist !== null`, lançar erro (`exit 2`: `Flag --whitelist não pode ser repetida`). Rejeitar padrões amplos (`*`, `**`, `.`) sem flag humana explícita.
- Novo parâmetro opcional `--mandates <m1.json,m2.json>` (read-only): cada JSON declara `{ id, state: 'OPEN'|'LOCKED'|'INTERRUPTED', allow: string[], forbid: string[] }`. Detetar automaticamente:
  - Conflito de permissão: `ALLOW_A ∩ FORBID_B` ou `ALLOW_B ∩ FORBID_A` → `exit 1` `[GOV-FAIL INV-MANDATE-CONFLICT]`.
  - Sobreposição de mandatos ativos: dois mandatos `OPEN` com `ALLOW_A ∩ ALLOW_B ≠ ∅` → `exit 1`.

### 4.2 Continuidade Stateless (Rastreabilidade entre Mandatos)
- Sem pressupor estado em memória do script, adotar manifesto declarativo opcional `--ledger <path>` (ex.: `doc/execution/MANDATE-LEDGER.json`, criado apenas quando autorizado) registando `{ id, state, allow, forbid, baseManifestSha256, closedAtUtc? }`.
- Regras: permitir abrir novo mandato apenas quando nenhum outro mandato estiver `OPEN` ou `INTERRUPTED` (evita herança silenciosa `M1 → M2` e impede declarar conclusão sobre mandato interrompido).

### 4.3 Taxonomia Inequívoca de Saída (`0` / `1` / `2`)
| Código | Significado | Condição Estrita | Saída `stderr` / `--json` |
| :---: | :--- | :--- | :--- |
| **`0`** | **`PASS`** | `failures.length === 0` **e** `envIssues.length === 0` | `[GOV-PASS]` (mantém aviso explícito se `.git AUSENTE` sem `--strict-git`) |
| **`1`** | **`FAIL`** | Violação determinística confirmada (`INV-*`, `INV-MANDATE-CONFLICT`, `INV-MANIFEST-DIFF`, fora da whitelist) com pré-condições de ambiente atendidas | Imprime **todos** os `failures` **e**, se existirem, `envIssues`; `--json` inclui `codes: ['FAIL']` (ou `['FAIL','HOLD']` se ambos ocorrerem) |
| **`2`** | **`HOLD` / `INCONCLUSIVO`** | Pré-condição ausente/inválida (`doc/` ou `.gitignore` ausentes, `--strict-git`/`--whitelist` sem `.git`, flag repetida/inválida, falha ao invocar `git`). Em `--strict-git` sem `.git`, **prevalência `env-first` (`exit 2`)** para nunca mascarar incapacidade de verificação como simples `FAIL` documental | Imprime **todos** os `envIssues` e também eventuais `failures` já observados (`--json`: `codes: ['HOLD']` ou `['HOLD','FAIL']`) |

### 4.4 Integridade Sem `.git` (Manifesto SHA-256 Pré/Pós)
- Submodos read-only opcionais sem dependências externas:
  - `--manifest-write <out.json>` — gera `{ generatedAtUtc, rootExcluded, files: { '<relPath>': '<sha256>' } }` ignorando `node_modules/`, `dist/`, `.git/`.
  - `--manifest-verify <base.json> --whitelist <p1,p2>` — compara estado real vs `base.json`; qualquer adição, remoção ou alteração de hash fora de `--whitelist` gera `exit 1` `[GOV-FAIL INV-MANIFEST-DIFF]`.
- **O que o `.git` ausente continua a NÃO provar (declaração obrigatória):** histórico de commits, autoria/assinatura, sincronia com branch remoto, regras em `.gitignore_global`/`.git/info/exclude` (`git check-ignore --no-index`), e mutações ocorridas **antes** da geração de `base.json`.

### 4.5 Proposta de Mandato `L4-R-FIX` (aguarda autorização humana → `LOCKED`)
- **Escopo mínimo:** atualizar `scripts/check-governance.mjs` (flags anti-duplicação, `--mandates`, precedência `env-first` + emissão dupla `stderr`/`--json`, `--manifest-write`/`--manifest-verify`), adicionar suite isolada `tests/governance.test.ts` (ou harness Node) e atualizar `doc/` (`TASKS.md`, `CHANGELOG.md`, `VALIDATION.md`, `TREE.md`, `CONTROL-TRACEABILITY.md`).
- **Fora de escopo / decisão humana separada:** reconciliação `package-lock.json` vs `bun.lock` (`ARQ-002-F10`), revisão de `vite.config.ts` no GitHub, `firebase-tools@latest` em `ci.yml:43`, `SEC-001-F06`, `firestore.rules`, Edge/Supabase e deploys.
- **Critérios de aceitação:**
  1. `--whitelist A --whitelist B` retorna `exit 2` (erro explícito).
  2. `--mandates` com `ALLOW ∩ FORBID` ou dois `OPEN` sobrepostos retorna `exit 1` (`INV-MANDATE-CONFLICT`).
  3. `--strict-git` sem `.git` + `TREE.md` obsoleto retorna `exit 2` (`env-first`) **imprimindo** `envIssues` e `failures`.
  4. `--manifest-write` + mutação em `firestore.rules` + `--manifest-verify` sem `.git` retorna `exit 1` (`INV-MANIFEST-DIFF`).
  5. `npm run check:governance`, `npm run lint`, `npm test` passam sem regressões; `sha256sum` prova zero mutação fora da whitelist.

---

## 5. Fecho
- **Gate L4-R:** **`GOVERNANCE-L4-R: PASS`** *(investigação forense e desenho `L4-R-FIX` concluídos com evidência verificável; lacunas externas e reconciliação de lockfile permanecem escaladas ao humano)*
- **Gate Geral:** `GOVERNANCE-L4: PARTIAL` · `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` · **`Implementação geral: LOCKED`** · **`L5: BLOQUEADO`**.
