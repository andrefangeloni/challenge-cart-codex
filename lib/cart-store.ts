import { editorHeader, revisionHeader, sequenceHeader, type Cart } from './cart';

const products = new Map([
  ['camiseta', { id: 'camiseta', name: 'Camiseta', unitPriceCents: 7990, stock: 10 }],
  ['caneca', { id: 'caneca', name: 'Caneca', unitPriceCents: 3490, stock: 10 }],
  ['limitado', { id: 'limitado', name: 'Limitado', unitPriceCents: 19990, stock: 3 }],
]);

type CouponCode = 'BEMVINDO10' | 'FIXO20';
type Store = {
  quantities: Map<string, number>;
  coupon: CouponCode | null;
  revision: number;
  latestSequence: Map<string, number>;
};

const memory = globalThis as typeof globalThis & { mockCartStore?: Store };
const store = memory.mockCartStore ??= {
  quantities: new Map([...products.keys()].map((id) => [id, 1])),
  coupon: null,
  revision: 0,
  latestSequence: new Map(),
};

export function waitForMock() {
  return new Promise<void>((resolve) => setTimeout(resolve, 600));
}

export async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function cartResponse() {
  const items = [];
  for (const product of products.values()) {
    const quantity = store.quantities.get(product.id) ?? 0;
    if (quantity > 0) items.push({ ...product, quantity });
  }

  const subtotalCents = items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
  const discountCents = store.coupon === 'BEMVINDO10'
    ? Math.floor(subtotalCents / 10)
    : store.coupon === 'FIXO20' ? 2000 : 0;

  const cart: Cart = {
    items,
    coupon: store.coupon ? { code: store.coupon, discountCents } : null,
    subtotalCents,
    totalCents: Math.max(0, subtotalCents - discountCents),
  };

  return Response.json(cart, {
    headers: { [revisionHeader]: String(store.revision), 'Cache-Control': 'no-store' },
  });
}

export function errorResponse(code: string, status: number) {
  return Response.json({ code }, { status });
}

export function changeQuantity(id: string, body: unknown, headers: Headers) {
  if (id === 'caneca') return errorResponse('INTERNAL_ERROR', 500);
  const product = products.get(id);
  if (!product) return errorResponse('ITEM_NOT_FOUND', 404);
  if (typeof body !== 'object' || body === null || !('quantity' in body)
    || typeof body.quantity !== 'number' || !Number.isSafeInteger(body.quantity) || body.quantity < 0) {
    return errorResponse('INVALID_QUANTITY', 400);
  }

  if (body.quantity > product.stock) return errorResponse('OUT_OF_STOCK', 409);

  // Requests from the same editor carry intent order, independent of arrival order.
  const editor = headers.get(editorHeader);
  const sequence = Number(headers.get(sequenceHeader));
  if (editor && Number.isSafeInteger(sequence) && sequence > 0) {
    const key = JSON.stringify([editor, id]);
    if (sequence <= (store.latestSequence.get(key) ?? 0)) return cartResponse();
    store.latestSequence.set(key, sequence);
  }

  store.quantities.set(id, body.quantity);
  store.revision++;
  return cartResponse();
}

export function applyCoupon(body: unknown) {
  if (typeof body !== 'object' || body === null || !('code' in body) || typeof body.code !== 'string') {
    return errorResponse('COUPON_NOT_FOUND', 404);
  }

  const code = body.code.trim().toUpperCase();
  if (code === 'EXPIRADO') return errorResponse('COUPON_EXPIRED', 422);
  if (code !== 'BEMVINDO10' && code !== 'FIXO20') return errorResponse('COUPON_NOT_FOUND', 404);
  if (store.coupon) return errorResponse('COUPON_ALREADY_APPLIED', 409);

  store.coupon = code;
  store.revision++;
  return cartResponse();
}

export function removeCoupon() {
  store.coupon = null;
  store.revision++;
  return cartResponse();
}
