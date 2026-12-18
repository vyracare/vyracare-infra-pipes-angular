# Destinos isolados de Native Federation em produção

Este stack usa cinco buckets privados e versionados com distribuições CloudFront e OAC, um conjunto por remoto. Emprega nomes e prefixos exclusivos de produção. O estado e a trava ficam no backend criptografado existente, na chave de produção. Os destinos que já atendem o shell e as aplicações Webpack ficam fora deste stack.

```text
terraform init -backend-config=bucket=vyracare-terraform-state-510253726006 -backend-config=key=native-federation/production/remotes/terraform.tfstate -backend-config=region=us-east-1 -backend-config=encrypt=true -backend-config=use_lockfile=true
terraform plan -out=production-remotes.tfplan
```

O plano inicial esperado tem 35 criações. A publicação exige pacotes de produção gerados nas mesmas revisões verificadas em Dev e HML, roles OIDC próprias e validação do índice, APIs e rollback de produção.
