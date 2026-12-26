# VitrineHub Audit

Quero que você faça uma auditoria técnica completa do projeto VitrineHub — INFORTEC, considerando exclusivamente o código e as funcionalidades existentes.

IMPORTANTE:
Não considere a ausência do banco de dados como defeito nesta auditoria. A integração será realizada posteriormente.

Preciso que você:

1. Identifique todas as funcionalidades que já estão implementadas.
2. Verifique quais telas abrem e funcionam corretamente.
3. Teste os cadastros, edições, exclusões e demais operações.
4. Verifique os painéis administrativos e a Central INFORTEC.
5. Confira o funcionamento das vitrines dinâmicas de cada estabelecimento.
6. Verifique os níveis de acesso e permissões dos usuários.
7. Confira se existe o Administrador Geral INFORTEC com controle total da plataforma, seguindo o padrão do GestãoSaúde.
8. Identifique erros de código, botões sem funcionamento, rotas quebradas e funcionalidades incompletas.
9. Preserve os testes e validações já existentes.
10. Confirme que os dados fictícios e a loja Pão com Costela foram removidos.

REGRAS:

- Não integrar banco de dados nesta etapa.
- Não criar novas funcionalidades antes da auditoria.
- Não remover funcionalidades existentes.
- Não alterar o visual sem autorização.
- Não considerar funcionalidades dependentes do banco como defeitos de implementação.
- Não declarar uma funcionalidade como aprovada sem testá-la.

ENTREGA:

Apresente um relatório dividido em:

- FUNCIONANDO E APROVADO.
- FUNCIONANDO PARCIALMENTE.
- PRECISA DE CORREÇÃO.
- AINDA NÃO IMPLEMENTADO.
- DEPENDENTE DO BANCO DE DADOS.

Ao terminar, informe se o projeto está tecnicamente preparado para receber a integração do banco de dados.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c2b0b6b3-8964-47ed-a15c-b52b44f0c6fa).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
