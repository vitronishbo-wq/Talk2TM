# Talk2TM

Talk2TM é uma aplicação PWA mobile-first de encontros, atividades em local público e chat privado 1:1 com arquitetura offline-first, baixo custo operacional e segurança reforçada no cliente, Firestore Security Rules e Supabase Edge Functions.

## Visão Geral

- **Acesso direto Talk2TM**: autenticação por cofre local com PIN do utilizador, identificador (`username`/telefone/e-mail) ou Google Sign-In (`providerId === 'google.com'`). Sem códigos legados fixos nem modo calculadora.
- **Chat privado 1:1 (bilateral)**: conversas isoladas estritamente entre dois participantes (`/conversations/{conversationId}/messages`), idempotência por `clientId`, escrita offline-first via IndexedDB + fila *outbox* e eliminação individual (`deletedFor`). Coleções legadas de topo (`/rooms`, `/messages`) permanecem encerradas em `firestore.rules`.
- **Descoberta, Dating (+18) & Atividades**: diretório público opt-in (`/publicDirectory`), perfis adultos (`/datingProfiles`), likes secretos, matches recíprocos e propostas estruturadas de atividades públicas com janela temporal de check-in.
- **Universal Media Engine**: fotos de perfil em WebP via Supabase Edge Function (`dating-photo`) com validação de Firebase ID Token (`RS256`, sem sessões anónimas) e cache curto (`300s`), além de troca cifrada de média (WebRTC P2P com fallback em Relay efémero cifrado e limites preventivos de Storage/Egress).
- **Administração & Segurança**: painel administrativo isolado em memória (`inMemoryPersistence`), bloqueios (`userBlocks`), denúncias (`moderationReports`), limites diários vinculados ao relógio do servidor (`userRateLimits`) e reset seletivo de contas (`scripts/reset-accounts.mjs` preservando contas Google).

## Estrutura Principal

```text
.
├── .github/workflows/          # CI, deploy Firebase/Supabase, keepalive e reset seletivo
├── doc/                        # Fonte normativa única (governação AEG, arquitetura, planos, auditorias)
│   ├── architecture/           # ARCHITECTURE.md, DEPENDENCY-MAP.md, TREE.md
│   ├── audits/                 # VALIDATION.md
│   ├── execution/              # CHANGELOG.md e relatórios de exercício/forense
│   ├── governance/             # AEG-CONSTITUTION.md, OPERATING-PROTOCOL.md, CONTROL-TRACEABILITY.md, DECISIONS.md
│   └── planning/               # MASTER-PLAN.md, TASKS.md
├── public/                     # Ícone SVG, manifest PWA, service worker e assets estáticos
├── scripts/                    # check-governance.mjs, reset-accounts.mjs e utilitários
├── src/                        # Aplicação Vite + TypeScript (chat, identidade, dating, media engine, i18n, UI)
├── supabase/                   # Migrations SQL e Edge Function dating-photo
├── tests/                      # Suites unitárias/async, media engine e testes Emulator de Firestore Rules
├── firebase-blueprint.json     # Modelo e esquema das coleções Firestore
├── firestore.rules             # Regras de segurança do Firestore
├── firestore.indexes.json      # Índices compostos
└── vite.config.ts              # Build Vite + auto-versionamento do Service Worker
```

## Comandos

- `npm run dev` — servidor de desenvolvimento (porta `3000`, `0.0.0.0`).
- `npm run lint` — verificação de tipos TypeScript (`tsc --noEmit`).
- `npm test` — suites unitárias, Media Engine e testes assíncronos.
- `npm run test:rules` — suite real de Firestore Security Rules (requer Java / Firestore Emulator).
- `npm run build` — compilação de produção para `dist/`.
- `npm run check:governance` — validação dos invariantes de documentação e estrutura em `doc/`.

## Documentação e Governação

Toda a governação AEG, planeamento vivo (`doc/planning/TASKS.md`), arquitetura (`doc/architecture/TREE.md`) e registos de evidência (`doc/audits/VALIDATION.md`) residem centralizados em `doc/`. Consulte `AGENTS.md` para regras operacionais e ordem de execução.
