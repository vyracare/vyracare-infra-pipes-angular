# Ensaio isolado de cache CloudFront

Esta configuração cria recursos temporários em bucket `vyracare-nf-pilot-` e uma distribuição própria, sem alterar os ambientes existentes. O comportamento padrão usa `Managed-CachingDisabled` para o ponteiro; `/releases/*` usa `Managed-CachingOptimized`. A política otimizada possui TTL mínimo de um segundo. Essa configuração é apenas um experimento e não define a política final.

Revise o plano Terraform antes da criação e use estado isolado. Após a distribuição estar implantada, `../cloudfront-versioned/cache-behavior-smoke.cjs` recebe bucket, ID e origem HTTPS CloudFront do piloto. Ele confere a associação entre eles e as políticas, cria dois objetos sintéticos por gravação condicional, testa acerto de cache para um arquivo com `max-age=600` e verifica que o ponteiro atualizado é retornado sem invalidação.

O script não limpa o bucket nem a infraestrutura automaticamente. Verifique o nome do bucket e a lista exata dos dois objetos impressos, remova somente esses objetos, confirme o bucket vazio, revise o plano de destruição e então remova os recursos temporários. Verifique a ausência dos recursos após o término. Não use este procedimento em buckets existentes.

O teste não usa o pacote real, não mede todos os pontos de presença, não valida autenticação, retenção, concorrência, app instalado ou rollback operacional. Os artefatos experimentais atuais usam `no-cache`; o teste de cache usa um objeto sintético com `max-age=600` e não prova o cache dos artefatos atuais.
