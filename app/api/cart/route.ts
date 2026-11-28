import { cartResponse, waitForMock } from '../../../lib/cart-store';

export async function GET() {
  await waitForMock();
  return cartResponse();
}
