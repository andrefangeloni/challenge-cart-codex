import { revisionHeader, type Cart } from '../lib/cart';

export type Snapshot = { cart: Cart; revision: number };
type Pending = {
  sequence: number;
  quantity: number;
  requests: number;
  error?: string;
};

export type CartState = {
  snapshot: Snapshot | null;
  totals: Cart | null;
  pending: Map<string, Pending>;
  quantityError: string;
};

export type CartAction =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'start'; id: string; sequence: number; quantity: number }
  | { type: 'finish'; id: string; sequence: number; snapshot?: Snapshot; error?: string };

export const initialState: CartState = { snapshot: null, totals: null, pending: new Map(), quantityError: '' };

function newer(current: Snapshot | null, incoming?: Snapshot) {
  return incoming && (!current || incoming.revision >= current.revision) ? incoming : current;
}

export function cartReducer(state: CartState, action: CartAction): CartState {
  if (action.type === 'snapshot') {
    const snapshot = newer(state.snapshot, action.snapshot);
    return { ...state, snapshot, totals: state.pending.size ? state.totals : (snapshot?.cart ?? state.totals) };
  }

  const pending = new Map(state.pending);
  const current = pending.get(action.id);
  if (action.type === 'start') {
    pending.set(action.id, {
      quantity: action.quantity,
      sequence: action.sequence,
      requests: (current?.requests ?? 0) + 1,
    });
    return { ...state, pending, quantityError: '' };
  }
  if (!current) return state;

  const error = action.sequence === current.sequence ? action.error : current.error;
  const snapshot = newer(state.snapshot, action.snapshot);
  if (current.requests === 1) {
    pending.delete(action.id);
    return {
      snapshot, pending,
      totals: pending.size ? state.totals : (snapshot?.cart ?? state.totals),
      quantityError: error ?? state.quantityError,
    };
  }

  // Keep the latest intent visible while older responses can still arrive.
  pending.set(action.id, { ...current, requests: current.requests - 1, error });
  return { ...state, snapshot, pending };
}

export class CartRequestError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export async function requestCart(path = '', init?: RequestInit): Promise<Snapshot> {
  const response = await fetch('/api/cart' + path, { ...init, cache: 'no-store' });
  const result: unknown = await response.json();
  if (!response.ok) {
    const code = typeof result === 'object' && result !== null && 'code' in result
      && typeof result.code === 'string' ? result.code : 'UNKNOWN';
    throw new CartRequestError(code);
  }
  return { cart: result as Cart, revision: Number(response.headers.get(revisionHeader)) };
}
