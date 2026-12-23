# Papéis isolados de upload e promoção dos quatro remotos de dev

O plano fixa os papéis de cada remoto em seu bucket, distribuição, repositório GitHub, branch experimental, environment e SHA exato do workflow reutilizável. Upload e promoção usam identidades distintas. O Financeiro usa o prefixo imutável confirmado na API do GitHub.

O state privado usa a chave `native-federation/dev/remaining-release-roles/terraform.tfstate`, com criptografia e bloqueio. O plano inicial cria oito roles com oito políticas inline. O Access Analyzer avaliou os 16 documentos de acesso e confiança sem erros nem alertas de segurança.

A [função geradora](../cloudfront-versioned/plan-dev-release-roles.cjs) reproduz as políticas com o identificador do bucket isolado, o identificador da distribuição e o SHA imutável dos workflows. Durante a transição Dev, as condições `job_workflow_ref` preservam o pin anteriormente observado (`4132bf17…`) e aceitam o pin atual validado (`5e19c0bd…`), com caminhos exatos e sem curingas. Repositório, subject, branch, environment, audiência e escopos de recurso continuam restritos aos mesmos alvos. A compatibilidade anterior é temporária e deve ser removida depois que os callers e a confiança implantada estiverem equalizados e verificados.

Esta alteração é apenas código e teste offline. Nenhuma role, policy, bucket, distribuição ou ponteiro AWS foi aplicado ou alterado por esta mudança. As outras distribuições e as roles do Dashboard ficam fora deste state.

