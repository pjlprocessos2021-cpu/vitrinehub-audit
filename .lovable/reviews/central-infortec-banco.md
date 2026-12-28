# O que precisa ser autorizado no banco de dados

A parte do código está pronta. Para a Central INFORTEC abrir de verdade, falta criar a estrutura no Lovable Cloud. Nada é apagado e nenhum usuário, loja ou pedido fictício é criado.

## 1. Estrutura do VitrineHub (arquivos 0000 a 0004 que vieram no seu pacote)

Aplicados exatamente como estão em `docs/banco-referencia/`:

- 6 tabelas vazias: estabelecimentos, membros da equipe, dados de cada loja, pedidos, dados da plataforma e papéis de usuário.
- O papel `platform_admin` (Administrador Geral) e as funções que conferem esse papel.
- As regras de acesso: cada loja vê só os próprios dados; o Administrador Geral vê e altera tudo.
- As funções de cardápio público, pedido, acompanhamento e cadastro de loja.
- O espaço de arquivos para fotos de produtos e logotipos.

Sem esta parte o painel não abre para ninguém, nem para o administrador.

## 2. Cadastro do primeiro Administrador Geral (arquivo novo 0005)

Duas funções, sem tabela nova:

- `platform_admin_exists`: informa se já existe um Administrador Geral.
- `claim_first_platform_admin`: concede o papel **somente enquanto não existir nenhum**, e só pode ser chamada pelo servidor do aplicativo, depois de conferir a conta conectada e o código de instalação.

## 3. Código de instalação INFORTEC

Um segredo chamado `INFORTEC_SETUP_CODE`, com 16 caracteres ou mais, escolhido por você. É ele que impede um usuário comum de se tornar administrador. Não fica no código nem no banco.

## 4. Entrada com Google e com Lovable

Ligar esses dois modos de entrada na tela "Entrar no painel", para que seja possível conectar uma conta.
