# Proposta isolada de entrega Native Federation

Experimento independente: não alterar as distribuições, buckets, aliases ou estado Terraform existentes. A proposta cria um bucket privado versionado e uma distribuição CloudFront dedicada por ambiente; o CloudFront lê somente os prefixos de releases e ponteiros do ambiente, com OAC e política de bucket vinculada ao ARN da distribuição. A distribuição não converte erros 403/404 em `index.html` e usa cache desabilitado como política conservadora inicial.

A política também recusa gravações de releases sem `If-None-Match` e do ponteiro sem `If-None-Match` ou `If-Match`. Conforme a [documentação da AWS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes-enforce.html), isso restringe operações de cópia nesses prefixos. As recusas não bloqueiam deleções, não substituem a revisão de todas as permissões nem garantem imutabilidade se um ator puder criar delete markers ou apagar versões.

Validação local sem acesso AWS: execute `terraform init -backend=false`, `terraform validate` e `terraform test`. Os testes usam `mock_provider`, inclusive o teste com `command = apply`; não criam recursos reais. A configuração é um experimento, não uma instrução para executar `terraform apply` em um ambiente existente.

Antes de qualquer implantação, definir nome e estado isolado por aplicação e ambiente, política IAM para upload e promoção condicional, integração ao CD, retenção e custos do versionamento, CORS/CSP, prevenção de sobrescrita, plano de rollback, observabilidade, revisão de segurança e teste autenticado. A política do bucket aqui limita a concessão ao serviço CloudFront: outras permissões IAM ou políticas aplicáveis também devem ser auditadas. A restrição de bucket para cada ambiente não prova o isolamento de tenants da aplicação.

Um ensaio AWS futuro deve usar somente recursos sintéticos próprios, revisar o plano e confirmar a limpeza, incluindo todas as versões dos objetos antes de remover o bucket. `force_destroy = false` evita apagar versões automaticamente. Somente após os gates e a validação operacional, promover na ordem dev, homologação e produção.
