-- ============================================================================
-- NEXTGEN BIOCHEMISTS Storage Admin Read Policy Guarantee
-- (0009_theory_storage_admin_read.sql)
-- ============================================================================

DROP POLICY IF EXISTS "Admins read all theory scripts" ON storage.objects;
CREATE POLICY "Admins read all theory scripts"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'theory-scripts' AND public.is_admin());
