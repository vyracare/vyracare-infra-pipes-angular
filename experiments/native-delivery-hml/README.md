# Destinos isolados de Native Federation em homologação

Este stack cria um destino S3 privado e versionado e um CloudFront com OAC para cada um dos cinco microfrontends de HML. O estado usa o backend criptografado existente com trava e chave própria para HML. As distribuições Webpack atuais e as distribuições Dev ficam fora deste stack.

```text
terraform init -backend-config=bucket=vyracare-terraform-state-510253726006 -backend-config=key=native-federation/hml/remotes/terraform.tfstate -backend-config=region=us-east-1 -backend-config=encrypt=true -backend-config=use_lockfile=true
terraform plan -out=hml-remotes.tfplan
```

O plano inicial esperado tem 35 criações. Confira os destinos e as políticas antes de aplicar. Depois, crie as roles OIDC de upload e promoção limitadas aos destinos e environments de HML. Use os pacotes compilados para HML nas revisões verificadas em Dev. O corte do shell de HML depende de manifesto, API, rollback e permissões validados nesse ambiente.
