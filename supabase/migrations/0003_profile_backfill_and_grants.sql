-- ============================================================================
-- ExamPro Profile Self-Heal, Backfill & Authenticated Grants
-- (0003_profile_backfill_and_grants.sql)
-- ============================================================================

-- Ensure authenticated role has table/schema privileges (RLS still enforces row access)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- Backfill profiles for any auth.users created before triggers were installed
INSERT INTO public.profiles (id, email, full_name, role, student_code)
SELECT
  u.id,
  COALESCE(u.email, u.id::text || '@unknown.local'),
  COALESCE(NULLIF(TRIM(u.raw_user_meta_data ->> 'full_name'), ''), split_part(COALESCE(u.email, 'user'), '@', 1)),
  CASE
    WHEN (u.raw_app_meta_data ->> 'role') = 'admin' THEN 'admin'
    ELSE 'student'
  END,
  NULLIF(TRIM(u.raw_user_meta_data ->> 'student_code'), '')
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL;

-- Prevent self-insert of admin role via client API
CREATE OR REPLACE FUNCTION public.guard_profile_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id <> auth.uid() THEN
    RAISE EXCEPTION 'Cannot create profile for another user';
  END IF;

  NEW.role := 'student';
  NEW.is_active := true;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_insert ON public.profiles;
CREATE TRIGGER trg_guard_profile_insert
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_insert();

DROP POLICY IF EXISTS "Users can insert own student profile if missing" ON public.profiles;
CREATE POLICY "Users can insert own student profile if missing"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (id = auth.uid() AND role = 'student');
