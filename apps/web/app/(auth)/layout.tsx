import type { ReactNode } from 'react';
import { InstituteName } from '@/components/institute-name';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <p className="mb-6 text-center text-lg font-semibold tracking-tight">
          <InstituteName />
        </p>
        <div className="surface rounded-2xl border p-8 shadow-sm">{children}</div>
      </div>
    </main>
  );
}
