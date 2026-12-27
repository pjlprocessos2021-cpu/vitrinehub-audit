# VitrineHub — conclusão do backend de contas globais de clientes

Status: **pendente de execução pelo Lovable**. O fluxo de interface e autenticação foi preparado nesta branch, mas o backend ainda precisa receber as alterações abaixo. Não executar SQL diretamente em produção nem editar migrations Drizzle manualmente: o projeto determina em `AGENTS.md` que schema e migrations são gerenciados pelo Lovable.

## Comportamento aprovado

- Cardápio público e navegação sem login.
- Adicionar/remover produtos do carrinho sem login.
- Exigir login ou cadastro apenas ao concluir o pedido.
- Conta global por e-mail, válida em todas as lojas VitrineHub.
- Cadastro: nome completo, e-mail, senha, confirmação, telefone, CEP, rua, número, complemento, bairro, cidade e estado.
- Login por e-mail e senha.
- Recuperação de senha por link seguro de e-mail.
- Reaproveitar dados do perfil no checkout, permitindo edição.
- Preservar o carrinho durante autenticação.
- Vincular cada pedido ao usuário autenticado e ao estabelecimento correto.
- Não armazenar senhas em tabelas próprias nem em texto simples.

## Estado atual da branch

- O componente de cadastro/login usa Supabase Auth (e-mail/senha).
- Os dados de perfil ficam provisoriamente no `user_metadata` do Supabase Auth e são compartilhados entre lojas. Como esses metadados podem integrar o JWT da sessão, essa persistência é transitória; o destino definitivo deve ser uma tabela privada com RLS.
- A interface bloqueia a finalização enquanto não há sessão autenticada.
- O checkout verifica novamente a sessão antes de chamar `place_order`.
- A senha nunca é persistida pelo código do VitrineHub.
- **Limitação importante:** a RPC atual `public.place_order(text,jsonb)` ainda permite execução anônima e não grava `auth.uid()` no registro. O bloqueio de interface não substitui validação no servidor. A associação persistente do pedido ao cliente ainda não está concluída.
- Não houve alteração no banco de dados nem aplicação de schema em produção.

## Trabalho de backend necessário

1. Inspecionar o schema, migrations e policies reais existentes antes de criar qualquer estrutura. Não duplicar tabelas ou políticas.
2. Criar, pelo fluxo de schema do Lovable, uma tabela de perfil global por `auth.users.id` com nome, telefone e endereço estruturado. RLS deve permitir que cada cliente leia/atualize apenas o próprio perfil.
3. Adicionar `customer_id` nullable em `public.orders`, FK para `auth.users(id)`, índice por cliente e data. Pedidos antigos permanecem com `customer_id = null`.
4. Criar policies para que o cliente autenticado consulte somente os próprios pedidos, preservando as policies dos membros/administradores de cada estabelecimento.
5. Como etapa definitiva, atualizar `public.place_order(text,jsonb)` para:
   - rejeitar sessão ausente com `auth.uid() is null`;
   - derivar `customer_id` exclusivamente de `auth.uid()`, nunca de um ID enviado pelo navegador;
   - validar que a loja/estabelecimento existe, está ativa e pode receber pedidos;
   - persistir `customer_id` em coluna relacional e manter o `establishment_id` derivado do slug validado;
   - manter validações existentes de plano, horário, entrega/retirada, pagamento, produtos, mínimo e cupom;
   - revogar execução de `anon` e conceder a `authenticated` (e somente service role quando necessário).
6. Criar funções/RPCs seguras para ler e salvar o perfil autenticado, ou permitir acesso direto à tabela com as policies RLS adequadas. Não expor dados pessoais no `public_menu` nem em RPC pública.
7. Atualizar os tipos Supabase gerados pelo fluxo do Lovable, sem editar manualmente o arquivo gerado.
8. Verificar confirmação de e-mail, URLs de retorno e SMTP/recuperação de senha no projeto Supabase/Lovable.
9. Acrescentar testes de autorização: chamada anônima a `place_order` deve falhar; cliente A não pode ler perfil/pedidos de B; cliente autenticado só cria pedido na loja indicada e o ID persistido deve ser o da sessão.
10. Executar testes, TypeScript e build. Não publicar automaticamente nem alterar dados de produção.

## Observações de segurança e escopo

- Não confiar em `customer_id`, `user_id`, e-mail ou perfil enviados pelo navegador como prova de identidade.
- Não guardar senha em `customer_profiles`, `establishment_data` ou `orders.data`.
- Respeitar LGPD: coletar somente os dados necessários, informar finalidade, restringir acesso e prever processo de correção/exclusão.
- Não quebrar os planos e permissões comerciais existentes. O plano Simples/Clássico continua sem mensagens pelo WhatsApp.
- O fluxo atual de WhatsApp não persiste um pedido na tabela `orders`; a associação relacional com o cliente se aplica aos pedidos online persistidos até que o fluxo de WhatsApp tenha uma decisão arquitetural própria.
