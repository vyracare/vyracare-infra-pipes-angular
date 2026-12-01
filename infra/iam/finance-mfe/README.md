# Roles OIDC do frontend financeiro

As roles separam leitura do CodeArtifact e deploys dev, homologacao e producao. Os deploys de hml e prod estao restritos aos buckets e distribuicoes proprios de cada ambiente; a trust policy restringe o repositorio e a branch.

Os recursos ja existem na AWS. Configure um backend de estado protegido e importe as roles e policies existentes antes de executar `terraform plan` ou `apply`; nao publique arquivos de estado nem credenciais. IDs de distribuicao precisam ser atualizados se a infraestrutura for recriada.
