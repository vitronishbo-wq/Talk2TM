-- ==============================================================================
-- Talk2TM — Verificação por Selfie Guiada / Liveness Zero-Cost (FEAT-SEC-LIVENESS-01)
-- - Bucket privado `talk2tm-liveness` (máx. 200 KB, apenas `image/webp`, zero URL público).
-- - Política Burn-After-Review: ao aprovar/rejeitar, a Edge Function `liveness-verify`
--   remove imediatamente o ficheiro do Storage e limpa `storage_path = NULL`.
-- - Tabela estritamente protegida por RLS (acesso exclusivo via `service_role`).
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'talk2tm-liveness',
  'talk2tm-liveness',
  false,
  204800,
  ARRAY['image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 204800,
    allowed_mime_types = ARRAY['image/webp'];

CREATE TABLE IF NOT EXISTS public.liveness_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uid TEXT NOT NULL CHECK (uid ~ '^[a-zA-Z0-9_-]{1,160}$'),
  status TEXT NOT NULL CHECK (
    status IN ('challenge_issued', 'pending_review', 'approved', 'rejected', 'expired')
  ),
  challenge_pose TEXT NOT NULL CHECK (
    challenge_pose IN ('turn_left', 'turn_right', 'smile', 'thumbs_up')
  ),
  storage_path TEXT NULL CHECK (storage_path IS NULL OR char_length(storage_path) BETWEEN 5 AND 300),
  mime_type TEXT NULL CHECK (mime_type IS NULL OR mime_type = 'image/webp'),
  byte_size INTEGER NULL CHECK (byte_size IS NULL OR (byte_size > 0 AND byte_size <= 204800)),
  challenge_expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ NULL,
  decided_at TIMESTAMPTZ NULL,
  decided_by_uid TEXT NULL CHECK (decided_by_uid IS NULL OR decided_by_uid ~ '^[a-zA-Z0-9_-]{1,160}$'),
  review_note TEXT NULL CHECK (review_note IS NULL OR char_length(review_note) <= 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_liveness_verifications_queue
  ON public.liveness_verifications (status, submitted_at ASC)
  WHERE status = 'pending_review';

CREATE INDEX IF NOT EXISTS idx_liveness_verifications_uid_recent
  ON public.liveness_verifications (uid, created_at DESC);

ALTER TABLE public.liveness_verifications ENABLE ROW LEVEL SECURITY;

-- Nenhuma política pública/autenticada é criada: apenas service_role acede à tabela.

REVOKE ALL ON TABLE public.liveness_verifications FROM PUBLIC;
REVOKE ALL ON TABLE public.liveness_verifications FROM anon, authenticated;
GRANT ALL ON TABLE public.liveness_verifications TO service_role;
