# Alvos isolados de Native Federation em dev

Esta configuração reutiliza o módulo experimentado com o Dashboard para Pacientes, Perfil, Procedimentos e Financeiro. Cada remoto recebe um bucket privado, versionado e uma distribuição CloudFront com acesso à origem por OAC. Todos os recursos pertencem ao piloto dev. O Dashboard permanece com a configuração isolada já publicada.

Use o backend existente com versionamento, criptografia e arquivo de bloqueio. O prefixo deste stack é `native-federation/dev/remaining-remotes/terraform.tfstate`. Mantenha o estado e o plano fora do Git.

```text
terraform init -backend-config=bucket=vyracare-terraform-state-510253726006 -backend-config=key=native-federation/dev/remaining-remotes/terraform.tfstate -backend-config=region=us-east-1 -backend-config=encrypt=true -backend-config=use_lockfile=true
terraform plan -out=dev-remaining.tfplan
```

Confira o plano salvo antes de aplicar. O primeiro plano é composto por 28 criações, sem alteração ou remoção. Os próximos passos usam as saídas `targets` para emitir as roles de upload e promoção por remoto, publicar os pacotes verificados e exercitar o ponteiro com as aplicações. O módulo mantém o cache desabilitado e o CORS do piloto. A validação de cache, segurança, retenção operacional e rollback continua necessária antes da promoção.
