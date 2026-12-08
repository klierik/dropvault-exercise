const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Price from integer cents, e.g. 499 → "$4.99". */
export function formatPrice(cents: number): string {
  return usd.format(cents / 100);
}
