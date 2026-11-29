import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getServerSession } from '@/lib/auth';
import { LoginForm } from '@/components/LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const session = await getServerSession();

  return (
    <div className="flex min-h-dvh flex-col bg-[#0B0F14] text-[#F3F6FA]">
      <header className="border-b border-[#222A35]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4 sm:px-8">
          <Link
            href="/"
            className="font-display text-lg font-bold tracking-tight text-[#F3F6FA]"
          >
            Rawi
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 font-mono-tabular text-xs text-[#9AA7B8] transition-colors hover:text-[#F3F6FA]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to overview</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <LoginForm
            isAuthenticated={Boolean(session)}
            operatorEmail={session?.email ?? null}
          />
        </div>
      </main>
    </div>
  );
}
