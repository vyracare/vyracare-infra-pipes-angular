# Publicação do shell Native

O workflow **Publicar ou reverter o shell Native** opera o shell web na distribuição de cada ambiente. A publicação dos microfrontends e o canal OTA do Android têm esteiras próprias.

A operação `verify` compara o índice público em `/index.html`, `/login` e `/dashboard` com o SHA-256 informado do índice ativo. Se a execução também receber os IDs e o SHA-256 de um ZIP do Actions, verifica os arquivos do release pela CDN. A operação `publish` recebe o build, o ID e o SHA-256 do artefato web versionado, além do SHA-256 esperado do índice ativo. A operação `rollback` recebe o SHA-256 ativo e o da versão a restaurar, guardada em `shell-rollback/<ambiente>/<sha256>/index.html`.

O script confere a distribuição, a origem padrão e o comportamento dos arquivos versionados. Para publicar, verifica o ZIP original e os arquivos na CDN antes da troca. O índice anterior fica disponível como cópia de recuperação. As escritas de assets exigem `If-None-Match`, e a troca do índice usa `If-Match`. O resultado da execução registra os SHA-256 e a invalidação. [Condições de escrita do S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html).

A role de cada ambiente é restrita à sua distribuição, ao índice atual e aos prefixos de release e rollback. A relação de confiança fixa a branch `main`, o environment e o SHA do workflow reutilizável. Os paths dos índices são os da origem padrão conferida na preparação do release. Qualquer mudança nessa topologia exige ajustar o código e a política antes de publicar. A ordem de promoção é dev, HML e produção.
