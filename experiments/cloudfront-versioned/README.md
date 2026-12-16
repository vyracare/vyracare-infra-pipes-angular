# Piloto isolado de CloudFront para releases versionados

Esta configuração cria recursos **novos e temporários** em `us-east-1`: bucket S3 privado, OAC, política de resposta CORS para o teste e distribuição CloudFront com origem na raiz do bucket e cache desativado. A distribuição não tem fallback de erros para `index.html`. Não altera distribuições existentes; não é configuração pronta para produção. A criação gera custos AWS enquanto os recursos existirem.

Use um nome de bucket exclusivo conforme a validação de `bucket_name`. Mantenha o estado Terraform fora do repositório, com acesso restrito; não comite estado ou artefatos. Faça `terraform init`, `terraform validate` e revise `terraform plan` antes de aplicar. O bucket não é apagado automaticamente enquanto contiver objetos (`force_destroy = false`).

Publique somente pacotes sintéticos ou autorizados, verificados por `scripts/plan-versioned-release.cjs`, em seus prefixos `releases/dev/...`. `check.cjs` aceita exclusivamente bucket `vyracare-nf-pilot-` com 12 caracteres aleatórios, domínio CloudFront e dois prefixos completos de dev. Ele grava somente `pointers/dev/current.json` no bucket de teste, confere os hashes dos módulos, MIME, CORS, cache e resposta de arquivo ausente e executa a sequência antiga → nova → antiga. O ponteiro é apenas um mecanismo de teste; nenhuma aplicação de produção está configurada para consumi-lo.

Após o teste, confira novamente a identidade do bucket, seu conteúdo e que ele contém apenas os objetos do piloto; remova esses objetos do bucket específico e execute `terraform destroy` com o mesmo estado, revisando o plano. Verifique que distribuição, bucket, OAC e política de resposta foram removidos. Não use esse procedimento de limpeza em buckets existentes.

O ensaio não cobre autenticação real, CSP das aplicações, WebView ou promoção/rollback atômico em produção. Antes de propor uma integração real, validar política de retenção, acesso aos clientes antigos e monitoramento.

## Ponteiro com gravação condicional (somente piloto)

`promote.cjs` é restrito a buckets temporários no padrão do piloto e à chave `current.json`. Antes de escrever, confere todos os arquivos por HTTP contra o pacote local, inclusive hash, MIME, CORS e cache. Para criar exige `create` (If-None-Match); para atualizar ou reverter exige o ETag observado (If-Match). Cada conteúdo recebe uma revisão aleatória para distinguir uma reversão de um valor anterior. O chamador deve obter e fornecer o ETag previamente; conflito deve interromper o processo para nova avaliação. Ele não envia releases e não substitui políticas IAM/S3, controle de quem pode publicar, imutabilidade no bucket ou verificação autenticada de proveniência.

`node --test experiments/cloudfront-versioned/promote.test.cjs` executa testes locais. `s3-cas-smoke.cjs` faz gravações reais em um bucket vazio e isolado já criado, e deve ser usado apenas durante um ensaio autorizado; após o teste, confirme e apague os objetos e o bucket específico. Nenhum desses scripts é conectado ao CD.

## Política restritiva de teste

`guardrails.cjs` gera uma política somente para buckets com nome de piloto: nega gravação incondicional do ponteiro, gravação de releases sem `If-None-Match` e exclusão do ponteiro e de releases. A política não concede acesso nem limita quem tem permissão para alterar a própria política. Não é uma política pronta para produção: exige revisão de IAM, exceção de manutenção controlada, retenção, versionamento e lifecycle. O S3 pode processar regras de lifecycle independentemente de negações de exclusão para usuários, portanto a política isolada não garante retenção contra lifecycle.

`s3-policy-smoke.cjs` aplica a política em um bucket recém-criado e realiza escritas e exclusões de teste; não é parte do CI e exige limpeza explícita do bucket depois do teste. Revise os objetos e o nome do bucket antes de remover a política do piloto e seus objetos; não aplique a política nem a limpeza em recursos existentes.

## Upload condicional do release (somente piloto)

`upload-release.cjs` verifica o pacote e grava cada arquivo com `If-None-Match: *` em um prefixo versionado, sem tocar no ponteiro. Um objeto que já existe é baixado e comparado por SHA-256, MIME e cache; qualquer divergência interrompe a operação. Um retry pode retomar uma publicação parcial sem sobrescrever os arquivos confirmados. O script não comprova origem assinada, não aplica automaticamente as políticas S3 e não conecta o resultado ao CD. Antes da promoção, o verificador do ponteiro deve confirmar que todos os objetos estão efetivamente disponíveis pela CDN.

`node --test experiments/cloudfront-versioned/upload-release.test.cjs` roda os testes locais. `s3-upload-smoke.cjs` cria objetos em um bucket de piloto vazio fornecido pelo operador e aplica a política restritiva do experimento; ele não remove os recursos automaticamente. Após conferir o bucket e suas chaves, remova a política do piloto, os objetos e o bucket específico. Nunca use o ensaio em buckets existentes.

## Ensaio integrado de shell e CDN

`end-to-end.cjs` destina-se exclusivamente a uma distribuição e um bucket temporários do piloto, já provisionados com a política de proteção e com dois pacotes reais de CI enviados pelo uploader condicional. Exige Playwright/Chromium e um build isolado do shell configurado para ler `pointers/dev/current.json` na origem temporária. A execução verifica os arquivos pela CDN, cria e altera o ponteiro com condições S3, abre o dashboard a cada troca e verifica rejeição de ETag antigo e disponibilidade da entrada anterior. Faz gravações reais no bucket do piloto; não deve ser conectado ao CD ou usado em buckets de ambiente.

A sessão e as APIs são simuladas. Um build de shell apontando para o domínio temporário não deve ser commitado nem publicado. Ao finalizar, confira nomes e objetos, remova a política do piloto, limpe somente os prefixos e ponteiro identificados e destrua os recursos pelo estado Terraform isolado. Confirme a remoção da distribuição e do bucket.

A ordem dos argumentos do ensaio integrado é: `bucket`, `origem HTTPS CloudFront`, `diretório do pacote anterior`, `diretório do pacote novo` e `diretório browser do shell`. Configure `NODE_PATH` para localizar `playwright-core` e, se necessário, `CHROME_PATH`. O primeiro ponteiro deve estar ausente; o ensaio falha em vez de sobrescrever um ponteiro preexistente.

## Desenho de IAM (sem implantação)

`release-iam-design.cjs` produz políticas ilustrativas separadas para upload e promoção, limitadas ao bucket de piloto, ao prefixo de ambiente e a workflows reutilizáveis distintos fixados por SHA. A confiança OIDC considera repositório, ambiente, branch, audiência e `job_workflow_ref` exatos. Os nomes de ambientes, branches e arquivos de workflow são hipóteses de desenho e precisam ser alinhados com a esteira real. Não cria papéis, não concede permissões e não substitui políticas de bucket, revisão de segurança ou validação do token OIDC real.

`iam-simulation.cjs` consulta o IAM Policy Simulator com dados sintéticos; ele não cria recursos, mas exige permissão `iam:SimulateCustomPolicy`. `iam-validate.cjs` consulta o IAM Access Analyzer e exige `access-analyzer:ValidatePolicy`. O acesso desta sessão ao simulador funcionou; a validação pelo Access Analyzer retornou AccessDenied e precisa ser executada por identidade autorizada. A separação efetiva depende de proteger os workflows fixados, os ambientes GitHub, o bucket e o caminho de emergência, além de comprovar as claims OIDC reais.

O desenho propõe pointers/<ambiente>/current.json, enquanto o ensaio anterior usou current.json na raiz; o publicador e o shell precisam ser adaptados e testados antes de qualquer adoção.

As pol?ticas de hml e production foram exercitadas apenas em buckets descart?veis com dados sint?ticos. O ensaio completo com CloudFront e shell continua limitado a dev; valide a integra??o de cada ambiente antes de qualquer ado??o.

## Ensaio IAM/OIDC com responsabilidades separadas

Os workflows reutilizáveis `pilot-iam-uploader.yml` e `pilot-iam-promoter.yml` exercitam papéis temporários distintos no GitHub Environment isolado. Ambos validam nomes de bucket e papel antes de qualquer escrita e aceitam apenas recursos de piloto. O teste de upload verifica gravação e leitura da release e recusa de ponteiro, outro ambiente e escrita incondicional; o teste de promoção verifica criação e atualização condicional do ponteiro, ETag antigo, e recusa de escrita em release e outro ambiente.

A execução exige provisionamento temporário de bucket, políticas e papéis com confiança OIDC restrita às referências exatas dos workflows, além das variáveis temporárias do chamador. Nenhum recurso é criado ou removido automaticamente. Após o ensaio, confirme os recursos e objetos esperados, remova variáveis, políticas, objetos, bucket e papéis específicos, e verifique sua ausência. Não use contas, buckets ou papéis de ambiente. O sucesso desse ensaio não substitui IAM Access Analyzer, políticas combinadas reais, auditoria, lifecycle nem autenticação da aplicação.

## Perfil nativo com ponteiro separado

`profile-end-to-end.cjs` recebe bucket temporario, origem CloudFront, dois pacotes duais dev, build do shell configurado para o ponteiro isolado e pasta browser do dashboard local. Usa apenas bucket de piloto, servidores locais, JWTs sinteticos e APIs GET simuladas; bloqueia outras chamadas. Testa ponteiro antigo → novo → antigo, ETag obsoleto, disponibilidade da release anterior e navegacao de uma sessao sintetica aberta antes da troca. Os pacotes devem ser previamente enviados com `upload-release.cjs`; os recursos devem ser verificados e removidos apos o teste. Nao valida sessoes reais, permissao real, S3 de ambientes ou publicacao da aplicacao.

`observe-release-cache.cjs` recebe um pacote dual dev e a origem CloudFront do piloto. Ele apenas le seis vezes a entrada nativa, confere seu hash e o cabecalho `no-cache`, e informa os cabecalhos de cache observados. As observacoes representam somente a localizacao e o momento do ensaio; nao definem a politica final de cache.

## Ciclo de release totalmente local

`release-lifecycle-offline.cjs` permite ensaiar um ambiente com `node experiments/cloudfront-versioned/release-lifecycle-offline.cjs dev PACOTE_ANTERIOR PACOTE_NOVO`. O comando também aceita seis diretórios na ordem anterior e novo para dev, hml e production. Cada par deve conter dois commits distintos e pacotes duais verificados. O ensaio usa armazenamento, CDN e ponteiros em memória. Verifica bloqueio de promoção incompleta, repetição de upload sem sobrescrita, rejeição de conteúdo corrompido e de ETag antigo, e acesso aos dois releases durante troca e reversão.

## Revisao de avisos do IAM Access Analyzer (14/12/2026)

A validacao de 12 documentos sinteticos (permissoes e confianca dos dois papeis nos tres ambientes) nao retornou `ERROR` ou `SECURITY_WARNING`. Retornou o aviso `WILDCARD_WITHOUT_LIKE_OPERATOR` em `StringEquals` para `s3:if-none-match`; o valor `*` e o valor literal do cabecalho de criacao condicional, e nao um padrao. Trocar por `StringLike` mudaria a condicao. Retornou tambem a sugestao `CONFIRM_AUDIENCE_CLAIM_TYPE`: o desenho usa a claim individual `aud` em `StringEquals`, sem qualificadores de conjunto.

O simulador IAM confirmou 12 decisoes sinteticas em cada ambiente, incluindo `If-None-Match: *` permitido e outro valor ou ausencia negados. A simulacao considera apenas as policies sinteticas fornecidas; nao comprova as permissoes efetivas combinadas, claims OIDC de hml/producao, a configuracao real do bucket ou o comportamento de entrega. Revisao de seguranca e teste real isolado continuam necessarios antes de qualquer promocao.
