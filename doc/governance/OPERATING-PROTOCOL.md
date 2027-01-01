# Protocolo Operacional Executável AEG — Governação L1 (Talk2TM)

> **Localização:** `doc/governance/OPERATING-PROTOCOL.md` | **Base:** `doc/governance/AEG-CONSTITUTION.md` (`GOVERNANCE-L0: PASS`) | **Estado:** `VIGENTE` | **Implementação:** `LOCKED`

---

## 1. Contrato de Mandato (Template Mínimo Obrigatório)

Toda a unidade de trabalho L3/L4 só pode transitar para execução mediante contrato de mandato explícito contendo os cinco campos abaixo:

```markdown
### Contrato de Mandato — <ID / Nome da Unidade>
- **Gate Autorizado:** `Implementação: OPEN` (escopo estrito) | Especialidade alvo: `<ex.: SEC-001 / DAT-001 / PERF-001>`
- **Escopo Permitido:** <objetivo único, verificável e delimitado>
- **Ficheiros / Camadas Alvo (Whitelist):** `<lista explícita de ficheiros ou diretórios>`
- **Proibições Explícitas:** zero alterações fora da whitelist; zero edição de `secrets`, `firestore.rules`, `supabase/`, workflows CI, dependências ou deploy (salvo mandato humano explícito para esse domínio).
- **Fronteira de Escalação Humana:** apenas ações tecnicamente impossíveis à máquina ou não suportadas pelo deploy automático — `git push` em `main`, gestão de `secrets` externos, `workflow_dispatch` para operações destrutivas/pontuais (`reset-accounts.yml`, `verify_live_checkin` ou contingência) e abertura de mandato `LOCKED → OPEN`. Tudo o que é automatizável (migrations `supabase db push`, deploy de Edge Functions, `firestore.rules`/Hosting e Render) executa automaticamente via CI/CD no `push` em `main`; ficheiros YAML/CI nunca abrem `LOCKED → OPEN`.
- **Critério de Fecho & Evidência:** <checks obrigatórios: `tsc --noEmit`, `npm test`, `npm run build`, regressões específicas + sincronização em `doc/` + gate duplo final>.
```

---

## 2. Ciclo Padrão de Execução (L3/L4)

Qualquer tarefa executada sob mandato `OPEN` deve seguir rigorosamente a sequência de 6 etapas na mesma unidade de trabalho:

1. **Ler estado:** inspeção cirúrgica dos ficheiros alvo e estado em `doc/planning/TASKS.md`, `doc/audits/VALIDATION.md` e `doc/governance/`.
2. **Planejar no escopo:** confirmar enquadramento no Contrato de Mandato, preservar IDs históricos e validar a regra de não-substituição cega (5 critérios em `AEG-CONSTITUTION.md §2.3`).
3. **Executar:** aplicar alterações mínimas e coesas apenas nos ficheiros da whitelist, acompanhadas dos respetivos testes de regressão.
4. **Validar (`lint`/`test`/`build`):** executar localmente `npm run lint` (`tsc --noEmit`), `npm test` e `npm run build` (quando aplicável), sem mascarar falhas ou dependências ausentes.
5. **Atualizar docs vivos em `doc/`:** sincronizar `doc/planning/`, `doc/execution/`, `doc/audits/`, `doc/architecture/` e `doc/governance/` conforme a matriz da Secção 4 (zero docs na raiz).
6. **Emitir relatório com gate:** reportar apenas evidências observadas, artefactos alterados e o **Gate Duplo** final (`Especialidade` + `Implementação`), regressando `Implementação` a `LOCKED` salvo indicação contrária do mandato.

---

## 3. Regras de Bloqueio e Desbloqueio (`HOLD` / `LOCKED` ↔ `OPEN`)

### 3.1 Gatilhos Automáticos de `HOLD` ou `LOCKED`
O agente deve parar e declarar `HOLD` (especialidade) e/ou `LOCKED` (implementação) imediatamente se ocorrer qualquer uma das condições:
- **Ambiente ausente:** ferramenta obrigatória indisponível no contentor (ex.: `NO_JAVA` para Emulator, `.git` `AUSENTE`, ausência de `Deno`/`Supabase CLI`, ausência de `Chromium`/`Playwright`) para checks que dependem desse ambiente.
- **Desvio de escopo:** necessidade de editar ficheiro ou camada fora da whitelist do Contrato de Mandato.
- **Fronteira humana atingida:** exigência de `git push` remoto, acesso/gestão de `secrets` externos, `workflow_dispatch` manual quando o deploy automático não cobre, ou alteração de `firestore.rules`/RLS/Edge fora do mandato.
- **Violação de equivalência:** tentativa de substituir/remover mecanismo funcional existente sem prova documentada de problema concreto, necessidade, compatibilidade, equivalência/ganho e teste de regressão.
- **Falha de integridade ou verificação:** erro não resolvido em `lint`/`test`/`build` ou divergência entre `doc/` e o disco real.

### 3.2 Critérios Objetivos para `LOCKED → OPEN` (Sem Auto-aprovação)
1. **Autorização explícita externa:** o utilizador emite mandato explícito definindo escopo, whitelist e autorização de implementação (**o agente nunca auto-promove `LOCKED` para `OPEN`**).
2. **Contrato preenchido:** os 5 campos do Contrato de Mandato (Secção 1) estão inequívocos antes da primeira mutação em código.
3. **Respeito à fronteira humana:** o alvo não viola as exclusões reservadas ao humano nem depende de ampliação de autoridade via YAML/CI.
4. **Capacidade verificável ou bloqueio explicitado:** os checks locais de fecho podem ser executados no ambiente atual, ou os casos dependentes de ambiente externo ficam pré-classificados como `NÃO EXECUTADO` / `INCONCLUSIVO` sem bloqueio oculto.
5. **Fecho conservador:** ao terminar a unidade L3/L4 (ou durante auditorias/consolidações), o estado de `Implementação` volta automaticamente a `LOCKED`.

---

## 4. Registo de Evidências, Estados & Atualização de `doc/`

### 4.1 Padronização Estrita de Estados
- **Estado de evidência / auditoria:** `CONFIRMADO` | `PARCIAL` | `NÃO EXECUTADO` | `INCONCLUSIVO`.
- **Resultado de execução QA / CI:** `PASS` | `FAIL` | `NÃO EXECUTADO` | `INCONCLUSIVO`.
- **Regra anti-promoção:** é terminantemente proibido promover `NÃO EXECUTADO` ou `INCONCLUSIVO` para `PASS` ou `CONFIRMADO`, bem como inferir sucesso sem execução observada.
- **Preservação de IDs históricos:** todos os IDs (`ARQ-002-F*`, `FE-001-F*`, `PERF-001-F*`, `DAT-001-F*`, `SEC-001-F*`, `QA-001-*`, `QA-P0-*`, `QA-P1-*`, `QA-P2-*`, `DEC-*`) são imutáveis e mantêm rastreabilidade cruzada.

### 4.2 Atualização Automática de `doc/` (Sem Dispersão na Raiz)
- **Qualquer alteração de código ou testes (`src/`, `tests/`):** atualizar na mesma unidade `doc/planning/TASKS.md`, `doc/execution/CHANGELOG.md` e `doc/audits/VALIDATION.md` (separando evidência atual de histórico e sem incluir hashes voláteis de `dist/assets/`).
- **Mudança estrutural de módulos, dependências ou ficheiros:** atualizar `doc/architecture/ARCHITECTURE.md`, `doc/architecture/DEPENDENCY-MAP.md` e `doc/architecture/TREE.md` refletindo exatamente o disco.
- **Decisão arquitetural ou de fronteira:** registar novo `DEC-XXX` em `doc/governance/DECISIONS.md`.
- **Proibição de raiz:** nenhum relatório, plano ou nota AEG pode ser criado fora de `doc/` (raiz reservada apenas a `README.md` e `AGENTS.md`).

---

## 5. Pendências Preservadas (Não Encerradas por L0/L1)

A formalização operacional `GOVERNANCE-L1` não altera código, não fecha auditorias abertas e mantém `Implementação: LOCKED`:

| Especialidade | Gate Atual | Causa / Bloqueio Preservado |
| :--- | :--- | :--- |
| **`SEC-001`** | **`PARTIAL`** | `SEC-001-F06` (`src/config.ts`/bundle — `QA-P0-F06a` `FAIL` conhecido), `SEC-001-F01` (`userBlocks` em `firestore.rules`), `SEC-001-F02` (`userRateLimits.dayKey`), `SEC-001-F07` (`checkIn`), `SEC-001-F04/05/08` (Supabase Edge/RLS). |
| **`DAT-001`** | **`PARTIAL`** | `DAT-001-F01` reconciliado no cliente (`tests/talk2tm.test.ts`), mas **`QA-P1-FS04` / `DAT-001-F06` (`npm run test:rules`)** pendentes de Emulator (`NO_JAVA`); `DAT-001-F02` (`pending_photo_uploads`) em acompanhamento. |
| **`INF/DOC-001`** | **`HOLD`** | `.git` **`AUSENTE`** neste contentor; ausência local de `JDK 25` (`NO_JAVA`), `Deno` / `Supabase CLI` e `Chromium` / `Playwright` (`QA-P1-ISO-03` `INCONCLUSIVO`), além de lacunas nos workflows CI para Edge/E2E. |
