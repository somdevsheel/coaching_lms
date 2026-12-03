import { createHmac } from 'node:crypto';
import { computeTotals, istToday, statusFor } from './fees.service';
import { RazorpayGateway, safeEqualHexStrings } from './razorpay.gateway';
import type { AppConfig } from '../config/app-config.service';

describe('fee maths', () => {
  it('applies discount before tax and rounds tax to the paisa', () => {
    expect(computeTotals(2_000_000, 500_000, 18)).toEqual({
      taxPaise: 270_000,
      totalPaise: 1_770_000,
    });
    expect(computeTotals(999, 0, 18)).toEqual({ taxPaise: 180, totalPaise: 1179 });
    expect(computeTotals(1000, 0, 0)).toEqual({ taxPaise: 0, totalPaise: 1000 });
  });

  it('derives invoice status from paid amounts', () => {
    expect(statusFor(0, 100)).toBe('ISSUED');
    expect(statusFor(40, 100)).toBe('PARTIALLY_PAID');
    expect(statusFor(100, 100)).toBe('PAID');
    expect(statusFor(120, 100)).toBe('PAID');
  });

  it('uses the IST calendar date', () => {
    // 20:00 UTC on 31 Mar is already 1 Apr in India.
    expect(istToday(new Date('2030-03-31T20:00:00Z')).toISOString()).toBe(
      '2030-04-01T00:00:00.000Z',
    );
  });
});

describe('Razorpay signatures', () => {
  const values: Record<string, string> = {
    RAZORPAY_KEY_ID: 'rzp_test_x',
    RAZORPAY_KEY_SECRET: 'secret-key-123',
    RAZORPAY_WEBHOOK_SECRET: 'hook-secret-456',
    RAZORPAY_API_URL: 'http://127.0.0.1:9',
  };
  const gw = new RazorpayGateway({ get: (k: string) => values[k] } as unknown as AppConfig);

  it('verifies checkout signatures over order_id|payment_id', () => {
    const sig = createHmac('sha256', 'secret-key-123').update('order_1|pay_1').digest('hex');
    expect(gw.verifyPaymentSignature('order_1', 'pay_1', sig)).toBe(true);
    expect(gw.verifyPaymentSignature('order_1', 'pay_2', sig)).toBe(false);
    expect(gw.verifyPaymentSignature('order_1', 'pay_1', 'zz')).toBe(false);
  });

  it('verifies webhook signatures over the raw body only', () => {
    const raw = Buffer.from('{"event":"payment.captured"}');
    const sig = createHmac('sha256', 'hook-secret-456').update(raw).digest('hex');
    expect(gw.verifyWebhookSignature(raw, sig)).toBe(true);
    expect(gw.verifyWebhookSignature(Buffer.from('{"event": "payment.captured"}'), sig)).toBe(
      false,
    );
    expect(gw.verifyWebhookSignature(raw, undefined)).toBe(false);
  });

  it('compares hex safely', () => {
    expect(safeEqualHexStrings('abcd', 'abcd')).toBe(true);
    expect(safeEqualHexStrings('abcd', 'abce')).toBe(false);
    expect(safeEqualHexStrings('abcd', 'abc')).toBe(false);
    expect(safeEqualHexStrings('xyz!', 'xyz!')).toBe(false);
  });
});
