import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ShoppingCart } from '../components/shopping-cart';
import { revisionHeader, sequenceHeader, type Cart } from '../lib/cart';

const baseCart: Cart = {
  items: [
    { id: 'camiseta', name: 'Camiseta', unitPriceCents: 7990, quantity: 1, stock: 10 },
    { id: 'caneca', name: 'Caneca', unitPriceCents: 3490, quantity: 1, stock: 10 },
    { id: 'limitado', name: 'Limitado', unitPriceCents: 19990, quantity: 1, stock: 3 },
  ],
  coupon: null,
  subtotalCents: 31470,
  totalCents: 31470,
};

function withCamisetas(quantity: number): Cart {
  const items = baseCart.items.flatMap((item) => item.id !== 'camiseta'
    ? [item] : quantity ? [{ ...item, quantity }] : []);
  const subtotalCents = items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
  return { ...baseCart, items, subtotalCents, totalCents: subtotalCents };
}

function cartResponse(cart = baseCart, revision = 0) {
  return Response.json(cart, { headers: { [revisionHeader]: String(revision) } });
}

function responseGate() {
  let respond!: (response: Response) => void;
  const promise = new Promise<Response>((resolve) => { respond = resolve; });
  return {
    promise,
    resolve: async (response: Response) => {
      await act(async () => respond(response));
    },
  };
}

async function openCart(cart = baseCart) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(cartResponse(cart));
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(<ShoppingCart />);
  await screen.findByRole('group', { name: 'Quantidade de Camiseta' });
  return { fetchMock, user };
}

function quantity(product: string) {
  return within(screen.getByRole('group', { name: `Quantidade de ${product}` }));
}

function total() {
  return screen.getByText('Total', { selector: 'dt' }).nextElementSibling;
}

describe('quantidades', () => {
  it('exibe a quantidade otimista e aguarda a confirmação para atualizar os totais', async () => {
    const { fetchMock, user } = await openCart();
    const pending = responseGate();
    fetchMock.mockReturnValueOnce(pending.promise);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Diminuir quantidade de Camiseta' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Aumentar quantidade de Camiseta' })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(quantity('Camiseta').getByText('2')).toBeInTheDocument();
    expect(total()).toHaveTextContent('R$ 314,70');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cart/items/camiseta', expect.objectContaining({
      method: 'PATCH', body: '{"quantity":2}',
    }));

    await pending.resolve(cartResponse(withCamisetas(2), 1));
    expect(total()).toHaveTextContent('R$ 394,60');
  });

  it('mantém o último clique quando chegam respostas fora de ordem', async () => {
    const { fetchMock, user } = await openCart();
    const first = responseGate();
    const second = responseGate();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const add = screen.getByRole('button', { name: 'Aumentar quantidade de Camiseta' });

    await user.dblClick(add);
    expect(fetchMock.mock.calls.slice(1).map(([, init]) => [
      new Headers(init?.headers).get(sequenceHeader), init?.body,
    ])).toEqual([['1', '{"quantity":2}'], ['2', '{"quantity":3}']]);
    expect(quantity('Camiseta').getByText('3')).toBeInTheDocument();

    await second.resolve(cartResponse(withCamisetas(3), 2));
    expect(quantity('Camiseta').getByText('3')).toBeInTheDocument();
    expect(total()).toHaveTextContent('R$ 314,70');

    await first.resolve(cartResponse(withCamisetas(2), 1));
    expect(quantity('Camiseta').getByText('3')).toBeInTheDocument();
    expect(total()).toHaveTextContent('R$ 474,50');
  });

  it('reverte a edição da Caneca e anuncia o erro de servidor', async () => {
    const { fetchMock, user } = await openCart();
    const pending = responseGate();
    fetchMock.mockReturnValueOnce(pending.promise);

    await user.click(screen.getByRole('button', { name: 'Aumentar quantidade de Caneca' }));
    expect(quantity('Caneca').getByText('2')).toBeInTheDocument();

    await pending.resolve(Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 }));
    expect(quantity('Caneca').getByText('1')).toBeInTheDocument();
    expect(screen.getByText('Não foi possível atualizar Caneca. Tente novamente.'))
      .toHaveAttribute('role', 'alert');
    expect(total()).toHaveTextContent('R$ 314,70');
  });

  it('reverte alterações acima do estoque', async () => {
    const cart = { ...baseCart, items: baseCart.items.map((item) => item.id === 'limitado'
      ? { ...item, quantity: 3 } : item), subtotalCents: 71450, totalCents: 71450 };
    const { fetchMock, user } = await openCart(cart);
    const pending = responseGate();
    fetchMock.mockReturnValueOnce(pending.promise);
    await user.click(screen.getByRole('button', { name: 'Aumentar quantidade de Limitado' }));
    expect(quantity('Limitado').getByText('4')).toBeInTheDocument();

    await pending.resolve(Response.json({ code: 'OUT_OF_STOCK' }, { status: 409 }));
    expect(quantity('Limitado').getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Estoque insuficiente para Limitado. Máximo disponível: 3.')).toBeInTheDocument();
  });

  it('remove ao chegar a zero e devolve o foco à seção de produtos', async () => {
    const { fetchMock, user } = await openCart();
    fetchMock.mockResolvedValueOnce(cartResponse(withCamisetas(0), 1));
    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('heading', { name: 'Camiseta' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Produtos' })).toHaveFocus();
    expect(total()).toHaveTextContent('R$ 234,80');
  });
});

describe('cupons', () => {
  const applied: Cart = {
    ...baseCart, coupon: { code: 'BEMVINDO10', discountCents: 3147 }, totalCents: 28323,
  };

  it('aplica e remove um cupom, anuncia sucesso e restaura o foco', async () => {
    const { fetchMock, user } = await openCart();
    const apply = responseGate();
    const remove = responseGate();
    fetchMock.mockReturnValueOnce(apply.promise).mockReturnValueOnce(remove.promise);
    const input = screen.getByRole('textbox', { name: 'Cupom de desconto' });

    await user.type(input, 'BEMVINDO10{Enter}');
    expect(screen.getByRole('button', { name: 'Aplicando…' })).toHaveAttribute('aria-disabled', 'true');
    expect(total()).toHaveTextContent('R$ 314,70');

    await apply.resolve(cartResponse(applied, 1));
    expect(screen.getByText('Cupom BEMVINDO10 aplicado com sucesso.')).toHaveAttribute('role', 'status');
    expect(total()).toHaveTextContent('R$ 283,23');

    await user.click(screen.getByRole('button', { name: 'Remover cupom' }));
    expect(screen.getByRole('button', { name: 'Removendo…' })).toHaveAttribute('aria-disabled', 'true');

    await remove.resolve(cartResponse(baseCart, 2));
    expect(screen.getByText('Cupom removido.')).toHaveAttribute('role', 'status');
    expect(input).toHaveFocus();
    expect(total()).toHaveTextContent('R$ 314,70');
  });

  it.each([
    ['INVÁLIDO', 'COUPON_NOT_FOUND', 404, 'Cupom não encontrado. Confira o código e tente novamente.'],
    ['EXPIRADO', 'COUPON_EXPIRED', 422, 'Este cupom expirou.'],
    ['FIXO20', 'COUPON_ALREADY_APPLIED', 409, 'Já existe um cupom aplicado ao carrinho. Remova-o para usar outro.'],
  ])('anuncia a resposta para %s', async (code, error, status, message) => {
    const { fetchMock, user } = await openCart(status === 409 ? applied : baseCart);
    fetchMock.mockResolvedValueOnce(Response.json({ code: error }, { status }));
    const input = screen.getByRole('textbox', { name: 'Cupom de desconto' });

    await user.type(input, code);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));

    expect(await screen.findByText(message)).toHaveAttribute('role', 'alert');
    expect(input).toHaveFocus();
    if (status !== 409) expect(input).toHaveAttribute('aria-invalid', 'true');
  });
});
