# Roadmap

- [x] Code imported; Lovable Cloud enabled empty (user authorised, no tables). /auth opens in preview; 35 tests pass, 7 skipped.
- [ ] 93 type errors remain, all because the database has no tables/functions yet (types are generated from it). They clear when the schema in docs/banco-referencia is applied. Waiting on the user's authorisation for the database stage; do not patch app code to hide them.
- [ ] Sign-in providers (Google, Lovable) not configured yet; the panel cannot open past /auth until providers and schema exist.
- [ ] Finish the audit once the panel opens: Central INFORTEC as Administrador Geral, roles Gerente/Atendente/Visualizador, public storefront with products/cart/order/tracking, inventory, purchases, production, CRM, exports, mobile layout.
