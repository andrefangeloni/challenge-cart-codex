'use client';

import { useCallback, useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { editorHeader, sequenceHeader, type CartItem } from '../lib/cart';
import { CartRequestError, cartReducer, initialState, requestCart } from './cart-state';
import styles from './shopping-cart.module.css';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = (cents: number) => brl.format(cents / 100);

const couponErrors = new Map([
  ['COUPON_NOT_FOUND', 'Cupom não encontrado. Confira o código e tente novamente.'],
  ['COUPON_EXPIRED', 'Este cupom expirou.'],
  ['COUPON_ALREADY_APPLIED', 'Já existe um cupom aplicado ao carrinho. Remova-o para usar outro.'],
]);

type Notice = { kind: 'success' | 'error'; text: string } | null;

export function ShoppingCart() {
  const [state, dispatch] = useReducer(cartReducer, initialState);
  const [loadFailed, setLoadFailed] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [couponAction, setCouponAction] = useState<'apply' | 'remove' | null>(null);
  const [couponNotice, setCouponNotice] = useState<Notice>(null);
  const [couponInvalid, setCouponInvalid] = useState(false);
  const itemsHeading = useRef<HTMLHeadingElement>(null);
  const couponInput = useRef<HTMLInputElement>(null);
  const editor = useRef('');
  const sequence = useRef(0);

  const loadCart = useCallback((signal?: AbortSignal) => requestCart('', { signal }).then(
    (snapshot) => {
      if (!signal?.aborted) dispatch({ type: 'snapshot', snapshot });
    },
    () => {
      if (!signal?.aborted) setLoadFailed(true);
    },
  ), []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCart(controller.signal);
    return () => controller.abort();
  }, [loadCart]);

  const cart = state.snapshot?.cart;
  const totals = state.totals;
  const items = cart?.items.flatMap((item) => {
    const quantity = state.pending.get(item.id)?.quantity ?? item.quantity;
    return quantity > 0 ? [{ ...item, quantity }] : [];
  }) ?? [];
  const units = items.reduce((sum, item) => sum + item.quantity, 0);

  async function changeQuantity(item: CartItem, quantity: number) {
    if (quantity === 0) itemsHeading.current?.focus();
    editor.current ||= Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16)).join('-');
    const intent = ++sequence.current;
    dispatch({ type: 'start', id: item.id, sequence: intent, quantity });

    try {
      const snapshot = await requestCart('/items/' + encodeURIComponent(item.id), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          [editorHeader]: editor.current,
          [sequenceHeader]: String(intent),
        },
        body: JSON.stringify({ quantity }),
      });
      dispatch({ type: 'finish', id: item.id, sequence: intent, snapshot });
    } catch (error) {
      const message = error instanceof CartRequestError && error.code === 'OUT_OF_STOCK'
        ? `Estoque insuficiente para ${item.name}. Máximo disponível: ${item.stock}.`
        : `Não foi possível atualizar ${item.name}. Tente novamente.`;
      // A lost response can hide a committed write.
      const snapshot = error instanceof CartRequestError
        ? undefined : await requestCart().catch(() => undefined);
      dispatch({ type: 'finish', id: item.id, sequence: intent, snapshot, error: message });
    }
  }

  async function updateCoupon(action: 'apply' | 'remove') {
    if (couponAction) return;
    if (action === 'apply' && !couponCode.trim()) {
      setCouponInvalid(true);
      setCouponNotice({ kind: 'error', text: 'Digite um código de cupom.' });
      couponInput.current?.focus();
      return;
    }

    setCouponAction(action);
    setCouponNotice(null);
    setCouponInvalid(false);
    try {
      const snapshot = await requestCart('/coupon', action === 'apply' ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: couponCode.trim() }),
      } : { method: 'DELETE' });
      dispatch({ type: 'snapshot', snapshot });
      setCouponCode('');
      setCouponNotice({
        kind: 'success',
        text: action === 'apply' ? `Cupom ${snapshot.cart.coupon?.code} aplicado com sucesso.` : 'Cupom removido.',
      });
      if (action === 'remove') couponInput.current?.focus();
    } catch (error) {
      const code = error instanceof CartRequestError ? error.code : '';
      setCouponInvalid(code === 'COUPON_NOT_FOUND' || code === 'COUPON_EXPIRED');
      setCouponNotice({
        kind: 'error',
        text: couponErrors.get(code) ?? (action === 'apply'
          ? 'Não foi possível aplicar o cupom. Tente novamente.'
          : 'Não foi possível remover o cupom. Tente novamente.'),
      });
      if (action === 'apply') couponInput.current?.focus();
    } finally {
      setCouponAction(null);
    }
  }

  function submitCoupon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void updateCoupon('apply');
  }

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <h1>Seu carrinho<span aria-hidden="true">.</span></h1>
        {cart && <p>{units === 1 ? '1 item' : `${units} itens`} no carrinho</p>}
      </header>

      <div role="alert" className={state.quantityError ? styles.quantityError : undefined}>
        {state.quantityError}
      </div>

      {!cart || !totals ? (
        <section className={styles.loading} aria-label="Carregamento do carrinho">
          <p role="status">{loadFailed ? 'Não foi possível carregar o carrinho.' : 'Carregando o carrinho…'}</p>
          {loadFailed && (
            <button className={styles.primary} onClick={() => {
              setLoadFailed(false);
              void loadCart();
            }}>Tentar novamente</button>
          )}
        </section>
      ) : (
        <div className={styles.columns}>
          <section className={styles.items} aria-labelledby="items-heading">
            <div className={styles.sectionHeader}>
              <h2 id="items-heading" ref={itemsHeading} tabIndex={-1}>Produtos</h2>
              {items.length > 0 && <span aria-hidden="true">Preço unitário</span>}
            </div>
            {items.length === 0 ? <p className={styles.empty}>Seu carrinho está vazio.</p> : (
              <ul className={styles.itemList}>
                {items.map((item) => (
                  <li className={styles.item} key={item.id}>
                    <div className={`${styles.thumb} ${styles[item.id] ?? ''}`} aria-hidden="true"><span /></div>
                    <div className={styles.product}>
                      <h3>{item.name}</h3>
                      <p>{item.stock} em estoque</p>
                    </div>
                    <span className={styles.price}>{money(item.unitPriceCents)}</span>
                    <div className={styles.controls}>
                      <div className={styles.stepper} role="group" aria-label={`Quantidade de ${item.name}`}>
                        <button type="button" aria-label={`Diminuir quantidade de ${item.name}`}
                          onClick={() => void changeQuantity(item, item.quantity - 1)}>−</button>
                        <span aria-live="polite">{item.quantity}</span>
                        <button type="button" aria-label={`Aumentar quantidade de ${item.name}`}
                          onClick={() => void changeQuantity(item, item.quantity + 1)}>+</button>
                      </div>
                      <button type="button" className={styles.textButton} aria-label={`Remover ${item.name}`}
                        onClick={() => void changeQuantity(item, 0)}>Remover</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles.summary} aria-labelledby="summary-heading">
            <h2 id="summary-heading">Resumo do pedido</h2>
            <dl className={styles.totals}>
              <div><dt>Subtotal</dt><dd>{money(totals.subtotalCents)}</dd></div>
              {totals.coupon && (
                <div className={styles.discount}><dt>Desconto</dt><dd>− {money(totals.coupon.discountCents)}</dd></div>
              )}
              <div className={styles.total}><dt>Total</dt><dd>{money(totals.totalCents)}</dd></div>
            </dl>
            <p className={styles.totalsStatus} role="status">
              {state.pending.size > 0 || couponAction ? 'Atualizando valores…' : ''}
            </p>

            <form className={styles.couponForm} onSubmit={submitCoupon}>
              <label htmlFor="coupon-code">Cupom de desconto</label>
              {cart.coupon && (
                <div className={styles.activeCoupon}>
                  <span><span className={styles.srOnly}>Cupom ativo </span>{cart.coupon.code}</span>
                  <button type="button" className={styles.textButton} aria-disabled={!!couponAction}
                    onClick={() => void updateCoupon('remove')}>{couponAction === 'remove' ? 'Removendo…' : 'Remover cupom'}</button>
                </div>
              )}
              <div className={styles.couponFields}>
                <input id="coupon-code" name="coupon" ref={couponInput} placeholder="Digite o código"
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} readOnly={!!couponAction}
                  aria-invalid={couponInvalid || undefined} aria-describedby="coupon-error"
                  value={couponCode} onChange={(event) => {
                    setCouponCode(event.target.value);
                    setCouponInvalid(false);
                    setCouponNotice(null);
                  }} />
                <button className={styles.primary} aria-disabled={!!couponAction} type="submit">
                  {couponAction === 'apply' ? 'Aplicando…' : 'Aplicar'}
                </button>
              </div>
              <div id="coupon-error" role="alert" className={styles.error}>
                {couponNotice?.kind === 'error' ? couponNotice.text : ''}
              </div>
              <div role="status" className={styles.success}>
                {couponNotice?.kind === 'success' ? couponNotice.text : ''}
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
