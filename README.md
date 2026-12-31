# mathmix

Uma playlist pessoal no computador, com destinos opcionais no Spotify e no YouTube Music. O mathmix trabalha com metadados, identificadores e links. Não baixa nem reproduz músicas.

[Veja o app e siga o guia de instalação e uso](https://math.dev.br/mathmix/). A página pública mostra dados fictícios. Instale o app local para gerenciar sua playlist.

## Instalar e abrir

Instale o [Git](https://git-scm.com/) e o [Node.js](https://nodejs.org/) 22 ou mais recente. Não há pacotes adicionais. Em uma pasta onde possa salvar arquivos, execute:

```sh
git clone https://github.com/mathdevelop/mathmix.git
cd mathmix
node server.js
```

Abra [127.0.0.1:43821](http://127.0.0.1:43821/). No Windows, você também pode iniciar o servidor e abrir o navegador com dois cliques em `start.cmd`. Mantenha o processo aberto para sincronizar. A aba pode ficar fechada. Encerre com `Ctrl+C` no terminal. O app não inicia automaticamente com o Windows.

O GitHub hospeda o código. A aplicação web é dinâmica e roda no seu computador: o servidor Node.js gerencia o arquivo da playlist, o OAuth e a sincronização.

## Antes de formatar

1. Em **Backup → Baixar backup**, salve `playlist.mathmix` fora deste computador. O arquivo é JSON UTF-8 e contém sua lista, metadados e IDs de cada serviço. Guarde-o em local privado. Faça outro backup sempre que a lista mudar.
2. O repositório público preserva o código e o `AGENTS.md`. A playlist e as credenciais ficam fora dele. Nunca envie sua pasta `data/`, dados pessoais exportados ou credenciais ao GitHub.
3. No novo computador, siga [Instalar e abrir](#instalar-e-abrir). Em **Backup**, selecione seu arquivo `.mathmix` e confirme. Confira as faixas antes de reconectar os serviços e escolher novamente os destinos **existentes**.
4. Para continuar o desenvolvimento, abra a pasta do projeto no editor e peça ao agente que leia `AGENTS.md`.

O arquivo ativo é `data/playlist.mathmix`. O app mantém a versão local anterior em `data/previous.mathmix` e, antes de substituir uma lista diferente por restauração, em `data/before-restore.mathmix`. Esses arquivos ficam no mesmo disco e também podem ser apagados na formatação. Não edite o arquivo enquanto o servidor estiver aberto. Se houver corrupção, feche o servidor, preserve uma cópia do arquivo problemático e copie um backup válido para `data/playlist.mathmix`.

## Como começar com sua playlist atual

- **Se você usa YouTube Music hoje:** conecte o Google, clique em **Importar → YouTube Music** e selecione sua playlist. Confira a lista local. Em **Gerenciar**, escolha a mesma playlist como destino se quiser manter seu endereço. Use a ordem manual no YouTube para permitir reposicionamento. Os títulos dos vídeos e nomes dos canais podem precisar de edição, especialmente em videoclipes.
- **Spotify gratuito:** solicite seus [dados da conta](https://www.spotify.com/account/privacy/), extraia o ZIP recebido e selecione o arquivo de playlists, por exemplo `Playlist1.json`, em **Importar → Spotify sem Premium**. Escolha uma playlist por vez. São aceitos arquivos com `playlists[].items[].track`; episódios e arquivos locais são ignorados. O app aproveita os IDs disponíveis para uma futura conexão. Esse arquivo não autoriza gravação no serviço.
- **Lista nova:** clique em **Adicionar música**. Com uma conta conectada, procure pelo nome e artista ou cole o link da faixa. Selecione a gravação e salve. Também é possível preencher manualmente, mesmo offline, apenas com título e artista. Preencha a duração `m:ss`, álbum e ano quando conhecidos. ISRC é o código internacional da gravação.
- **Revisão:** o filtro de pendentes mostra músicas sem um dos links, inclusive de serviços desconectados. Clique no ícone cinza para escolher uma gravação, ou no lápis para inserir o link exato. Um ícone colorido indica um ID salvo; o relatório de sincronização indica a execução no destino. Ao substituir um link, remova a versão antiga no serviço se desejar.

## Configurar as contas

Use suas próprias credenciais de aplicativo e suas próprias playlists. O login ocorre nas páginas dos provedores. Nunca envie arquivos de credenciais pelo chat. Conectar permite buscar e importar; **Gerenciar → Criar playlist privada** ou **Usar playlist existente → Ativar sincronização** permite publicar automaticamente. Para testar, prefira uma nova playlist privada com poucas faixas. Uma playlist existente pode ser pública.

### Google / YouTube Music

1. Crie ou selecione um projeto no [Google Cloud](https://console.cloud.google.com/). Ative **YouTube Data API v3** em APIs e serviços. Use uma conta que tenha canal no YouTube.
2. Em **Google Auth Platform**, configure a tela de consentimento e o público. Se o app estiver em teste, adicione seu próprio e-mail como usuário de teste. Autorizações externas em teste podem expirar em sete dias.
3. Em **Clientes**, crie um ID OAuth de tipo **Aplicativo para computador** e baixe o JSON. No mathmix, clique em **Conectar** ao lado do YouTube Music, selecione o JSON e autorize a conta/canal correto. A permissão `youtube.force-ssl` permite administrar itens de playlists. Se o navegador integrado não abrir o login, abra o endereço local em seu navegador padrão e inicie a conexão por lá.
4. O destino é uma playlist do YouTube. [O YouTube Music só exibe conteúdo reconhecido como musical](https://support.google.com/youtubemusic/answer/7205933?hl=pt-BR). Mesmo um vídeo na categoria Música pode não aparecer. Prefira links obtidos no próprio Music. A [cota do Google](https://developers.google.com/youtube/data/determine_quota_cost) limita buscas, inserções e reordenações. Listas grandes podem levar dias.

### Spotify

1. No [plano Personal da API](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers), **o proprietário do aplicativo precisa de Spotify Premium**. A assinatura do YouTube não cobre esse requisito.
2. Crie um app com Web API no [Dashboard](https://developer.spotify.com/dashboard) e registre exatamente `http://127.0.0.1:43821/callback/spotify` como Redirect URI. Se mudar a porta, atualize a URI também.
3. Em **Conectar**, cole apenas o **Client ID**. O fluxo usa PKCE, sem Client Secret. Autorize a leitura de playlists privadas e a alteração de playlists privadas/públicas. Se houver erro 403, confira a assinatura do proprietário, o acesso da conta no Dashboard e as permissões.

### Dados e acesso

As credenciais OAuth e os destinos ficam em `data/accounts.local`. No Windows, o app usa DPAPI vinculada ao seu usuário; em outros sistemas, o arquivo é local com permissões restritas, sem criptografia adicional. Não copie esse arquivo entre computadores nem o compartilhe. Se o Windows foi reinstalado e o arquivo antigo impede a inicialização, mova-o para fora de `data/` com o servidor fechado e reconecte. **Gerenciar → Desconectar conta** apaga o acesso local. Para revogar a concessão, visite [Google](https://myaccount.google.com/connections) ou [Spotify](https://www.spotify.com/account/apps/). A playlist local permanece disponível.

O servidor escuta somente em `127.0.0.1`. Use em computador pessoal confiável. Outros processos locais podem ler a playlist. Não exponha a porta na rede. Ao conectar um serviço e usar uma busca ou ativar um destino, os dados necessários para localizar e publicar as músicas são enviados ao respectivo provedor.

## O que a sincronização faz

- A fonte é a playlist do mathmix. Novas faixas devem ser adicionadas nela. Para incorporar mudanças feitas diretamente num serviço, importe a playlist novamente. Remover só no serviço pode fazer a faixa voltar na execução seguinte.
- A lista é ordenada por título em português brasileiro, com desempate por artista, álbum e ID local. Em cada destino, as faixas com vínculo ficam no início em ordem A–Z. Itens extras e duplicatas remotas são mantidos depois delas. Exclusões e renomeações locais não apagam nem renomeiam conteúdo remoto.
- Os links escolhidos têm prioridade. O app tenta encontrar uma única versão compatível por ISRC ou por título, artista e duração (até dois segundos de diferença), considerando conflitos de álbum e ano. Na busca automática no YouTube, exige canal Topic/Tema. Para uma exportação sem duração, aceita também coincidência exata de título, artista e álbum informado nos metadados da gravação automática do YouTube. Esses sinais não garantem a mesma masterização. Revise os links quando a edição for importante.
- O processo verifica os destinos ao abrir, após alterações e a cada 15 minutos. Por destino e ciclo, limita a oito buscas automáticas e 30 operações de escrita, com continuação prevista em um minuto quando há mais itens. Buscas inconclusivas não se repetem a cada ciclo para a mesma ficha na sessão. Use o ícone cinza para busca manual.
- Se a API falhar, pode haver alterações parciais. Cada nova execução relê o destino. Em caso de erro persistente, confira o relatório, a cota, o modo de ordenação e os links. Uma faixa indisponível pode interromper as próximas escritas no mesmo destino. Evite alterações simultâneas pelos aplicativos de streaming.

## Desenvolvimento

Execute `node --test` dentro do projeto. A suíte usa dados fictícios, requisições externas simuladas e armazenamento temporário. Para isolar uma execução manual, defina `MATHMIX_DATA` como uma pasta temporária exclusiva e `MATHMIX_PORT` como uma porta local livre. Não rode duas instâncias usando a mesma pasta.
