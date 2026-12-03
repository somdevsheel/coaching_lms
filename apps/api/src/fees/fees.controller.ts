import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { PERMISSIONS } from '@cip/shared-types';
import {
  cancelInvoiceSchema,
  createInvoiceSchema,
  dateRangeQuerySchema,
  feePlanSchema,
  invoiceListQuerySchema,
  invoicesFromPlanSchema,
  recordPaymentSchema,
  refundSchema,
  verifyRazorpaySchema,
  z,
  type CreateInvoiceInput,
  type FeePlanInput,
  type RecordPaymentInput,
} from '@cip/validation';
import {
  AllowUserTypes,
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../common/auth/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod/zod';
import { FeesService } from './fees.service';

const paymentListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  method: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'RAZORPAY']).optional(),
});

@ApiTags('fees')
@ApiBearerAuth()
@Controller({ path: 'fees', version: '1' })
export class FeesController {
  constructor(private readonly fees: FeesService) {}

  @Get('me')
  @AllowUserTypes('STUDENT')
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.fees.mine(user);
  }

  @Get('summary')
  @RequirePermissions(PERMISSIONS.FEES_READ)
  @ApiZodQuery(dateRangeQuerySchema)
  summary(@ZQuery(dateRangeQuerySchema) q: z.infer<typeof dateRangeQuerySchema>) {
    return this.fees.summary(q.from, q.to);
  }

  @Get('plans')
  @RequirePermissions(PERMISSIONS.FEES_READ)
  plans() {
    return this.fees.listPlans();
  }

  @Post('plans')
  @RequirePermissions(PERMISSIONS.FEES_MANAGE)
  @ApiZodBody(feePlanSchema)
  createPlan(@ZBody(feePlanSchema) body: FeePlanInput) {
    return this.fees.createPlan(body);
  }

  @Patch('plans/:id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.FEES_MANAGE)
  async setActive(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(z.object({ active: z.boolean() })) body: { active: boolean },
  ) {
    await this.fees.setPlanActive(id, body.active);
  }
}

@ApiTags('fees')
@ApiBearerAuth()
@Controller({ path: 'invoices', version: '1' })
export class InvoicesController {
  constructor(private readonly fees: FeesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.FEES_READ)
  @ApiZodQuery(invoiceListQuerySchema)
  list(@ZQuery(invoiceListQuerySchema) q: z.infer<typeof invoiceListQuerySchema>) {
    return this.fees.listInvoices(q);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.FEES_MANAGE)
  @ApiZodBody(createInvoiceSchema)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(createInvoiceSchema) body: CreateInvoiceInput,
  ) {
    return this.fees.createInvoice(user, body);
  }

  @Post('from-plan')
  @RequirePermissions(PERMISSIONS.FEES_MANAGE)
  @ApiZodBody(invoicesFromPlanSchema)
  fromPlan(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(invoicesFromPlanSchema) body: z.infer<typeof invoicesFromPlanSchema>,
  ) {
    return this.fees.invoicesFromPlan(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.fees.getInvoice(user, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.FEES_MANAGE)
  @ApiZodBody(cancelInvoiceSchema)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(cancelInvoiceSchema) body: z.infer<typeof cancelInvoiceSchema>,
  ) {
    return this.fees.cancelInvoice(id, body.reason);
  }

  /** Record an offline payment (cash, UPI to the institute account, card machine, cheque…). */
  @Post(':id/payments')
  @RequirePermissions(PERMISSIONS.PAYMENTS_RECORD)
  @ApiZodBody(recordPaymentSchema)
  record(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(recordPaymentSchema) body: RecordPaymentInput,
  ) {
    return this.fees.recordPayment(user, id, body);
  }

  /** Start an online payment: returns Razorpay Checkout options (public key id + order id). */
  @Post(':id/pay')
  @HttpCode(200)
  pay(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.fees.createOrder(user, id);
  }
}

@ApiTags('fees')
@Controller({ path: 'payments', version: '1' })
export class PaymentsController {
  constructor(private readonly fees: FeesService) {}

  @ApiBearerAuth()
  @Get()
  @RequirePermissions(PERMISSIONS.FEES_READ)
  @ApiZodQuery(paymentListQuery)
  list(@ZQuery(paymentListQuery) q: z.infer<typeof paymentListQuery>) {
    return this.fees.listPayments(q);
  }

  @ApiBearerAuth()
  @Post('razorpay/verify')
  @HttpCode(200)
  @ApiZodBody(verifyRazorpaySchema)
  verify(
    @CurrentUser() user: AuthenticatedUser,
    @ZBody(verifyRazorpaySchema) body: z.infer<typeof verifyRazorpaySchema>,
  ) {
    return this.fees.verifyCheckout(
      user,
      body.razorpay_order_id,
      body.razorpay_payment_id,
      body.razorpay_signature,
    );
  }

  /** Razorpay webhook. Authenticated by HMAC signature over the raw body. */
  @Public()
  @SkipThrottle()
  @ApiExcludeEndpoint()
  @Post('razorpay/webhook')
  @HttpCode(200)
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Headers('x-razorpay-event-id') eventId: string | undefined,
    @Body() _body: unknown,
  ) {
    return this.fees.handleWebhook(req.rawBody, signature, eventId);
  }

  @ApiBearerAuth()
  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.fees.getPayment(user, id);
  }

  @ApiBearerAuth()
  @Post(':id/refunds')
  @RequirePermissions(PERMISSIONS.PAYMENTS_REFUND)
  @ApiZodBody(refundSchema)
  refund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(refundSchema) body: z.infer<typeof refundSchema>,
  ) {
    return this.fees.refund(user, id, body.amountPaise, body.reason);
  }
}
