import Link from 'next/link';

export const metadata = { title: 'Privacy notice' };

/**
 * Template privacy notice structured around India's Digital Personal Data Protection Act, 2023.
 * It MUST be reviewed and completed by the institute's legal adviser before going live; it is not
 * a statement of legal compliance.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-6 py-12 text-sm leading-6">
      <h1 className="text-2xl font-semibold">Privacy notice</h1>
      <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        Draft notice pending legal review by the institute.
      </p>
      <h2 className="text-lg font-semibold">What we collect</h2>
      <p>
        Identity and contact details, guardian details, academic records, attendance, assessment
        results, fee and payment records, and technical data needed to secure your account (sign-in
        history, devices).
      </p>
      <h2 className="text-lg font-semibold">Why we collect it</h2>
      <p>
        To process admissions, deliver classes and learning content, evaluate performance, manage
        fees, communicate with students and guardians, and meet legal obligations.
      </p>
      <h2 className="text-lg font-semibold">Children</h2>
      <p>
        For students under 18, we process personal data with verifiable consent of a parent or
        lawful guardian, and we do not use it for tracking, behavioural monitoring or targeted
        advertising.
      </p>
      <h2 className="text-lg font-semibold">Your rights</h2>
      <p>
        You may request access to, correction of, or erasure of your personal data, withdraw
        consent, and nominate another person to exercise your rights. Contact the institute office
        or the grievance officer listed below.
      </p>
      <h2 className="text-lg font-semibold">Retention and security</h2>
      <p>
        Data is retained only as long as needed for the purposes above or as required by law, stored
        encrypted in transit, and access is restricted by role and logged.
      </p>
      <h2 className="text-lg font-semibold">Grievance officer</h2>
      <p>To be completed by the institute (name, email, address).</p>
      <Link href="/login" className="text-brand-600 underline">
        Back
      </Link>
    </main>
  );
}
