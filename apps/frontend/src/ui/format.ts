const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Price from integer cents, e.g. 499 → "$4.99". */
export function formatPrice(cents: number): string {
  return usd.format(cents / 100);
}

const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/** A server timestamp in the browser's zone, e.g. "Dec 8, 2026, 7:01 AM". */
export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}
