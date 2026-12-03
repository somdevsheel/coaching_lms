import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InvoiceStatus, Prisma, type PaymentMethod } from '@prisma/client';
import { PERMISSIONS } from '@cip/shared-types';
import type {
  CreateInvoiceInput,
  FeePlanInput,
  RecordPaymentInput,
  z,
  invoiceListQuerySchema,
  invoicesFromPlanSchema,
} from '@cip/validation';
import { Inbox } from '../notifications/inbox';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../common/auth/scope.service';
import type { AuthenticatedUser } from '../common/auth/decorators';
import { Messenger } from '../notifications/notifications.module';
import { AppConfig } from '../config/app-config.service';
import { pageArgs, paginated } from '../common/util/pagination';
import { RazorpayGateway, type RazorpayPayment } from './razorpay.gateway';

type Tx = Prisma.TransactionClient;

export const rupees = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

/** Today's calendar date in the institute time zone (IST), as a UTC-midnight Date for DATE columns. */
export function istToday(now = new Date()): Date {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  return new Date(`${d}T00:00:00Z`);
}

export function computeTotals(subtotal: number, discount: number, taxRate: number) {
  const taxable = subtotal - discount;
  const tax = Math.round((taxable * taxRate) / 100);
  return { taxPaise: tax, totalPaise: taxable + tax };
}

export function statusFor(paid: number, total: number): InvoiceStatus {
  if (paid >= total) return 'PAID';
  return paid > 0 ? 'PARTIALLY_PAID' : 'ISSUED';
}

const OPEN: InvoiceStatus[] = ['ISSUED', 'PARTIALLY_PAID'];

const invoiceInclude = {
  lines: true,
  student: {
    select: {
      id: true,
      userId: true,
      studentCode: true,
      user: {
        select: {
          email: true,
          phone: true,
          profile: { select: { firstName: true, lastName: true } },
        },
      },
    },
  },
  course: { select: { id: true, code: true, title: true } },
  payments: { orderBy: { paidAt: 'asc' }, include: { refunds: true } },
} satisfies Prisma.InvoiceInclude;

@Injectable()
export class FeesService {
  private readonly logger = new Logger(FeesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly messenger: Messenger,
    private readonly config: AppConfig,
    private readonly gateway: RazorpayGateway,
    private readonly inbox: Inbox,
  ) {}

  // ------------------------------------------------------------------ fee plans

  listPlans() {
    return this.prisma.feePlan.findMany({
      include: {
        installments: { orderBy: { position: 'asc' } },
        course: { select: { id: true, code: true, title: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPlan(input: FeePlanInput) {
    return this.prisma.$transaction(async (tx) => {
      const plan = await tx.feePlan.create({
        data: {
          name: input.name,
          courseId: input.courseId,
          taxRatePercent: input.taxRatePercent,
          installments: {
            create: input.installments.map((i, idx) => ({ ...i, position: idx + 1 })),
          },
        },
        include: { installments: { orderBy: { position: 'asc' } } },
      });
      await this.audit.log(
        { action: 'fee_plan.created', entityType: 'fee_plan', entityId: plan.id, after: input },
        tx,
      );
      return plan;
    });
  }

  async setPlanActive(id: string, active: boolean) {
    const res = await this.prisma.feePlan.updateMany({ where: { id }, data: { active } });
    if (!res.count) throw new NotFoundException('Fee plan not found');
    await this.audit.log({
      action: active ? 'fee_plan.activated' : 'fee_plan.deactivated',
      entityType: 'fee_plan',
      entityId: id,
    });
  }

  // ------------------------------------------------------------------ invoices

  private async invoiceNo(tx: Tx) {
    const n = await this.prisma.nextSequence(tx, 'invoice_no_seq');
    return `INV-${istToday().getUTCFullYear()}-${String(n).padStart(6, '0')}`;
  }

  private async receiptNo(tx: Tx) {
    const n = await this.prisma.nextSequence(tx, 'receipt_no_seq');
    return `RCT-${istToday().getUTCFullYear()}-${String(n).padStart(6, '0')}`;
  }

  private async assertStudent(studentId: string) {
    const s = await this.prisma.student.findFirst({
      where: { id: studentId, deletedAt: null },
      select: { id: true },
    });
    if (!s) throw new NotFoundException('Student not found');
  }

  private async createInvoiceTx(
    tx: Tx,
    userId: string,
    data: {
      studentId: string;
      courseId?: string | null;
      feePlanId?: string | null;
      title: string;
      dueDate: Date;
      lines: { description: string; amountPaise: number }[];
      discountPaise: number;
      taxRatePercent: number;
      notes?: string;
    },
  ) {
    const subtotal = data.lines.reduce((s, l) => s + l.amountPaise, 0);
    const { taxPaise, totalPaise } = computeTotals(
      subtotal,
      data.discountPaise,
      data.taxRatePercent,
    );
    return tx.invoice.create({
      data: {
        invoiceNo: await this.invoiceNo(tx),
        studentId: data.studentId,
        courseId: data.courseId ?? null,
        feePlanId: data.feePlanId ?? null,
        title: data.title,
        issueDate: istToday(),
        dueDate: data.dueDate,
        subtotalPaise: subtotal,
        discountPaise: data.discountPaise,
        taxRatePercent: data.taxRatePercent,
        taxPaise,
        totalPaise,
        status: totalPaise === 0 ? 'PAID' : 'ISSUED',
        notes: data.notes,
        createdById: userId,
        lines: { create: data.lines },
      },
      include: invoiceInclude,
    });
  }

  async createInvoice(user: AuthenticatedUser, input: CreateInvoiceInput) {
    await this.assertStudent(input.studentId);
    const invoice = await this.prisma.$transaction(async (tx) => {
      const inv = await this.createInvoiceTx(tx, user.id, {
        ...input,
        dueDate: new Date(`${input.dueDate}T00:00:00Z`),
      });
      await this.audit.log(
        {
          action: 'invoice.created',
          entityType: 'invoice',
          entityId: inv.id,
          after: { invoiceNo: inv.invoiceNo, totalPaise: inv.totalPaise },
        },
        tx,
      );
      return inv;
    });
    await this.notifyInvoice(invoice);
    return invoice;
  }

  async invoicesFromPlan(user: AuthenticatedUser, input: z.infer<typeof invoicesFromPlanSchema>) {
    await this.assertStudent(input.studentId);
    const plan = await this.prisma.feePlan.findUnique({
      where: { id: input.feePlanId },
      include: { installments: { orderBy: { position: 'asc' } } },
    });
    if (!plan || !plan.active) throw new NotFoundException('Fee plan not found');
    const first = plan.installments[0]!;
    if (input.discountPaise > first.amountPaise)
      throw new BadRequestException('Discount cannot exceed the first instalment');
    const base = input.startDate ? new Date(`${input.startDate}T00:00:00Z`) : istToday();
    const invoices = await this.prisma.$transaction(async (tx) => {
      const out = [];
      for (const inst of plan.installments) {
        out.push(
          await this.createInvoiceTx(tx, user.id, {
            studentId: input.studentId,
            courseId: plan.courseId,
            feePlanId: plan.id,
            title: `${plan.name} — ${inst.label}`,
            dueDate: new Date(base.getTime() + inst.dueAfterDays * 86400_000),
            lines: [{ description: inst.label, amountPaise: inst.amountPaise }],
            discountPaise: inst.id === first.id ? input.discountPaise : 0,
            taxRatePercent: Number(plan.taxRatePercent),
          }),
        );
      }
      await this.audit.log(
        {
          action: 'invoice.generated_from_plan',
          entityType: 'student',
          entityId: input.studentId,
          after: { feePlanId: plan.id, invoices: out.map((i) => i.invoiceNo) },
        },
        tx,
      );
      return out;
    });
    if (invoices[0]) await this.notifyInvoice(invoices[0]);
    return invoices;
  }

  async listInvoices(q: z.infer<typeof invoiceListQuerySchema>) {
    const where: Prisma.InvoiceWhereInput = {
      studentId: q.studentId,
      status: q.status,
      ...(q.overdue === 'true' ? { status: { in: OPEN }, dueDate: { lt: istToday() } } : {}),
      ...(q.search
        ? {
            OR: [
              { invoiceNo: { contains: q.search, mode: 'insensitive' } },
              { title: { contains: q.search, mode: 'insensitive' } },
              { student: { studentCode: { contains: q.search, mode: 'insensitive' } } },
              {
                student: {
                  user: {
                    profile: {
                      OR: [
                        { firstName: { contains: q.search, mode: 'insensitive' } },
                        { lastName: { contains: q.search, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.invoice.findMany({
        where,
        include: { student: invoiceInclude.student },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        ...pageArgs(q),
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return paginated(items.map(this.withBalance), total, q);
  }

  private withBalance = <
    T extends { totalPaise: number; paidPaise: number; status: InvoiceStatus; dueDate: Date },
  >(
    i: T,
  ) => ({
    ...i,
    balancePaise: i.status === 'CANCELLED' ? 0 : Math.max(0, i.totalPaise - i.paidPaise),
    overdue: OPEN.includes(i.status) && i.dueDate < istToday(),
  });

  /** Staff with fees.read, or the student the invoice belongs to. */
  async getInvoice(user: AuthenticatedUser, id: string) {
    const inv = await this.prisma.invoice.findUnique({ where: { id }, include: invoiceInclude });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (!user.permissions.has(PERMISSIONS.FEES_READ)) {
      const own = await this.scope.studentId(user);
      if (own !== inv.studentId) throw new NotFoundException('Invoice not found');
    }
    return this.withBalance(inv);
  }

  async cancelInvoice(id: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, id);
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
      if (inv.status === 'CANCELLED') throw new ConflictException('Invoice is already cancelled');
      if (inv.paidPaise > 0)
        throw new ConflictException('Refund the payments before cancelling this invoice');
      const updated = await tx.invoice.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason },
      });
      await this.audit.log(
        { action: 'invoice.cancelled', entityType: 'invoice', entityId: id, after: { reason } },
        tx,
      );
      return updated;
    });
  }

  async mine(user: AuthenticatedUser) {
    const studentId = await this.scope.requireStudentId(user);
    const invoices = await this.prisma.invoice.findMany({
      where: { studentId, status: { not: 'CANCELLED' } },
      include: { lines: true, payments: { orderBy: { paidAt: 'asc' } } },
      orderBy: { dueDate: 'asc' },
    });
    const items = invoices.map(this.withBalance);
    return {
      onlinePayments: this.gateway.enabled,
      totals: {
        billedPaise: items.reduce((s, i) => s + i.totalPaise, 0),
        paidPaise: items.reduce((s, i) => s + i.paidPaise, 0),
        duePaise: items.reduce((s, i) => s + i.balancePaise, 0),
        overduePaise: items.filter((i) => i.overdue).reduce((s, i) => s + i.balancePaise, 0),
      },
      invoices: items,
    };
  }

  // ------------------------------------------------------------------ payments

  private async lockInvoice(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM invoices WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Invoice not found');
  }

  /** Adds a payment to an invoice under a row lock. Gateway payments are never rejected: money was received. */
  private async applyPayment(
    tx: Tx,
    p: {
      invoiceId: string;
      amountPaise: number;
      method: PaymentMethod;
      reference?: string;
      paidAt: Date;
      recordedById?: string | null;
      razorpayOrderId?: string;
      razorpayPaymentId?: string;
    },
    opts: { rejectOverpayment: boolean },
  ) {
    await this.lockInvoice(tx, p.invoiceId);
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId } });
    if (opts.rejectOverpayment) {
      if (inv.status === 'CANCELLED') throw new ConflictException('This invoice is cancelled');
      const balance = inv.totalPaise - inv.paidPaise;
      if (p.amountPaise > balance)
        throw new BadRequestException(`Amount exceeds the balance due (${rupees(balance)})`);
    }
    const payment = await tx.payment.create({
      data: {
        receiptNo: await this.receiptNo(tx),
        invoiceId: inv.id,
        studentId: inv.studentId,
        amountPaise: p.amountPaise,
        method: p.method,
        reference: p.reference,
        paidAt: p.paidAt,
        recordedById: p.recordedById ?? null,
        razorpayOrderId: p.razorpayOrderId,
        razorpayPaymentId: p.razorpayPaymentId,
      },
    });
    const paid = inv.paidPaise + p.amountPaise;
    await tx.invoice.update({
      where: { id: inv.id },
      data: {
        paidPaise: paid,
        status: inv.status === 'CANCELLED' ? 'CANCELLED' : statusFor(paid, inv.totalPaise),
      },
    });
    if (inv.status === 'CANCELLED' || paid > inv.totalPaise) {
      this.logger.warn(
        { invoiceId: inv.id, paymentId: payment.id },
        'Payment exceeds invoice balance; refund may be needed',
      );
    }
    await this.audit.log(
      {
        action: 'payment.recorded',
        entityType: 'payment',
        entityId: payment.id,
        after: { invoiceNo: inv.invoiceNo, amountPaise: p.amountPaise, method: p.method },
      },
      tx,
    );
    return payment;
  }

  async recordPayment(user: AuthenticatedUser, invoiceId: string, input: RecordPaymentInput) {
    const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
    if (paidAt.getTime() > Date.now() + 60_000)
      throw new BadRequestException('Payment date cannot be in the future');
    const payment = await this.prisma.$transaction((tx) =>
      this.applyPayment(
        tx,
        { invoiceId, ...input, paidAt, recordedById: user.id },
        { rejectOverpayment: true },
      ),
    );
    await this.notifyReceipt(payment.id);
    return this.getPayment(user, payment.id);
  }

  async getPayment(user: AuthenticatedUser, id: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        refunds: { orderBy: { createdAt: 'asc' } },
        invoice: {
          select: {
            id: true,
            invoiceNo: true,
            title: true,
            totalPaise: true,
            paidPaise: true,
            status: true,
          },
        },
        student: invoiceInclude.student,
      },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (!user.permissions.has(PERMISSIONS.FEES_READ)) {
      const own = await this.scope.studentId(user);
      if (own !== payment.studentId) throw new NotFoundException('Payment not found');
    }
    const institute = await this.prisma.instituteProfile.findUnique({
      where: { id: 1 },
      select: { name: true, legalName: true, address: true, phone: true, email: true, gstin: true },
    });
    return { ...payment, institute };
  }

  async listPayments(q: {
    page: number;
    pageSize: number;
    from?: string;
    to?: string;
    method?: PaymentMethod;
  }) {
    const where: Prisma.PaymentWhereInput = {
      method: q.method,
      paidAt: {
        ...(q.from ? { gte: new Date(`${q.from}T00:00:00+05:30`) } : {}),
        ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999+05:30`) } : {}),
      },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        include: {
          invoice: { select: { invoiceNo: true, title: true } },
          student: invoiceInclude.student,
        },
        orderBy: { paidAt: 'desc' },
        ...pageArgs(q),
      }),
      this.prisma.payment.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  // ------------------------------------------------------------------ online (Razorpay)

  /** Creates a Razorpay order for the invoice balance. Only the invoice's student (or fee staff) may pay. */
  async createOrder(user: AuthenticatedUser, invoiceId: string) {
    const inv = await this.getInvoice(user, invoiceId);
    if (inv.status === 'CANCELLED' || inv.balancePaise <= 0)
      throw new ConflictException('Nothing is due on this invoice');
    if (inv.balancePaise < 100)
      throw new BadRequestException('Amounts under ₹1 cannot be paid online');
    const order = await this.gateway.createOrder(inv.balancePaise, inv.invoiceNo, {
      invoice_id: inv.id,
      invoice_no: inv.invoiceNo,
      student_code: inv.student.studentCode,
    });
    await this.prisma.paymentOrder.create({
      data: {
        invoiceId: inv.id,
        studentId: inv.studentId,
        amountPaise: order.amount,
        razorpayOrderId: order.id,
        createdById: user.id,
      },
    });
    const institute = await this.prisma.instituteProfile.findUnique({
      where: { id: 1 },
      select: { name: true },
    });
    const profile = inv.student.user.profile;
    return {
      keyId: this.gateway.keyId,
      orderId: order.id,
      amountPaise: order.amount,
      currency: order.currency,
      name: institute?.name ?? 'Institute',
      description: `${inv.invoiceNo} — ${inv.title}`,
      prefill: {
        name: profile ? `${profile.firstName} ${profile.lastName}` : undefined,
        email: inv.student.user.email ?? undefined,
        contact: inv.student.user.phone ?? undefined,
      },
    };
  }

  /**
   * Checkout success callback. The signature proves the ids came from Razorpay; the payment is then
   * fetched from Razorpay so the recorded amount and status never come from the browser.
   */
  async verifyCheckout(
    user: AuthenticatedUser,
    orderId: string,
    paymentId: string,
    signature: string,
  ) {
    if (!this.gateway.verifyPaymentSignature(orderId, paymentId, signature))
      throw new BadRequestException('Payment verification failed');
    const order = await this.prisma.paymentOrder.findUnique({
      where: { razorpayOrderId: orderId },
    });
    if (!order) throw new NotFoundException('Order not found');
    await this.getInvoice(user, order.invoiceId); // ownership
    const payment = await this.gateway.fetchPayment(paymentId);
    if (payment.order_id !== orderId)
      throw new BadRequestException('Payment does not belong to this order');
    if (payment.status !== 'captured') {
      return {
        status: 'pending' as const,
        message: 'Payment received by the bank; confirmation is pending.',
      };
    }
    const recorded = await this.applyGatewayPayment(payment);
    return { status: 'paid' as const, paymentId: recorded.id, receiptNo: recorded.receiptNo };
  }

  /** Idempotent: the Razorpay payment id is unique, so checkout callback and webhook can race safely. */
  private async applyGatewayPayment(p: RazorpayPayment) {
    const existing = await this.prisma.payment.findUnique({ where: { razorpayPaymentId: p.id } });
    if (existing) return existing;
    const order = p.order_id
      ? await this.prisma.paymentOrder.findUnique({ where: { razorpayOrderId: p.order_id } })
      : null;
    if (!order) throw new NotFoundException(`No order for Razorpay payment ${p.id}`);
    try {
      const payment = await this.prisma.$transaction(async (tx) => {
        const pay = await this.applyPayment(
          tx,
          {
            invoiceId: order.invoiceId,
            amountPaise: p.amount,
            method: 'RAZORPAY',
            reference: p.method ? `razorpay:${p.method}` : 'razorpay',
            paidAt: new Date(p.created_at * 1000),
            razorpayOrderId: order.razorpayOrderId,
            razorpayPaymentId: p.id,
          },
          { rejectOverpayment: false },
        );
        await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'PAID' } });
        return pay;
      });
      await this.notifyReceipt(payment.id);
      return payment;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return this.prisma.payment.findUniqueOrThrow({ where: { razorpayPaymentId: p.id } });
      }
      throw err;
    }
  }

  /** Signed webhook from Razorpay. Each event id is processed at most once. */
  async handleWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    eventId: string | undefined,
  ) {
    if (!rawBody || !this.gateway.verifyWebhookSignature(rawBody, signature))
      throw new UnauthorizedException('Invalid webhook signature');
    const event = JSON.parse(rawBody.toString('utf8')) as {
      event: string;
      payload: {
        payment?: { entity: RazorpayPayment };
        refund?: { entity: { id: string; payment_id: string; amount: number; status: string } };
      };
    };
    const id =
      eventId ??
      `${event.event}:${event.payload.payment?.entity.id ?? event.payload.refund?.entity.id}`;
    try {
      await this.prisma.webhookEvent.create({
        data: {
          id: id.slice(0, 80),
          provider: 'razorpay',
          type: event.event,
          payload: event as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const seen = await this.prisma.webhookEvent.findUnique({ where: { id: id.slice(0, 80) } });
        if (seen?.processedAt) return { duplicate: true };
      } else throw err;
    }
    try {
      switch (event.event) {
        case 'payment.captured':
          if (event.payload.payment) await this.applyGatewayPayment(event.payload.payment.entity);
          break;
        case 'payment.failed': {
          const p = event.payload.payment?.entity;
          if (p?.order_id)
            await this.prisma.paymentOrder.updateMany({
              where: { razorpayOrderId: p.order_id, status: 'CREATED' },
              data: {
                status: 'FAILED',
                failureReason: p.error_description?.slice(0, 300) ?? 'Payment failed',
              },
            });
          break;
        }
        case 'refund.processed':
        case 'refund.failed':
          if (event.payload.refund)
            await this.settleRefund(
              event.payload.refund.entity,
              event.event === 'refund.processed',
            );
          break;
        default:
          break;
      }
      await this.prisma.webhookEvent.update({
        where: { id: id.slice(0, 80) },
        data: { processedAt: new Date() },
      });
    } catch (err) {
      await this.prisma.webhookEvent.update({
        where: { id: id.slice(0, 80) },
        data: { error: (err as Error).message.slice(0, 500) },
      });
      throw err; // non-2xx makes Razorpay retry
    }
    return { ok: true };
  }

  // ------------------------------------------------------------------ refunds

  async refund(user: AuthenticatedUser, paymentId: string, amountPaise: number, reason: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');
    const online = payment.method === 'RAZORPAY';

    // 1. Reserve the refund (amounts adjusted under row locks) before any money moves.
    const refund = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const fresh = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (amountPaise > fresh.amountPaise - fresh.refundedPaise)
        throw new BadRequestException('Refund exceeds the refundable amount');
      const r = await tx.refund.create({
        data: {
          paymentId,
          amountPaise,
          reason,
          status: online ? 'PENDING' : 'PROCESSED',
          processedAt: online ? null : new Date(),
          createdById: user.id,
        },
      });
      await this.applyRefundAmount(tx, paymentId, amountPaise);
      await this.audit.log(
        {
          action: 'payment.refund_initiated',
          entityType: 'payment',
          entityId: paymentId,
          after: { amountPaise, reason, refundId: r.id, method: payment.method },
        },
        tx,
      );
      return r;
    });
    if (!online) return refund;

    // 2. Ask Razorpay to return the money; undo the reservation if it refuses.
    try {
      const g = await this.gateway.refund(payment.razorpayPaymentId!, amountPaise, {
        reason: reason.slice(0, 200),
        refund_id: refund.id,
      });
      return this.prisma.refund.update({
        where: { id: refund.id },
        data: {
          razorpayRefundId: g.id,
          ...(g.status === 'processed' ? { status: 'PROCESSED', processedAt: new Date() } : {}),
        },
      });
    } catch (err) {
      await this.prisma.$transaction(async (tx) => {
        await tx.refund.update({
          where: { id: refund.id },
          data: { status: 'FAILED', processedAt: new Date() },
        });
        await this.applyRefundAmount(tx, paymentId, -amountPaise);
      });
      throw err;
    }
  }

  /** Reduces paid amounts as soon as a refund is initiated; reversed if the gateway reports failure. */
  private async applyRefundAmount(tx: Tx, paymentId: string, delta: number) {
    const p = await tx.payment.update({
      where: { id: paymentId },
      data: { refundedPaise: { increment: delta } },
    });
    await tx.payment.update({
      where: { id: paymentId },
      data: {
        status:
          p.refundedPaise === 0
            ? 'SUCCEEDED'
            : p.refundedPaise >= p.amountPaise
              ? 'REFUNDED'
              : 'PARTIALLY_REFUNDED',
      },
    });
    await this.lockInvoice(tx, p.invoiceId);
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId } });
    const paid = inv.paidPaise - delta;
    await tx.invoice.update({
      where: { id: inv.id },
      data: {
        paidPaise: paid,
        status: inv.status === 'CANCELLED' ? 'CANCELLED' : statusFor(paid, inv.totalPaise),
      },
    });
  }

  private async settleRefund(
    entity: { id: string; payment_id: string; amount: number },
    ok: boolean,
  ) {
    await this.prisma.$transaction(async (tx) => {
      let refund = await tx.refund.findUnique({ where: { razorpayRefundId: entity.id } });
      const payment = await tx.payment.findUnique({
        where: { razorpayPaymentId: entity.payment_id },
      });
      if (!refund && payment) {
        // Our own reservation whose gateway id is not stored yet (webhook raced our update)…
        const reserved = await tx.refund.findFirst({
          where: {
            paymentId: payment.id,
            razorpayRefundId: null,
            status: 'PENDING',
            amountPaise: entity.amount,
          },
          orderBy: { createdAt: 'asc' },
        });
        if (reserved) {
          refund = await tx.refund.update({
            where: { id: reserved.id },
            data: { razorpayRefundId: entity.id },
          });
        } else if (ok) {
          // …or a refund issued directly in the Razorpay dashboard: record it so books stay right.
          await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
          await tx.refund.create({
            data: {
              paymentId: payment.id,
              amountPaise: entity.amount,
              reason: 'Refunded via Razorpay dashboard',
              status: 'PROCESSED',
              processedAt: new Date(),
              razorpayRefundId: entity.id,
            },
          });
          await this.applyRefundAmount(tx, payment.id, entity.amount);
          return;
        }
      }
      if (!refund || refund.status !== 'PENDING') return;
      await tx.refund.update({
        where: { id: refund.id },
        data: { status: ok ? 'PROCESSED' : 'FAILED', processedAt: new Date() },
      });
      if (!ok) await this.applyRefundAmount(tx, refund.paymentId, -refund.amountPaise);
    });
  }

  // ------------------------------------------------------------------ reports

  async summary(from?: string, to?: string) {
    const range = {
      ...(from ? { gte: new Date(`${from}T00:00:00+05:30`) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999+05:30`) } : {}),
    };
    const today = istToday();
    const [billed, collected, refunded, open, overdue, byMethod] = await Promise.all([
      this.prisma.invoice.aggregate({
        where: { status: { not: 'CANCELLED' }, createdAt: range },
        _sum: { totalPaise: true },
        _count: true,
      }),
      this.prisma.payment.aggregate({
        where: { paidAt: range },
        _sum: { amountPaise: true },
        _count: true,
      }),
      this.prisma.refund.aggregate({
        where: { status: { in: ['PROCESSED', 'PENDING'] }, createdAt: range },
        _sum: { amountPaise: true },
      }),
      this.prisma.invoice.findMany({
        where: { status: { in: OPEN } },
        select: { totalPaise: true, paidPaise: true },
      }),
      this.prisma.invoice.findMany({
        where: { status: { in: OPEN }, dueDate: { lt: today } },
        select: { totalPaise: true, paidPaise: true },
      }),
      this.prisma.payment.groupBy({
        by: ['method'],
        where: { paidAt: range },
        _sum: { amountPaise: true },
        _count: true,
      }),
    ]);
    const balance = (rows: { totalPaise: number; paidPaise: number }[]) =>
      rows.reduce((s, r) => s + Math.max(0, r.totalPaise - r.paidPaise), 0);
    return {
      billedPaise: billed._sum.totalPaise ?? 0,
      invoiceCount: billed._count,
      collectedPaise: collected._sum.amountPaise ?? 0,
      paymentCount: collected._count,
      refundedPaise: refunded._sum.amountPaise ?? 0,
      outstandingPaise: balance(open),
      overduePaise: balance(overdue),
      overdueCount: overdue.length,
      byMethod: byMethod.map((m) => ({
        method: m.method,
        amountPaise: m._sum.amountPaise ?? 0,
        count: m._count,
      })),
      onlinePayments: this.gateway.enabled,
    };
  }

  // ------------------------------------------------------------------ reminders

  /**
   * Emails students about unpaid invoices: once when due within 3 days, then weekly while overdue.
   * Each invoice is claimed with a conditional update first, so concurrent workers never double-send.
   */
  async sendReminders(now = new Date()): Promise<number> {
    const today = istToday(now);
    const soon = new Date(today.getTime() + 3 * 86400_000);
    const weekAgo = new Date(now.getTime() - 7 * 86400_000);
    const due = await this.prisma.invoice.findMany({
      where: {
        status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        OR: [
          { dueDate: { gte: today, lte: soon }, lastReminderAt: null },
          {
            dueDate: { lt: today },
            OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: weekAgo } }],
          },
        ],
      },
      include: { student: { select: { user: { select: { email: true } } } } },
      take: 500,
    });
    let sent = 0;
    for (const inv of due) {
      const balance = inv.totalPaise - inv.paidPaise;
      const to = inv.student.user.email;
      if (balance <= 0 || !to) continue;
      const claimed = await this.prisma.invoice.updateMany({
        where: { id: inv.id, lastReminderAt: inv.lastReminderAt },
        data: { lastReminderAt: now },
      });
      if (!claimed.count) continue;
      const overdue = inv.dueDate < today;
      const dueStr = inv.dueDate.toISOString().slice(0, 10);
      await this.messenger
        .sendMail({
          to,
          subject: overdue
            ? `Overdue: invoice ${inv.invoiceNo} (${rupees(balance)})`
            : `Reminder: invoice ${inv.invoiceNo} is due on ${dueStr}`,
          text: `${overdue ? 'This invoice is overdue' : 'This is a reminder that an invoice is due soon'}: ${inv.title}.\nBalance due: ${rupees(balance)}\nDue date: ${dueStr}\n\nView and pay: ${this.config.get('APP_PUBLIC_URL')}/my/fees`,
        })
        .then(() => sent++)
        .catch((err) => this.logger.warn({ err, invoiceId: inv.id }, 'Reminder email failed'));
    }
    return sent;
  }

  // ------------------------------------------------------------------ notifications

  private async notifyInvoice(inv: {
    invoiceNo: string;
    title: string;
    totalPaise: number;
    dueDate: Date;
    student: { userId?: string; user: { email: string | null } };
  }) {
    if (inv.totalPaise === 0) return;
    if (inv.student.userId)
      await this.inbox.notify([inv.student.userId], {
        title: `New invoice ${inv.invoiceNo}`,
        body: `${inv.title}: ${rupees(inv.totalPaise)} due ${inv.dueDate.toISOString().slice(0, 10)}.`,
        link: '/my/fees',
      });
    const to = inv.student.user.email;
    if (!to) return;
    const link = `${this.config.get('APP_PUBLIC_URL')}/my/fees`;
    await this.messenger
      .sendMail({
        to,
        subject: `Invoice ${inv.invoiceNo}: ${rupees(inv.totalPaise)} due ${inv.dueDate.toISOString().slice(0, 10)}`,
        text: `A new invoice has been issued: ${inv.title}.\nAmount: ${rupees(inv.totalPaise)}\nDue date: ${inv.dueDate.toISOString().slice(0, 10)}\n\nView and pay: ${link}`,
      })
      .catch((err) => this.logger.warn({ err }, 'Invoice email failed'));
  }

  private async notifyReceipt(paymentId: string) {
    const p = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        invoice: { select: { invoiceNo: true, totalPaise: true, paidPaise: true } },
        student: { select: { userId: true, user: { select: { email: true } } } },
      },
    });
    if (!p) return;
    await this.inbox.notify([p.student.userId], {
      title: 'Payment received',
      body: `${rupees(p.amountPaise)} received for invoice ${p.invoice.invoiceNo}. Receipt ${p.receiptNo}.`,
      link: `/receipts/${p.id}`,
    });
    const to = p.student.user.email;
    if (!to) return;
    await this.messenger
      .sendMail({
        to,
        subject: `Payment received — receipt ${p.receiptNo}`,
        text: `We received ${rupees(p.amountPaise)} towards invoice ${p.invoice.invoiceNo}.\nReceipt: ${p.receiptNo}\nBalance due: ${rupees(Math.max(0, p.invoice.totalPaise - p.invoice.paidPaise))}\n\nReceipt: ${this.config.get('APP_PUBLIC_URL')}/receipts/${p.id}`,
      })
      .catch((err) => this.logger.warn({ err }, 'Receipt email failed'));
  }
}
