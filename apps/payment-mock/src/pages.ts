import type { Payment } from './store.js';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Same droplet as the shop, on green, inline so the page needs no extra route. */
const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%232f9e44'/%3E%3Cpath d='M16 5s-8 9-8 14a8 8 0 0 0 16 0c0-5-8-14-8-14z' fill='%23fff'/%3E%3C/svg%3E";

const ACTIONS = [
  ['succeed', 'Succeed', 'Webhook payment.succeeded now'],
  ['fail', 'Fail', 'Webhook payment.failed now'],
  ['slow', 'Slow', 'Webhook payment.succeeded after a delay'],
] as const;

/** Minimal server-rendered pay page (not part of the design system). */
export function payPage(payment: Payment, slowDelayMs: number): string {
  const id = escapeHtml(payment.id);
  const amount = (payment.amountCents / 100).toFixed(2);
  const decided = payment.outcome
    ? `<p><strong>Already decided: ${escapeHtml(payment.outcome)}.</strong> Buttons only return you to the shop.</p>`
    : '';
  const buttons = ACTIONS.map(
    ([action, label, hint]) =>
      `<form method="post" action="/pay/${id}/${action}"><button type="submit">${label}</button> <small>${
        action === 'slow' ? `${hint} (${slowDelayMs / 1000} s)` : hint
      }</small></form>`,
  ).join('\n');
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Mock payment</title><link rel="icon" type="image/svg+xml" href="${FAVICON}">
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem}form{margin:.75rem 0}button{min-width:7rem;padding:.4rem}</style>
</head>
<body>
<h1>Mock payment provider</h1>
<p>Order <code>${escapeHtml(payment.orderId)}</code>, amount <strong>${amount}</strong>.</p>
${decided}
${buttons}
</body>
</html>`;
}
