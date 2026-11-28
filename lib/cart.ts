export type CartItem = {
  id: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  stock: number;
};

export type Cart = {
  items: CartItem[];
  coupon: { code: string; discountCents: number } | null;
  subtotalCents: number;
  totalCents: number;
};

export const revisionHeader = 'x-cart-revision';
export const editorHeader = 'x-cart-editor';
export const sequenceHeader = 'x-cart-sequence';
