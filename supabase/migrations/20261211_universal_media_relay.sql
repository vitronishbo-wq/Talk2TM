-- ==============================================================================
-- Talk2TM — Universal Media Engine Relay Efêmero Cifrado (Plano Free Zero-Cost)
-- Bucket privado (zero URL pública) + Guardião Dual (850 MB Storage + 4.25 GB Egress/mês)
-- + Limpeza oportunista sem cron pago + Burn-after-ACK
-- ==============================================================================

-- 1. Bucket estritamente privado para chunks opacos AES-GCM (máx. 512 KB por chunk)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'talk2tm-relay',
  'talk2tm-relay',
  false,
  524288,
  ARRAY['application/octet-stream']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Ledger efémero de chunks cifrados (apenas service_role acede via Edge Function)
CREATE TABLE IF NOT EXISTS public.relay_objects (
  transfer_id TEXT NOT NULL CHECK (transfer_id ~ '^[a-zA-Z0-9_-]{4,160}$'),
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0 AND chunk_index < 64),
  total_chunks INTEGER NOT NULL CHECK (total_chunks >= 1 AND total_chunks <= 64),
  sender_uid TEXT NOT NULL CHECK (sender_uid ~ '^[a-zA-Z0-9_-]{1,160}$'),
  recipient_uid TEXT NOT NULL CHECK (recipient_uid ~ '^[a-zA-Z0-9_-]{1,160}$' AND recipient_uid <> sender_uid),
  object_path TEXT NOT NULL UNIQUE,
  iv_hex TEXT NOT NULL CHECK (iv_hex ~ '^[a-f0-9]{24}$'),
  sha256_hex TEXT NOT NULL CHECK (sha256_hex ~ '^[a-f0-9]{64}$'),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 524288),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (transfer_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_relay_objects_expires_at ON public.relay_objects (expires_at);
CREATE INDEX IF NOT EXISTS idx_relay_objects_recipient ON public.relay_objects (recipient_uid, transfer_id);

-- 3. Contador mensal de Uncached Egress (bloqueio preventivo aos 85% de 5 GB = 4.25 GB)
CREATE TABLE IF NOT EXISTS public.relay_egress_ledger (
  month_key TEXT PRIMARY KEY CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  egress_bytes BIGINT NOT NULL DEFAULT 0 CHECK (egress_bytes >= 0),
  egress_limit_bytes BIGINT NOT NULL DEFAULT 4563402752,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.relay_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relay_egress_ledger ENABLE ROW LEVEL SECURITY;

-- 4. Unifica soma global de Storage (photo_assets + relay_objects) contra teto de 850 MB
CREATE OR REPLACE FUNCTION public.sync_storage_service_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_photo_bytes BIGINT := 0;
  v_photo_count INTEGER := 0;
  v_relay_bytes BIGINT := 0;
  v_relay_count INTEGER := 0;
BEGIN
  SELECT COALESCE(SUM(byte_size), 0)::BIGINT, COUNT(*)::INTEGER
  INTO v_photo_bytes, v_photo_count
  FROM public.photo_assets;

  SELECT COALESCE(SUM(byte_size), 0)::BIGINT, COUNT(*)::INTEGER
  INTO v_relay_bytes, v_relay_count
  FROM public.relay_objects;

  INSERT INTO public.storage_service_state (id, quota_limit_bytes, total_bytes, asset_count, updated_at)
  VALUES (
    1,
    891289600,
    v_photo_bytes + v_relay_bytes,
    v_photo_count + v_relay_count,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    total_bytes = EXCLUDED.total_bytes,
    asset_count = EXCLUDED.asset_count,
    updated_at = now();

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_storage_service_state_relay ON public.relay_objects;
CREATE TRIGGER trg_sync_storage_service_state_relay
AFTER INSERT OR UPDATE OR DELETE ON public.relay_objects
FOR EACH STATEMENT
EXECUTE FUNCTION public.sync_storage_service_state();

-- 5. RPC atómica para contabilizar egress mensal sem race conditions
CREATE OR REPLACE FUNCTION public.record_relay_egress(p_month_key TEXT, p_bytes BIGINT)
RETURNS TABLE (
  egress_bytes BIGINT,
  egress_limit_bytes BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.relay_egress_ledger (month_key, egress_bytes, updated_at)
  VALUES (p_month_key, GREATEST(0, p_bytes), now())
  ON CONFLICT (month_key) DO UPDATE SET
    egress_bytes = public.relay_egress_ledger.egress_bytes + GREATEST(0, p_bytes),
    updated_at = now();

  RETURN QUERY
  SELECT l.egress_bytes, l.egress_limit_bytes
  FROM public.relay_egress_ledger l
  WHERE l.month_key = p_month_key;
END;
$$;

REVOKE ALL ON FUNCTION public.record_relay_egress(TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_relay_egress(TEXT, BIGINT) TO service_role;
