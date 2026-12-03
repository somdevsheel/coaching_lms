'use client';

/** Loads Razorpay Checkout on demand (only on pages that take payments). */
let loading: Promise<void> | null = null;

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface CheckoutInstance {
  open(): void;
  on(event: 'payment.failed', cb: (r: { error: { description: string } }) => void): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => CheckoutInstance;
  }
}

export function loadCheckout(): Promise<void> {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load the payment window. Check your connection.'));
    };
    document.body.appendChild(s);
  });
  return loading;
}

export interface CheckoutOptions {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  name: string;
  description: string;
  prefill: { name?: string; email?: string; contact?: string };
}

/** Opens Checkout; resolves with the signed handler response, rejects on failure/dismissal. */
export async function openCheckout(o: CheckoutOptions): Promise<RazorpayHandlerResponse> {
  await loadCheckout();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: o.keyId,
      order_id: o.orderId,
      amount: o.amountPaise,
      currency: o.currency,
      name: o.name,
      description: o.description,
      prefill: o.prefill,
      handler: (r: RazorpayHandlerResponse) => resolve(r),
      modal: { ondismiss: () => reject(new Error('Payment was cancelled.')) },
      theme: { color: '#2563eb' },
    });
    rzp.on('payment.failed', (r) => reject(new Error(r.error.description || 'Payment failed.')));
    rzp.open();
  });
}
