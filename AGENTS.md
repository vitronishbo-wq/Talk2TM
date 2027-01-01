# Instruções Operacionais do Agente - Talk2TM

Este arquivo define as regras de execução, prioridades de esteira e restrições de arquitetura do projeto Talk2TM.

## Ordem Estrita de Execução e Prioridade

Ao realizar qualquer alteração, correção ou pipeline no repositório, o agente e a automação DEVEM seguir impreterivelmente esta sequência ordenada:

1. **package.json**: Validação de dependências, scripts e configurações do Node/npm.
2. **package-lock.json**: Garantia da árvore determinística de dependências gerada pelo npm (`npm install --package-lock-only` ou `npm ci`).
3. **CI (Continuous Integration)**: Verificação de fluxos do GitHub Actions (ex.: `.github/workflows/`), cache do npm e consistência do pipeline.
4. **Testes**: Execução dos testes automatizados e unitários (`tests/talk2tm.test.ts`) garantindo 100% de aprovação antes de qualquer avanço.
5. **Build**: Compilação de produção (`npm run build`) validando a geração dos artefatos em `dist/` e ausência de erros de TypeScript (`tsc --noEmit`).
6. **Firebase Deploy**: Validação e publicação das regras de segurança (`firestore.rules`) e configurações do Firebase.
7. **Render Deploy**: Validação final de entrega e disponibilidade na hospedagem do Render (ex.: https://talk2tm.onrender.com/).

---

## Regras de Domínio e Arquitetura do Talk2TM

- **Entrada Padrão Talk2TM**:
  - A interface abre por defeito na tela direta **Talk2TM** (autenticação por cofre local com PIN do utilizador, identificador ou Google Auth).
  - Não existem códigos legados fixos, modo calculadora nem rota administrativa por sequência numérica no teclado.
- **Desbloqueio Otimista (Zero Latência)**:
  - A interface do chat é apresentada imediatamente ao validar a senha.
  - Carregamento imediato do cache local (IndexedDB) para histórico de mensagens.
  - Comunicações com Firestore devem ocorrer em segundo plano com timeout de tolerância para nunca bloquear a navegação do usuário caso a rede esteja instável.
- **Segurança e Regras do Firestore**:
  - `firestore.rules` deve validar o limite de 2 participantes por sala e esquemas de mensagem sem rejeitar campos de timestamp ou nulos opcionais.

---

## Governação AEG & Documentação Centralizada

- **Fonte normativa única (`doc/`):** toda a governação (`AEG-CONSTITUTION.md` L0, `OPERATING-PROTOCOL.md` L1, `CONTROL-TRACEABILITY.md` L2, `DECISIONS.md`), planeamento (`doc/planning/`) e registos/auditorias (`doc/{architecture,execution,audits}/`) residem exclusivamente em `doc/`. Proibido criar documentos de governação na raiz.
- **Fonte única de estado vivo (`DEC-013`):** `doc/planning/TASKS.md` é o único ficheiro com o estado vivo de tarefas/gates (`MASTER-PLAN.md` = visão/fases; `VALIDATION.md` = apenas marcos e auditorias relevantes; `DECISIONS.md` = decisões duradouras).
- **Fluxo 1-commit & template curto:** alterações funcionais atualizam `doc/` no **mesmo commit** (sem commits separados apenas para registar Run IDs rotineiros, que ficam no GitHub Actions Summary; commits só `doc/**` correm apenas governação no CI e ignoram deploy Firebase). Use `npm run gov:pre` / `npm run gov:post -- --whitelist ...` para manifesto SHA-256 consultivo local sem `.git` e o template:
  `ALVO | WL | TESTES | DEPLOY?`
- **Execução & Escalação:** mandatos puramente documentais ou cirúrgicos locais dispensam `npm install` (passos `1–2`) e deploys; toda a automação possível (migrations `supabase db push`, deploy de Edge Functions, `firestore.rules`/Hosting e Render) corre automaticamente no CI/CD após `push` em `main`, cabendo ao humano apenas o que é tecnicamente impossível à máquina (`git push`, gestão de `secrets`, disparo `workflow_dispatch` quando o trigger automático não cobre e abertura de mandato `LOCKED → OPEN`). YAML/CI nunca ampliam autoridade nem abrem `LOCKED → OPEN`.
