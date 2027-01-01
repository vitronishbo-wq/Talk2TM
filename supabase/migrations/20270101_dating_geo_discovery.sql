-- ==============================================================================
-- Talk2TM — Descoberta por Proximidade Aproximada & Ranking Server-Side (FEAT-DAT-GEO-01)
-- - Armazena APENAS célula geohash grossa (4–5 chars ≈ 4.9 km – 39 km) e país/cidade.
--   NUNCA armazena latitude/longitude exatas nem PII textual (nome/bio/foto/email).
-- - Tabela protegida por RLS sem políticas públicas/anon/authenticated:
--   acesso exclusivo via service_role na Edge Function `dating-discovery`.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.dating_discovery_index (
  uid TEXT PRIMARY KEY CHECK (uid ~ '^[a-zA-Z0-9_-]{1,160}$'),
  country_code TEXT NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  city_key TEXT NOT NULL CHECK (char_length(city_key) BETWEEN 1 AND 120),
  geohash5 TEXT NULL CHECK (
    geohash5 IS NULL OR geohash5 ~ '^[0123456789bcdefghjkmnpqrstuvwxyz]{4,5}$'
  ),
  geohash4 TEXT GENERATED ALWAYS AS (
    CASE WHEN geohash5 IS NOT NULL THEN left(geohash5, 4) ELSE NULL END
  ) STORED,
  geohash3 TEXT GENERATED ALWAYS AS (
    CASE WHEN geohash5 IS NOT NULL THEN left(geohash5, 3) ELSE NULL END
  ) STORED,
  age SMALLINT NOT NULL CHECK (age BETWEEN 18 AND 100),
  gender TEXT NOT NULL CHECK (gender IN ('woman', 'man', 'non_binary')),
  seeking TEXT NOT NULL CHECK (seeking IN ('women', 'men', 'all')),
  intent TEXT NOT NULL CHECK (intent IN ('serious', 'meet_people', 'chat', 'unsure')),
  has_approved_photo BOOLEAN NOT NULL DEFAULT false,
  has_blur_preview BOOLEAN NOT NULL DEFAULT false,
  completeness_score SMALLINT NOT NULL DEFAULT 0 CHECK (completeness_score BETWEEN 0 AND 100),
  mood_tag TEXT NULL CHECK (
    mood_tag IS NULL OR mood_tag IN ('coffee_today', 'chat_only', 'walk', 'open_to_meet')
  ),
  mood_expires_at TIMESTAMPTZ NULL,
  discoverable BOOLEAN NOT NULL DEFAULT true,
  paused BOOLEAN NOT NULL DEFAULT false,
  suspended BOOLEAN NOT NULL DEFAULT false,
  adult_confirmed BOOLEAN NOT NULL DEFAULT true,
  profile_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  indexed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dating_discovery_mood_expiry_chk CHECK (
    mood_tag IS NULL OR mood_expires_at IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_dating_discovery_active_country_city
  ON public.dating_discovery_index (country_code, city_key, profile_updated_at DESC)
  WHERE discoverable = true AND paused = false AND suspended = false AND adult_confirmed = true;

CREATE INDEX IF NOT EXISTS idx_dating_discovery_active_geo4
  ON public.dating_discovery_index (geohash4, profile_updated_at DESC)
  WHERE discoverable = true AND paused = false AND suspended = false AND adult_confirmed = true
    AND geohash4 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dating_discovery_active_geo3
  ON public.dating_discovery_index (geohash3, profile_updated_at DESC)
  WHERE discoverable = true AND paused = false AND suspended = false AND adult_confirmed = true
    AND geohash3 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dating_discovery_active_recent
  ON public.dating_discovery_index (profile_updated_at DESC)
  WHERE discoverable = true AND paused = false AND suspended = false AND adult_confirmed = true;

ALTER TABLE public.dating_discovery_index ENABLE ROW LEVEL SECURITY;

-- Nenhuma política pública/autenticada é criada: apenas service_role acede à tabela.

CREATE OR REPLACE FUNCTION public.rank_dating_discovery_candidates(
  p_viewer_uid TEXT,
  p_viewer_gender TEXT,
  p_viewer_age INTEGER,
  p_viewer_country_code TEXT DEFAULT NULL,
  p_viewer_city_key TEXT DEFAULT NULL,
  p_viewer_geohash TEXT DEFAULT NULL,
  p_viewer_intent TEXT DEFAULT NULL,
  p_filter_min_age INTEGER DEFAULT 18,
  p_filter_max_age INTEGER DEFAULT 100,
  p_filter_seeking TEXT DEFAULT 'all',
  p_filter_country_code TEXT DEFAULT NULL,
  p_filter_city_key TEXT DEFAULT NULL,
  p_excluded_uids TEXT[] DEFAULT '{}',
  p_allow_widening BOOLEAN DEFAULT false,
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
  uid TEXT,
  country_code TEXT,
  city_key TEXT,
  proximity_band TEXT,
  rank_score INTEGER,
  profile_updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_safe_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 25), 50));
  v_min_age INTEGER := GREATEST(18, LEAST(COALESCE(p_filter_min_age, 18), 100));
  v_max_age INTEGER := GREATEST(v_min_age, LEAST(COALESCE(p_filter_max_age, 100), 100));
  v_target_age INTEGER;
  v_seeking TEXT := COALESCE(p_filter_seeking, 'all');
  v_viewer_country TEXT := NULLIF(upper(trim(COALESCE(p_viewer_country_code, ''))), '');
  v_viewer_city TEXT := NULLIF(lower(trim(COALESCE(p_viewer_city_key, ''))), '');
  v_filter_country TEXT := NULLIF(upper(trim(COALESCE(p_filter_country_code, ''))), '');
  v_filter_city TEXT := NULLIF(lower(trim(COALESCE(p_filter_city_key, ''))), '');
  v_viewer_geo TEXT := NULLIF(lower(trim(COALESCE(p_viewer_geohash, ''))), '');
  v_viewer_geo5 TEXT := NULL;
  v_viewer_geo4 TEXT := NULL;
  v_viewer_geo3 TEXT := NULL;
  v_excluded TEXT[] := COALESCE(p_excluded_uids, '{}');
BEGIN
  IF p_viewer_uid IS NULL OR p_viewer_uid !~ '^[a-zA-Z0-9_-]{1,160}$' THEN
    RAISE EXCEPTION 'invalid_viewer_uid';
  END IF;
  IF p_viewer_gender IS NULL OR p_viewer_gender NOT IN ('woman', 'man', 'non_binary') THEN
    RAISE EXCEPTION 'invalid_viewer_gender';
  END IF;
  IF v_seeking NOT IN ('women', 'men', 'all') THEN
    RAISE EXCEPTION 'invalid_filter_seeking';
  END IF;
  IF v_filter_country IS NOT NULL AND v_filter_country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'invalid_filter_country';
  END IF;
  IF v_viewer_country IS NOT NULL AND v_viewer_country !~ '^[A-Z]{2}$' THEN
    v_viewer_country := NULL;
  END IF;
  IF v_viewer_geo IS NOT NULL THEN
    IF v_viewer_geo !~ '^[0123456789bcdefghjkmnpqrstuvwxyz]{4,5}$' THEN
      RAISE EXCEPTION 'invalid_viewer_geohash';
    END IF;
    IF char_length(v_viewer_geo) = 5 THEN
      v_viewer_geo5 := v_viewer_geo;
    END IF;
    v_viewer_geo4 := left(v_viewer_geo, 4);
    v_viewer_geo3 := left(v_viewer_geo, 3);
  END IF;
  IF array_length(v_excluded, 1) > 2000 THEN
    v_excluded := v_excluded[1:2000];
  END IF;

  IF p_viewer_age IS NOT NULL AND p_viewer_age BETWEEN v_min_age AND v_max_age THEN
    v_target_age := p_viewer_age;
  ELSE
    v_target_age := round((v_min_age + v_max_age)::NUMERIC / 2.0)::INTEGER;
  END IF;

  RETURN QUERY
  WITH eligible AS (
    SELECT
      d.uid,
      d.country_code,
      d.city_key,
      d.geohash5,
      d.geohash4,
      d.geohash3,
      d.age,
      d.gender,
      d.seeking,
      d.intent,
      d.has_approved_photo,
      d.has_blur_preview,
      d.completeness_score,
      d.mood_tag,
      d.mood_expires_at,
      d.profile_updated_at,
      (
        d.age BETWEEN v_min_age AND v_max_age
        AND (
          v_seeking = 'all'
          OR (v_seeking = 'women' AND d.gender = 'woman')
          OR (v_seeking = 'men' AND d.gender = 'man')
        )
        AND (
          d.seeking = 'all'
          OR (d.seeking = 'women' AND p_viewer_gender = 'woman')
          OR (d.seeking = 'men' AND p_viewer_gender = 'man')
        )
        AND (v_filter_country IS NULL OR d.country_code = v_filter_country)
        AND (v_filter_city IS NULL OR d.city_key = v_filter_city)
      ) AS is_exact_match
    FROM public.dating_discovery_index d
    WHERE d.discoverable = true
      AND d.paused = false
      AND d.suspended = false
      AND d.adult_confirmed = true
      AND d.uid <> p_viewer_uid
      AND NOT (d.uid = ANY(v_excluded))
      AND (
        p_allow_widening = true
        OR (
          (v_filter_country IS NULL OR d.country_code = v_filter_country)
          AND (v_filter_city IS NULL OR d.city_key = v_filter_city)
          AND d.age BETWEEN v_min_age AND v_max_age
          AND (
            v_seeking = 'all'
            OR (v_seeking = 'women' AND d.gender = 'woman')
            OR (v_seeking = 'men' AND d.gender = 'man')
          )
          AND (
            d.seeking = 'all'
            OR (d.seeking = 'women' AND p_viewer_gender = 'woman')
            OR (d.seeking = 'men' AND p_viewer_gender = 'man')
          )
        )
      )
  ),
  scored AS (
    SELECT
      e.uid,
      e.country_code,
      e.city_key,
      CASE
        WHEN v_viewer_geo5 IS NOT NULL AND e.geohash5 = v_viewer_geo5 THEN 'nearby'
        WHEN v_viewer_geo4 IS NOT NULL AND e.geohash4 = v_viewer_geo4 THEN 'metro'
        WHEN v_viewer_geo3 IS NOT NULL AND e.geohash3 = v_viewer_geo3 THEN 'region'
        WHEN (v_filter_city IS NOT NULL AND e.city_key = v_filter_city)
          OR (v_viewer_city IS NOT NULL AND e.city_key = v_viewer_city) THEN 'same_city'
        WHEN (v_filter_country IS NOT NULL AND e.country_code = v_filter_country)
          OR (v_viewer_country IS NOT NULL AND e.country_code = v_viewer_country) THEN 'same_country'
        ELSE 'global'
      END AS proximity_band,
      (
        CASE WHEN e.is_exact_match THEN 1000000 ELSE 0 END
        + CASE WHEN e.has_approved_photo THEN 10000 ELSE 0 END
        + CASE WHEN e.has_approved_photo AND e.has_blur_preview THEN 50 ELSE 0 END
        + CASE
            WHEN v_viewer_geo5 IS NOT NULL AND e.geohash5 = v_viewer_geo5 THEN 900
            WHEN v_viewer_geo4 IS NOT NULL AND e.geohash4 = v_viewer_geo4 THEN 650
            WHEN v_viewer_geo3 IS NOT NULL AND e.geohash3 = v_viewer_geo3 THEN 420
            ELSE 0
          END
        + CASE
            WHEN v_filter_city IS NOT NULL AND e.city_key = v_filter_city THEN 500
            WHEN v_viewer_city IS NOT NULL AND e.city_key = v_viewer_city THEN 400
            ELSE 0
          END
        + CASE
            WHEN v_filter_country IS NOT NULL AND e.country_code = v_filter_country THEN 250
            WHEN v_viewer_country IS NOT NULL AND e.country_code = v_viewer_country THEN 180
            ELSE 0
          END
        + CASE WHEN v_seeking <> 'all' AND e.seeking <> 'all' THEN 120 ELSE 0 END
        + CASE WHEN p_viewer_intent IS NOT NULL AND e.intent = p_viewer_intent THEN 150 ELSE 0 END
        + GREATEST(0, 100 - abs(e.age - v_target_age) * 2)
        + round(e.completeness_score * 0.5)::INTEGER
        + CASE
            WHEN e.mood_tag IS NOT NULL AND e.mood_expires_at IS NOT NULL AND e.mood_expires_at > v_now
            THEN 20
            ELSE 0
          END
      )::INTEGER AS rank_score,
      e.profile_updated_at
    FROM eligible e
  )
  SELECT
    s.uid,
    s.country_code,
    s.city_key,
    s.proximity_band,
    s.rank_score,
    s.profile_updated_at
  FROM scored s
  ORDER BY s.rank_score DESC, s.profile_updated_at DESC
  LIMIT v_safe_limit;
END;
$$;

REVOKE ALL ON TABLE public.dating_discovery_index FROM PUBLIC;
REVOKE ALL ON TABLE public.dating_discovery_index FROM anon, authenticated;
GRANT ALL ON TABLE public.dating_discovery_index TO service_role;

REVOKE ALL ON FUNCTION public.rank_dating_discovery_candidates(
  TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT[], BOOLEAN, INTEGER
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rank_dating_discovery_candidates(
  TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT[], BOOLEAN, INTEGER
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rank_dating_discovery_candidates(
  TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT[], BOOLEAN, INTEGER
) TO service_role;
