# ExamPro — Online Examination and Assessment System

A full-stack, production-ready Online Examination and Assessment platform built for private tutorial centres using **React + TypeScript + Tailwind CSS**, **Supabase (PostgreSQL, Auth, Storage, Edge Functions)**, and **Vercel**.

---

## Key Features

### Administrator / Tutor Portal
- **Dashboard**: Total students, subjects, examinations, active exams, pending grading queue, completed exams, and recent submission activities.
- **Students & Classes**: Provision student/tutor accounts, suspend/activate accounts, organize cohorts, and manage class enrollments.
- **Subjects & Question Bank**: Full CRUD across **6 question types** — Multiple-choice (`mcq`), True/False (`true_false`), Fill-in-the-gap (`fill_blank`), Multiple-select (`multi_select`), Short-answer (`short_answer`), and Long Theory (`theory`) with configurable marks and marking rubrics.
- **Examinations**: Configure duration, pass mark, start/end windows, attempt limits, question/option randomization, result publication policy, publish/close/delete lifecycle, and assign/manage questions.
- **Strict Examination Lockdown Mode**: Configure max violations, auto-submit vs. flag action, fullscreen requirement, right-click & copy/paste restrictions, and optional **Safe Exam Browser (SEB)** integration (with `.seb` config file download).
- **Submissions & Grading**: Monitor active attempts, review violation timelines, auto-mark objective questions on the backend, manually grade subjective/theory answers, preview/download private student script uploads (PDF/DOC/DOCX), award marks & tutor feedback, and publish results.
- **Results & Reports**: Calculate total score, percentage, letter grade, and pass/fail status; publish individually or in bulk; export to **Excel (`.xlsx`)** and **PDF (`.pdf`)**; inspect performance analytics and security audit trails.

### Student Portal & Examination Engine
- **Secure Authentication**: Role-based login, student registration, password reset, and protected routes.
- **Server-Synced Countdown Timer**: Anchored to server timestamps (`server_deadline` + `server_time` offset), persisting across refreshes and immune to local computer clock tampering, with **10, 5, and 1-minute warnings** and automatic submission on expiry.
- **Reliable Auto-Save & State Recovery**: Debounced + immediate answer saving via Edge Functions plus `localStorage` offline backup recovery.
- **Theory Dual Submission**: Rich Text Editor + private PDF/DOC/DOCX script upload (`theory-scripts` bucket, max 10 MB) with replace/remove before submission.
- **Lockdown Monitoring**: Uses Visibility API, Window Blur, Fullscreen API, context-menu/clipboard guards, and navigation blocking (`beforeunload` / `popstate`), logging every violation with timestamps to `exam_violations`.

> **Security Note**: Standard web browsers cannot OS-lock application switching on their own. ExamPro combines browser-level lockdown detection and server-side violation enforcement with optional **Safe Exam Browser (SEB)** integration for high-stakes assessments.

---

## Project Structure

```text
├── src/
│   ├── components/
│   │   ├── layout/          # AdminLayout, StudentLayout, ProtectedRoute
│   │   └── ui/              # Badge, Modal, ConfirmDialog, RichTextEditor, StateViews
│   ├── contexts/            # AuthContext (Supabase Auth + Profile role)
│   ├── hooks/               # useExamLockdown (Strict Mode restrictions)
│   ├── lib/                 # supabase.ts, grading.ts, exportUtils.ts
│   ├── pages/
│   │   ├── admin/           # All 11 Admin/Tutor sections
│   │   ├── student/         # Dashboard, Exams, Pre-Exam, ExamEngine, Attempts, Results
│   │   └── AuthPages.tsx    # Login, Register, Forgot Password
│   ├── test/                # Vitest unit & component tests
│   └── types/               # Complete TypeScript database & DTO definitions
├── supabase/
│   ├── migrations/
│   │   ├── 0001_initial_schema.sql
│   │   └── 0002_rls_and_security.sql
│   ├── functions/           # Deno Edge Functions (start, save, violation, submit, grade, users)
│   └── seed.sql             # Sample subjects, classes, and all 6 question types
├── .env.example
└── vercel.json
```

---

## Setup & Deployment Instructions

### 1. Create a Supabase Project & Run Migrations
1. Create a project at [supabase.com](https://supabase.com).
2. Install the Supabase CLI (`npm install -g supabase` or `npx supabase`) and link your project:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   ```
3. Apply the database schema, RLS policies, triggers, and private storage bucket (`theory-scripts`):
   ```bash
   npx supabase db push
   ```
   *(Alternatively, run `supabase/migrations/0001_initial_schema.sql` and `0002_rls_and_security.sql` sequentially in the Supabase SQL Editor.)*
4. *(Optional)* Load sample subjects, classes, and 6 sample questions by running `supabase/seed.sql` in the SQL Editor.

### 2. Provision Your First Administrator / Tutor Account
For security, self-signup always creates a `student` role. To promote your first Admin/Tutor account:
1. Register or create a user in **Supabase Dashboard -> Authentication -> Users**.
2. Run in the SQL Editor (replace the email):
   ```sql
   UPDATE auth.users
   SET raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'::jsonb
   WHERE email = 'admin@yourcentre.com';

   UPDATE public.profiles
   SET role = 'admin', full_name = 'Centre Administrator'
   WHERE email = 'admin@yourcentre.com';
   ```
Once logged in as Admin, you can provision additional tutors or students directly from **Admin -> Students -> Provision User**.

### 3. Deploy Supabase Edge Functions
Deploy all six Edge Functions so server-side timing, objective grading, violation logging, manual grading, and user management run securely on Supabase:
```bash
npx supabase functions deploy start-exam-attempt
npx supabase functions deploy save-answer
npx supabase functions deploy log-violation
npx supabase functions deploy submit-exam
npx supabase functions deploy grade-submission
npx supabase functions deploy admin-manage-users
```
*(Supabase automatically injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into Edge Functions.)*

### 4. Configure Environment Variables & Run Locally
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in your public Supabase credentials in `.env`:
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-key>
   ```
   **Never** place `SUPABASE_SERVICE_ROLE_KEY` in `.env` or any `VITE_` variable.
3. Install dependencies and start the development server:
   ```bash
   npm install
   npm run dev
   ```

### 5. Run Tests & Production Build
```bash
npm test
npm run lint
npm run build
```

### 6. Deploy to Vercel
1. Push the repository to GitHub/GitLab/Bitbucket.
2. Import the repository in [vercel.com](https://vercel.com).
3. Set the Environment Variables in Vercel Project Settings:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy. `vercel.json` is preconfigured with SPA rewrites and security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
5. In **Supabase Dashboard -> Authentication -> URL Configuration**, add your Vercel domain (`https://your-app.vercel.app/**`) to **Redirect URLs**.
