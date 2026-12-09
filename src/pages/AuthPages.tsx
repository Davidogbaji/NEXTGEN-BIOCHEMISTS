import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, GraduationCap, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

function AuthShell({
  title,
  subtitle,
  badgeText = 'Secure Online Assessment Platform',
  children,
}: {
  title: string;
  subtitle: string;
  badgeText?: string;
  children: React.ReactNode;
}) {
  const { configured, configError } = useAuth();

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50">
      {/* Left branding panel */}
      <div className="hidden lg:flex flex-col justify-between bg-navy-950 p-12 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-royal-600">
            <GraduationCap className="h-6 w-6" />
          </div>
          <span className="text-xl font-bold tracking-tight">NEXTGEN BIOCHEMISTS</span>
        </div>

        <div className="max-w-md space-y-6">
          <span className="inline-flex items-center rounded-full bg-royal-600/20 px-3 py-1 text-xs font-semibold text-blue-300 border border-blue-500/30">
            {badgeText}
          </span>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight">
            Reliable Examinations. Instant Auto-Grading. Structured Theory Review.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed">
            Built for NEXTGEN BIOCHEMISTS with server-enforced countdown timers, strict exam lockdown tracking, objective auto-marking, and private script uploads.
          </p>
        </div>

        <p className="text-xs text-slate-400">
          © {new Date().getFullYear()} Nextgen Biochemists
        </p>
      </div>

      {/* Right auth form */}
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <span className="text-xl font-bold text-navy-900">NEXTGEN BIOCHEMISTS</span>
          </div>

          {!configured && (
            <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Supabase Environment Not Configured
              </div>
              <p className="mt-1 leading-relaxed">
                {configError ?? (
                  <>
                    Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env</code> and set{' '}
                    <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                    <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to connect authentication and database services.
                  </>
                )}
              </p>
            </div>
          )}

          <h2 className="text-2xl font-bold text-slate-900">{title}</h2>
          <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>

          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { user, role, signIn, signOut, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user && role) {
    return <Navigate to={role === 'admin' ? '/admin' : '/student'} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await signIn(email, password);
    if (res.error) {
      setSubmitting(false);
      setError(res.error);
      return;
    }
    if (res.profileError) {
      setSubmitting(false);
      setError(res.profileError);
      return;
    }
    if (res.role === 'admin') {
      await signOut();
      setSubmitting(false);
      setError('This portal is for student accounts only.');
      return;
    }
    setSubmitting(false);
    navigate('/student');
  };

  return (
    <AuthShell
      title="Sign in to NEXTGEN BIOCHEMISTS"
      subtitle="Enter your student credentials to access your examinations and results."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-slate-700">
            Email Address
          </label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute left-3.5 top-3 h-4.5 w-4.5 text-slate-400" />
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@nextgenbiochemists.edu"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <Link to="/forgot-password" className="text-xs font-semibold text-royal-600 hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute left-3.5 top-3 h-4.5 w-4.5 text-slate-400" />
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-navy-800 disabled:opacity-50"
        >
          {submitting ? 'Signing in...' : 'Sign In'}
          <ArrowRight className="h-4 w-4" />
        </button>

        <p className="text-center text-sm text-slate-500">
          New student?{' '}
          <Link to="/register" className="font-semibold text-royal-600 hover:underline">
            Create student account
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function AdminLoginPage() {
  const { user, role, signIn, signOut, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user && role === 'admin') {
    return <Navigate to="/admin" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await signIn(email, password);
    if (res.error) {
      setSubmitting(false);
      setError(res.error);
      return;
    }
    if (res.profileError) {
      setSubmitting(false);
      setError(res.profileError);
      return;
    }
    if (res.role !== 'admin') {
      await signOut();
      setSubmitting(false);
      setError('Access denied. Administrator credentials are required.');
      return;
    }
    setSubmitting(false);
    navigate('/admin');
  };

  return (
    <AuthShell
      title="Administrator Portal"
      subtitle="Authorized NEXTGEN BIOCHEMISTS administrators and tutors only."
      badgeText="Private Administration Access"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex items-center gap-2 rounded-xl border border-navy-200 bg-navy-50/70 px-3.5 py-2.5 text-xs font-medium text-navy-900">
          <ShieldCheck className="h-4 w-4 shrink-0 text-royal-600" />
          <span>Restricted administrator sign-in</span>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="admin-email" className="block text-sm font-medium text-slate-700">
            Administrator Email
          </label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute left-3.5 top-3 h-4.5 w-4.5 text-slate-400" />
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@nextgenbiochemists.edu"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
            />
          </div>
        </div>

        <div>
          <label htmlFor="admin-password" className="block text-sm font-medium text-slate-700">
            Password
          </label>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute left-3.5 top-3 h-4.5 w-4.5 text-slate-400" />
            <input
              id="admin-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-navy-800 disabled:opacity-50"
        >
          {submitting ? 'Verifying...' : 'Sign In to Admin Portal'}
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    setSubmitting(true);
    const res = await signUp({ email, password, fullName, studentCode });
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setSuccessMsg(
      res.needsEmailVerification
        ? 'Account created! Please check your email inbox to verify your address before signing in.'
        : 'Account created successfully! Redirecting...',
    );
  };

  return (
    <AuthShell
      title="Student Registration"
      subtitle="Create your student profile to access NEXTGEN BIOCHEMISTS examinations."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {successMsg}
          </div>
        )}

        <div>
          <label htmlFor="fullName" className="block text-sm font-medium text-slate-700">
            Full Name
          </label>
          <div className="relative mt-1">
            <User className="pointer-events-none absolute left-3.5 top-3 h-4.5 w-4.5 text-slate-400" />
            <input
              id="fullName"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Adaeze Okafor"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
            />
          </div>
        </div>

        <div>
          <label htmlFor="studentCode" className="block text-sm font-medium text-slate-700">
            Student Registration Code <span className="text-slate-400">(optional)</span>
          </label>
          <input
            id="studentCode"
            type="text"
            value={studentCode}
            onChange={(e) => setStudentCode(e.target.value)}
            placeholder="NGB-2026-001"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
          />
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-sm font-medium text-slate-700">
            Email Address
          </label>
          <input
            id="reg-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="adaeze@example.com"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="block text-sm font-medium text-slate-700">
            Password (min. 8 characters)
          </label>
          <input
            id="reg-password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-navy-900 px-4 py-3 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
        >
          {submitting ? 'Creating account...' : 'Create Student Account'}
        </button>

        <p className="text-center text-sm text-slate-500">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-royal-600 hover:underline">
            Sign in here
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await resetPassword(email);
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
    } else {
      setSent(true);
    }
  };

  return (
    <AuthShell
      title="Reset Password"
      subtitle="Enter your account email and we will send a secure recovery link."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {sent && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            Recovery instructions have been sent if an account exists for {email}.
          </div>
        )}

        <div>
          <label htmlFor="reset-email" className="block text-sm font-medium text-slate-700">
            Email Address
          </label>
          <input
            id="reset-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@nextgenbiochemists.edu"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-royal-600 focus:ring-2 focus:ring-royal-600/20"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-navy-900 px-4 py-3 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
        >
          {submitting ? 'Sending...' : 'Send Reset Link'}
        </button>

        <p className="text-center text-sm text-slate-500">
          <Link to="/login" className="font-semibold text-royal-600 hover:underline">
            Back to Sign In
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
