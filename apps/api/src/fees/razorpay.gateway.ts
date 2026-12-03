import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../config/app-config.service';

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
}

export interface RazorpayPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  /** created | authorized | captured | refunded | failed */
  status: string;
  method?: string;
  created_at: number;
  error_description?: string | null;
}

export interface RazorpayRefund {
  id: string;
  payment_id: string;
  amount: number;
  /** pending | processed | failed */
  status: string;
}

const hmacHex = (secret: string, data: string | Buffer) =>
  createHmac('sha256', secret).update(data).digest('hex');

export function safeEqualHexStrings(a: string, b: string): boolean {
  if (!/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b)) return false;
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Razorpay REST client (Orders, Payments, Refunds) and signature checks, per
 * https://razorpay.com/docs/api/. Only the key id is ever sent to browsers.
 */
@Injectable()
export class RazorpayGateway {
  private readonly logger = new Logger(RazorpayGateway.name);

  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return Boolean(
      this.config.get('RAZORPAY_KEY_ID') &&
      this.config.get('RAZORPAY_KEY_SECRET') &&
      this.config.get('RAZORPAY_WEBHOOK_SECRET'),
    );
  }

  get keyId(): string {
    this.assertEnabled();
    return this.config.get('RAZORPAY_KEY_ID')!;
  }

  private assertEnabled(): void {
    if (!this.enabled)
      throw new ServiceUnavailableException(
        'Online payments are not configured for this institute',
      );
  }

  /** Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
    this.assertEnabled();
    const expected = hmacHex(this.config.get('RAZORPAY_KEY_SECRET')!, `${orderId}|${paymentId}`);
    return safeEqualHexStrings(expected, signature);
  }

  /** Webhook signature: HMAC_SHA256(raw request body, webhook_secret). */
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!this.enabled || !signature) return false;
    const expected = hmacHex(this.config.get('RAZORPAY_WEBHOOK_SECRET')!, rawBody);
    return safeEqualHexStrings(expected, signature);
  }

  createOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
    return this.call<RazorpayOrder>('POST', '/v1/orders', {
      amount: amountPaise,
      currency: 'INR',
      receipt: receipt.slice(0, 40),
      notes,
    });
  }

  fetchPayment(paymentId: string) {
    return this.call<RazorpayPayment>('GET', `/v1/payments/${encodeURIComponent(paymentId)}`);
  }

  refund(paymentId: string, amountPaise: number, notes: Record<string, string>) {
    return this.call<RazorpayRefund>(
      'POST',
      `/v1/payments/${encodeURIComponent(paymentId)}/refund`,
      {
        amount: amountPaise,
        notes,
      },
    );
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    this.assertEnabled();
    const auth = Buffer.from(
      `${this.config.get('RAZORPAY_KEY_ID')}:${this.config.get('RAZORPAY_KEY_SECRET')}`,
    ).toString('base64');
    let res: Response;
    try {
      res = await fetch(new URL(path, this.config.get('RAZORPAY_API_URL')), {
        method,
        headers: {
          Authorization: `Basic ${auth}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      this.logger.error({ err, path }, 'Razorpay request failed');
      throw new BadGatewayException('Payment gateway is unreachable. Please try again.');
    }
    const data = (await res.json().catch(() => ({}))) as T & {
      error?: { description?: string; code?: string };
    };
    if (!res.ok) {
      this.logger.warn({ status: res.status, path, code: data.error?.code }, 'Razorpay error');
      throw new BadGatewayException(
        data.error?.description ?? `Payment gateway error (${res.status})`,
      );
    }
    return data;
  }
}
