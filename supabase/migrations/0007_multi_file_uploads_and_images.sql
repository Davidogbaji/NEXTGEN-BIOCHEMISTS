-- ============================================================================
-- NEXTGEN BIOCHEMISTS Multi-File & Image Upload Support
-- (0007_multi_file_uploads_and_images.sql)
-- Ensures the private theory-scripts bucket exists and allows PDF, DOC, DOCX,
-- and multiple image formats (JPG, PNG, WEBP, GIF, HEIC, HEIF, BMP).
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'theory-scripts',
  'theory-scripts',
  false,
  10485760, -- 10 MB per file
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'image/bmp'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
