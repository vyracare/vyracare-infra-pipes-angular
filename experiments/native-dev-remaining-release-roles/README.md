# Papéis isolados de upload e promoção dos quatro remotos de dev

O plano fixa os papéis de cada remoto em seu bucket, distribuição, repositório GitHub, branch experimental, environment e SHA exato do workflow reutilizável. Upload e promoção usam identidades distintas. O Financeiro usa o prefixo imutável confirmado na API do GitHub.

O state privado usa a chave `native-federation/dev/remaining-release-roles/terraform.tfstate`, com criptografia e bloqueio. O plano inicial cria oito roles com oito políticas inline. O Access Analyzer avaliou os 16 documentos de acesso e confiança sem erros nem alertas de segurança.

A [função geradora](../cloudfront-versioned/plan-dev-release-roles.cjs) reproduz as políticas com o identificador do bucket isolado, o identificador da distribuição publicada e o SHA imutável dos workflows. As outras distribuições e as roles do Dashboard ficam fora deste state.

