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

- **Entrada Padrão Talk2TM e Modo Discreto Opcional**:
  - A interface abre por defeito na tela direta **Talk2TM** (símbolo oficial + teclado numérico limpo de PIN).
  - Nas definições locais do dispositivo, o utilizador pode alternar exclusivamente entre **Talk2TM (Padrão)** e **Calculadora** (modo discreto opcional que reutiliza integralmente a calculadora funcional com cabeçalho `DEG` e sem indicadores de chat/senha).
  - O desbloqueio deve ser disparado de forma direta e instantânea ao digitar os códigos legados e administrativo em ambos os modos:
    - **Truman**: `852456`
    - **Mãezinha**: `135790`
    - **Admin (rota oculta)**: `*123456789*#`
- **Desbloqueio Otimista (Zero Latência)**:
  - A interface do chat é apresentada imediatamente ao validar a senha.
  - Carregamento imediato do cache local (IndexedDB) para histórico de mensagens.
  - Comunicações com Firestore devem ocorrer em segundo plano com timeout de tolerância para nunca bloquear a navegação do usuário caso a rede esteja instável.
- **Segurança e Regras do Firestore**:
  - `firestore.rules` deve validar o limite de 2 participantes por sala e esquemas de mensagem sem rejeitar campos de timestamp ou nulos opcionais.

---

## Governação AEG (L0/L1) & Documentação Centralizada

- **Raiz documental obrigatória (`doc/`):** Todas as auditorias (`doc/audits/`), decisões, constituição e protocolo operacional (`doc/governance/`), planos e backlog (`doc/planning/`), arquitetura (`doc/architecture/`) e registos de execução (`doc/execution/`) residem exclusivamente em `doc/`. Não criar documentos de governação na raiz.
- **Constituição (L0) & Protocolo Operacional (L1):** Consultar `doc/governance/AEG-CONSTITUTION.md`, `doc/governance/OPERATING-PROTOCOL.md` e `doc/governance/DECISIONS.md` para Contrato de Mandato, ciclo padrão L3/L4, regras `HOLD`/`LOCKED → OPEN` (sem auto-aprovação), estados estritos (`CONFIRMADO` | `PARCIAL` | `NÃO EXECUTADO` | `INCONCLUSIVO`), gate duplo (`Especialidade` + `Implementação`) e pendências abertas (`SEC-001: PARTIAL`, `DAT-001: PARTIAL`, `INF/DOC-001: HOLD`).
- **Fronteira reservada:** Ficheiros YAML/CI nunca ampliam autoridade do agente sobre `git push`, produção, `secrets`, alterações/deploys em `firestore.rules`, Supabase Edge/RLS ou Render (passos 6–7 acima requerem aprovação humana explícita).
