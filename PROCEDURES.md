# ExamPro — Complete Setup, Question Upload & Launch Procedures

Follow these procedures in order to take ExamPro from source code to a live, production system.

---

## Phase 1: Create & Configure Supabase Backend

1. **Create a Supabase Project**
   - Sign in at [supabase.com](https://supabase.com) and create a new project.
   - Save your **Project Reference ID**, **Project URL** (`https://<ref>.supabase.co`), and **Anon Key** (found in **Project Settings -> API**).

2. **Run Database Schema & Security Migrations**
   - Option A (Supabase CLI):
     ```bash
     npx supabase login
     npx supabase link --project-ref <your-project-ref>
     npx supabase db push
     ```
   - Option B (Supabase Dashboard SQL Editor):
     - Open **SQL Editor** in Supabase and run `supabase/migrations/0001_initial_schema.sql`.
     - Then run `supabase/migrations/0002_rls_and_security.sql`.
     - Then run `supabase/migrations/0003_profile_backfill_and_grants.sql` (grants authenticated permissions and backfills profiles for any pre-existing auth users).
     - Run `0004_update_branding.sql`, `0005_service_role_grants.sql`, `0006_lock_exam_until_start_time.sql`, `0007_multi_file_uploads_and_images.sql` (enables multi-file & image uploads in `theory-scripts`), `0008_objective_answer_review.sql` (adds the post-submission objective answer review RPC), `0009_theory_storage_admin_read.sql` (ensures admin read access on `theory-scripts`), `0010_leaderboard_rpc.sql`, and `0011_equal_marks_leaderboard.sql` (ranks all students over equal total marks across all published exams in scope).
     - *(Optional)* Run `supabase/seed.sql` to populate sample subjects (`MTH-101`, `PHY-101`, `ENG-101`, `CSC-101`), sample classes, and 6 starter questions.

3. **Verify Private Storage Bucket**
   - In **Supabase Dashboard -> Storage**, confirm the private bucket `theory-scripts` exists (created automatically by `0002_rls_and_security.sql`) with **Public** turned **OFF**.

4. **Deploy the 7 Edge Functions**
   Run these commands from the project root (`c:\Users\user\Desktop\EXAM APP`):
   ```bash
   npx supabase functions deploy start-exam-attempt
   npx supabase functions deploy save-answer
   npx supabase functions deploy log-violation
   npx supabase functions deploy submit-exam
   npx supabase functions deploy grade-submission
   npx supabase functions deploy admin-get-scripts
   npx supabase functions deploy admin-manage-users
   ```

---

## Phase 2: Create Your First Administrator / Tutor Account

Self-registration always creates a `student` account to prevent privilege escalation. Promote your first admin account once:

1. Start the app locally (see Phase 3) and register an account at `/register` (or create one under **Supabase -> Authentication -> Users -> Add user**).
2. Run this SQL in the **Supabase SQL Editor** (replace the email with yours):
   ```sql
   UPDATE auth.users
   SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
   WHERE email = 'admin@yourcentre.com';

   UPDATE public.profiles
   SET role = 'admin', full_name = 'Centre Administrator'
   WHERE email = 'admin@yourcentre.com';
   ```
3. Sign in at `/login` — you will be redirected to `/admin`.

---

## Phase 3: Local Environment Setup & Verification

1. Create `.env` from `.env.example`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Edit `.env` with your Supabase Project URL and Anon Key:
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>
   ```
3. Start the development server:
   ```powershell
   npm run dev
   ```
4. Run automated checks before deploying:
   ```powershell
   npm test
   npm run lint
   npm run build
   ```

---

## Phase 4: Upload Your Own Questions & Set Up Academic Structure

1. **Create Subjects & Classes**
   - Sign in as Admin (`/admin`).
   - Go to **Subjects** (`/admin/subjects`) and create your subjects with unique codes (e.g., `MTH-101`, `BIO-201`).
   - Go to **Classes** (`/admin/classes`) and create cohorts (e.g., `SS3 Science A`).
   - Go to **Students** (`/admin/students`) to provision student accounts and assign them to classes.

2. **Upload Questions Yourself (Bulk Import or Single Entry)**
   - Go to **Question Bank** (`/admin/questions`).
   - **Option A — Bulk Upload (Recommended for large question sets)**:
     1. Click **Bulk Upload Questions**.
     2. Click **Excel (.xlsx)** or **CSV (.csv)** to download the formatted template (`exampro-questions-template.xlsx`).
     3. Fill in your questions using these columns:
        - `subject_code`: Must match a Subject code (e.g., `MTH-101`), or leave blank if you choose a Fallback Subject in the upload dialog.
        - `class_name`: Optional exact Class name (leave blank for all classes).
        - `question_type`: One of `mcq`, `true_false`, `fill_blank`, `multi_select`, `short_answer`, `theory`.
        - `prompt`: The question text.
        - `option_a`, `option_b`, `option_c`, `option_d`: Options for `mcq` and `multi_select`.
        - `correct_answer`:
          - For `mcq`: `a`, `b`, `c`, or `d`
          - For `true_false`: `true` or `false`
          - For `multi_select`: comma-separated letters, e.g., `a,c`
          - For `fill_blank`: comma-separated accepted answers, e.g., `SELECT,select`
          - For `short_answer` / `theory`: marking rubric notes for tutors
        - `marks`: Positive number (e.g., `2`, `10`).
        - `difficulty`: `easy`, `medium`, or `hard`.
        - `allow_file_upload`: `true` or `false` (for `theory` PDF/DOC/DOCX and multi-image uploads).
        - `explanation`: Optional explanation.
     4. Upload the file in the modal, review the **Valid Ready** preview and fix any flagged row errors, then click **Import N Questions**.
   - **Option B — Individual Question Editor**: Click **Add Question** to create or edit questions one at a time.

---

## Phase 5: End-to-End Examination Workflow Test

1. **Create & Publish Examination (Admin)**
   - Go to **Examinations** (`/admin/examinations`) -> **Create Examination**.
   - Set Title, Subject, Class, Duration, Pass Mark, Start/End Window, Randomization, and **Strict Lockdown Settings** (max violations, auto-submit/flag, fullscreen, copy/paste block, optional SEB).
   - Click **Questions** on the exam card, check the questions to include, and save (total marks updates automatically).
   - Click **Publish**.

2. **Take Examination (Student)**
   - Sign in with a student account enrolled in that class -> **Examinations** -> **Start Examination**.
   - Confirm server countdown timer, auto-save status, question navigation, rich-text theory editor, and PDF/DOC/DOCX or multi-image upload.
   - Submit the examination (or test lockdown violation/timer expiry).

3. **Grade & Publish Results (Admin)**
   - Go to **Grading** (`/admin/grading`), verify objective auto-scores, award marks and feedback on subjective/theory answers, download/view uploaded scripts, and click **Finalize & Publish**.
   - Go to **Results** (`/admin/results`) to export **Excel (`.xlsx`)** or **PDF (`.pdf`)** reports.

---

## Phase 6: Deploy to Vercel

1. Push your code to GitHub / GitLab / Bitbucket.
2. Import the repository in [vercel.com](https://vercel.com) (Framework Preset: **Vite**).
3. Add Environment Variables in Vercel:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy.
5. In **Supabase Dashboard -> Authentication -> URL Configuration**, add your production Vercel URL (`https://your-project.vercel.app/**`) to **Redirect URLs** and set **Site URL** to `https://your-project.vercel.app`.
