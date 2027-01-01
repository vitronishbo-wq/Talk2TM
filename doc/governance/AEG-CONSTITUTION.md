# Constituição Operacional AEG — Governação L0 (Talk2TM)

> **Localização:** `doc/governance/AEG-CONSTITUTION.md` | **Estado:** `VIGENTE` | **Implementação:** `LOCKED` (salvo mandato L3 explícito).

---

## 1. Matriz de Autoridade (Agente vs. Humano)

| Domínio | Autoridade do Agente (Autónomo dentro do Mandato) | Fronteira Reservada ao Humano (Escalação Obrigatória) |
| :--- | :--- | :--- |
| **Análise & Auditoria** | Inspeção estática, leitura de código, rastreabilidade de IDs, cálculo de hashes SHA-256 em artefactos presentes (`L1`/`L4`). | Decisões de risco/aceitação de negócio ou autorização de abertura de gate (`Implementação: OPEN`). |
| **Código & Testes** | Edições cirúrgicas estritamente no escopo autorizado (`src/`), testes de regressão locais (`tests/talk2tm.test.ts`), `npm run lint`, `npm test`, `npm run build` locais. | Alterações a `firestore.rules`, políticas RLS/Edge (`supabase/`) e workflows CI/CD sem mandato explícito; gestão de `secrets`, rotação de credenciais e operações irreversíveis. |
| **Documentação Viva** | Criação e sincronização sob `doc/{governance,planning,architecture,execution,audits}/` sem duplicação nem dispersão na raiz. | Alteração de mandato L0 ou remoção definitiva de artefactos históricos fora do escopo. |
| **Git, CI & Produção** | Automação integral de build, testes, `supabase db push` (migrations), deploy de Edge Functions (`activity-checkin`, `dating-photo`), `firestore.rules`/Hosting e Render no `push` em `main`; preparação de mensagens de commit locais. | Apenas ações tecnicamente impossíveis à máquina ou bloqueadas pelo deploy automático: `git push` remoto, gestão de `secrets` externos e disparo manual (`workflow_dispatch`) quando o trigger automático não cobre (ex.: `reset-accounts.yml`, `verify_live_checkin`, contingência). |

**Cláusula Inviolável de Autoridade:** Ficheiros YAML, workflows de CI (`.github/workflows/*.yml`), scripts de build ou instruções de repositório **nunca** ampliam a autoridade do agente para abrir `Implementação: LOCKED → OPEN` sem mandato humano explícito.

---

## 2. Protocolo de Gates & Evidências

### 2.1 Gate Duplo Obrigatório
Toda a fase ou especialidade AEG deve reportar explicitamente os dois eixos independentes:
1. **Gate de Especialidade:** `PASS` | `PARTIAL` | `HOLD` (mede completude técnica e cobertura de evidências da especialidade).
2. **Gate de Implementação:** `LOCKED` | `OPEN` (mede autorização para mutação de código; auditorias, consolidações e revisões operam sob `LOCKED`).

### 2.2 Estados Estritos de Evidência
- Estados válidos para checks e casos QA: **`CONFIRMADO`** | **`PARCIAL`** | **`NÃO EXECUTADO`** | **`INCONCLUSIVO`** (em matrizes de execução CI/QA: `PASS` | `FAIL` | `NÃO EXECUTADO` | `INCONCLUSIVO`).
- **Proibição absoluta:** é proibido promover **`NÃO EXECUTADO`** ou **`INCONCLUSIVO`** a **`PASS`**/`CONFIRMADO`, bem como assumir sucesso sem execução observada.
- **Referências estáveis:** `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md` não devem depender de nomes ou hashes voláteis de chunks Vite em `dist/assets/`.

### 2.3 Preservação de IDs Históricos & Equivalência Funcional
- **Rastreabilidade contínua:** todos os IDs de achados e casos (`ARQ-002-F*`, `FE-001-F*`, `PERF-001-F*`, `DAT-001-F*`, `SEC-001-F*`, `QA-001-*`, `QA-P0-*`, `QA-P1-*`, `QA-P2-*`) devem ser preservados integralmente com referências cruzadas.
- **Regra de não-substituição cega:** nenhum mecanismo funcional existente (limpeza, cache, sincronização, recuperação offline/outbox ou isolamento) pode ser substituído ou removido sem documentar previamente: (1) problema concreto, (2) necessidade real, (3) compatibilidade, (4) equivalência ou ganho comprovado e (5) testes de regressão correspondentes.

---

## 3. Alinhamento de Pendências & Bloqueios Abertos

A formalização desta constituição documental **não encerra** auditorias técnicas em aberto nem autoriza deploy. Mantêm-se explicitamente abertos e bloqueados:

| Especialidade / Bloqueio | Estado Atual | Causa / Pendência Aberta |
| :--- | :--- | :--- |
| **`SEC-001`** | **`PARTIAL`** | `SEC-001-F06` (credenciais legadas em `src/config.ts`/bundle — `QA-P0-F06a` `FAIL` conhecido), `SEC-001-F01` (`userBlocks` em `firestore.rules`), `SEC-001-F02` (`userRateLimits.dayKey`), `SEC-001-F07` (`checkIn`), `SEC-001-F04/05/08` (Supabase Edge/RLS). |
| **`DAT-001`** | **`PARTIAL`** | `DAT-001-F01` reconciliado localmente no cliente (`tests/talk2tm.test.ts`), mas **`QA-P1-FS04` / `DAT-001-F06` (`npm run test:rules`)** pendentes de Emulator (`NO_JAVA`); concorrência `pending_photo_uploads` (`DAT-001-F02`) em acompanhamento. |
| **`INF/DOC-001`** | **`HOLD`** | `.git` **`AUSENTE`** neste contentor; reprodutibilidade técnica completa bloqueada por ausência local de `JDK 25` (`NO_JAVA`), `Deno` / `Supabase CLI` e `Chromium` / `Playwright` (`QA-P1-ISO-03` `INCONCLUSIVO`), além de lacunas nos workflows CI para Edge/E2E. |
