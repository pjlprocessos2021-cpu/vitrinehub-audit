# VitrineHub — INFORTEC

Plataforma SaaS de vitrines digitais e gestão de estabelecimentos.

## Estado desta entrega

- Lojas, usuários, produtos, pedidos, assinaturas e pagamentos fictícios removidos dos dados iniciais.
- Nenhum banco de dados foi criado, migrado, apagado ou alterado por esta preparação do pacote.
- O catálogo de planos e as configurações padrão da plataforma foram preservados.
- O cardápio público é dinâmico e utiliza os dados do estabelecimento selecionado; não existe vitrine de demonstração fixa.
- O Lovable poderá criar áreas de teste isoladas, com dados claramente identificados como testes, sem misturá-los aos cadastros reais.

As instruções de continuidade e os cuidados para a nova conta Lovable estão em `docs/INSTRUCOES_LOVABLE_TRANSFERENCIA.md`.

## Desenvolvimento

Requer Node.js e npm.

```sh
npm install
npm run dev
```

## Verificações

```sh
npm run lint
npm test
npm run build
```
