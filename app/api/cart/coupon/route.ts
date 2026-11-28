import { applyCoupon, readBody, removeCoupon, waitForMock } from '../../../../lib/cart-store';

export async function POST(request: Request) {
  const [body] = await Promise.all([readBody(request), waitForMock()]);
  return applyCoupon(body);
}

export async function DELETE() {
  await waitForMock();
  return removeCoupon();
}
