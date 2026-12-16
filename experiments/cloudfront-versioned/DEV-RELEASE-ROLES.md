# Roles de upload e promoção do piloto Native de Dev

O gerador `plan-dev-release-roles.cjs` prepara as políticas para os workflows experimentais de upload e promoção do Dashboard. Esses workflows exigem o environment `nf-oidc-pilot`, cuja política aceita a branch `experiment/native-federation-dashboard`. O gerador de entrega por ambiente continua usando o contrato da branch `develop` com o environment `dev`.

Execute `node plan-dev-release-roles.cjs input.json` com `account`, `bucket`, `distributionId`, `workflowSha`, `callerRef` e `githubEnvironment`. Use um bucket `vyracare-nf-dev-pilot-<12 hex>` e o ID da distribuição isolada correspondente. Fixe o SHA dos workflows reutilizáveis de upload e promoção no caller do Dashboard. O resultado usa o subject padrão do Dashboard e restringe cada role ao seu respectivo workflow. O acesso de leitura à distribuição fica limitado ao ARN informado.

O gerador produz JSON local. O preflight da esteira também confere a origem da distribuição, a retenção e os artefatos. A criação do alvo, a role de manutenção, o ensaio STS e a publicação com rollback continuam pendentes.

A leitura da distribuição segue o escopo de recurso de [`cloudfront:GetDistribution`](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudfront.html). A confiança usa as [condition keys do GitHub mapeadas pelo STS](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html#condition-keys-wif).
