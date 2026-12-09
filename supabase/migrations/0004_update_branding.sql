-- ============================================================================
-- NEXTGEN BIOCHEMISTS Branding Update (0004_update_branding.sql)
-- ============================================================================

ALTER TABLE public.institution_settings
  ALTER COLUMN centre_name SET DEFAULT 'Nextgen Biochemists',
  ALTER COLUMN support_email SET DEFAULT 'admin@nextgenbiochemists.edu';

UPDATE public.institution_settings
SET
  centre_name = 'Nextgen Biochemists',
  support_email = CASE
    WHEN support_email = 'admin@exampro.edu' THEN 'admin@nextgenbiochemists.edu'
    ELSE support_email
  END
WHERE centre_name = 'ExamPro Tutorial Centre';
