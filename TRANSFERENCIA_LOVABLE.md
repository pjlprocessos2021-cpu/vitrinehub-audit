# VitrineHub — transferência para outra conta Lovable

Este pacote preserva o código-fonte da aplicação para continuidade em outra conta Lovable.

## Escopo solicitado
- Avaliar e continuar somente telas, layout, navegação, componentes e funcionalidades da aplicação.
- Não auditar, migrar, recriar, alterar ou executar tabelas, migrations, políticas, funções SQL ou banco de dados nesta etapa.
- Não conectar nem modificar o backend da conta anterior.
- Não substituir telas existentes nem reconstruir o projeto do zero.
- Antes de qualquer edição, apresentar diagnóstico e plano de alterações para aprovação.

## Segurança e configuração
- O arquivo `.env` original foi removido deste pacote para não transferir configuração/credenciais da conta anterior.
- Configurações de ambiente necessárias devem ser definidas separadamente pelo responsável na nova conta, sem copiar segredos da conta anterior.

## Observação técnica
A aplicação contém código que chama serviços Supabase e funções remotas. Esses pontos devem ser tratados apenas como dependências existentes; a análise de backend e banco está fora do escopo desta transferência.
