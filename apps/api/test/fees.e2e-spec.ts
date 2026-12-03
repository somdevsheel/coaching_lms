import { auth, createTestApp, staffWithRoles, type TestApp } from './helpers';
import { teachingFixture } from './fixtures';
import { FakeRazorpay } from './fake-razorpay';
import { RazorpayGateway } from '../src/fees/razorpay.gateway';
import type { AppConfig } from '../src/config/app-config.service';

const KEY_ID = 'rzp_test_FakeKey123';
const KEY_SECRET = 'test-key-secret-abcdef123456';
const WEBHOOK_SECRET = 'test-webhook-secret-987654321';

describe('Fees and payments (e2e)', () => {
  let t: TestApp;
  let offline: TestApp;
  let rzp: FakeRazorpay;
  let accounts: Awaited<ReturnType<typeof staffWithRoles>>;
  let admin: Awaited<ReturnType<typeof staffWithRoles>>;

  /** The real gateway class with its own settings (env is validated once per process). */
  const gatewayWith = (values: Record<string, string | undefined>) =>
    new RazorpayGateway({ get: (k: string) => values[k] } as unknown as AppConfig);

  beforeAll(async () => {
    rzp = new FakeRazorpay(KEY_ID, KEY_SECRET, WEBHOOK_SECRET);
    await rzp.start();
    offline = await createTestApp([
      { provide: RazorpayGateway, useValue: gatewayWith({ RAZORPAY_API_URL: rzp.url }) },
    ]);
    t = await createTestApp([
      {
        provide: RazorpayGateway,
        useValue: gatewayWith({
          RAZORPAY_KEY_ID: KEY_ID,
          RAZORPAY_KEY_SECRET: KEY_SECRET,
          RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
          RAZORPAY_API_URL: rzp.url,
        }),
      },
    ]);
    admin = await staffWithRoles(t, ['institute_admin']);
    accounts = await staffWithRoles(t, ['accounts_staff']);
  });
  afterAll(async () => {
    await t.close();
    await offline.close();
    await rzp.stop();
  });

  const call = (method: 'get' | 'post' | 'patch', path: string, token: string, body?: object) =>
    t.http[method](`/api/v1${path}`).set(auth(token)).send(body);

  async function invoiceFor(studentId: string, amountPaise = 1_000_000) {
    const res = await call('post', '/invoices', admin.token, {
      studentId,
      title: 'Tuition — Term 1',
      dueDate: '2030-01-31',
      lines: [{ description: 'Tuition', amountPaise }],
    });
    expect(res.status).toBe(201);
    return res.body as { id: string; invoiceNo: string; totalPaise: number };
  }

  it('generates instalment invoices from a fee plan with tax and discount', async () => {
    const f = await teachingFixture(t, admin, 1);
    const plan = await call('post', '/fees/plans', admin.token, {
      name: 'NEET 1-year',
      courseId: f.course.id,
      taxRatePercent: 18,
      installments: [
        { label: 'Admission', amountPaise: 2_000_000, dueAfterDays: 0 },
        { label: 'Instalment 2', amountPaise: 3_000_000, dueAfterDays: 90 },
      ],
    });
    expect(plan.status).toBe(201);
    const gen = await call('post', '/invoices/from-plan', admin.token, {
      studentId: f.students[0]!.id,
      feePlanId: plan.body.id,
      startDate: '2030-04-01',
      discountPaise: 500_000,
    });
    expect(gen.status).toBe(201);
    expect(gen.body).toHaveLength(2);
    const [first, second] = gen.body;
    // (20,000 − 5,000) × 1.18 = 17,700
    expect(first).toMatchObject({
      subtotalPaise: 2_000_000,
      discountPaise: 500_000,
      taxPaise: 270_000,
      totalPaise: 1_770_000,
    });
    expect(first.invoiceNo).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(second.dueDate.slice(0, 10)).toBe('2030-06-30');
    expect(
      t.outbox.mail.some(
        (m) => m.to === f.students[0]!.email && m.subject.includes(first.invoiceNo),
      ),
    ).toBe(true);
  });

  it('records offline payments, prevents overpayment under concurrency and scopes students', async () => {
    const f = await teachingFixture(t, admin, 2);
    const [a, b] = f.students;
    const inv = await invoiceFor(a!.id, 1_000_000);

    const part = await call('post', `/invoices/${inv.id}/payments`, accounts.token, {
      amountPaise: 400_000,
      method: 'UPI',
      reference: 'UTR123',
    });
    expect(part.status).toBe(201);
    expect(part.body.receiptNo).toMatch(/^RCT-\d{4}-\d{6}$/);
    expect(part.body.institute).toBeDefined();
    expect((await call('get', `/invoices/${inv.id}`, admin.token)).body).toMatchObject({
      status: 'PARTIALLY_PAID',
      balancePaise: 600_000,
    });

    expect(
      (
        await call('post', `/invoices/${inv.id}/payments`, accounts.token, {
          amountPaise: 700_000,
          method: 'CASH',
        })
      ).status,
    ).toBe(400);

    const race = await Promise.all(
      Array.from({ length: 3 }, () =>
        call('post', `/invoices/${inv.id}/payments`, accounts.token, {
          amountPaise: 600_000,
          method: 'CASH',
        }),
      ),
    );
    expect(race.filter((r) => r.status === 201)).toHaveLength(1);
    const after = await t.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(after).toMatchObject({ paidPaise: 1_000_000, status: 'PAID' });

    // Students: own invoices only, read-only.
    const mine = await call('get', '/fees/me', a!.token);
    expect(mine.body.invoices.map((i: { id: string }) => i.id)).toContain(inv.id);
    expect(mine.body.totals.duePaise).toBe(0);
    expect((await call('get', `/invoices/${inv.id}`, b!.token)).status).toBe(404);
    expect((await call('get', `/payments/${part.body.id}`, b!.token)).status).toBe(404);
    expect((await call('get', `/payments/${part.body.id}`, a!.token)).status).toBe(200);
    expect(
      (
        await call('post', `/invoices/${inv.id}/payments`, a!.token, {
          amountPaise: 1,
          method: 'CASH',
        })
      ).status,
    ).toBe(403);
    // Teachers have no fee access.
    expect((await call('get', '/invoices', f.teacherToken)).status).toBe(403);

    // Cancel requires no payments.
    expect(
      (await call('post', `/invoices/${inv.id}/cancel`, admin.token, { reason: 'mistake' })).status,
    ).toBe(409);
  });

  it('takes an online payment through Razorpay checkout and webhooks exactly once', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const inv = await invoiceFor(stu.id, 2_500_000);

    const order = await call('post', `/invoices/${inv.id}/pay`, stu.token);
    expect(order.status).toBe(200);
    expect(order.body).toMatchObject({ keyId: KEY_ID, amountPaise: 2_500_000, currency: 'INR' });
    expect(JSON.stringify(order.body)).not.toContain(KEY_SECRET);
    expect(rzp.requests.at(-1)).toMatchObject({ method: 'POST', path: '/v1/orders' });

    const { handler } = rzp.pay(order.body.orderId);
    const forged = await call('post', '/payments/razorpay/verify', stu.token, {
      ...handler,
      razorpay_signature: 'a'.repeat(64),
    });
    expect(forged.status).toBe(400);

    const ok = await call('post', '/payments/razorpay/verify', stu.token, handler);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('paid');

    // The same capture arriving by webhook (twice) is applied once.
    const hook = rzp.webhook('payment.captured', {
      payment: { entity: rzp.payments.get(handler.razorpay_payment_id) },
    });
    for (let i = 0; i < 2; i++) {
      const res = await t.http
        .post('/api/v1/payments/razorpay/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', hook.signature)
        .set('x-razorpay-event-id', hook.eventId)
        .send(hook.raw);
      expect(res.status).toBe(200);
    }
    const bad = await t.http
      .post('/api/v1/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'f'.repeat(64))
      .send(hook.raw);
    expect(bad.status).toBe(401);

    const payments = await t.prisma.payment.findMany({ where: { invoiceId: inv.id } });
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ method: 'RAZORPAY', amountPaise: 2_500_000 });
    expect((await t.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe(
      'PAID',
    );

    // Refund half via Razorpay; settled by the refund.processed webhook.
    const refund = await call('post', `/payments/${payments[0]!.id}/refunds`, admin.token, {
      amountPaise: 1_000_000,
      reason: 'Dropped one subject',
    });
    expect(refund.status).toBe(201);
    expect(refund.body.status).toBe('PENDING');
    expect(await t.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({
      paidPaise: 1_500_000,
      status: 'PARTIALLY_PAID',
    });
    const r = rzp.refunds.at(-1)!;
    const done = rzp.webhook('refund.processed', {
      refund: { entity: { ...r, status: 'processed' } },
    });
    await t.http
      .post('/api/v1/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', done.signature)
      .set('x-razorpay-event-id', done.eventId)
      .send(done.raw)
      .expect(200);
    expect(
      (await t.prisma.refund.findUniqueOrThrow({ where: { id: refund.body.id } })).status,
    ).toBe('PROCESSED');
    expect(
      (
        await call('post', `/payments/${payments[0]!.id}/refunds`, admin.token, {
          amountPaise: 2_000_000,
          reason: 'too much',
        })
      ).status,
    ).toBe(400);
    // Accounts staff cannot refund by default.
    expect(
      (
        await call('post', `/payments/${payments[0]!.id}/refunds`, accounts.token, {
          amountPaise: 1,
          reason: 'x x x',
        })
      ).status,
    ).toBe(403);
  });

  it('marks failed payments and leaves authorized-only payments for the webhook', async () => {
    const f = await teachingFixture(t, admin, 1);
    const stu = f.students[0]!;
    const inv = await invoiceFor(stu.id, 300_000);
    const order = await call('post', `/invoices/${inv.id}/pay`, stu.token);
    const { handler } = rzp.pay(order.body.orderId, 'authorized');
    const pending = await call('post', '/payments/razorpay/verify', stu.token, handler);
    expect(pending.body.status).toBe('pending');
    expect(await t.prisma.payment.count({ where: { invoiceId: inv.id } })).toBe(0);

    const order2 = await call('post', `/invoices/${inv.id}/pay`, stu.token);
    const failed = rzp.webhook('payment.failed', {
      payment: {
        entity: {
          id: 'pay_failed1',
          order_id: order2.body.orderId,
          amount: 300_000,
          status: 'failed',
          created_at: 0,
          error_description: 'Card declined',
        },
      },
    });
    await t.http
      .post('/api/v1/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', failed.signature)
      .set('x-razorpay-event-id', failed.eventId)
      .send(failed.raw)
      .expect(200);
    expect(
      await t.prisma.paymentOrder.findUniqueOrThrow({
        where: { razorpayOrderId: order2.body.orderId },
      }),
    ).toMatchObject({ status: 'FAILED', failureReason: 'Card declined' });
  });

  it('refuses online payment when Razorpay is not configured', async () => {
    const offAdmin = await staffWithRoles(offline, ['institute_admin']);
    const f = await teachingFixture(offline, offAdmin, 1);
    const inv = await offline.http
      .post('/api/v1/invoices')
      .set(auth(offAdmin.token))
      .send({
        studentId: f.students[0]!.id,
        title: 'Fees',
        dueDate: '2030-01-01',
        lines: [{ description: 'x', amountPaise: 10_000 }],
      });
    const res = await offline.http
      .post(`/api/v1/invoices/${inv.body.id}/pay`)
      .set(auth(f.students[0]!.token));
    expect(res.status).toBe(503);
    const mine = await offline.http.get('/api/v1/fees/me').set(auth(f.students[0]!.token));
    expect(mine.body.onlinePayments).toBe(false);
  });

  it('reports billed, collected, outstanding and overdue totals', async () => {
    const res = await call('get', '/fees/summary', accounts.token);
    expect(res.status).toBe(200);
    expect(res.body.collectedPaise).toBeGreaterThan(0);
    expect(res.body.byMethod.map((m: { method: string }) => m.method)).toEqual(
      expect.arrayContaining(['RAZORPAY', 'UPI']),
    );
    expect(res.body.onlinePayments).toBe(true);
  });
});
