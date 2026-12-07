/** `POST /reservations/:id/checkout`: where to send the browser to pay. The redirect back changes nothing. */
export interface CheckoutResponse {
  orderId: string;
  payUrl: string;
}
