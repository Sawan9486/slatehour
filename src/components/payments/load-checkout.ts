// Razorpay's checkout.js, loaded once and only on the pages that pay: the deposit pay page and
// the billing page. Nothing else in the app loads a third-party script.

export type CheckoutOptions = Record<string, unknown>;
export type RazorpayInstance = { open(): void; on(event: string, fn: (r: unknown) => void): void };
export type RazorpayConstructor = new (options: CheckoutOptions) => RazorpayInstance;

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
let loading: Promise<RazorpayConstructor> | null = null;

export function loadCheckout(): Promise<RazorpayConstructor> {
  const w = window as unknown as { Razorpay?: RazorpayConstructor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("no Razorpay")));
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error("checkout.js failed"));
    };
    document.head.append(s);
  });
  return loading;
}
