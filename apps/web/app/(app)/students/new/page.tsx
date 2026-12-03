'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createStudentSchema } from '@cip/validation';
import { Button, Card, ErrorState, Input, PageHeader, Select } from '@/components/ui';
import { useOptions } from '@/components/options';
import { api, errorMessage, fieldErrors } from '@/lib/api';

const empty = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  dateOfBirth: '',
  gender: '',
  previousSchool: '',
  highestQualification: '',
  line1: '',
  city: '',
  state: '',
  postalCode: '',
  guardianName: '',
  guardianRelation: '',
  guardianPhone: '',
  courseId: '',
  batchId: '',
  status: 'APPLICATION_SUBMITTED',
};

export default function NewStudentPage() {
  const router = useRouter();
  const [f, setF] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const courses = useOptions('/courses');
  const batches = useOptions(
    '/batches',
    f.courseId ? { courseId: f.courseId } : {},
    Boolean(f.courseId),
  );
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const opt = (v: string) => v || undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const payload = {
      firstName: f.firstName,
      lastName: f.lastName,
      email: opt(f.email),
      phone: opt(f.phone),
      dateOfBirth: opt(f.dateOfBirth),
      gender: opt(f.gender),
      previousSchool: opt(f.previousSchool),
      highestQualification: opt(f.highestQualification),
      address: f.line1
        ? { line1: f.line1, city: f.city, state: f.state, postalCode: f.postalCode }
        : undefined,
      guardians: f.guardianName
        ? [
            {
              name: f.guardianName,
              relation: f.guardianRelation || 'Guardian',
              phone: f.guardianPhone,
              isEmergencyContact: true,
            },
          ]
        : [],
      courseId: opt(f.courseId),
      batchId: opt(f.batchId),
      status: f.status,
    };
    const parsed = createStudentSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const s = await api.post<{ id: string }>('/students', parsed.data);
      router.push(`/students/${s.id}?created=1`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <PageHeader
        title="New admission"
        description="The student receives an invitation to set their password."
      />
      {error && (
        <div className="mb-4">
          <ErrorState message={error} />
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Student">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="First name"
              value={f.firstName}
              onChange={set('firstName')}
              error={errors.firstName}
            />
            <Input
              label="Last name"
              value={f.lastName}
              onChange={set('lastName')}
              error={errors.lastName}
            />
            <Input
              label="Email"
              type="email"
              value={f.email}
              onChange={set('email')}
              error={errors.email}
            />
            <Input
              label="Mobile"
              type="tel"
              value={f.phone}
              onChange={set('phone')}
              error={errors.phone}
            />
            <Input
              label="Date of birth"
              type="date"
              value={f.dateOfBirth}
              onChange={set('dateOfBirth')}
              error={errors.dateOfBirth}
            />
            <Select
              label="Gender"
              value={f.gender}
              onChange={set('gender')}
              placeholder="Prefer not to say"
              options={['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED'].map((g) => ({
                value: g,
                label: g.toLowerCase(),
              }))}
            />
            <Input
              label="Previous school/college"
              value={f.previousSchool}
              onChange={set('previousSchool')}
            />
            <Input
              label="Highest qualification"
              value={f.highestQualification}
              onChange={set('highestQualification')}
            />
          </div>
        </Card>
        <Card title="Address">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Input
                label="Address line"
                value={f.line1}
                onChange={set('line1')}
                error={errors['address.line1']}
              />
            </div>
            <Input
              label="City"
              value={f.city}
              onChange={set('city')}
              error={errors['address.city']}
            />
            <Input
              label="State"
              value={f.state}
              onChange={set('state')}
              error={errors['address.state']}
            />
            <Input
              label="PIN code"
              inputMode="numeric"
              value={f.postalCode}
              onChange={set('postalCode')}
              error={errors['address.postalCode']}
            />
          </div>
        </Card>
        <Card title="Parent / guardian (emergency contact)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Name"
              value={f.guardianName}
              onChange={set('guardianName')}
              error={errors['guardians.0.name']}
            />
            <Input
              label="Relation"
              value={f.guardianRelation}
              onChange={set('guardianRelation')}
              placeholder="Mother, Father…"
            />
            <Input
              label="Mobile"
              type="tel"
              value={f.guardianPhone}
              onChange={set('guardianPhone')}
              error={errors['guardians.0.phone']}
            />
          </div>
        </Card>
        <Card title="Admission">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Course"
              value={f.courseId}
              onChange={(e) => setF({ ...f, courseId: e.target.value, batchId: '' })}
              placeholder="Not selected"
              options={courses.data ?? []}
            />
            <Select
              label="Batch"
              value={f.batchId}
              onChange={set('batchId')}
              placeholder={f.courseId ? 'Not allocated' : 'Select a course first'}
              disabled={!f.courseId}
              options={batches.data ?? []}
              error={errors.batchId}
            />
            <Select
              label="Admission status"
              value={f.status}
              onChange={set('status')}
              options={['INQUIRY', 'APPLICATION_SUBMITTED', 'UNDER_REVIEW', 'ADMITTED'].map(
                (s) => ({ value: s, label: s.replace(/_/g, ' ').toLowerCase() }),
              )}
            />
          </div>
          <p className="muted mt-3 text-xs">
            Batch allocation happens only when the status is “admitted”. Batch capacity is enforced.
          </p>
        </Card>
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <Button type="button" variant="secondary" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          Create admission
        </Button>
      </div>
    </form>
  );
}
