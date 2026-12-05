-- ==============================================================================
-- Talk2TM — Supabase Storage (Plano Free) + Guardião de Quotas (850 MB) + Anti-Pausa
-- Região recomendada no painel Supabase:
--   eu-west-2 (Londres) ou eu-central-1 (Frankfurt) — menor latência para Angola (WACS/Equiano).
-- ==============================================================================

-- 1. Bucket público com cache Cloudflare CDN sem listagem anónima de diretório
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'talk2tm-media',
  'talk2tm-media',
  true,
  204800,
  ARRAY['image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Nota de segurança sobre storage.objects:
-- Não criamos políticas de INSERT/UPDATE/DELETE para anon ou authenticated nem SELECT de listagem.
-- Escritas e eliminações ocorrem exclusivamente via Edge Function (service_role + Firebase ID Token).
-- A leitura pública directa por URL exacta (/storage/v1/object/public/talk2tm-media/datingPhotos/{uid}/{versionId}.webp)
-- utiliza capability URLs não-enumeráveis com cache imutável na CDN Cloudflare.

-- 2. Registo leve de ficheiros ativos (1 registo por UID) para controlo real de espaço e órfãos
CREATE TABLE IF NOT EXISTS public.photo_assets (
  uid TEXT PRIMARY KEY CHECK (uid ~ '^[a-zA-Z0-9_-]{1,160}$'),
  object_path TEXT NOT NULL CHECK (object_path ~ '^datingPhotos/[a-zA-Z0-9_-]{1,160}/[a-zA-Z0-9_-]{6,64}\.webp$'),
  version_id TEXT NOT NULL CHECK (length(version_id) BETWEEN 6 AND 64),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 204800),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Estado agregado global (bloqueio preventivo aos 850 MB = 891.289.600 bytes)
CREATE TABLE IF NOT EXISTS public.storage_service_state (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  quota_limit_bytes BIGINT NOT NULL DEFAULT 891289600,
  total_bytes BIGINT NOT NULL DEFAULT 0 CHECK (total_bytes >= 0),
  asset_count INTEGER NOT NULL DEFAULT 0 CHECK (asset_count >= 0),
  last_keepalive_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.storage_service_state (id, quota_limit_bytes, total_bytes, asset_count)
VALUES (1, 891289600, 0, 0)
ON CONFLICT (id) DO NOTHING;

-- RLS estrito: bloqueia totalmente anon e authenticated; apenas service_role acede via Edge Function
ALTER TABLE public.photo_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_service_state ENABLE ROW LEVEL SECURITY;

-- 4. Recálculo transacional automático de total_bytes e asset_count
CREATE OR REPLACE FUNCTION public.sync_storage_service_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.storage_service_state (id, quota_limit_bytes, total_bytes, asset_count, updated_at)
  SELECT
    1,
    891289600,
    COALESCE(SUM(byte_size), 0)::BIGINT,
    COUNT(*)::INTEGER,
    now()
  FROM public.photo_assets
  ON CONFLICT (id) DO UPDATE SET
    total_bytes = EXCLUDED.total_bytes,
    asset_count = EXCLUDED.asset_count,
    updated_at = now();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_storage_service_state ON public.photo_assets;
CREATE TRIGGER trg_sync_storage_service_state
AFTER INSERT OR UPDATE OR DELETE ON public.photo_assets
FOR EACH STATEMENT
EXECUTE FUNCTION public.sync_storage_service_state();

-- 5. RPC para keepalive agendado (2x/semana) evitando pausa de 7 dias no plano Free
CREATE OR REPLACE FUNCTION public.ping_storage_keepalive()
RETURNS TABLE (
  total_bytes BIGINT,
  asset_count INTEGER,
  quota_limit_bytes BIGINT,
  last_keepalive_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.storage_service_state
  SET last_keepalive_at = now()
  WHERE id = 1;

  RETURN QUERY
  SELECT
    s.total_bytes,
    s.asset_count,
    s.quota_limit_bytes,
    s.last_keepalive_at
  FROM public.storage_service_state s
  WHERE s.id = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.ping_storage_keepalive() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ping_storage_keepalive() TO service_role;
