# VitrineHub — terceira conferência da proposta de hardening do Superadmin

Status: **terceira conferência concluída; proposta documental; não aprovada para aplicação e não executada**.

## Escopo e regra do repositório

A terceira conferência foi feita sobre `hardening/vitrinehub-superadmin-rbac`. A `main` não foi alterada. O `AGENTS.md` proíbe editar `drizzle/` e `supabase/migrations/` manualmente: o banco e as migrations são gerenciados pelo Lovable. Por isso, este arquivo contém o SQL completo proposto, fora das pastas executáveis. Nenhum SQL foi executado e nenhum banco foi alterado.

## 1. Compatibilidade de ON CONFLICT

A migration original `drizzle/migrations/0000_vitrinehub_multi_tenant.sql` define:

```sql
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);
```

Portanto, `ON CONFLICT (user_id, role)` é compatível: existe uma restrição UNIQUE explícita nessa combinação. A chave primária é `id`, mas isso não impede o uso do alvo de conflito composto. O SQL revisado mantém `on conflict (user_id, role) do nothing`, em vez do `on conflict do nothing` genérico.

## 2. Convites: validade, cancelamento e status

Não existe uma tabela separada de convites na estrutura examinada. O convite é representado por uma linha em `public.establishment_members` ainda sem `user_id`, com um e-mail e um papel local. Os campos existentes relevantes são:
- `user_id` (nulo enquanto não associado);
- `email`;
- `role` (Administrador da loja, Gerente, Atendente ou Visualizador);
- `status` (somente `Ativo` ou `Suspenso`);
- `created_at`.

Não existem `expires_at`, `accepted_at`, `cancelled_at`, token de convite ou estado explícito `Pendente/Cancelado/Expirado`. Consequências:
- A proposta revisada só associa linhas com `user_id is null` e `status = 'Ativo'`.
- Uma linha `Suspenso` não é associada automaticamente.
- O banco atual não permite distinguir convite expirado de convite ainda válido, nem cancelamento de suspensão administrativa. Não é tecnicamente correto afirmar que a migration verifica validade temporal ou cancelamento.
- Para oferecer expiração/cancelamento reais, será necessária uma evolução de esquema separada, aprovada e gerada pelo Lovable, com estado e data de validade explícitos. Isso não faz parte desta proposta e não será feito agora.

A associação continua multi-loja: todos os convites ativos, ainda não associados, do mesmo e-mail confirmado podem ser vinculados, sem filtro por `establishment_id`. Portanto, tecnicamente o UPDATE pode associar linhas de várias lojas na mesma chamada. Isso não concede acesso a uma loja aleatória por simples coincidência: cada linha precisa existir previamente e representar uma associação/convite naquela loja; a policy original `Store admins add team` limita INSERT autenticado ao Administrador da loja da própria loja, e a unicidade `(establishment_id, email)` limita a uma linha por e-mail/loja. Depois da associação, o usuário passa a integrar todas as lojas que efetivamente tenham uma linha ativa para aquele e-mail. Porém, como `vh_bootstrap()` é `SECURITY DEFINER`, ele próprio não revalida quem criou cada linha nem a origem do convite; linhas legadas, inseridas por service_role/operador ou criadas fora do fluxo RLS também serão associadas se corresponderem ao e-mail e estiverem `Ativo`. Não há token, expiração ou aceite por loja. Assim, a abrangência multi-loja é comportamento preservado, mas não se pode afirmar que cada associação foi autorizada por um convite recente. Se a regra desejada for associação restrita à loja atual, o contrato do bootstrap precisará receber/validar a loja alvo e a UI terá de chamar o fluxo por loja; não basta acrescentar um filtro arbitrário sem conhecer esse contrato.

## 2A. Resolução de auth.uid() e search_path

`auth.uid()` está qualificada pelo esquema `auth`; PostgreSQL resolve uma referência schema-qualified diretamente em `auth`, independentemente de `search_path`. Portanto, `SET search_path = pg_catalog, public` não quebra essa chamada e não exige incluir `auth` no caminho. Na versão consolidada, ambas as funções mantêm `auth.uid()` explicitamente qualificada; em `vh_bootstrap()`, a inicialização usa `(select auth.uid())`, seguindo o padrão de avaliação escalar usado nas policies. `auth.users` também permanece qualificada. Não usar `uid()` sem o prefixo `auth.`.

## 3. Proprietário e privilégios das funções SECURITY DEFINER

O SQL original usa `SECURITY DEFINER` em `is_platform_admin()` e `vh_bootstrap()`, mas não declara `ALTER FUNCTION ... OWNER TO ...`. Em PostgreSQL, `CREATE OR REPLACE FUNCTION` preserva o proprietário atual; não é seguro presumir pelo código-fonte qual role criou as funções já existentes. O proprietário efetivo só pode ser confirmado no banco real consultando `pg_proc.proowner`/catálogo de roles.

A proposta revisada declara explicitamente `ALTER FUNCTION ... OWNER TO postgres` para as duas funções. No Supabase, isso pressupõe que a migration seja executada por um papel autorizado a atribuir a propriedade a `postgres`, e que o role `postgres` exista com os privilégios esperados. Como proprietário, `postgres` tem os privilégios necessários para:
- ler `auth.users` e verificar e-mail confirmado;
- consultar `public.user_roles`;
- atualizar associações em `public.establishment_members`;
- inserir o papel global na tabela `public.user_roles`;
- executar as funções com os privilégios do proprietário, inclusive atravessando RLS quando o proprietário tiver `BYPASSRLS`.

A propriedade `postgres` é poderosa. Por isso as funções têm corpo fechado, usam `search_path = pg_catalog, public`, qualificam explicitamente `auth.users`, `auth.uid()` e as tabelas públicas, não recebem ID/e-mail de usuário como argumento e têm EXECUTE revogado de `PUBLIC` e `anon`. Só `authenticated` e `service_role` recebem EXECUTE. Antes de aplicar, confirmar no Supabase que a role e a transferência de propriedade são permitidas. Se o ambiente não permitir essa atribuição, não aplicar este SQL sem redesenhar a estratégia de propriedade.

### Privilégios efetivamente necessários (a confirmar no Supabase)

- `is_platform_admin()`: SELECT em `auth.users` e `public.user_roles`, além de EXECUTE na função (chamada por policies e outras funções). Não precisa de INSERT/UPDATE/DELETE.
- `vh_bootstrap()`: SELECT em `auth.users`; UPDATE em `public.establishment_members`; INSERT em `public.user_roles`; EXECUTE em `public.is_platform_admin()`; e permissões necessárias ao trigger `establishment_members_guard` disparado pelo UPDATE. O trigger, por sua vez, consulta estabelecimento/membros e chama `plan_user_limit` conforme o código original.
- O owner `postgres` normalmente é role administrativa/BYPASSRLS no Supabase, mas isso não deve ser presumido para qualquer projeto/ambiente. A transferência de owner exige que o executor tenha autoridade para fazê-la. Confirmar `proowner`, `rolbypassrls`, grants efetivos e permissões de execução no catálogo real.
- `SECURITY DEFINER` executa com os privilégios do owner, mas `auth.uid()` continua lendo o contexto JWT da requisição. As tabelas e funções sensíveis permanecem schema-qualified. Revogar EXECUTE de `PUBLIC`/`anon` evita exposição anônima; `authenticated` precisa executar o bootstrap e consultar a função de autorização. `service_role` é mantida para compatibilidade com os grants originais, embora chamadas sem contexto de usuário tenham `auth.uid()` nulo e sejam rejeitadas pelo bootstrap.

## 4. GRANT, REVOKE e RLS

A tabela original concede SELECT a `authenticated`, todas as permissões a `service_role`, e tem RLS habilitado com a política `Users read own roles`. As policies de `establishment_members` permitem SELECT conforme membership, INSERT/UPDATE/DELETE por Administrador da loja da própria loja (ou platform admin); o trigger `establishment_members_guard` valida e normaliza e-mail, impede mover membro entre lojas em UPDATE e aplica limite de usuários do plano. A proposta revisada:
- revoga INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER de `PUBLIC`, `anon` e `authenticated`;
- mantém/concede SELECT a `authenticated`;
- não revoga os privilégios de `service_role`;
- não remove nem recria políticas RLS.

Assim, a política de leitura do próprio usuário permanece ativa. A função `is_platform_admin()`, executada como proprietária `postgres`, é usada pelas políticas existentes para decidir acesso global. As políticas de estabelecimentos, membros, dados, pedidos e `platform_data` não são reescritas. `vh_bootstrap()` pode inserir papel e associar convites porque roda como `postgres`, após suas verificações.

A verificação acima é estática com base nas migrations versionadas. A execução como `postgres` faz `vh_bootstrap()` operar com privilégios do owner; por isso, o UPDATE multi-loja pode atravessar RLS e deve ser entendido como uma operação privilegiada. As policies continuam sendo aplicadas às operações normais de `authenticated`, mas não são um filtro de tenant para esse UPDATE SECURITY DEFINER. Só uma consulta ao catálogo e testes RLS no projeto Supabase real podem confirmar grants herdados, permissões adicionais e owner efetivo atuais.

## 5. Comparação do vh_bootstrap original com o revisado

Comportamento original em `0000_vitrinehub_multi_tenant.sql`, operação por operação:
1. Inicializa `_uid` com `auth.uid()` e `_email` com `lower(coalesce(auth.jwt() ->> 'email', ''))`.
2. Declara `_admin` para o resultado.
3. Rejeita a chamada quando `_uid` é nulo.
4. Se `_email` não estiver vazio, atualiza `establishment_members.user_id = _uid` para todas as linhas com `user_id IS NULL` e `email = _email`; não verifica `status`, confirmação do e-mail, validade ou loja corrente.
5. Obtém `pg_advisory_xact_lock(7412001)`, serializando a verificação/provisionamento global.
6. Verifica se existe qualquer linha `platform_admin` em `user_roles`; se não existir, insere o usuário atual como `platform_admin` com `ON CONFLICT DO NOTHING`.
7. Consulta se o usuário atual tem o papel `platform_admin`.
8. Retorna JSON com `is_platform_admin` e `_email`.
9. A função não cria lojas, não altera os quatro papéis locais, não altera plano, não cria dados da loja e não remove registros.

Comportamento revisado, operação por operação:
1. Inicializa `_uid` a partir de `(select auth.uid())`, com chamada qualificada pelo esquema `auth`.
2. Rejeita a chamada quando `_uid` é nulo.
3. Consulta `auth.users` pelo próprio `_uid` e obtém o e-mail normalizado e `email_confirmed_at`; não confia no e-mail do JWT/browser.
4. Rejeita identidade inexistente.
5. Se o e-mail estiver confirmado e não vazio, associa todas as linhas `establishment_members` com `user_id IS NULL`, mesmo e-mail e `status = 'Ativo'`, em todas as lojas; não associa `Suspenso`.
6. Se, além disso, o e-mail for exatamente `diegosystem.26x@gmail.com`, insere `platform_admin` usando `ON CONFLICT (user_id, role) DO NOTHING`.
7. Chama `public.is_platform_admin()` para calcular o resultado final.
8. Retorna JSON com `is_platform_admin` e o e-mail de `auth.users` somente se confirmado; caso contrário, string vazia.
9. Não cria lojas, não altera planos, não altera os quatro papéis locais e não remove registros.

Operações preservadas: autenticação obrigatória, associação automática multi-loja por e-mail, resposta JSON com `is_platform_admin` e `email`, idempotência de provisionamento. Operações removidas: uso de e-mail do JWT como fonte de verdade, associação de e-mail não confirmado, associação de membros `Suspenso`, advisory lock e promoção automática do primeiro usuário. Operações adicionadas: leitura de `auth.users`, verificação de `email_confirmed_at`, allowlist exata, verificação final via `is_platform_admin()` e alvo de conflito composto explícito. A remoção do lock é segura para a inserção de papel porque a restrição UNIQUE `(user_id, role)` arbitra concorrência; a promoção automática global foi eliminada. A migration não altera papéis locais nem cadastro de estabelecimentos.

## SQL integral revisado — proposta, não executada

```sql
-- VitrineHub: restringe Superadmin e corrige bootstrap de convites
-- Identidade global autorizada: diegosystem.26x@gmail.com
-- Não apaga usuários, lojas, membros, convites ou papéis legados.

begin;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from auth.users as u
    join public.user_roles as r on r.user_id = u.id
    where u.id = (select auth.uid())
      and lower(btrim(coalesce(u.email, ''))) = 'diegosystem.26x@gmail.com'
      and u.email_confirmed_at is not null
      and r.role = 'platform_admin'
  );
$$;

-- O owner precisa ler auth.users e user_roles; postgres é o owner
-- administrativo esperado no Supabase. Confirmar no ambiente real.
alter function public.is_platform_admin() owner to postgres;

revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;

create or replace function public.vh_bootstrap()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  _uid uuid := (select auth.uid());
  _email text;
  _confirmed_at timestamptz;
  _admin boolean := false;
begin
  if _uid is null then
    raise exception 'Faça login para continuar.';
  end if;

  -- Fonte autoritativa: não confiar no e-mail enviado pelo browser/JWT.
  select lower(btrim(coalesce(u.email, ''))), u.email_confirmed_at
    into _email, _confirmed_at
  from auth.users as u
  where u.id = _uid;

  if not found then
    raise exception 'Identidade de autenticação inválida.';
  end if;

  -- O esquema atual não possui expires_at/cancelled_at/token.
  -- Só associa convites ainda sem usuário e com status explicitamente Ativo.
  if _confirmed_at is not null and _email <> '' then
    update public.establishment_members
       set user_id = _uid
     where user_id is null
       and lower(btrim(email)) = _email
       and status = 'Ativo';
  end if;

  -- Nunca promove o primeiro usuário. Apenas a identidade allowlisted,
  -- confirmada no Auth, pode receber o papel global.
  if _email = 'diegosystem.26x@gmail.com'
     and _confirmed_at is not null then
    insert into public.user_roles (user_id, role)
    values (_uid, 'platform_admin')
    on conflict (user_id, role) do nothing;
  end if;

  _admin := public.is_platform_admin();

  return jsonb_build_object(
    'is_platform_admin', _admin,
    'email', case when _confirmed_at is not null then _email else '' end
  );
end;
$$;

alter function public.vh_bootstrap() owner to postgres;

revoke all on function public.vh_bootstrap() from public, anon;
grant execute on function public.vh_bootstrap() to authenticated, service_role;

-- Clientes não podem conceder, alterar ou remover papéis globais.
-- SELECT e a política RLS de leitura própria são preservados.
revoke insert, update, delete, truncate, references, trigger
  on table public.user_roles from public, anon, authenticated;
grant select on table public.user_roles to authenticated;

-- service_role mantém seus privilégios existentes; nenhuma policy RLS
-- é removida ou recriada por esta proposta.

commit;
```

## 6. Provisionamento e recuperação administrativa

Não há endpoint público, senha mestra nem credencial embutida no código.

### Primeiro provisionamento normal
1. A INFORTEC controla a conta no provedor de identidade correspondente ao e-mail autorizado e protege essa conta com MFA.
2. O usuário entra normalmente no VitrineHub.
3. O bootstrap consulta `auth.users`; se o e-mail estiver confirmado e corresponder exatamente à identidade autorizada, insere o papel global.
4. O INSERT é idempotente pela restrição UNIQUE existente.

### Recuperação quando o papel estiver ausente
Um operador autorizado do projeto Supabase, autenticado no painel administrativo do Supabase (não no VitrineHub), deve:
1. Confirmar fora de banda que a conta de identidade pertence à INFORTEC.
2. Verificar no Auth que o e-mail exato está confirmado.
3. Se a conta conseguir entrar no VitrineHub, executar novamente o fluxo normal de bootstrap.
4. Se for indispensável provisionamento manual, usar o SQL Editor administrativo com auditoria, em transação, selecionando o usuário por e-mail e exigindo confirmação. O procedimento nunca recebe `user_id` do navegador:

```sql
begin;

do $$
declare
  _uid uuid;
begin
  select u.id
    into _uid
  from auth.users as u
  where lower(btrim(coalesce(u.email, ''))) = 'diegosystem.26x@gmail.com'
    and u.email_confirmed_at is not null;

  if _uid is null then
    raise exception 'Conta INFORTEC não encontrada ou e-mail não confirmado.';
  end if;

  insert into public.user_roles (user_id, role)
  values (_uid, 'platform_admin')
  on conflict (user_id, role) do nothing;
end;
$$;

commit;
```

Esse procedimento é reservado a operador com acesso administrativo ao Supabase, deve ser registrado/auditado e não deve ser exposto como RPC. Não compartilhar service-role key. Se a conta de identidade estiver inacessível, recuperar primeiro pelo provedor oficial; o SQL não contorna autenticação nem MFA. Mudança da identidade autorizada exige revisão e nova alteração controlada da allowlist.

## 7. Preservação dos perfis e proteção futura

Os papéis locais continuam sendo `Administrador da loja`, `Gerente`, `Atendente` e `Visualizador` no esquema atual. Esta proposta não altera os checks de `establishment_members.role`, os limites de plano ou as políticas locais. O papel global `platform_admin` permanece separado. O plano Administrativo continua sendo apenas um plano comercial.

A rota `/admin-saas` não será criada agora. Quando autorizada, deve usar Server Function autenticada no servidor, consultar `public.is_platform_admin()` e negar por padrão; as operações globais também precisam permanecer protegidas por RLS.

## 8. Testes, evidências e limitações

Verificações estáticas feitas nesta revisão:
- confirmação de `UNIQUE (user_id, role)` no DDL original;
- confirmação de que não há tabela de convites nem colunas de expiração/cancelamento;
- confirmação de `status` limitado a `Ativo`/`Suspenso`;
- conferência das policies RLS de `user_roles`, estabelecimentos, membros, dados, pedidos e `platform_data`;
- comparação linha a linha do fluxo original e do proposto;
- conferência de grants originais em `user_roles`;
- verificação de que o documento não contém instruções de exclusão de dados.

Não foram executados SQL, migrations, testes PostgreSQL, testes RLS ou autenticação no Supabase real. Não foi possível confirmar o owner atual das funções, a existência/privilégios efetivos da role `postgres`, grants adicionais, convites reais ou o estado de confirmação da conta autorizada. Esses pontos exigem leitura e testes no projeto Supabase, em ambiente controlado, antes de qualquer aplicação.

**Estado final:** terceira conferência documental na branch de trabalho; nenhuma alteração no banco; nenhuma migration executável criada; `main` intocada; painel não criado. Aguardando autorização explícita.
