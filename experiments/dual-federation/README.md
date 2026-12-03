# Validação local do pacote duplo

Este teste abre o dashboard nos shells Webpack e Native Federation a partir do mesmo diretório empacotado. Não publica artefatos nem acessa APIs reais. Os endereços locais dos remotos são interceptados pelo Playwright para ler os arquivos do pacote, preservando as URLs esperadas pelo shell. A sessão é sintética; resultados não comprovam autenticação, CORS/CSP, cache ou rollback reais.

Pré-requisitos: Node compatível, `playwright-core` instalado externamente, Chromium e os builds já gerados. A origem do shell legado deve usar `http://localhost:4201/remoteEntry.js` e a nativa `http://localhost:4301/remoteEntry.json`. O diretório do pacote deve ter `remoteEntry.js` e `native/remoteEntry.json`. O teste não cria nem altera estes builds.

No PowerShell, ajuste os caminhos para os artefatos locais:

```powershell
$env:NODE_PATH = '<diretorio-node_modules-com-playwright-core>'
$env:CHROME_PATH = '<caminho-para-chrome.exe>'
$env:LEGACY_SHELL = '<diretorio-browser-do-shell-webpack>'
$env:NATIVE_SHELL = '<diretorio-browser-do-shell-native>'
$env:DUAL_PACKAGE = '<diretorio-do-pacote-duplo>'
node experiments/dual-federation/smoke.cjs
```

O teste deve mostrar `success: true` para os dois shells e sair com código zero. Ainda é necessário testar o pacote e as regras de cabeçalho pela distribuição real e executar a verificação em CI antes de qualquer promoção.
