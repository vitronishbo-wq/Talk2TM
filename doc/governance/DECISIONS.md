# DECISIONS — Registo de Decisões Técnicas (L0–L5)

> **Localização:** `doc/governance/DECISIONS.md` | **Regra Permanente AEG:** Documentação de governação organizada por domínio sob `doc/`.

## DEC-001 — Isolamento Completo de Conta via Imports Dinâmicos + Purga Multi-Camada (`QA-P1-ISO-02` / `DAT-001-F03` / `SEC-001-F09`)
- **Contexto:** `src/dating.ts` já importa `src/identity.ts` (`isProtectedLegacyUid`). Importar `dating.ts` estaticamente em `identity.ts` criaria um novo ciclo estático. Além disso, `forgetAccountFromDevice()` não invocava `deleteAccountVaultMemory(uid)`, deixava `talk2tm_partner_photos_v1`, `talk2tm_dating_passed_v1_<uid>`, `talk2tm_privacy_v1_<uid>` e chaves `talk2tm_act_*_<uid>` para trás, e `resetSessionStateForSwitch()` não limpava `partnerPhotoMemoryCache`.
- **Decisão:** Exportar `clearDatingSessionMemory()` + `clearLocalDatingCachesForUser()` (`src/dating.ts`) e `clearLocalActivitiesForUser()` (`src/activities.ts`); limpar chaves estáticas e prefixadas diretamente em `removeAccountFromLocalVault()`, limpar `clearDatingSessionMemory()` em `resetSessionStateForSwitch()` (`src/app.ts`) e invocar `deleteAccountVaultMemory(uid)`, `clearLocalActivitiesForUser` e `clearLocalDatingCachesForUser` via `import()` dinâmico dentro de `forgetAccountFromDevice()` e `deleteAccountPermanently()`.
- **Alternativas descartadas:** Importação estática bidirecional (geraria ciclo `identity ↔ dating`); mover todas as chaves globais agora sem migração (poderia invalidar caches em sessões ativas).

## DEC-002 — Reconciliação Idempotente no Cliente para ACK Perdido (`DAT-001-F01`)
- **Contexto:** `firestore.rules` permite `create` e proíbe `update` em `messages/{messageId}` e `conversations/{cid}/messages/{messageId}`. Se a rede cair após o commit remoto mas antes do ACK, a segunda tentativa via `setDoc` na fila `outbox` recebe `permission-denied` e entra em loop infinito.
- **Decisão:** Introduzir `writeMessageIdempotentlyOnLostAck()` em `src/firebase/firestore.ts`, aplicada a `sendFirestoreMessage` e `sendFirestoreConversationMessage`. Ao capturar `permission-denied`, consulta `getDocFromServer(docRef)` e reconcilia como `'already_synced'` apenas quando o documento remoto existe e pertence ao `effectiveSenderId` e `msg.messageId`.
- **Vantagem:** Resolve o loop no cliente respeitando o limite de imutabilidade em `firestore.rules` sem alterar regras de segurança.

## DEC-003 — Limite Estrito sobre `firestore.rules`, `supabase/migrations` e `src/config.ts`
- **Decisão:** Manter `firestore.rules`, `supabase/migrations/`, `tests/firestore.rules.test.ts` e `src/config.ts` (`SEC-001-F06`) intactos e fora do escopo autónomo local.
- **Justificativa (L0 + L4):** `regras`, `migrations`, `secrets` e `deploy` pertencem à fronteira de escalação humana e o contentor não possui `JDK 25`, `Deno`, `Supabase CLI` nem `.git` para validação em Emulator.

## DEC-004 — Organização Estrutural da Documentação AEG em `doc/`
- **Contexto:** Os 8 artefactos vivos foram inicialmente gerados na raiz e depois movidos para `doc/` plano. A consolidação organizacional requer separação por finalidade sem duplicados nem pastas vazias.
- **Decisão:** Adotar estrutura tipada sob `doc/`:
  - `doc/governance/` (`DECISIONS.md`)
  - `doc/planning/` (`MASTER-PLAN.md`, `TASKS.md`)
  - `doc/architecture/` (`ARCHITECTURE.md`, `DEPENDENCY-MAP.md`, `TREE.md`)
  - `doc/execution/` (`CHANGELOG.md`)
  - `doc/audits/` (`VALIDATION.md`)
  - Subpasta `doc/reference/` omitida enquanto não houver documentos de referência autónomos fora de `doc/architecture/`.
- **Referências estáveis:** `doc/architecture/TREE.md` e `doc/audits/VALIDATION.md` não devem depender de nomes ou hashes voláteis de chunks Vite em `dist/assets/`.
