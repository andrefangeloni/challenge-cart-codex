# challenge-cart-codex
GPT 6.2 Sol (Medium)

## Carrinho em Next.js

Requer Node.js 22.12+.

```bash
npm ci
npm run dev
```

Abra http://localhost:3000. Cada produto começa com uma unidade. A API mock mantém um carrinho compartilhado pelo processo do Next.js, com 600 ms de latência por requisição. Reinicie o servidor para restaurar o carrinho inicial. O total tem piso zero.

Use `BEMVINDO10`, `FIXO20` ou `EXPIRADO` para experimentar os cupons. Qualquer edição da caneca falha por definição. Os botões de quantidade permanecem disponíveis durante as requisições. Números de sequência registram a ordem dos cliques e revisões identificam as respostas do servidor. Os totais exibidos aguardam a resolução das edições em andamento.

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
