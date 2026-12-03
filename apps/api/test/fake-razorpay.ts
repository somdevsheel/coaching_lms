import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Minimal stand-in for the Razorpay REST API (orders, payments, refunds) used only by tests,
 * so the real HTTP gateway client is exercised end to end.
 */
export class FakeRazorpay {
  server!: Server;
  url!: string;
  orders = new Map<
    string,
    { id: string; amount: number; currency: string; status: string; receipt: string }
  >();
  payments = new Map<
    string,
    {
      id: string;
      order_id: string;
      amount: number;
      currency: string;
      status: string;
      method: string;
      created_at: number;
    }
  >();
  refunds: { id: string; payment_id: string; amount: number; status: string }[] = [];
  requests: { method: string; path: string; auth: string | undefined }[] = [];

  constructor(
    readonly keyId: string,
    readonly keySecret: string,
    readonly webhookSecret: string,
  ) {}

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        this.requests.push({
          method: req.method!,
          path: req.url!,
          auth: req.headers.authorization,
        });
        const expected = `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`;
        const send = (status: number, data: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(data));
        };
        if (req.headers.authorization !== expected)
          return send(401, {
            error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' },
          });
        const json = body ? JSON.parse(body) : {};
        if (req.method === 'POST' && req.url === '/v1/orders') {
          const order = {
            id: `order_${randomBytes(7).toString('hex')}`,
            amount: json.amount,
            currency: json.currency,
            status: 'created',
            receipt: json.receipt,
          };
          this.orders.set(order.id, order);
          return send(200, order);
        }
        const pay = req.url!.match(/^\/v1\/payments\/([^/]+)$/);
        if (req.method === 'GET' && pay) {
          const p = this.payments.get(decodeURIComponent(pay[1]!));
          return p
            ? send(200, p)
            : send(400, { error: { description: 'The id provided does not exist' } });
        }
        const refund = req.url!.match(/^\/v1\/payments\/([^/]+)\/refund$/);
        if (req.method === 'POST' && refund) {
          const p = this.payments.get(decodeURIComponent(refund[1]!));
          if (!p) return send(400, { error: { description: 'The id provided does not exist' } });
          const r = {
            id: `rfnd_${randomBytes(7).toString('hex')}`,
            payment_id: p.id,
            amount: json.amount,
            status: 'pending',
          };
          this.refunds.push(r);
          return send(200, r);
        }
        send(404, { error: { description: 'not found' } });
      });
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    return new Promise((r) => this.server.close(() => r()));
  }

  /** Simulates the customer paying an order in Checkout; returns the handler payload. */
  pay(orderId: string, status: 'captured' | 'authorized' = 'captured') {
    const order = this.orders.get(orderId)!;
    const id = `pay_${randomBytes(7).toString('hex')}`;
    const payment = {
      id,
      order_id: orderId,
      amount: order.amount,
      currency: 'INR',
      status,
      method: 'upi',
      created_at: Math.floor(Date.now() / 1000),
    };
    this.payments.set(id, payment);
    const signature = createHmac('sha256', this.keySecret).update(`${orderId}|${id}`).digest('hex');
    return {
      payment,
      handler: {
        razorpay_order_id: orderId,
        razorpay_payment_id: id,
        razorpay_signature: signature,
      },
    };
  }

  webhook(event: string, payload: Record<string, unknown>) {
    const raw = JSON.stringify({
      entity: 'event',
      event,
      payload,
      created_at: Math.floor(Date.now() / 1000),
    });
    return {
      raw,
      signature: createHmac('sha256', this.webhookSecret).update(raw).digest('hex'),
      eventId: `evt_${randomBytes(7).toString('hex')}`,
    };
  }
}
