# GitHub Copilot & AI Instructions - Talk2TM

## Ordem Estrita de Execução e Prioridade

1. **package.json**: Validação de dependências, scripts e configurações do Node/npm.
2. **package-lock.json**: Garantia da árvore determinística de dependências gerada pelo npm (`npm ci` / `npm install --package-lock-only`).
3. **CI**: Verificação de workflows do GitHub Actions (`.github/workflows/`), cache e consistência da esteira.
4. **Testes**: Execução dos testes automatizados e unitários (`tests/talk2tm.test.ts`) com 100% de aprovação.
5. **Build**: Compilação de produção (`npm run build`) validando a ausência de erros de TypeScript (`tsc --noEmit`).
6. **Firebase Deploy**: Validação e publicação das regras de segurança (`firestore.rules`) e configurações do Firebase.
7. **Render Deploy**: Validação final de entrega e disponibilidade na hospedagem do Render (ex.: https://talk2tm.onrender.com/).

## Diretrizes de Interface e Segurança

- **Autenticação**: A entrada principal é a tela direta **Talk2TM** com cofre local (PIN do utilizador), login por identificador ou Google Auth. Proibido embutir credenciais, PINs fixos ou rotas ocultas no código cliente.
- **Desbloqueio Otimista**: Entrada instantânea no chat com tolerância offline e sincronização em segundo plano no Firestore.

## Ritual AEG (1-Commit & Fonte Única)

- **Estado vivo:** apenas em `doc/planning/TASKS.md` (`MASTER-PLAN.md` = visão/fases; `VALIDATION.md` = apenas marcos/auditorias; `DECISIONS.md` = decisões em `doc/governance/DECISIONS.md`).
- **1-commit & template:** atualize código + `doc/` no mesmo commit (commits só `doc/**` correm apenas governação no CI e saltam Emulator/Playwright/Deploy Firebase) usando o template `ALVO | WL | TESTES | DEPLOY?`.
- **Manifesto local sem `.git`:** `npm run gov:pre` e `npm run gov:post -- --whitelist <paths>` (consultivo).
