# VitrineHub — preparação para Supabase externo

Status: **checklist de preparação; não é backup nem procedimento de restauração executado**.

## Limites desta etapa

Este documento foi preparado a partir dos arquivos versionados na branch de desenvolvimento. Não houve conexão ao Supabase atual, exportação de dados, leitura do catálogo real, cópia de Storage ou restauração de teste. O conteúdo abaixo não comprova que a instância remota corresponda integralmente às migrations do repositório.

O repositório contém as migrations versionadas `0000_vitrinehub_multi_tenant.sql` e `0001_vitrinehub_fix_functions.sql`. O `AGENTS.md` determina que alterações de schema e migrations sejam feitas pelo Lovable; não criar nem editar migrations manualmente nesta etapa.

## Inventário de código identificado

Tabelas referenciadas nas migrations e tipos gerados:
- `establishments`
- `establishment_members`
- `establishment_data`
- `orders`
- `platform_data`
- `user_roles`

O código também referencia o bucket de Storage `store-media`. A existência, configuração, tamanho e conteúdo do bucket remoto precisam ser confirmados no projeto Supabase de origem.

O painel legado usa coleções JSON armazenadas em `establishment_data` e `platform_data`; os nomes observados no código incluem produtos, clientes, pedidos, notificações, CRM, entregadores, estoque, cupons, configurações e registros operacionais. O inventário real deve ser extraído dos dados existentes, sem presumir que toda coleção tenha registros ou esteja migrada para tabela relacional.

## Inventário obrigatório na origem

Antes de exportar:
1. Confirmar URL e project ref do projeto de origem em ambiente administrativo; não registrar chaves secretas no repositório.
2. Exportar e conferir a estrutura real do banco: schemas, tabelas, colunas, tipos, defaults, PK, FK, constraints, índices, sequences, enums, views, funções, triggers, owners, grants e policies RLS.
3. Comparar o catálogo real com as migrations versionadas e registrar divergências.
4. Identificar extensões, configurações de Auth, templates de e-mail, provedores OAuth, redirect URLs, hooks e configurações que não sejam exportadas como tabelas comuns.
5. Inventariar usuários Auth e identidades, sem exportar senhas em texto nem colocar tokens no Git. Definir procedimento seguro para preservar ou forçar recuperação de credenciais conforme os recursos suportados pelo Supabase.
6. Inventariar buckets, políticas de Storage, objetos, metadados, tamanhos, MIME types e caminhos. Verificar referências a esses caminhos nos registros JSON e relacionais.
7. Inventariar secrets e variáveis de ambiente separadamente; nunca copiar valores para arquivos versionados.
8. Registrar contagens por tabela/coleção, tamanho total, quantidade e tamanho de objetos Storage e data/hora do snapshot.

## Pacote de backup e validação

O pacote de backup deve ser mantido fora do Git e protegido por controle de acesso. Deve conter, conforme aplicável:
- dump completo de schema e dados;
- export separado de Auth pelo mecanismo oficial suportado;
- inventário de funções, triggers, grants e RLS;
- export/cópia dos objetos de Storage e manifesto de caminhos;
- manifesto com hashes SHA-256, tamanhos, contagens e timestamp;
- relatório de erros/itens ignorados.

Não considerar o backup válido apenas pela existência de um ZIP ou SQL. Conferir hashes, integridade dos arquivos, contagens de origem e destino, relacionamentos órfãos, objetos ausentes, permissões e amostras de leitura. A aprovação exige restauração em projeto Supabase de teste, seguida de smoke tests de login, isolamento multi-tenant, cardápio público, pedido, acompanhamento e leitura de arquivos.

## Preparação do projeto de destino

Na nova conta:
1. Criar o projeto Supabase externo e registrar project ref/URL em ambiente seguro.
2. Configurar as variáveis exigidas pelo runtime. O código atual referencia `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`; `SUPABASE_SERVICE_ROLE_KEY` é exclusivamente server-side. Não usar chave service-role em variáveis `VITE_*`.
3. Reconfigurar provedores Auth, URLs de retorno, domínios, SMTP e políticas de sessão conforme a nova conta.
4. Recriar bucket `store-media` e suas políticas antes de transferir os objetos.
5. Aplicar schema/migrations pelo fluxo suportado pelo Lovable, após comparar o estado real e validar a ordem de aplicação. Não executar migrations sobre a origem.
6. Importar dados preservando UUIDs e relacionamentos; validar sequences e constraints.
7. Copiar Storage preservando caminhos e validar cada referência.
8. Rodar testes de autorização e regressão antes de apontar tráfego para o destino.

## Cutover e rollback

- Congelar gravações na origem durante a cópia final ou planejar uma janela de sincronização incremental comprovada.
- Fazer snapshot final e registrar contagens/hashes.
- Importar no destino e repetir validações.
- Alterar secrets/domínios somente após aprovação do smoke test.
- Manter a origem intacta e disponível para rollback até o aceite formal.
- Não excluir o projeto antigo nem os backups após o cutover sem autorização expressa.

## Pendências que exigem acesso administrativo ao Supabase

- Estado real de migrations e schema.
- Owners, grants, RLS efetiva e privilégios de funções `SECURITY DEFINER`.
- Estado da conta proprietária e confirmação de e-mail.
- Auth identities/provedores e método suportado de transferência.
- Existência e conteúdo do bucket `store-media`.
- Volumes, retenção, integridade e estratégia de sincronização.
