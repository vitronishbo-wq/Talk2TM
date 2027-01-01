# Talk2TM — Configuração Supabase Storage (Plano Free)

1. **Criar projecto Supabase (Plano Free — sem cartão de crédito)**
   - **Região recomendada:** `eu-west-2` (**Londres**) ou `eu-central-1` (**Frankfurt**) para menor latência de ida e volta a partir de Angola (rotas WACS / Equiano / SAT-3).

2. **Migrações SQL automáticas no `push` (`main`)**
   - Todas as migrações em `supabase/migrations/*.sql` (incluindo `20261204_photo_storage_quota.sql`, `20261211_universal_media_relay.sql` e `20261230_activity_checkin_ratelimit.sql`) são aplicadas **automaticamente** via `supabase db push` em `.github/workflows/supabase-deploy.yml` ao efetuar `push` em `main`.
   - Cria/valida o bucket `talk2tm-media` (máx. 200 KB, apenas `image/webp`), o relay efémero e o guardião preventivo de quotas/rate limit em Postgres.

3. **Configurar Secrets da Edge Function (Painel Supabase > Edge Functions > Secrets)**
   *(O painel Supabase já injeta `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` automaticamente e não aceita segredos personalizados com prefixo `SUPABASE_`.)*
   - `PHOTO_STORAGE_BUCKET=talk2tm-media`
   - `PROJECT_REGION=eu-west-2` *(ou `eu-central-1`)*
   - `KEEPALIVE_TOKEN` *(string aleatória longa partilhada apenas com GitHub Actions Secrets)*
   - `FIREBASE_PROJECT_ID=gen-lang-client-0618196986`
   - `ADMIN_EMAIL=vitronis.hbo@gmail.com`

4. **Deploy automático de Migrations & Edge Functions via GitHub Actions (`.github/workflows/supabase-deploy.yml`)**
   - Em GitHub Repository Secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF` *(ou `SUPABASE_URL` / `VITE_PHOTO_STORAGE_ENDPOINT`)* e `SUPABASE_DB_PASSWORD` *(ou `SUPABASE_DB_URL`)*.
   - Ao fazer `push` em `main`, o workflow valida e executa automaticamente `supabase db push` + `supabase functions deploy` (`activity-checkin` e `dating-photo`) com `--no-verify-jwt --use-api --yes`.

5. **Configurar variáveis no Frontend / Render / Keepalive**
   - Em `.env.local` / GitHub Secrets / Render Environment: `VITE_PHOTO_STORAGE_ENDPOINT=https://<PROJECT_REF>.supabase.co/functions/v1/dating-photo`
   - Em GitHub Repository Secrets (para `.github/workflows/supabase-keepalive.yml`): `VITE_PHOTO_STORAGE_ENDPOINT` e `SUPABASE_KEEPALIVE_TOKEN` *(ou `KEEPALIVE_TOKEN`)*.
