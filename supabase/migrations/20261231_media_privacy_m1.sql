-- ==============================================================================
-- Talk2TM — Privacidade & Ciclo de Vida de Mídia (Fase M1, aditiva)
-- - Fila durável de limpeza (storage_cleanup_queue) para eliminar órfãos
--   quando storage.remove() falha ou sofre timeout em substituição, remoção,
--   rollback, moderação ou Hard Delete.
-- - Índice em relay_objects (sender_uid) para purga rápida de conta apagada.
-- - Zero quebra em photo_assets, relay_objects ou clientes existentes.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.storage_cleanup_queue (
  object_path TEXT PRIMARY KEY,
  bucket_id TEXT NOT NULL CHECK (bucket_id IN ('talk2tm-media', 'talk2tm-relay')),
  owner_uid TEXT NOT NULL CHECK (owner_uid ~ '^[a-zA-Z0-9_-]{1,160}$'),
  reason TEXT NOT NULL CHECK (reason IN ('replaced', 'deleted', 'rollback', 'account_deleted', 'moderation')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_queue_retry
  ON public.storage_cleanup_queue (next_retry_at);

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_queue_owner
  ON public.storage_cleanup_queue (owner_uid);

-- RLS estrito: bloqueia totalmente anon e authenticated; apenas service_role via Edge Function
ALTER TABLE public.storage_cleanup_queue ENABLE ROW LEVEL SECURITY;

-- Índice complementar para purga eficiente de objetos relay do remetente no Hard Delete
CREATE INDEX IF NOT EXISTS idx_relay_objects_sender
  ON public.relay_objects (sender_uid, transfer_id);
