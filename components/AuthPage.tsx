import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, MailCheck, Sparkles } from 'lucide-react';
import { PLANS, PlanId, DEFAULT_PLAN, getPlan, isPlanId } from '../config/plans';
import { signUp, logIn, signInWithGoogle, UserProfile, AUTH_MODE } from '../services/authService';
import { ROUTES, getQueryParam, linkClick } from '../lib/router';
import { recordRiskAcknowledgement, DisclosuresModal } from './compliance/Compliance';
import { Logo } from './Logo';

interface AuthPageProps {
  mode: 'signup' | 'login';
  existingGuest?: UserProfile | null;
  onAuthed: (user: UserProfile) => void;
  onEnterGuest: () => void;
}

const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-blue-600';

const GoogleIcon: React.FC = () => (
  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

export const AuthPage: React.FC<AuthPageProps> = ({ mode, existingGuest, onAuthed, onEnterGuest }) => {
  const startingPlan = getQueryParam('plan');
  const [step, setStep] = useState<1 | 2>(existingGuest ? 2 : 1);
  const [plan, setPlan] = useState<PlanId>(isPlanId(startingPlan) ? startingPlan : DEFAULT_PLAN);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(Boolean(existingGuest));
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const [disclosuresOpen, setDisclosuresOpen] = useState(false);

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!agreed) {
      setError('Please tick the box to confirm you understand the risks.');
      return;
    }
    setLoading(true);
    try {
      const result = await signUp({
        email,
        password,
        fullName,
        plan,
        startingBudget: existingGuest?.startingBudget,
      });
      recordRiskAcknowledgement();
      if (result.needsEmailConfirmation) setCheckEmail(true);
      else if (result.user) onAuthed(result.user);
    } catch (err: any) {
      setError(err?.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      onAuthed(await logIn(email, password));
    } catch (err: any) {
      setError(err?.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async (requireAgreement: boolean) => {
    setError(null);
    if (requireAgreement && !agreed) {
      setError('Please tick the box to confirm you understand the risks.');
      return;
    }
    setGoogleLoading(true);
    try {
      const user = await signInWithGoogle({
        plan,
        startingBudget: existingGuest?.startingBudget,
      });
      recordRiskAcknowledgement();
      onAuthed(user);
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in with Google right now. You can use email & password instead.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const shell = (children: React.ReactNode, wide = false) => (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onEnterGuest}
            className="text-sm font-semibold text-slate-600 transition-colors hover:text-slate-900"
          >
            Continue as guest
          </button>
          {mode === 'signup' ? (
            <span className="text-sm text-slate-600">
              Have an account?{' '}
              <a href={ROUTES.login} onClick={linkClick(ROUTES.login)} className="font-semibold text-blue-700 hover:underline">
                Log in
              </a>
            </span>
          ) : (
            <span className="text-sm text-slate-600">
              New here?{' '}
              <a href={ROUTES.signup} onClick={linkClick(ROUTES.signup)} className="font-semibold text-blue-700 hover:underline">
                Save progress
              </a>
            </span>
          )}
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 pb-16 pt-4 sm:px-6 sm:pt-10 ${wide ? 'max-w-4xl' : 'max-w-md'}`}>
        {existingGuest && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs leading-relaxed text-blue-900">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <span>
              <strong>Keeping your guest progress:</strong> Your virtual paper portfolio and chosen starting budget will
              automatically transfer to your personal account.
            </span>
          </div>
        )}
        {children}
      </main>
      <DisclosuresModal isOpen={disclosuresOpen} onClose={() => setDisclosuresOpen(false)} />
    </div>
  );

  const errorBox = error && (
    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
      {error}
    </div>
  );

  /* ------------------------------- Log in ---------------------------------- */

  if (mode === 'login') {
    return shell(
      <div className="sentinel-fade-in">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Welcome back</h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Log in with your personal email to open your saved paper portfolio and research history.
        </p>
        <form onSubmit={handleLogIn} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
          {errorBox}
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Personal email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
              placeholder="you@gmail.com"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Password</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
          </label>
          <button
            type="submit"
            disabled={loading || googleLoading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? 'Logging in…' : 'Log in'}
          </button>

          {AUTH_MODE !== 'supabase' && (
            <>
              <div className="relative py-1 text-center">
                <span className="text-xs text-slate-400">or</span>
              </div>
              <button
                type="button"
                disabled={loading || googleLoading}
                onClick={() => void handleGoogleSignIn(false)}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                {googleLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
                {googleLoading ? 'Signing in…' : 'Continue with Google'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onEnterGuest}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100"
          >
            Continue as guest (no email needed)
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    );
  }

  /* --------------------------- Check your email ---------------------------- */

  if (checkEmail) {
    return shell(
      <div className="sentinel-fade-in rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600">
          <MailCheck className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">Check your email</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          We sent a confirmation link to <strong>{email}</strong>. Click it and you’ll land straight in your dashboard.
        </p>
      </div>
    );
  }

  /* ------------------------ Sign up, step 1: experience level ------------------------- */

  const selected = getPlan(plan);

  if (step === 1) {
    return shell(
      <div className="sentinel-fade-in">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">Step 1 of 2</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          How do you want Sentinel to speak to you?
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Pick the experience level that fits you best. Every feature is open, and you can switch anytime.
        </p>

        <div role="radiogroup" aria-label="Choose your experience level" className="mt-6 grid gap-3 md:grid-cols-3">
          {PLANS.map((p) => {
            const active = p.id === plan;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setPlan(p.id)}
                className={`relative flex flex-col rounded-2xl border bg-white p-5 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  active ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-base font-bold text-slate-900">{p.name}</div>
                    <div className="mt-0.5 text-sm text-slate-600">“{p.who}”</div>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      active ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300'
                    }`}
                  >
                    {active && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                </div>
                <p className="mt-3 text-[13px] text-slate-600">{p.tagline}</p>
                <ul className="mt-3 space-y-1.5 text-[13px] text-slate-600">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={onEnterGuest}
            className="text-sm font-semibold text-slate-600 hover:text-slate-900"
          >
            Or jump straight in as a guest →
          </button>
          <button
            type="button"
            onClick={() => setStep(2)}
            className="w-full rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 sm:w-auto"
          >
            Continue as {selected.name}
          </button>
        </div>
      </div>,
      true
    );
  }

  /* ----------------------- Sign up, step 2: personal details ----------------------- */

  return shell(
    <div className="sentinel-fade-in">
      <button
        type="button"
        onClick={() => setStep(1)}
        className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-blue-700">Step 2 of 2</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
        {existingGuest ? 'Save your workspace' : 'Create your free personal account'}
      </h1>
      <p className="mt-1 text-sm text-slate-600">Use any personal email (Gmail, iCloud, Outlook, etc.).</p>

      <div className="mt-4 flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm">
        <span className="text-slate-700">
          Profile: <strong className="text-slate-900">{selected.name}</strong>
        </span>
        <button type="button" onClick={() => setStep(1)} className="font-semibold text-blue-700 hover:underline">
          Change
        </button>
      </div>

      <form onSubmit={handleSignUp} className="mt-4 space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
        {errorBox}
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Your name</span>
          <input
            required
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={inputClass}
            placeholder="Alex Rivera"
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Personal email</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
            placeholder="you@gmail.com"
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Password</span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            placeholder="At least 8 characters"
          />
        </label>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          <span className="text-[13px] leading-relaxed text-slate-700">
            I understand Sentinel is an educational research tool, not investment advice, and that investing can lose
            money. I agree to the{' '}
            <button
              type="button"
              onClick={() => setDisclosuresOpen(true)}
              className="font-medium text-blue-700 underline underline-offset-2"
            >
              disclosures
            </button>
            .
          </span>
        </label>
        <button
          type="submit"
          disabled={loading || googleLoading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {loading ? 'Saving your account…' : existingGuest ? 'Save account & return to dashboard' : 'Create free account'}
        </button>

        {AUTH_MODE !== 'supabase' && (
          <button
            type="button"
            disabled={loading || googleLoading}
            onClick={() => void handleGoogleSignIn(true)}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            {googleLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
            {googleLoading ? 'Saving with Google…' : 'Or continue with Google'}
          </button>
        )}

        {!existingGuest && (
          <button
            type="button"
            onClick={onEnterGuest}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100"
          >
            Continue as guest instead
          </button>
        )}
      </form>
    </div>
  );
};
