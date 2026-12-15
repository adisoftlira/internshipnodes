BEGIN;

ALTER TABLE public.media_assets
  ADD COLUMN IF NOT EXISTS media_kind text NOT NULL DEFAULT 'image' CHECK (media_kind IN ('image', 'video')),
  ADD COLUMN IF NOT EXISTS duration_seconds numeric(6,2),
  ADD COLUMN IF NOT EXISTS poster_asset_id uuid REFERENCES public.media_assets(id) ON DELETE SET NULL;

ALTER TABLE public.media_assets DROP CONSTRAINT IF EXISTS media_assets_content_type_check;
ALTER TABLE public.media_assets ADD CONSTRAINT media_assets_content_type_check CHECK (content_type IN ('image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm'));
ALTER TABLE public.media_assets DROP CONSTRAINT IF EXISTS media_assets_size_bytes_check;
ALTER TABLE public.media_assets ADD CONSTRAINT media_assets_size_bytes_check CHECK (size_bytes > 0 AND size_bytes <= 52428800);
ALTER TABLE public.media_assets ADD CONSTRAINT media_assets_duration_seconds_check CHECK (duration_seconds IS NULL OR (duration_seconds > 0 AND duration_seconds <= 10));

UPDATE public.media_assets SET media_kind = CASE WHEN content_type LIKE 'video/%' THEN 'video' ELSE 'image' END WHERE media_kind = 'image';
CREATE INDEX IF NOT EXISTS media_assets_kind_idx ON public.media_assets (media_kind, status, created_at DESC);
COMMENT ON COLUMN public.media_assets.media_kind IS 'Safe rendering class; image includes static and animated image formats.';
COMMENT ON COLUMN public.media_assets.duration_seconds IS 'Validated short-video duration, in seconds; null for images or containers without a parsed duration.';

COMMIT;
