-- ==============================================================================
-- Talk2TM — Rate Limit Persistente para Verificação de Check-in (SEC-001-F07)
-- Tabela estritamente protegida por RLS (acesso exclusivo via service_role na
-- Edge Function activity-checkin) + RPCs atómicas para evitar corridas.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.activity_checkin_attempts (
  uid TEXT NOT NULL CHECK (uid ~ '^[a-zA-Z0-9_-]{1,160}$'),
  activity_id TEXT NOT NULL CHECK (activity_id ~ '^[a-zA-Z0-9_-]{4,160}$'),
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (uid, activity_id)
);

CREATE INDEX IF NOT EXISTS idx_activity_checkin_attempts_locked_until
  ON public.activity_checkin_attempts (locked_until)
  WHERE locked_until IS NOT NULL;

ALTER TABLE public.activity_checkin_attempts ENABLE ROW LEVEL SECURITY;

-- Nenhuma política pública/autenticada é criada: apenas service_role acede à tabela.

CREATE OR REPLACE FUNCTION public.record_activity_checkin_failure(
  p_uid TEXT,
  p_activity_id TEXT,
  p_window_seconds INTEGER DEFAULT 900,
  p_soft_lock_attempts INTEGER DEFAULT 5,
  p_soft_lock_seconds INTEGER DEFAULT 60,
  p_hard_lock_attempts INTEGER DEFAULT 8,
  p_hard_lock_seconds INTEGER DEFAULT 300
)
RETURNS TABLE (
  failed_count INTEGER,
  locked_until TIMESTAMPTZ,
  retry_after_sec INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_window_start TIMESTAMPTZ;
  v_prev_count INTEGER;
  v_prev_locked TIMESTAMPTZ;
  v_new_count INTEGER;
  v_new_locked TIMESTAMPTZ := NULL;
  v_retry_sec INTEGER := 0;
  v_safe_window INTEGER := GREATEST(60, LEAST(COALESCE(p_window_seconds, 900), 86400));
  v_safe_soft_attempts INTEGER := GREATEST(1, COALESCE(p_soft_lock_attempts, 5));
  v_safe_soft_seconds INTEGER := GREATEST(10, COALESCE(p_soft_lock_seconds, 60));
  v_safe_hard_attempts INTEGER := GREATEST(v_safe_soft_attempts, COALESCE(p_hard_lock_attempts, 8));
  v_safe_hard_seconds INTEGER := GREATEST(v_safe_soft_seconds, COALESCE(p_hard_lock_seconds, 300));
BEGIN
  IF p_uid IS NULL OR p_uid !~ '^[a-zA-Z0-9_-]{1,160}$' THEN
    RAISE EXCEPTION 'invalid_uid';
  END IF;
  IF p_activity_id IS NULL OR p_activity_id !~ '^[a-zA-Z0-9_-]{4,160}$' THEN
    RAISE EXCEPTION 'invalid_activity_id';
  END IF;

  INSERT INTO public.activity_checkin_attempts (uid, activity_id, failed_count, window_started_at, locked_until, updated_at)
  VALUES (p_uid, p_activity_id, 0, v_now, NULL, v_now)
  ON CONFLICT (uid, activity_id) DO NOTHING;

  SELECT a.failed_count, a.window_started_at, a.locked_until
  INTO v_prev_count, v_window_start, v_prev_locked
  FROM public.activity_checkin_attempts a
  WHERE a.uid = p_uid AND a.activity_id = p_activity_id
  FOR UPDATE;

  -- Se já estiver bloqueado neste instante, preserva o bloqueio existente.
  IF v_prev_locked IS NOT NULL AND v_prev_locked > v_now THEN
    v_retry_sec := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_prev_locked - v_now)))::INTEGER);
    RETURN QUERY SELECT v_prev_count, v_prev_locked, v_retry_sec;
    RETURN;
  END IF;

  -- Reinicia a janela quando já expirou.
  IF v_window_start < (v_now - make_interval(secs => v_safe_window)) THEN
    v_new_count := 1;
    v_window_start := v_now;
  ELSE
    v_new_count := v_prev_count + 1;
  END IF;

  IF v_new_count >= v_safe_hard_attempts THEN
    v_new_locked := v_now + make_interval(secs => v_safe_hard_seconds);
    v_retry_sec := v_safe_hard_seconds;
  ELSIF v_new_count >= v_safe_soft_attempts THEN
    v_new_locked := v_now + make_interval(secs => v_safe_soft_seconds);
    v_retry_sec := v_safe_soft_seconds;
  END IF;

  UPDATE public.activity_checkin_attempts
  SET failed_count = v_new_count,
      window_started_at = v_window_start,
      locked_until = v_new_locked,
      updated_at = v_now
  WHERE uid = p_uid AND activity_id = p_activity_id;

  RETURN QUERY SELECT v_new_count, v_new_locked, v_retry_sec;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_activity_checkin_attempts(
  p_uid TEXT,
  p_activity_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_uid IS NULL OR p_uid !~ '^[a-zA-Z0-9_-]{1,160}$' THEN
    RAISE EXCEPTION 'invalid_uid';
  END IF;
  IF p_activity_id IS NULL OR p_activity_id !~ '^[a-zA-Z0-9_-]{4,160}$' THEN
    RAISE EXCEPTION 'invalid_activity_id';
  END IF;

  DELETE FROM public.activity_checkin_attempts
  WHERE uid = p_uid AND activity_id = p_activity_id;
END;
$$;

REVOKE ALL ON TABLE public.activity_checkin_attempts FROM PUBLIC;
REVOKE ALL ON TABLE public.activity_checkin_attempts FROM anon, authenticated;
GRANT ALL ON TABLE public.activity_checkin_attempts TO service_role;

REVOKE ALL ON FUNCTION public.record_activity_checkin_failure(TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_activity_checkin_failure(TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_activity_checkin_failure(TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.reset_activity_checkin_attempts(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_activity_checkin_attempts(TEXT, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_activity_checkin_attempts(TEXT, TEXT) TO service_role;
