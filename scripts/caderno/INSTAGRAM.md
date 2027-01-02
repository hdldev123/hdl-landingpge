# Carrossel, Reel e story do Caderno HDL no Instagram

O Caderno vira carrosséis, Reels e stories no Instagram da HDL Soluções. O workflow
`.github/workflows/caderno-instagram.yml` usa a "Instagram API with Unified Login" (host
`graph.facebook.com`, token de usuário do sistema). Depois de cada coleta publica o story da
notícia (seção "Stories"); carrosséis e Reels saem nos horários fixos (seção "Horários fixos e
curadoria"); 48h depois de cada post as métricas são coletadas (seção "Métricas"). Os slides são
servidos pelo site em `/api/caderno/ig/{slug}.{n}.jpg`.

> Os nomes dos menus no painel da Meta mudam com frequência. Se algum nome abaixo não bater
> com a tela, procure o equivalente: o que importa é o caso de uso (API do Instagram), a
> configuração com token de usuário do sistema, as permissões e o token gerado.

## 1. Pré-requisitos

1. A conta do Instagram da HDL (`@hdlsolucoes`) precisa ser **profissional** (Comercial ou
   Criador de conteúdo). No app: Configurações > Tipo de conta e ferramentas > Mudar para
   conta profissional.
2. Um **Facebook pessoal** do responsável, com **autenticação em dois fatores** ligada. É com
   ele que se entra em <https://developers.facebook.com>.
3. Um **app do tipo Business** em <https://developers.facebook.com/apps> (Criar app >
   escolha o caso de uso da API do Instagram / tipo Business).
4. Se o painel pedir, vincule o app a um **portfólio empresarial** da HDL
   (<https://business.facebook.com>); crie um se ainda não existir.

## 2. Criar a configuração do login unificado

1. No painel do app, abra **Casos de uso > API do Instagram > Personalizar** e procure
   "Configuração da API com login unificado" (ou "Configure seu app").
2. Clique em **Criar nova configuração**.
3. Em tipo de token, escolha **Token de acesso do usuário do sistema** e, em expiração,
   **Nunca**.
4. Em ativos, selecione a **Conta do Instagram** da HDL. A conta de anúncios pode ser pulada.
5. Em permissões, inclua `instagram_basic` e `instagram_content_publish`. As permissões que o
   painel marcar como obrigatórias podem ficar.
6. Salve a configuração.

## 3. Gerar o token (app em modo de desenvolvimento)

Enquanto o app estiver em modo de desenvolvimento, só quem tem função no app consegue usá-lo,
o que basta para publicar na própria conta.

1. No painel, abra **Funções do app** e adicione `@hdlsolucoes` como **Testador do Instagram**.
2. No Instagram **pela web** (instagram.com), entre na conta e aceite o convite em
   Configurações > Apps e sites > Convites de testador.
3. Volte ao painel (Casos de uso > API do Instagram) e use **Gerar token**. Copie-o na hora:
   ele **aparece uma única vez**.

## 4. Cadastrar no GitHub

Em Settings > Secrets and variables > Actions:

| Tipo | Nome | Valor |
| --- | --- | --- |
| Secret | `INSTAGRAM_ACCESS_TOKEN` | token gerado no passo 3 |
| Secret | `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | mesmos valores do Redis na Vercel (lá podem aparecer como `KV_REST_API_URL` / `KV_REST_API_TOKEN`) |
| Secret | `GEMINI_API_KEY` | opcional: chave do Gemini para a narração dos Reels (sem ela o Reel sai sem voz) |
| Variável | `CADERNO_MODELO_VOZ` / `CADERNO_VOZ` | opcionais: modelo e voz do Gemini TTS da narração |
| Variável | `SITE_URL` | URL pública do site, sem barra final |
| Variável | `INSTAGRAM_ATIVO` | **`false`** no início |
| Variável | `INSTAGRAM_STORIES` | opcional: `false` desliga os stories (padrão: ligados; também dá para desligar no CMS, em Agendamentos) |
| Variável | `INSTAGRAM_USER_ID` | opcional: se vazio, o ID da conta é descoberto automaticamente |
| Variável | `INSTAGRAM_API_VERSION` | opcional, padrão `v27.0` |
| Variável | `INSTAGRAM_MODO` | só defina (`instagram`) se precisar do modo antigo (seção "Modo antigo") |

## 5. Testar em dry-run

1. Actions > "Caderno HDL — carrossel no Instagram" > Run workflow, marcando `dry_run`
   (opcionalmente informe um `slug`).
2. Baixe o artifact `instagram-preview`: contém `{slug}-1.jpg` ..., `{slug}-story.jpg` (arte do story), `{slug}-legenda.txt` e, com `formato=reel`, o `.mp4` do Reel.
   Revise visual, texto, fontes e hashtags. O dry-run não chama o Instagram nem grava no Redis.

## 6. Ligar

1. Mude a variável `INSTAGRAM_ATIVO` para `true` (chave-mestra). No CMS, tela **Agendamentos**, deixe o Instagram ligado e ajuste a janela de horário (padrão 06h às 22h de Brasília). As duas chaves precisam estar ligadas.
2. Com horários fixos configurados no CMS, a publicação acontece nesses horários; sem horários
   (lista vazia), vale o modo antigo: a notícia é publicada logo depois da próxima coleta
   bem-sucedida. Também dá para rodar o workflow manualmente (sem dry-run) com um `slug` e o `formato`.
3. Com `INSTAGRAM_ATIVO` diferente de `true`, o workflow só registra no resumo o que seria
   publicado.
4. O carrossel diz "link na bio": configure o link da bio para `{SITE_URL}/caderno`.

## Horários fixos e curadoria

- Os horários de carrossel e de Reel são definidos no CMS, em **Agendamentos**. O agendador da
  Vercel (schedule `caderno-instagram`, minuto 30) dispara o workflow no horário com o formato
  correspondente (`formato` e `agendado=true`) e a curadoria escolhe a notícia.
- **Stories** continuam saindo depois de cada coleta, independentemente dos horários.
- **Lista de horários vazia = modo antigo:** o carrossel sai logo depois de cada coleta.

## Reels

- **Vídeo:** montado com ffmpeg a partir dos slides do carrossel (1080x1920, 30 fps, H.264/AAC).
  O workflow instala o ffmpeg só quando `formato=reel`.
- **Narração:** Gemini TTS, com o secret `GEMINI_API_KEY`; as variáveis opcionais
  `CADERNO_MODELO_VOZ` e `CADERNO_VOZ` trocam modelo e voz. Sem a chave, ou se o TTS falhar,
  o Reel sai sem voz, com durações fixas.
- **Trial Reels:** ligados no CMS (Agendamentos); o Reel é mostrado primeiro a quem não segue a conta.
- **Envio:** upload resumível direto ao Instagram (`rupload.facebook.com`); não precisa de hospedagem do vídeo.
- **Marca:** `caderno:instagram:reel:{slug}` = `{ mediaId, publicadoEm, trial }`.

## Métricas

- Ao fim de cada rodada, o workflow coleta os insights (alcance, curtidas, comentários,
  salvamentos, compartilhamentos, visualizações) dos carrosséis e Reels com 48h ou mais, das
  últimos 12 dias, e grava em `caderno:instagram:metricas:{carrossel|reel}:{slug}`. Aparecem no CMS.
- Reels publicados pelo app (não pela automação) também são medidos: o script lista as mídias dos
  últimos 30 dias e, 48h depois, grava o formato "Reel autoral" (com tempo médio assistido, em
  segundos) em `caderno:instagram:metricas:reel-autoral:{mediaId}`; a lista fica em
  `caderno:instagram:metricas:autorais` (até 200).
- O token precisa da permissão de insights: `instagram_manage_insights` (login unificado/Facebook)
  ou `instagram_business_manage_insights` (login do Instagram). Sem ela o job registra um AVISO e
  segue sem falhar. Para recoletar, apague a chave de métricas do post.

## Stories

Cada notícia publicada como carrossel também vai para os **Stories** da conta, logo em seguida.

- **O que é publicado:** uma arte 1080x1920 (JPEG) servida pelo site em
  `/api/caderno/ig/{slug}.story.jpg`. Stories não aceitam legenda: só a imagem.
- **Como:** `POST /{ig-user-id}/media` com `media_type=STORIES` e `image_url`, espera o container
  ficar `FINISHED` e publica com `/media_publish`. A permissão `instagram_content_publish` já
  cobre; nada muda no painel da Meta.
- **Marca e retentativa:** ao publicar o carrossel, a marca vira
  `{ mediaId, publicadoEm, story: 'pendente' }`. Com o story no ar, ela ganha `story: {mediaId do
  story}` e `storyEm`. Se o story falhar (arte ainda não acessível, erro da API, limite, token), o
  carrossel **não é desfeito**: o workflow só registra um AVISO no resumo, sai com sucesso e a marca
  continua `pendente`. Em cada rodada seguinte (depois do gate do CMS), se não houver carrossel
  novo, o script publica **1 story pendente** das últimas 12h, depois de confirmar que a arte
  responde 200 `image/jpeg`. Trava própria: `caderno:instagram:trava-story:{slug}` (15 min).
- **Token revogado (190) no story:** vira AVISO com a mesma orientação de gerar novo token, mas não
  faz o workflow falhar se o carrossel já saiu; o próximo carrossel falhará com erro e chamará a atenção.
- **Marcas antigas:** marcas sem o campo `story` (carrosséis anteriores a este recurso) são
  ignoradas: esses stories foram feitos à mão e não geram story retroativo.
- **Dry-run:** além dos slides e da legenda, gera `{slug}-story.jpg` na prévia.
- **Desligar:** no CMS, em **Agendamentos → Postagem no Instagram → Stories automáticos**, ou com
  a variável do GitHub `INSTAGRAM_STORIES=false`. Os stories só saem com as duas ligadas (CMS
  ligado e variável ausente ou diferente de `false`). Desligado, a marca não recebe o campo `story`
  e stories pendentes não são retentados.
- **Limite da API:** a API de publicação só cria um story novo com a arte (imagem solta, sem
  sticker), sem link para o post. Compartilhar a própria postagem no story, com o post clicável,
  só é possível pelo app: avião de papel → "Adicionar post ao seu story". Quem quiser esse formato
  deve desligar os stories automáticos e compartilhar à mão.
- **Limite:** cada notícia passa a gerar **2 publicações** (carrossel + story), cerca de 14 por dia,
  bem abaixo das 50 por 24h da Meta.

## Datas comemorativas

Natal, Ano-Novo, Dia das Mães e outras datas têm story próprio, criado no CMS em **Conteúdo →
Datas comemorativas**, sem mexer em código.

- **O que se define:** nome, quando acontece (todo ano no mesmo dia, em um dia da semana do mês, a
  partir da Páscoa ou uma vez só), horário, tema da arte, título e mensagem. A prévia mostra a arte
  que vai ao ar.
- **Formatação do texto:** o título e a mensagem têm editor com botões. Também dá para digitar
  `**negrito**` e `*cor de destaque*`, que viram formatação na hora. No título, que já é negrito, só há a
  cor. Os sinais não contam no limite de caracteres (`src/cms/textoRico.js`).
- **Não gostou da arte?** Há duas saídas, na própria prévia:
  - **Gerar novamente** sorteia outra versão (clima, logo, estilo do texto, estilo da imagem, símbolo
    e arrumação). Depois de duas gerações, o painel pergunta o que deve mudar, e o resto fica como
    está. As versões saem do nosso gerador, sem IA e sem custo, e a escolhida é gravada com a data: o
    story é idêntico à prévia.
  - **Importar imagem** usa um arquivo no lugar da arte. O navegador o converte para JPEG de
    1080 × 1920 (preenchendo a tela ou mostrando a imagem inteira) e só o envia ao salvar. Ele fica na
    biblioteca de **Mídia** e não pode ser removido enquanto a data o usar. Se a imagem não responder no
    dia, a rodada falha e tenta de novo na hora seguinte: a arte gerada nunca sai no lugar dela.
- **Só sai o que está ligado.** A lista vem com sugestões prontas e, delas, só o Natal vem ligado:
  revise o texto e ligue as outras. Alterar exige a permissão de configurar os
  agendamentos do Caderno (administradores e editores); quem não a tem só vê a lista.
- **Como sai:** o schedule `instagram-datas` da Vercel roda de hora em hora, no minuto 0. Quando há
  data ligada para hoje, com o horário já atingido e ainda sem story no ano, ele dispara este
  workflow com `formato=data`, que roda `scripts/caderno/instagram-datas.mjs`. A arte é servida em
  `/api/caderno/ig/{id}.data.jpg`. Se uma rodada falhar, a hora seguinte tenta de novo, até o fim
  do dia. Por isso o horário vai só até 22h.
- **A arte só fica pública** no dia, a partir do horário e com a data ligada.
- **Como desligar:** uma data, na própria tela. Todas, desligando o Instagram em **Agendamentos** ou
  com `INSTAGRAM_ATIVO` diferente de `true` ou `INSTAGRAM_STORIES=false` no GitHub. A opção
  "Stories automáticos" e a janela de horário de Agendamentos valem só para as notícias.
- **Não repete:** a marca `caderno:instagram:data:{id}:{ano}` garante um story por data e ano. Para
  publicar de novo no mesmo ano, apague a marca e a trava `{marca}:trava`. Se a Meta não confirmar a publicação, essa
  trava segura novas tentativas por 24h: confira no app se o story saiu e, se não saiu,
  apague a trava.
- **Testar sem publicar:** Actions > Run workflow com `formato=data` e `dry_run`. As artes das
  datas pendentes saem no artifact `instagram-preview`.
- **Tema novo:** nome em `TEMAS` (`src/cms/datas.js`), símbolos em `SIMBOLOS` (`src/cms/arteDatas.js`), cores
  em `api/_lib/instagram-datas.js` e desenhos em `api/_lib/instagram-simbolos.js`.
- **Opção de arte já publicada não se apaga:** climas, estilos e símbolos ficam gravados nas datas. Sem a
  opção, a data que a usa deixa de ser válida e o story não sai.

## Reels próprios

Vídeos prontos, feitos pela equipe, são enviados e agendados no CMS em **Conteúdo → Reels**. Não confundir
com os Reels automáticos das notícias, que saem nos horários fixos de Agendamentos.

- **O que se define:** vídeo (MP4 ou MOV, até 100 MB), quadro da capa, legenda, dia e horário. O ideal é
  1080 × 1920 com as legendas já gravadas na imagem: a API não liga a legenda automática do Instagram.
- **Só sai o que está ligado.** Ligar é a aprovação: exige vídeo, legenda e um dia que não passou, e a
  permissão de configurar os agendamentos (administradores e editores). A lista começa com quatro
  rascunhos sem vídeo. O Reel do 9º número do CPF foi publicado pelo app antes desta tela existir.
- **Como sai:** o schedule `instagram-reels` da Vercel roda de hora em hora, no minuto 0. Com Reel ligado
  para hoje e horário atingido, dispara este workflow com `formato=reel-autoral`, que roda
  `scripts/caderno/instagram-reels.mjs`. Se falhar, tenta de novo na hora seguinte, até o fim do dia. No
  dia seguinte não sai sozinho: o painel mostra "Não saiu" e alguém escolhe outro dia.
- **Publicou pelo app?** Use **Já saiu pelo app** no Reel do painel, senão o robô publica o mesmo vídeo.
  Reels que nunca passaram pelo painel entram na lista sozinhos quando as métricas são coletadas.
- **Não repete:** a marca `caderno:instagram:reel-autoral:{id}` garante uma publicação. Se a Meta não
  confirmar, o Reel fica em "Confira no app" até alguém responder no painel se ele saiu. Não é preciso
  mexer no Redis. A marca continua mesmo depois de excluir o Reel do painel.
- **Mudança de última hora:** o robô relê o painel antes de cada Reel e de novo antes de publicar. Corrigir
  a legenda, desligar ou marcar "Já saiu pelo app" vale até ele começar aquele Reel. Depois disso, o
  painel avisa que o Reel está saindo.
- **Resultado:** 48 h depois, na próxima coleta de métricas, aparecem visualizações, alcance, envios,
  salvamentos e tempo médio. Com cinco Reels medidos, o que passa de 3 vezes a mediana ganha destaque.
- **Onde fica o vídeo:** na loja do Vercel Blob, em `cms/reels/`. O navegador envia direto para lá, porque
  a função da Vercel não recebe arquivo desse tamanho. Trocar o vídeo ou excluir o Reel apaga o arquivo.
  Depois de publicado, excluir do painel libera espaço e não tira o Reel do Instagram. Vídeo enviado e
  nunca salvo sai da loja um dia depois, no próximo envio.
- **Vídeo só para o robô:** `/api/caderno/ig/{id}.reel.mp4` exige o código que o robô grava no Redis, válido
  por 10 minutos, e só responde no dia, a partir do horário e com o Reel ligado. Antes do envio, o ffmpeg
  tira os dados que o celular grava no arquivo, como o lugar da filmagem.
- **Como desligar:** um Reel, na própria tela. Todos, desligando o Instagram em **Agendamentos** ou com
  `INSTAGRAM_ATIVO` diferente de `true`. A janela de horário de Agendamentos vale só para as notícias.
- **Testar sem publicar:** Actions > Run workflow com `formato=reel-autoral` e `dry_run`. Os Reels
  pendentes têm o vídeo conferido, e só a legenda vai para o artifact `instagram-preview`, que é público.

Fontes dos números dos primeiros Reels (conferidas em 02/01/2027):

| Reel | Fonte |
|---|---|
| 9º número do CPF | Receita Federal, folheto "CPF" (gov.br/receitafederal) |
| Fechar apps | Craig Federighi, Apple (9to5mac, março de 2016); Hiroshi Lockheimer, Android (techspot.com) |
| Senha de 132 anos | Hive Systems, tabela de 2026: 8 caracteres sorteados, bcrypt custo 10, 16 placas RTX 5090 |
| Carregador e Apollo 11 | Forrest Heller, 2020 (gizmodo.com): Anker PowerPort Atom PD 2 |
| reCAPTCHA | TechRadar, "Captcha if you can": 13 milhões de artigos do New York Times |

## Destaque Caderno HDL

A API oficial da Meta **não oferece endpoint para destaques** (highlights). Por isso colocar o story
no destaque "Caderno HDL" continua **manual**: pelo app, com o story ativo, toque em "Destaque" e
escolha "Caderno HDL"; ou, depois de 24h, pelo Arquivo de stories (Arquivo > abrir o story >
Destaque).

## Como pausar

Duas opções, e basta uma delas:

- Na tela **Agendamentos** do CMS, desligue o Instagram (ou estreite a janela de horário, que segura só as notícias). A mudança vale já na próxima rodada, sem mexer no GitHub.
- Defina `INSTAGRAM_ATIVO=false` (chave-mestra). Nada é publicado e nenhuma chamada à API é feita.

Para publicar, as duas precisam estar ligadas: `INSTAGRAM_ATIVO=true` e o Instagram ligado no CMS. As notícias ainda precisam estar dentro da janela; as datas comemorativas e os Reels próprios não a seguem.

## Token revogado

No login unificado o token de usuário do sistema **não expira e não é renovado** pelo script
(o Redis não guarda token). Ele só deixa de funcionar se for revogado (erro 190, "token
revogado ou inválido" no log do workflow). Nesse caso:

1. Gere um novo token em Casos de uso > API do Instagram > Gerar token (passo 3).
2. Atualize o secret `INSTAGRAM_ACCESS_TOKEN` no GitHub.

## Idempotência e limites

- Marca de publicada (carrossel): `caderno:instagram:publicado:{slug}` (sem TTL; JSON `{ mediaId, publicadoEm, story?, storyEm? }`). Travas de 15 min:
  `caderno:instagram:trava:{slug}` (carrossel) e `caderno:instagram:trava-story:{slug}` (story). Para republicar uma notícia, apague a marca dela; para refazer só o story, troque `story` por `"pendente"` na marca.
- A Meta limita a **50 publicações por 24h** por conta (um carrossel conta como 1, e cada story também). Com stories, cada
  notícia gera 2 publicações: ~14 por dia, bem abaixo. Ao atingir limite, o workflow avisa e sai sem erro.

## Modo antigo (login do Instagram)

Para apps antigos que ainda têm a "Instagram API with Instagram Login" (host
`graph.instagram.com`, permissões `instagram_business_basic` e
`instagram_business_content_publish`), defina a variável `INSTAGRAM_MODO=instagram`. Nesse modo
o token gerado em "API setup with Instagram login" dura 60 dias, é renovado automaticamente a
cada ~3 dias e guardado no Redis (`caderno:instagram:token`, que tem prioridade sobre o
secret); a versão padrão da API é `v24.0`. Se o token expirar (erro 190): gere outro, atualize
o secret `INSTAGRAM_ACCESS_TOKEN` e apague a chave `caderno:instagram:token` no Redis.

## Imagens das notícias

- **Origem:** na publicação, `coletar.mjs` pega a imagem de compartilhamento (`og:image`,
  `twitter:image`, `link rel=image_src`, e `media:content`/`enclosure` do RSS como último recurso)
  das matérias-fonte, na ordem das fontes usadas. Só entram JPEG/PNG com pelo menos 600x400,
  proporção entre 0,5 e 2,6 e até 8 MB (o renderizador não desenha WebP/AVIF/GIF/SVG). Logos e
  placeholders são descartados. O resultado fica em `imagem` no JSON do post
  (`url`, `largura`, `altura`, `tipo`, `fonte`) e o resumo `imagem: { url, fonte, modo? }` no
  `index.json`.
- **Sem foto nas fontes: imagem do assunto.** A IA indica em `assuntosImagem` de 1 a 3 títulos de
  artigos da Wikipédia em inglês (ex.: `["Telegram (software)"]`). Sem esse campo, usam-se os
  nomes próprios do título e a primeira tag. `imagem.mjs#buscarImagemWikipedia` pega a imagem
  principal do artigo, **só de licença livre** (`pilicense=free`), e confere se a descrição do
  artigo é de tecnologia (evita "Telegram" → telegrama). O crédito sai dos metadados do Commons
  (`credito: "autor / Wikimedia Commons (licença)"`). Logos (SVG) ganham `modo: "logo"` e renders
  de produto (PNG) `modo: "inteira"`: slide e site mostram a imagem inteira sobre fundo branco.
- **Último recurso: imagem de reserva da editoria** (`api/_lib/imagens-reserva.js`, fotos livres
  do Commons: robô para IA, cadeado para Segurança, servidores para Nuvem etc.). Também é usada se
  a imagem do post não carregar no slide ou no site. Toda notícia tem imagem.
- **Backfill** (posts sem `imagem`, padrão últimos 7 dias):
  `npm run caderno:imagens -- --dias=10` (ou `--slug=xxx`, `--dry-run`).
- **Trocar a imagem de uma notícia:** apague o campo `imagem` do `public/caderno/posts/{slug}.json`
  (e do item no `index.json`), ponha os termos em `assuntosImagem` e rode o backfill com
  `--slug=`; ou edite `imagem` à mão com uma URL JPEG/PNG (`credito` ou `fonte` é o crédito exibido).
- **Direitos:** as fotos das matérias pertencem aos veículos e fabricantes (crédito "Foto: {fonte}").
  As da Wikimedia Commons são livres e exigem o crédito com autor e licença, que o slide e o site
  exibem.
