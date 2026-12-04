import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/components/icons';
import { InstituteName } from '@/components/institute-name';
import { BrandMark } from '@/components/shell';

/** What the portal offers: describes features that exist in this product, no invented claims. */
const FEATURES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'video',
    title: 'Live and recorded classes',
    text: 'Join online classes and rewatch lessons.',
  },
  { icon: 'clipboard', title: 'Tests and assignments', text: 'Submit work and see your results.' },
  { icon: 'chart', title: 'Progress at a glance', text: 'Attendance, scores and course progress.' },
  { icon: 'wallet', title: 'Fees and receipts', text: 'Pay online and download receipts.' },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="brand-gradient relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
            <Icon name="graduation" size={22} />
          </span>
          <span className="text-lg font-semibold tracking-tight">
            <InstituteName />
          </span>
        </div>
        <div className="relative max-w-lg">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight xl:text-[44px]">
            Everything for your classes, in one place.
          </h2>
          <p className="mt-4 text-base text-white/75">
            Students, teachers and staff use one portal for timetables, learning material, tests,
            attendance and fees.
          </p>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <li
                key={f.title}
                className="rounded-2xl bg-white/[0.08] p-4 ring-1 ring-white/15 backdrop-blur-sm"
              >
                <Icon name={f.icon} size={20} className="text-white/90" />
                <p className="mt-3 text-sm font-semibold">{f.title}</p>
                <p className="mt-0.5 text-sm text-white/70">{f.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/60">
          © {new Date().getFullYear()} <InstituteName />
        </p>
      </section>
      <section className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <BrandMark />
            <span className="text-lg font-semibold tracking-tight">
              <InstituteName />
            </span>
          </div>
          <div className="surface shadow-card rounded-2xl border p-7 sm:p-8">{children}</div>
        </div>
      </section>
    </main>
  );
}
