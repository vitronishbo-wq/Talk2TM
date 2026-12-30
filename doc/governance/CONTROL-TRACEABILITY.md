# Auditoria de Controlo e Rastreabilidade AEG — Governação L2 (Talk2TM)

> **Localização:** `doc/governance/CONTROL-TRACEABILITY.md` | **Data:** `2026-12-30` | **Base:** `GOVERNANCE-L0: PASS` & `GOVERNANCE-L1: PASS` | **`.git`:** `AUSENTE` | **Gate L2:** **`PASS`** | **Implementação:** **`LOCKED`**

---

## 1. Inspeção Cruzada & Classificação de Controlos

Escopo inspecionado: `AGENTS.md`, `doc/governance/AEG-CONSTITUTION.md`, `doc/governance/OPERATING-PROTOCOL.md`, `doc/governance/DECISIONS.md`, `doc/planning/MASTER-PLAN.md`, `doc/planning/TASKS.md`, `doc/audits/VALIDATION.md`, `doc/architecture/TREE.md`, `package.json` e `.github/workflows/ci.yml`.

| Controlo / Regra `L0`/`L1` | Classe | Mecanismo Real Observado | Evidência / Lacuna |
| :--- | :--- | :--- | :--- |
| TypeScript & Contratos (`npm run lint`) | **Executável / Verificável** | `tsc --noEmit` (`package.json` + `.github/workflows/ci.yml`) | **PASS** nesta inspeção (`0` erros). Não verifica governação `doc/`. |
| Regressões & Isolamento (`npm test`) | **Executável / Verificável** | `NODE_ENV=test tsx tests/talk2tm.test.ts` + CI | **PASS** (`73/73` + `8/8` + `67/67`). Não cobre Emulator nem `doc/`. |
| Bundle Produção (`npm run build`) | **Executável / Verificável** | `vite build` (`package.json` + CI) | Executável sob demanda; omitido em auditorias `zero-build`. |
| Regras Firestore (`npm run test:rules`) | **Executável (Condicional)** | `firebase emulators:exec ... tests/firestore.rules.test.ts` | **`NÃO EXECUTADO`** localmente (`NO_JAVA`); executável apenas em CI/host JDK 25. |
| Higiene Estrutural `doc/` (raiz, pastas vazias, chunks voláteis) | **Verificável por Inspeção Manual** | `find . -maxdepth 1 -name '*.md'`, `find doc/ -type d -empty`, `grep` | Verificado read-only neste turno (`0` violações), mas **sem automação** em `package.json`/CI. |
| Contrato de Mandato & Whitelist | **Apenas Instrução Textual** | `OPERATING-PROTOCOL.md §1` | Sem validador de ficheiros alterados pré/pós-turno. |
| Gate `LOCKED ↔ OPEN` (sem auto-aprovação) | **Apenas Instrução Textual** | `AEG-CONSTITUTION.md §2.1`, `OPERATING-PROTOCOL.md §3.2` | Estado registado em Markdown distribuído; sem bloqueio técnico no runtime. |
| Fronteira Humana & Anti-Expansão YAML/CI | **Apenas Instrução Textual** | `AEG-CONSTITUTION.md §1`, `AGENTS.md:41` | Depende exclusivamente de disciplina operacional do agente/revisor. |
| Anti-Promoção `NÃO EXECUTADO → PASS` & 5 Critérios de Equivalência | **Apenas Instrução Textual** | `AEG-CONSTITUTION.md §2.2–2.3` | Sem lint semântico de relatórios; validado por revisão humana/auditoria. |
| Validador Automático de Governação (`scripts/check-governance.mjs`) | **Executável / Verificável** | `npm run check:governance` + `.github/workflows/ci.yml` (`--strict-git`) | **IMPLEMENTADO & PASS** (`INV-ROOT-MD`, `INV-DOC-NO-EMPTY`, `INV-DOC-ANCHORS`, `INV-NO-VOLATILE-DIST`, `INV-TREE-ROBUST`, `INV-LINKS-GATES`, `INV-GITIGNORE-GUARD`); `13/13` testes isolados em `tmp` (`PASS`). |
| Prova de Diff por Commit/Worktree (`.git`) | **Executável (Condicional)** | `ENV-GIT-CHECK` (`--strict-git` / `--whitelist`) em `check-governance.mjs` | **`NÃO EXECUTADO`** neste contentor (`.git AUSENTE` — devolve `code 2` com `--strict-git`); testado em `tmp` com `git init` (`PASS`). |

---

## 2. Coerência de `AGENTS.md` face a `L0`/`L1`

- **Ausência de contradição fatal:** `AGENTS.md:37-41` declara explicitamente `doc/` como raiz única e subordina os passos `6–7` (`Firebase Deploy` / `Render Deploy`) a aprovação humana explícita e às regras de `AEG-CONSTITUTION.md` + `OPERATING-PROTOCOL.md`.
- **Tensões e duplicações reais identificadas:**
  1. **Escopo da sequência 1–7 (`AGENTS.md:7-15`):** a formulação *"Ao realizar qualquer alteração... DEVEM seguir impreterivelmente [passos 1..7]"* é mais ampla do que mandatos documentais (`L0–L2`) ou cirúrgicos sem dependências/deploy, onde passos `1–2` (`npm install`) e `6–7` (deploys) são proibidos.
  2. **Desduplicação aplicada (`AGENTS.md` ≥ 37):** a secção `Governação AEG & Documentação Centralizada` foi reduzida a ponteiros canónicos para `doc/governance/` (`L0–L2`) e `doc/planning/TASKS.md`, preservando intactas as linhas `1–34`.
  3. **Sincronização `TREE.md` fechada:** `doc/architecture/TREE.md` passou a incluir `AEG-CONSTITUTION.md`, `OPERATING-PROTOCOL.md`, `CONTROL-TRACEABILITY.md` e `scripts/check-governance.mjs`, validada automaticamente por `INV-TREE-ROBUST`.
  4. **Credenciais legadas em texto claro (`AGENTS.md:24-27`):** mantidas inalteradas por estarem fora de escopo, mas assinaladas como tensão face à política de redação de `QA-001`/`SEC-001`.

---

## 3. Lacunas & Riscos Principais

1. **Whitelist não verificada por máquina:** sem `.git` nem hash-diff sistemático, um desvio acidental em `src/`, `firestore.rules` ou `.github/` só é detetado se auditado manualmente.
2. **Estado `LOCKED`/`OPEN` disperso:** sem fonte canónica única, múltiplos documentos podem exibir estados ou contagens diferentes após iterações rápidas.
3. **Ausência de gate `doc/` em CI (`ci.yml`):** um PR pode reintroduzir `.md` na raiz ou referências a hashes voláteis de `dist/assets/` sem falhar no CI.

---

## 4. Mecanismo Mínimo Recomendado (Sem Redundância)

Propõe-se um controlo enxuto em **3 elementos**, sem frameworks adicionais nem burocracia duplicada:

1. **Validação do Mandato + Whitelist sem `.git` (Protocolo Imediato — Zero Código):**
   - **Check-in:** antes de qualquer edição em mandato `OPEN` ou `LOCKED`, fixar em comando read-only a lista de alvos permitidos e o `sha256sum` dos artefactos protegidos (`src/`, `tests/`, `firestore.rules`, `supabase/`, `package*.json`, `.github/workflows/`).
   - **Check-out:** revalidar `sha256sum` das camadas fora da whitelist (prova de **zero mutação**), rodar `find . -maxdepth 1 -name '*.md'`, `find doc/ -type d -empty` e `grep` de hashes voláteis, além de `npm run lint` e `npm test`.
2. **Transição `LOCKED ↔ OPEN` & Deteção de Desvios:**
   - **Fonte única:** concentrar o estado do Gate Duplo em `doc/governance/AEG-CONSTITUTION.md` / `OPERATING-PROTOCOL.md` e `doc/planning/TASKS.md` (evitando repetir listas completas de pendências em `AGENTS.md`).
   - **Escalonamento imediato:** qualquer diff fora da whitelist, necessidade de ambiente ausente (`NO_JAVA`, `Deno`, `Playwright`) ou fronteira humana dispara `HOLD`/`LOCKED` na hora.
3. **Enforce Programático Futuro (`GOV-L2-AUTO` — Apenas quando `Implementação: OPEN` autorizar `scripts/` + CI):**
   - Adicionar **1 único script** sem dependências (`scripts/check-governance.mjs` + passo em `.github/workflows/ci.yml`) validando 4 invariantes determinísticas:
     1. Raiz `*.md` restrita a `AGENTS.md` e `README.md`.
     2. Zero diretórios vazios sob `doc/`.
     3. Zero referências nominais a chunks `dist/assets/*-*.js` em `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md`.
     4. Coerência 1:1 entre os ficheiros existentes em `doc/` e o inventário de `doc/architecture/TREE.md`.

---

## 5. Gate Final (`GOVERNANCE-L2` & `GOV-L2-AUTO`)

| Eixo | Estado | Justificação Estrita |
| :--- | :--- | :--- |
| **Gate de Especialidade (`L2`)** | **`GOVERNANCE-L2: PASS`** | Verificador `scripts/check-governance.mjs` implementado, integrado em `package.json` (`check:governance`) e `.github/workflows/ci.yml` (`--strict-git`), validado em `13/13` testes positivos/negativos em `tmp` (com e sem `.git` + `.git/info/exclude`), `npm run check:governance` **`PASS`** (`code 0` local; `code 2` com `--strict-git` sem `.git`), `lint` + `test` + `build` **`PASS`** e `AGENTS.md`/`TREE.md` sincronizados. |
| **Enforcement & Design** | **`GOV-L2-AUTO: PASS`** | Todos os critérios `§6.5` cumpridos com zero alteração em `src/`, `tests/`, `firestore.rules`, `supabase/`, `src/config.ts`, `.gitignore` e `AGENTS.md:24-27`. |
| **Gate de Implementação** | **`Implementação: LOCKED`** | Regressado automaticamente a `LOCKED` no fecho do mandato `GOV-L2-AUTO`. |
| **Pendências Preservadas** | **Abertas** | `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` (não encerradas por L0–L2). |

---

## 6. Design Técnico do Verificador (`GOV-L2-AUTO-DESIGN`)

### 6.1 Contrato de `scripts/check-governance.mjs`
- **Natureza:** módulo Node 22 ESM puro (`node:fs`, `node:path`, `node:child_process` read-only opcional), zero dependências externas, zero acesso a rede, zero leitura/impressão de segredos (`.env*`, `src/config.ts`, PINs).
- **Entradas CLI (atualizadas em `GOV-L4-R-FIX`):**
  - `--root <dir>` *(omissão: `process.cwd()`)* — diretório alvo.
  - `--strict-git` — exige `.git` presente e válido (obrigatório em CI).
  - `--whitelist <p1,p2,...>` — uso **único** (repetição → `exit 2`); proíbe curingas (`*`, `?`, `[`, `]`), caminhos absolutos, raiz `.` e travessia `..`; valida `git status --porcelain` contra a lista permitida (requer `.git`).
  - `--mandates <m1.json,m2.json>` *(opcional, uso único)* — valida contratos JSON explícitos (`id`, `state`, `allow`, `forbid`) para conflitos `ALLOW ∩ FORBID`, `id` duplicado e sobreposição de dois `OPEN` (`INV-MANDATE-CONFLICT`, sem continuidade implícita entre sessões).
  - `--json` — emissão estruturada com `exitCode`, `outcome` (`PASS`/`FAIL`/`HOLD`), `codes`, `results`, `failures`, `envIssues`, `warnings`, sem dados sensíveis.
- **Verificações exatas (invariantes determinísticas):**
  1. `INV-ROOT-MD`: ficheiros `*.md` na raiz restritos estritamente a `AGENTS.md` e `README.md`.
  2. `INV-DOC-NO-EMPTY`: zero diretórios vazios sob `doc/`.
  3. `INV-DOC-ANCHORS`: existência dos documentos canónicos de governação/planeamento/execução/auditoria sob `doc/`.
  4. `INV-NO-VOLATILE-DIST`: ausência de referências a chunks voláteis (`dist/assets/*-*.js`, `/index-[A-Za-z0-9_-]{6,}\.js/`) em `doc/**/*.md`.
  5. `INV-TREE-ROBUST`: validação por conjunto (sem paridade textual frágil) em `doc/architecture/TREE.md` — paridade bidirecional entre os ficheiros em `doc/**/*.md` no disco e os registados sob `doc/` em `TREE.md`, existência em disco dos caminhos-âncora citados (`AGENTS.md`, `README.md`, `package.json`, `firestore.rules`, `src/`, `tests/`, `supabase/`, `.github/workflows/*.yml`) e zero nomes de chunks voláteis.
  6. `INV-LINKS-GATES`: todos os caminhos locais `doc/<subdir>/<ficheiro>.md` referenciados entre `AGENTS.md` e `doc/` resolvem para ficheiros existentes; ausência de contradição `Implementação: OPEN` dentro de artefactos permanentes L0–L2.
  7. `INV-GITIGNORE-GUARD`: validação estática de `.gitignore` na raiz (exigir `dist/` e `.env*` com `!.env.example` ativos; proibir exclusões que cubram `doc/`, `AGENTS.md`, `README.md`, `scripts/`, `.github/` sem negação explícita) + verificação `git check-ignore --no-index` quando `.git` existir.
  8. `ENV-GIT-CHECK`: deteção de `.git` e verificação `--whitelist` quando aplicável.
  9. `INV-MANDATE-CONFLICT` *(quando `--mandates` é fornecido)*: conflitos explícitos `ALLOW ∩ FORBID`, `id` duplicado e sobreposição entre mandatos `OPEN`.
- **Tabela de códigos de saída (emissão dupla de `envIssues` e `failures` em `stderr`/`--json`):**

| Código | Significado | Condições | Mensagem Padrão |
| :---: | :--- | :--- | :--- |
| **`0`** | **`PASS`** | Zero `failures` **e** zero `envIssues` (`--strict-git` sem `.git` nunca retorna `0`). Em modo local sem `--strict-git`/`--whitelist`, avisa explicitamente se `.git` estiver `AUSENTE`. | `[GOV-PASS] Invariantes doc/ conformes` *(+ `[GOV-WARN ENV] .git AUSENTE — diff/whitelist e git check-ignore NÃO EXECUTADOS` se aplicável)* |
| **`1`** | **`FAIL`** | Violação determinística (`INV-*`, `INV-MANDATE-CONFLICT` ou ficheiro fora de `--whitelist` com `.git` válido); se coexistirem `envIssues` em modo não-estrito, imprime ambos (`codes: ['FAIL','HOLD']`). | `[GOV-FAIL <INV-ID>] <caminho>: <motivo objetivo>` |
| **`2`** | **`INCONCLUSIVO` / `HOLD`** | Ambiente incompleto/bloqueado (`doc/` ou `.gitignore` ausente, flag repetida/inválida/curinga, `--mandates` ausente/inválido, ou `--strict-git`/`--whitelist` com `.git AUSENTE`). Prevalência `env-first` se coexistir com `FAIL` (`codes: ['HOLD','FAIL']`), imprimindo **ambos** em `stderr`. | `[GOV-HOLD ENV] <recurso>: verificação bloqueada (NÃO EXECUTADO)` |

> **Evolução futura (não implementada em `GOV-L4-R-FIX`):** ledger de continuidade e manifesto SHA-256 pré/pós sem `.git` ficam opcionais/futuros e **nunca** concedem autoridade nem substituem `.git`.

### 6.2 Limite `.git` & Fronteira CI
- **Regra `.git`:** ausência de `.git` **nunca** equivale a ausência de alterações. Sem `.git`, o verificador prova exclusivamente invariantes estruturais de `doc/`, `TREE.md` e leitura estática de `.gitignore`; **não** prova diff limpo, histórico, cumprimento de whitelist nem `git check-ignore` multi-nível (que exigem `.git` ou comparação explícita de `sha256sum` pré/pós-turno).
- **Fronteira CI (`.github/workflows/ci.yml`):** o CI executa `node scripts/check-governance.mjs --strict-git` apenas como gate de leitura sobre PR/push. O CI **nunca** concede autoridade ao agente, **nunca** transiciona `Implementação: LOCKED → OPEN` e **nunca** executa ações reservadas ao humano (`push`, `secrets`, `firestore.rules`, RLS/Edge, deploys).

### 6.3 Rastreabilidade GitHub Multi-Ambiente (`.gitignore`)
- **Diagnóstico atual em disco (`zero edição`):**
  - `/.gitignore` (`9` linhas, `73 B`, SHA-256 `db691f14...`): lista `node_modules/`, `build/`, `dist/`, `coverage/`, `.DS_Store`, `*.log`, `.env*`, `!.env.example`.
  - `/public/assets/aistudio/.gitignore` (`2 B`): contém `*`, restrito apenas à pasta estática `public/assets/aistudio/` (refletida em `dist/assets/aistudio/`).
  - **Resultado:** `doc/`, `AGENTS.md`, `README.md`, `scripts/` e `.github/workflows/` **não estão ignorados** hoje, enquanto `dist/` e `.env*` (exceto `!.env.example`) estão protegidos contra versionamento.
- **Risco multi-ambiente:** sem guarda automática, uma edição futura em `.gitignore` (ex.: `*.md`, `doc/`, `scripts/`) ou uma regra local em `.gitignore_global`/`.git/info/exclude` pode ocultar silenciosamente a arquitetura AEG no GitHub/CI mantendo falsa aparência de conformidade local, ou remover `dist/`/`.env*` expondo bundle/secrets.
- **Como incluir em `GOV-L2-AUTO` (sem editar `.gitignore` desnecessariamente nem versionar `dist/`/secrets):**
  1. **Camada estática (sem `.git`):** `INV-GITIGNORE-GUARD` lê `.gitignore` na raiz e falha (`code 1`) se faltarem `dist/` ou `.env*` (+ `!.env.example`), ou se qualquer padrão ignorar `doc/`, `AGENTS.md`, `README.md`, `scripts/` ou `.github/`.
  2. **Camada Git real (com `.git` em dev/CI):** executa `git check-ignore --no-index -q` para confirmar que `AGENTS.md`, `doc/`, `doc/governance/AEG-CONSTITUTION.md`, `scripts/check-governance.mjs` e `.github/workflows/ci.yml` **não** são ignorados, e que nomes simulados `dist/index.html` e `.env` **são** ignorados (sem criar nem ler `.env` real).

### 6.4 Desduplicação `AGENTS.md` ↔ `doc/governance/` & Avaliação `AGENTS.md:24-27`
- **Desduplicação alvo:** `AGENTS.md` deve permanecer apenas como porta de entrada concisa (regras de domínio/build do projeto + esclarecimento de que passos `1–2` e `6–7` não se aplicam a mandatos documentais/locais + ponteiros curtos para `doc/governance/AEG-CONSTITUTION.md`, `doc/governance/OPERATING-PROTOCOL.md`, `doc/governance/CONTROL-TRACEABILITY.md` e `doc/planning/TASKS.md`), eliminando repetição de listas de subpastas `doc/` e tabelas de pendências já canónicas em L0–L2.
- **Avaliação `AGENTS.md:24-27` (cruzada com `SEC-001-F06` — sem expor valores):** as linhas `24–27` mantêm códigos/sequências legadas de desbloqueio e acionamento administrativo em texto claro na raiz do repositório, replicando segredos/identificadores já sinalizados em `SEC-001-F06` (`P0`, `src/config.ts` → bundle cliente, `QA-P0-F06a: FAIL`). Como pertencem ao fluxo legado protegido por fronteira humana, não podem ser rodados nem removidos autonomamente; na execução coordenada futura com aprovação humana de `SEC-001-F06`, devem ser substituídos por referência abstrata redigida (`[REDIGIDO — gerido via SEC-001-F06]`).

### 6.5 Critérios de Aceitação Objetivos (`GOV-L2-AUTO`)
1. `node scripts/check-governance.mjs` retorna `0` localmente com aviso explícito de `.git AUSENTE` (ou `2` com `--strict-git`).
2. Simulação controlada (em teste temporário em `tmp`) devolve `1` para `.md` extra na raiz, pasta vazia em `doc/`, chunk `dist/assets/index-XXXXXX.js` em `doc/`, dessincronização entre `doc/` e `TREE.md`, remoção de `dist/`/`.env*` de `.gitignore` ou inclusão de regra ignorando `doc/`/`AGENTS.md`/`scripts/`.
3. Com `.git` simulado em `tmp` (ou em CI), `git check-ignore --no-index` confirma rastreabilidade de `doc/`, `AGENTS.md` e `scripts/` e exclusão de `dist/` e `.env`.
4. `npm run lint`, `npm test` e `npm run build` continuam `PASS` sem regressões.
5. `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md` sincronizados com todos os artefactos atuais de `doc/governance/` (`L0–L2`) e `scripts/check-governance.mjs`.
6. Zero alteração em `src/`, `tests/`, `firestore.rules`, `supabase/`, `src/config.ts`, `.gitignore` e secrets; `AGENTS.md:24-27` preservado intacto salvo autorização humana específica de `SEC-001-F06`.

### 6.6 Proposta de Mandato Exato para Execução Posterior (`Implementação: LOCKED` até aprovação)
```markdown
### Contrato de Mandato — GOV-L2-AUTO (Enforcement Mínimo & Doc-Sync)
- **Gate Autorizado:** `Implementação: OPEN` (escopo estrito) | Especialidade alvo: `GOVERNANCE-L2`
- **Escopo Permitido:** criar `scripts/check-governance.mjs` (incluindo `INV-GITIGNORE-GUARD`), adicionar `check:governance` (opcional) em `package.json` + passo read-only em `.github/workflows/ci.yml`, desduplicar secção `Governação AEG` em `AGENTS.md` (preservando linhas `1–34` intactas) e sincronizar `doc/architecture/TREE.md`, `doc/audits/VALIDATION.md`, `doc/execution/CHANGELOG.md`, `doc/planning/TASKS.md` e `doc/governance/`.
- **Ficheiros / Camadas Alvo (Whitelist):** `scripts/check-governance.mjs`, `package.json` (apenas script `check:governance`), `.github/workflows/ci.yml` (apenas passo read-only), `AGENTS.md` (apenas secção `>= 37`), `doc/`.
- **Proibições Explícitas:** zero edições em `src/`, `tests/`, `public/`, `supabase/`, `firestore.rules`, `.gitignore`, dependências (`dependencies`/`devDependencies`), `package-lock.json`, `bun.lock`, `AGENTS.md:24-27` (`SEC-001-F06`), `secrets` ou deploy.
- **Fronteira de Escalação Humana:** `git push`, `SEC-001-F06` (`src/config.ts` e `AGENTS.md:24-27`), `firestore.rules`, RLS/Edge, produção e `deploy`; CI nunca amplia autoridade nem abre `LOCKED`.
- **Critério de Fecho & Evidência:** `node scripts/check-governance.mjs` (`code 0` local / `code 2` com `--strict-git` se `.git AUSENTE`), `npm run lint`, `npm test`, `npm run build`, verificação das invariantes + `INV-GITIGNORE-GUARD` em `tmp` (limpando após teste), `sha256sum` provando `src/`/`tests/`/`firestore.rules`/`.gitignore` inalterados, atualização de `doc/` e gate final `GOVERNANCE-L2: PASS | Implementação: LOCKED`.
```

