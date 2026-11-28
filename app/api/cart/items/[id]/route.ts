import { changeQuantity, readBody, waitForMock } from '../../../../../lib/cart-store';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, body] = await Promise.all([params, readBody(request), waitForMock()]);
  return changeQuantity(id, body, request.headers);
}
