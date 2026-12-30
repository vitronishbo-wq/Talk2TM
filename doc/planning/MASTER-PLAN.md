# MASTER-PLAN — Talk2TM (Governança AEG L0–L5)

> **Snapshot:** `2026-12-30` | **`.git`:** `AUSENTE` (rastreabilidade por SHA-256 local em `doc/audits/VALIDATION.md`) | **Localização:** `doc/planning/MASTER-PLAN.md`.

## 1. Visão & Fases do Produto
Talk2TM é uma PWA local-first de comunicação privada, encontros (`activities`), Dating (`datingProfiles`/`datingMatches`) e troca de média cifrada ponto-a-ponto (`WebRTC P2P` + `Encrypted Relay` + cofre `IndexedDB`), concebida para latência zero e custo zero (`Spark-Safe`).

## 2. Mandato & Fronteiras (L0–L2)
- **Constituição, Protocolo & Controlo:** Regras de autoridade, gate duplo, Contrato de Mandato, ciclo L3/L4, critérios `LOCKED → OPEN`, auditoria de controlos e contrato técnico `GOV-L2-AUTO-DESIGN` definidos em `doc/governance/AEG-CONSTITUTION.md` (`L0: PASS`), `doc/governance/OPERATING-PROTOCOL.md` (`L1: PASS`) e `doc/governance/CONTROL-TRACEABILITY.md` (`L2: PARTIAL` | `GOV-L2-AUTO-DESIGN: PASS` | `Implementação: LOCKED`).
- **Regra Viva de Governação (`doc/`):** `doc/` é a raiz única e obrigatória para todas as **futuras auditorias (`doc/audits/`), decisões (`doc/governance/`), planos (`doc/planning/`), relatórios de execução (`doc/execution/`) e validações (`doc/audits/`)**. É proibido criar documentos de governação ou planeamento na raiz do repositório (reservada apenas a `README.md` e `AGENTS.md`).
- **Autonomia Local (L0–L3):** análise técnica, correcções cirúrgicas em código cliente (`src/`), testes unitários/regressão (`tests/talk2tm.test.ts`), `npm run lint` (`tsc --noEmit`), `npm test`, `npm run build` e documentação viva sincronizada exclusivamente sob `doc/` (`governance/`, `planning/`, `architecture/`, `execution/`, `audits/`).
- **Escalação Obrigatória ao Humano:**
  1. `push` remoto e gestão de repositório Git (`.git` ausente neste contentor).
  2. Alterações ou deploy de `firestore.rules` (`SEC-001-F01`, `SEC-001-F02`, `SEC-001-F07`).
  3. Alterações ou push de `supabase/migrations/` e deploy Edge (`SEC-001-F04`, `SEC-001-F05`, `SEC-001-F08`).
  4. Segredos, rotação/remoção de credenciais legadas (`SEC-001-F06` em `src/config.ts`) e deploys em produção (Firebase Hosting, Supabase, Render).
  5. Operações destrutivas/irreversíveis sobre código ou lockfiles (ex.: remoção de `eliminar.tsx`, `app.ts` legado ou `bun.lock`).

## 3. Fases de Entrega & Prioridades (L2)
- **P0 — Crítico / Segurança & Integridade:**
  - `SEC-001-F06` / `QA-P0-F06a..b`: mitigar credenciais legadas expostas no bundle cliente (fora de escopo local; requer rotação coordenada + Auth).
- **P1 — Alto / Isolamento, Consistência & Regras:**
  - `QA-P1-ISO-02` / `DAT-001-F03` / `SEC-001-F09`: isolamento total de caches locais e RAM ao esquecer/trocar conta (**RESOLVIDO localmente**, ver `doc/execution/CHANGELOG.md`).
  - `DAT-001-F01`: reconciliação idempotente de `outbox` quando o ACK de rede se perde após commit remoto (**RESOLVIDO localmente no cliente**; aguarda Emulator `QA-P1-FS04`).
  - `AEG-DOC-ORG`: consolidação documental sob `doc/` sem duplicados na raiz nem dependências voláteis de `dist/` (**RESOLVIDO**).
  - `SEC-001-F01`, `SEC-001-F02`, `SEC-001-F07`: endurecimento de `firestore.rules` + suite Emulator `QA-P1-FS01..05` (**PENDENTE / ESCALADO — `regras` + `NO_JAVA`**).
  - `QA-P1-ISO-03`: validação E2E em browser real (**BLOQUEADO — sem Chromium/Playwright**).
- **P2 — Médio / Edge, Performance & Higiene:**
  - `SEC-001-F04`, `SEC-001-F05`, `SEC-001-F08` (`QA-P2-SUP-01..03`): endurecimento Edge/RLS (**PENDENTE / ESCALADO — `migrations`/`deploy` + sem Deno/Supabase CLI**).
  - `PERF-001-F06/F07`, `ARQ-002-F10`, `ARQ-002-F11`: diferimento de boot/chunks, consolidação de lockfile (`package-lock.json` vs `bun.lock`) e decomposição gradual de `src/app.ts`/`dom.ts`/`dating-panel.ts`.
