import { describe, expect, it } from 'vitest';
import {
  createClassSessionSchema,
  createRecurringScheduleSchema,
  passwordSchema,
  phoneSchema,
  registerStudentSchema,
} from './index';

describe('phoneSchema', () => {
  it('normalises a 10-digit Indian mobile to E.164', () => {
    expect(phoneSchema.parse('98765 43210')).toBe('+919876543210');
  });
  it('rejects malformed numbers', () => {
    expect(phoneSchema.safeParse('12345').success).toBe(false);
  });
});

describe('passwordSchema', () => {
  it('requires letters and digits and min length', () => {
    expect(passwordSchema.safeParse('short1').success).toBe(false);
    expect(passwordSchema.safeParse('onlyletterslong').success).toBe(false);
    expect(passwordSchema.safeParse('goodpassword1').success).toBe(true);
  });
});

describe('registerStudentSchema', () => {
  const base = {
    firstName: 'Asha',
    lastName: 'Rao',
    password: 'goodpassword1',
    acceptPrivacyPolicy: true,
  };
  it('requires email or phone', () => {
    expect(registerStudentSchema.safeParse(base).success).toBe(false);
    expect(registerStudentSchema.safeParse({ ...base, email: 'ASHA@Example.com ' }).success).toBe(
      true,
    );
  });
  it('lowercases email', () => {
    const r = registerStudentSchema.parse({ ...base, email: 'ASHA@Example.com' });
    expect(r.email).toBe('asha@example.com');
  });
  it('requires privacy consent', () => {
    expect(
      registerStudentSchema.safeParse({ ...base, email: 'a@b.co', acceptPrivacyPolicy: false })
        .success,
    ).toBe(false);
  });
});

describe('class schedule schemas', () => {
  const id = '6f1c2b8e-4a5d-4c3b-9d2e-1a2b3c4d5e6f';
  it('rejects a class that ends before it starts', () => {
    const r = createClassSessionSchema.safeParse({
      batchId: id,
      teacherId: id,
      classroomId: id,
      startsAt: '2026-01-05T10:00:00+05:30',
      endsAt: '2026-01-05T09:00:00+05:30',
    });
    expect(r.success).toBe(false);
  });
  it('requires a classroom for offline classes but not online', () => {
    const common = {
      batchId: id,
      teacherId: id,
      startsAt: '2026-01-05T10:00:00+05:30',
      endsAt: '2026-01-05T11:00:00+05:30',
    };
    expect(createClassSessionSchema.safeParse(common).success).toBe(false);
    expect(createClassSessionSchema.safeParse({ ...common, mode: 'ONLINE' }).success).toBe(true);
  });
  it('validates recurring schedule times', () => {
    const r = createRecurringScheduleSchema.safeParse({
      batchId: id,
      teacherId: id,
      mode: 'ONLINE',
      weekdays: [1, 3],
      startTime: '11:00',
      endTime: '10:00',
      fromDate: '2026-01-01',
      toDate: '2026-01-31',
    });
    expect(r.success).toBe(false);
  });
});
