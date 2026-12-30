# Auditoria de Controlo e Rastreabilidade AEG — Governação L2 (Talk2TM)

> **Localização:** `doc/governance/CONTROL-TRACEABILITY.md` | **Data:** `2026-12-30` | **Base:** `GOVERNANCE-L0: PASS` & `GOVERNANCE-L1: PASS` | **`.git`:** `AUSENTE` | **Gate L2:** **`PARTIAL`** | **Implementação:** **`LOCKED`**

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
| Validador Automático de Governação (`scripts/` / CI) | **Inexistente** | — | `.github/workflows/ci.yml` só executa `lint`, `test`, `test:rules`, `build`. |
| Prova de Diff por Commit/Worktree (`.git`) | **Inexistente** | `.git` `AUSENTE` no contentor | Impossível correr `git diff --name-only`; exige `sha256sum` explícito de baseline. |

---

## 2. Coerência de `AGENTS.md` face a `L0`/`L1`

- **Ausência de contradição fatal:** `AGENTS.md:37-41` declara explicitamente `doc/` como raiz única e subordina os passos `6–7` (`Firebase Deploy` / `Render Deploy`) a aprovação humana explícita e às regras de `AEG-CONSTITUTION.md` + `OPERATING-PROTOCOL.md`.
- **Tensões e duplicações reais identificadas:**
  1. **Escopo da sequência 1–7 (`AGENTS.md:7-15`):** a formulação *"Ao realizar qualquer alteração... DEVEM seguir impreterivelmente [passos 1..7]"* é mais ampla do que mandatos documentais (`L0–L2`) ou cirúrgicos sem dependências/deploy, onde passos `1–2` (`npm install`) e `6–7` (deploys) são proibidos.
  2. **Duplicação de estado vivo:** o catálogo de subpastas `doc/` e o resumo de gates abertos (`SEC-001`, `DAT-001`, `INF/DOC-001`) aparecem repetidos em `AGENTS.md`, `AEG-CONSTITUTION.md`, `OPERATING-PROTOCOL.md` e `TASKS.md` (risco de dessincronização futura).
  3. **Divergência observada por efeito de whitelist (`proof-of-drift`):** `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md §3` ainda listam apenas `DECISIONS.md` sob `doc/governance/` porque `AEG-CONSTITUTION.md` (L0) e `OPERATING-PROTOCOL.md` (L1) foram criados em mandatos com whitelist restrita a `doc/governance/` + `doc/planning/`/`AGENTS.md`. Isto comprova que **sem um fecho de sincronização pós-ciclo, o índice documental deriva**.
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

## 5. Gate Final (`GOVERNANCE-L2` & `GOV-L2-AUTO-DESIGN`)

| Eixo | Estado | Justificação Estrita |
| :--- | :--- | :--- |
| **Gate de Especialidade (`L2`)** | **`GOVERNANCE-L2: PARTIAL`** | Conformidade atual de `doc/`, `lint` (`tsc --noEmit`) e `npm test` (`73/73` + `8/8` + `67/67`) **CONFIRMADOS** em execução direta; porém whitelist, bloqueio `LOCKED ↔ OPEN` e sincronização de `doc/` permanecem **textuais/manuais** (sem `.git` nem validador programático/CI ativo). |
| **Design de Enforcement** | **`GOV-L2-AUTO-DESIGN: PASS`** | Contrato técnico, tabela de códigos de saída (`0`/`1`/`2`), limites `.git`/CI, invariantes robustas de `TREE.md`, desduplicação `AGENTS.md`, avaliação de `AGENTS.md:24-27` (`SEC-001-F06`), critérios de aceitação e mandato futuro especificados sem tocar código/scripts/workflows. |
| **Gate de Implementação** | **`Implementação: LOCKED`** | Mantido bloqueado até aprovação explícita do Contrato de Mandato `GOV-L2-AUTO`. |
| **Pendências Preservadas** | **Abertas** | `SEC-001: PARTIAL` · `DAT-001: PARTIAL` · `INF/DOC-001: HOLD` (não encerradas por L0–L2). |

---

## 6. Design Técnico do Verificador (`GOV-L2-AUTO-DESIGN`)

### 6.1 Contrato de `scripts/check-governance.mjs`
- **Natureza:** módulo Node 22 ESM puro (`node:fs`, `node:path`, `node:child_process` read-only opcional), zero dependências externas, zero acesso a rede, zero leitura/impressão de segredos (`.env*`, `src/config.ts`, PINs).
- **Entradas CLI:**
  - `--root <dir>` *(omissão: `process.cwd()`)* — diretório alvo.
  - `--strict-git` — exige `.git` presente e válido (obrigatório em CI).
  - `--whitelist <p1,p2,...>` — valida `git status --porcelain` / `git diff --name-only HEAD` contra a lista permitida (requer `.git`).
  - `--json` — emissão estruturada por invariante (`PASS` | `FAIL` | `NÃO EXECUTADO` | `INCONCLUSIVO`), sem dados sensíveis.
- **Verificações exatas (invariantes determinísticas):**
  1. `INV-ROOT-MD`: ficheiros `*.md` na raiz restritos estritamente a `AGENTS.md` e `README.md`.
  2. `INV-DOC-NO-EMPTY`: zero diretórios vazios sob `doc/`.
  3. `INV-DOC-ANCHORS`: existência dos documentos canónicos de governação/planeamento/execução/auditoria sob `doc/`.
  4. `INV-NO-VOLATILE-DIST`: ausência de referências a chunks voláteis (`dist/assets/*-*.js`, `/index-[A-Za-z0-9_-]{6,}\.js/`) em `doc/**/*.md`.
  5. `INV-TREE-ROBUST`: validação por conjunto (sem paridade textual frágil) em `doc/architecture/TREE.md` — paridade bidirecional entre os ficheiros em `doc/**/*.md` no disco e os registados sob `doc/` em `TREE.md`, existência em disco dos caminhos-âncora citados (`AGENTS.md`, `README.md`, `package.json`, `firestore.rules`, `src/`, `tests/`, `supabase/`, `.github/workflows/*.yml`) e zero nomes de chunks voláteis.
  6. `INV-LINKS-GATES`: todos os caminhos locais `doc/<subdir>/<ficheiro>.md` referenciados entre `AGENTS.md` e `doc/` resolvem para ficheiros existentes; ausência de contradição `Implementação: OPEN` dentro de artefactos permanentes L0–L2.
  7. `ENV-GIT-CHECK`: deteção de `.git` e verificação `--whitelist` quando aplicável.
- **Tabela de códigos de saída:**

| Código | Significado | Condições | Mensagem Padrão |
| :---: | :--- | :--- | :--- |
| **`0`** | **`PASS`** | Todas as `INV-*` passaram (em modo local sem `--strict-git`/`--whitelist`, imprime aviso explícito se `.git` estiver `AUSENTE`, sem nunca afirmar "0 alterações"). | `[GOV-PASS] Invariantes doc/ conformes` *(+ `[GOV-WARN ENV] .git AUSENTE — diff/whitelist NÃO EXECUTADO` se aplicável)* |
| **`1`** | **`FAIL`** | Violação de qualquer `INV-*` (`INV-ROOT-MD`, `INV-DOC-NO-EMPTY`, `INV-DOC-ANCHORS`, `INV-NO-VOLATILE-DIST`, `INV-TREE-ROBUST`, `INV-LINKS-GATES`) ou ficheiro alterado fora de `--whitelist` com `.git` presente. | `[GOV-FAIL <INV-ID>] <caminho>: <motivo objetivo>` |
| **`2`** | **`INCONCLUSIVO` / `HOLD`** | Ambiente incompleto/bloqueado: `doc/` ausente/ilegível, falha ao invocar `git` quando `.git` existe, ou uso de `--strict-git` / `--whitelist` com `.git` **`AUSENTE`**. | `[GOV-HOLD ENV] <recurso>: verificação bloqueada (NÃO EXECUTADO)` |

### 6.2 Limite `.git` & Fronteira CI
- **Regra `.git`:** ausência de `.git` **nunca** equivale a ausência de alterações. Sem `.git`, o verificador prova exclusivamente invariantes estruturais de `doc/` e `TREE.md` no instante da execução; **não** prova diff limpo, histórico nem cumprimento de whitelist (que exige `.git` ou comparação explícita de `sha256sum` pré/pós-turno).
- **Fronteira CI (`.github/workflows/ci.yml`):** o CI executa `node scripts/check-governance.mjs --strict-git` apenas como gate de leitura sobre PR/push. O CI **nunca** concede autoridade ao agente, **nunca** transiciona `Implementação: LOCKED → OPEN` e **nunca** executa ações reservadas ao humano (`push`, `secrets`, `firestore.rules`, RLS/Edge, deploys).

### 6.3 Desduplicação `AGENTS.md` ↔ `doc/governance/` & Avaliação `AGENTS.md:24-27`
- **Desduplicação alvo:** `AGENTS.md` deve permanecer apenas como porta de entrada concisa (regras de domínio/build do projeto + esclarecimento de que passos `1–2` e `6–7` não se aplicam a mandatos documentais/locais + ponteiros curtos para `doc/governance/AEG-CONSTITUTION.md`, `doc/governance/OPERATING-PROTOCOL.md`, `doc/governance/CONTROL-TRACEABILITY.md` e `doc/planning/TASKS.md`), eliminando repetição de listas de subpastas `doc/` e tabelas de pendências já canónicas em L0–L2.
- **Avaliação `AGENTS.md:24-27` (cruzada com `SEC-001-F06` — sem expor valores):** as linhas `24–27` mantêm códigos/sequências legadas de desbloqueio e acionamento administrativo em texto claro na raiz do repositório, replicando segredos/identificadores já sinalizados em `SEC-001-F06` (`P0`, `src/config.ts` → bundle cliente, `QA-P0-F06a: FAIL`). Como pertencem ao fluxo legado protegido por fronteira humana, não podem ser rodados nem removidos autonomamente; na execução coordenada futura com aprovação humana de `SEC-001-F06`, devem ser substituídos por referência abstrata redigida (`[REDIGIDO — gerido via SEC-001-F06]`).

### 6.4 Critérios de Aceitação Objetivos (`GOV-L2-AUTO`)
1. `node scripts/check-governance.mjs` retorna `0` localmente com aviso explícito de `.git AUSENTE` (ou `2` com `--strict-git`).
2. Simulação controlada (em teste temporário em memória/diretório tmp) devolve `1` para `.md` extra na raiz, pasta vazia em `doc/`, chunk `dist/assets/index-XXXXXX.js` em `doc/`, ou dessincronização entre `doc/` e `TREE.md`.
3. `npm run lint`, `npm test` e `npm run build` continuam `PASS` sem regressões.
4. `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md` sincronizados com todos os artefactos atuais de `doc/governance/` (`L0–L2`) e `scripts/check-governance.mjs`.
5. Zero alteração em `src/`, `tests/`, `firestore.rules`, `supabase/`, `src/config.ts` e secrets; `AGENTS.md:24-27` preservado intacto salvo autorização humana específica de `SEC-001-F06`.

### 6.5 Proposta de Mandato Exato para Execução Posterior (`Implementação: LOCKED` até aprovação)
```markdown
### Contrato de Mandato — GOV-L2-AUTO (Enforcement Mínimo & Doc-Sync)
- **Gate Autorizado:** `Implementação: OPEN` (escopo estrito) | Especialidade alvo: `GOVERNANCE-L2`
- **Escopo Permitido:** criar `scripts/check-governance.mjs`, adicionar `check:governance` (opcional) em `package.json` + passo read-only em `.github/workflows/ci.yml`, desduplicar secção `Governação AEG` em `AGENTS.md` (preservando linhas `1–34` intactas) e sincronizar `doc/architecture/TREE.md`, `doc/audits/VALIDATION.md`, `doc/execution/CHANGELOG.md`, `doc/planning/TASKS.md` e `doc/governance/`.
- **Ficheiros / Camadas Alvo (Whitelist):** `scripts/check-governance.mjs`, `package.json` (apenas script `check:governance`), `.github/workflows/ci.yml` (apenas passo read-only), `AGENTS.md` (apenas secção `>= 37`), `doc/`.
- **Proibições Explícitas:** zero edições em `src/`, `tests/`, `public/`, `supabase/`, `firestore.rules`, dependências (`dependencies`/`devDependencies`), `package-lock.json`, `bun.lock`, `AGENTS.md:24-27` (`SEC-001-F06`), `secrets` ou deploy.
- **Fronteira de Escalação Humana:** `git push`, `SEC-001-F06` (`src/config.ts` e `AGENTS.md:24-27`), `firestore.rules`, RLS/Edge, produção e `deploy`; CI nunca amplia autoridade nem abre `LOCKED`.
- **Critério de Fecho & Evidência:** `node scripts/check-governance.mjs` (`code 0` local / `code 2` com `--strict-git` se `.git AUSENTE`), `npm run lint`, `npm test`, `npm run build`, verificação de invariantes em `tmp` (sem deixar lixo), `sha256sum` provando `src/`/`tests/`/`firestore.rules` inalterados, atualização de `doc/` e gate final `GOVERNANCE-L2: PASS | Implementação: LOCKED`.
```

