# Piloto isolado de CloudFront para releases versionados

Esta configuração cria recursos **novos e temporários** em `us-east-1`: bucket S3 privado, OAC, política de resposta CORS para o teste e distribuição CloudFront com origem na raiz do bucket e cache desativado. A distribuição não tem fallback de erros para `index.html`. Não altera distribuições existentes; não é configuração pronta para produção. A criação gera custos AWS enquanto os recursos existirem.

Use um nome de bucket exclusivo conforme a validação de `bucket_name`. Mantenha o estado Terraform fora do repositório, com acesso restrito; não comite estado ou artefatos. Faça `terraform init`, `terraform validate` e revise `terraform plan` antes de aplicar. O bucket não é apagado automaticamente enquanto contiver objetos (`force_destroy = false`).

Publique somente pacotes sintéticos ou autorizados, verificados por `scripts/plan-versioned-release.cjs`, em seus prefixos `releases/dev/...`. `check.cjs` aceita exclusivamente bucket `vyracare-nf-pilot-` com 12 caracteres aleatórios, domínio CloudFront e dois prefixos completos de dev. Ele grava somente `current.json` no bucket de teste, confere os hashes dos módulos, MIME, CORS, cache e resposta de arquivo ausente e executa a sequência antiga → nova → antiga. O ponteiro é apenas um mecanismo de teste; nenhuma aplicação de produção está configurada para consumi-lo.

Após o teste, confira novamente a identidade do bucket, seu conteúdo e que ele contém apenas os objetos do piloto; remova esses objetos do bucket específico e execute `terraform destroy` com o mesmo estado, revisando o plano. Verifique que distribuição, bucket, OAC e política de resposta foram removidos. Não use esse procedimento de limpeza em buckets existentes.

O ensaio não cobre autenticação real, CSP das aplicações, WebView ou promoção/rollback atômico em produção. Antes de propor uma integração real, validar política de retenção, acesso aos clientes antigos e monitoramento.
