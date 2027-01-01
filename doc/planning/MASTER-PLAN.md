# MASTER-PLAN — Talk2TM (Governança AEG L0–L5)

> **Snapshot:** `2026-12-31` | **`.git`:** `AUSENTE` (rastreabilidade por SHA-256 local em `doc/audits/VALIDATION.md`) | **Localização:** `doc/planning/MASTER-PLAN.md`.

## 1. Visão & Fases do Produto
Talk2TM é uma PWA local-first de comunicação privada, encontros (`activities`), Dating (`datingProfiles`/`datingMatches`) e troca de média cifrada ponto-a-ponto (`WebRTC P2P` + `Encrypted Relay` + cofre `IndexedDB`), concebida para latência zero e custo zero (`Spark-Safe`).

## 2. Mandato & Fronteiras (L0–L2) — Automação Total no `push` (`main`)
- **Constituição, Protocolo & Controlo:** Regras de autoridade, gate duplo, Contrato de Mandato, ciclo L3/L4, critérios `LOCKED → OPEN` e verificador programático `scripts/check-governance.mjs` definidos em `doc/governance/AEG-CONSTITUTION.md` (`L0: PASS`), `doc/governance/OPERATING-PROTOCOL.md` (`L1: PASS`) e `doc/governance/CONTROL-TRACEABILITY.md` (`L2: PASS` | `GOV-L2-AUTO: PASS` | `Implementação: LOCKED`).
- **Regra Viva de Governação (`doc/`):** `doc/` é a raiz única e obrigatória para todas as **futuras auditorias (`doc/audits/`), decisões (`doc/governance/`), planos (`doc/planning/`), relatórios de execução (`doc/execution/`) e validações (`doc/audits/`)**. É proibido criar documentos de governação ou planeamento na raiz do repositório (reservada apenas a `README.md` e `AGENTS.md`).
- **Autonomia Local (L0–L3):** análise técnica, correcções cirúrgicas em código cliente (`src/`), testes unitários/regressão (`tests/talk2tm.test.ts`), `npm run lint` (`tsc --noEmit`), `npm test`, `npm run build` e documentação viva sincronizada exclusivamente sob `doc/` (`governance/`, `planning/`, `architecture/`, `execution/`, `audits/`).
- **Automação Total CI/CD no `push` (`main`) (`DEC-011`):**
  - **Nada automatizável deve ser feito manualmente.** Após `git push` em `main`:
    - `.github/workflows/sync-lockfile.yml` sincroniza `package-lock.json` automaticamente;
    - `.github/workflows/ci.yml` valida governação (`--strict-git`), lint, testes unitários, `firestore.rules` no Emulator e Playwright E2E (`ISO-01..08`);
    - `.github/workflows/firebase-deploy.yml` valida no Emulator e publica automaticamente `firestore.rules`, `firestore.indexes.json` e Firebase Hosting (`talk2tm.web.app`);
    - `.github/workflows/supabase-deploy.yml` valida e aplica automaticamente migrations SQL (`supabase db push`) e deploy de todas as Edge Functions (`activity-checkin`, `dating-photo`);
    - `render.yaml` publica automaticamente o build estático no Render.
- **Escalação Estritamente Irredutível ao Humano:**
  1. `git push` remoto para `main` (`.git` ausente neste contentor).
  2. Gestão de `secrets` externos (GitHub Repository Secrets, Supabase Edge Secrets, Render Env Vars) e decisões de negócio / abertura de mandato (`LOCKED → OPEN`).
  3. Disparo manual (`workflow_dispatch`) exclusivamente nos casos em que o trigger automático não cobre ou não deve correr em cada push (ex.: `reset-accounts.yml` destrutivo, `verify_live_checkin` isolado, re-run ou contingência).
  4. Edições a `firestore.rules`, `supabase/` ou workflows CI/CD apenas sob mandato explícito.

## 3. Fases de Entrega & Prioridades (L2)
- **P0 — Crítico / Segurança & Integridade:**
  - `SEC-001-F06` / `QA-P0-F06a..b`: expurgo legado no cliente, limpeza Auth/Firestore em produção e regras fechadas (**`DONE (PRODUÇÃO)`**).
- **P1 — Alto / Isolamento, Consistência, Auth & Automação CI/CD:**
  - `QA-P1-ISO-02` / `QA-P1-ISO-03` / `DAT-001-F03` / `SEC-001-F09`: isolamento multi-conta completo (**`DONE / PASS (CI & PRODUÇÃO)`**).
  - `DAT-001-F01` / `DAT-001-F06`: reconciliação idempotente de `outbox` e suite Emulator `QA-P1-FS04` (**`DONE / PASS (CI & PRODUÇÃO)`**).
  - `SEC-001-F01`, `SEC-001-F02`, `SEC-001-F07`: endurecimento `firestore.rules`, `activity-checkin` Edge + RLS e prova live ponta-a-ponta (**`DONE / PASS`**).
  - `UX-AUTH-01`: onboarding Google OAuth + Email Link passwordless + `PinPad6` (**`DONE / PASS (CI & PRODUÇÃO)`**).
  - `INF-CI-AUTO`: automação total de migrations SQL (`supabase db push`) e deploy das Edge Functions no `push` em `main` + alinhamento da fronteira humana (`DEC-011`) (**`DONE (LOCAL) · AGUARDANDO PUSH`**).
- **P2 — Médio / Performance, Higiene & Maturidade L4/L5:**
  - `SEC-001-F04/05/08` (`QA-P2-SUP-01..03`), `INF-CI-PIN`, `INF-CI-LOCK`, `CFG-VITE-REV` (`DEC-010`): **`DONE`**.
  - `PERF-001-F06/F07` / `ARQ-002-F11`: diferimento de boot/chunks (`warmAdminIsolatedClient()`, `prefetchLocaleChunks()`, modais pós-unlock) e decomposição gradual de `src/app.ts`/`dom.ts`/`dating-panel.ts` (**`PENDENTE`** — `Implementação funcional: LOCKED`).
  - `GOVERNANCE-L4: PARTIAL` · `L5: BLOQUEADO`: aguarda resolução estrutural de ledger/manifesto e evolução futura autorizada sob mandato explícito.
