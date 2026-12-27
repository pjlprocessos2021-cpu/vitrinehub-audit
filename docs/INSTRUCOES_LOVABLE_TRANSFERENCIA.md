# Instruções de continuidade — VitrineHub INFORTEC

Este pacote está preparado para ser importado em uma nova conta Lovable.

## Regras obrigatórias para a próxima etapa

1. Não recriar lojas, usuários, clientes, produtos, pedidos ou assinaturas fictícias no ambiente de produção.
2. Criar áreas/ambientes de teste isolados, com dados de teste claramente identificados e separados dos dados reais.
3. Não misturar registros de teste com os cadastros reais dos estabelecimentos.
4. Antes de conectar ou migrar qualquer banco, auditar a estrutura atual, as variáveis de ambiente, as políticas de acesso e as migrações existentes.
5. Não apagar, substituir ou migrar dados de banco sem autorização explícita.
6. Preservar o escopo VitrineHub: estabelecimentos, cardápios, produtos, pedidos, clientes, estoque, produção, compras, fornecedores, financeiro, planos e Central INFORTEC.
7. Não incluir módulos de clínicas, prontuários ou gestão de saúde.
8. Preservar a vitrine pública dinâmica por estabelecimento; não inserir uma loja padrão ou um cardápio fixo.
9. Garantir que o primeiro acesso sem estabelecimentos apresente o fluxo de cadastro/onboarding, sem exigir a existência de loja ou usuário fictício.
10. Após a integração, testar os fluxos com contas e estabelecimentos exclusivamente de teste e documentar o que foi validado.

## Estado desta entrega

- Os dados iniciais fictícios de loja, usuário, produtos, pedidos e assinatura foram removidos.
- O conteúdo fixo da vitrine de demonstração foi removido; a vitrine pública permanece dinâmica.
- O catálogo de planos, configurações padrão e módulos administrativos foram preservados.
- Nenhum banco de dados foi criado, migrado, apagado ou alterado durante a preparação deste ZIP.
- Os testes automatizados precisam ser executados na nova conta após a instalação das dependências e configuração do ambiente.
