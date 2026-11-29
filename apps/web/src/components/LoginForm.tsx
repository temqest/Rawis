'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Lock } from 'lucide-react';

interface LoginFormProps {
  isAuthenticated?: boolean;
  operatorEmail?: string | null;
}

export function LoginForm({ isAuthenticated = false, operatorEmail = null }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = (await res.json()) as { ok?: boolean; error?: string; redirectTo?: string };
      if (!res.ok) {
        setError(data.error ?? 'Sign-in failed. Check your operator credentials.');
        setSubmitting(false);
        return;
      }

      router.push(data.redirectTo ?? '/dashboard');
      router.refresh();
    } catch {
      setError('Network error while contacting authentication service.');
      setSubmitting(false);
    }
  }

  if (isAuthenticated) {
    return (
      <div className="border border-[#222A35] bg-[#11161D] p-6 sm:p-8" data-testid="authenticated-card">
        <div className="mb-6 flex items-center justify-between border-b border-[#222A35] pb-4">
          <span className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#9AA7B8]">
            Operator Session Active
          </span>
          <Lock className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
        </div>

        <h2 className="font-display text-xl font-semibold tracking-tight text-[#F3F6FA]">
          Signed in
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#9AA7B8]">
          Active session for <span className="font-mono-tabular text-[#F3F6FA]">{operatorEmail}</span>.
          Open the Bicol command map and cascade simulator.
        </p>

        <button
          type="button"
          onClick={() => router.push('/dashboard')}
          data-testid="continue-dashboard-btn"
          className="mt-6 inline-flex h-11 w-full items-center justify-center bg-[#F59E0B] px-5 text-sm font-semibold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]"
        >
          Open Command Map
        </button>
      </div>
    );
  }

  return (
    <div className="border border-[#222A35] bg-[#11161D] p-6 sm:p-8" data-testid="login-card">
      <div className="mb-6 flex items-center justify-between border-b border-[#222A35] pb-4">
        <span className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#9AA7B8]">
          Operator Sign-In
        </span>
        <Lock className="h-4 w-4 text-[#9AA7B8]" aria-hidden="true" />
      </div>

      <h2 className="font-display text-xl font-semibold tracking-tight text-[#F3F6FA]">
        Access the Bicol Command Map
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-[#9AA7B8]">
        Sign in with an issued operator account. Public sign-up is closed while the model is in active development.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
        <div>
          <label
            htmlFor="operator-email"
            className="block font-mono-tabular text-xs uppercase tracking-[0.08em] text-[#CBD5E1]"
          >
            Operator Email
          </label>
          <input
            id="operator-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="operator@rawi.local"
            className="mt-1.5 block h-11 w-full border border-[#2A3442] bg-[#0B0F14] px-3.5 text-sm text-[#F3F6FA] placeholder:text-[#526072] focus:border-[#F59E0B] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="operator-password"
            className="block font-mono-tabular text-xs uppercase tracking-[0.08em] text-[#CBD5E1]"
          >
            Password
          </label>
          <input
            id="operator-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            className="mt-1.5 block h-11 w-full border border-[#2A3442] bg-[#0B0F14] px-3.5 text-sm text-[#F3F6FA] placeholder:text-[#526072] focus:border-[#F59E0B] focus:outline-none"
          />
        </div>

        {error && (
          <div
            role="alert"
            data-testid="login-error"
            className="border border-red-500/40 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !email.trim() || !password}
          data-testid="login-submit"
          className="mt-2 inline-flex h-11 w-full items-center justify-center bg-[#F59E0B] px-5 text-sm font-semibold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]"
        >
          {submitting ? 'Verifying session…' : 'Sign In'}
        </button>
      </form>

      <div className="mt-6 border-t border-[#222A35] pt-4 text-xs leading-relaxed text-[#6E7C8E]">
        No registration or self-service accounts are available at this stage. Credentials are provisioned directly for Region V testing.
      </div>
    </div>
  );
}
