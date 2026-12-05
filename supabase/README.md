# Talk2TM — Configuração Supabase Storage (Plano Free)

1. **Criar projecto Supabase (Plano Free — sem cartão de crédito)**
   - **Região recomendada:** `eu-west-2` (**Londres**) ou `eu-central-1` (**Frankfurt**) para menor latência de ida e volta a partir de Angola (rotas WACS / Equiano / SAT-3).

2. **Aplicar migração SQL**
   - Execute `supabase/migrations/20261204_photo_storage_quota.sql` no SQL Editor do painel Supabase (ou via `supabase db push`).
   - Cria o bucket `talk2tm-media` (máx. 200 KB, apenas `image/webp`) e o guardião preventivo de quotas em Postgres (tecto **850 MB**).

3. **Configurar Secrets da Edge Function (Painel Supabase > Edge Functions > Secrets)**
   - `SUPABASE_URL` *(Project URL)*
   - `SUPABASE_SERVICE_ROLE_KEY` *(Chave privada — nunca usar no frontend)*
   - `SUPABASE_STORAGE_BUCKET=talk2tm-media`
   - `FIREBASE_PROJECT_ID=gen-lang-client-0618196986`
   - `ADMIN_EMAIL=vitronis.hbo@gmail.com`
   - `SUPABASE_REGION=eu-west-2` *(ou `eu-central-1`)*
   - `SUPABASE_KEEPALIVE_TOKEN` *(string aleatória longa partilhada apenas com GitHub Actions Secrets)*

4. **Fazer deploy da Edge Function**
   - `supabase functions deploy dating-photo`

5. **Configurar variáveis no Frontend / GitHub Actions**
   - Em `.env.local` / GitHub Secrets / Render Environment: `VITE_PHOTO_STORAGE_ENDPOINT=https://<PROJECT_REF>.supabase.co/functions/v1/dating-photo`
   - Em GitHub Repository Secrets (para o workflow `supabase-keepalive.yml`): `VITE_PHOTO_STORAGE_ENDPOINT` e `SUPABASE_KEEPALIVE_TOKEN`
