# Baixar só um período de um VOD da Twitch ou da Kick

## Intenção

Lives têm horas. Hoje o LocalClip sempre baixa o VOD inteiro antes de transcrever e procurar clips. O usuário quer colar o link, ver a duração do VOD na hora e escolher um período (ex.: 1:02:34 até 2:42:06). Só esse trecho é baixado e processado.

## Objetivos

- Ao colar um link de **VOD** da Twitch ou da Kick (ou escolhê-lo no seletor de VODs da Twitch), o formulário busca e mostra título, miniatura e duração.
- O formulário mostra um seletor de período com campos `h:mm:ss` (início e fim) e uma barra de duas alças, de 0:00 até a duração. O padrão é o VOD inteiro.
- Com um período escolhido, só esse trecho é baixado (yt-dlp `download_ranges`). Transcrição, IA, editor e clips trabalham sobre o trecho.
- Com o período padrão (VOD inteiro), tudo funciona exatamente como hoje.
- O limite de duração máxima (`max_video_duration`) passa a valer para o trecho baixado.
- Sinais da Twitch continuam certos dentro do trecho: picos de chat e clips de espectadores são deslocados pelo início do período, e os que caem fora dele são descartados.
- O yt-dlp sobe para a versão atual (≥ 2026.12.12), o que corrige o 404 da Kick (extrator reescrito em yt-dlp `fe84bef39`).

## Não objetivos

- YouTube e arquivos enviados do computador (decisão do usuário: só Twitch e Kick).
- Links de **clip** da Twitch ou da Kick: continuam importados inteiros, sem seletor.
- Mostrar no editor os tempos relativos à live original: os tempos contam a partir do início do trecho.

## Anti-objetivos

- Baixar a live inteira e cortar depois. Isso não economiza download, que é o ponto da função.
- Quebrar o fluxo atual: sem período, o link, o cache e os arquivos ficam idênticos aos de hoje.
- Bloquear o envio se a busca da duração falhar. Nesse caso o formulário mostra o erro e processa como hoje (VOD inteiro).

## Abordagens consideradas

1. **Cortar no download com `download_ranges` (escolhida).** Só os segmentos HLS do trecho são baixados. Twitch e Kick já baixam pelo yt-dlp, então é uma mudança pequena em `download_stream_video`.
2. **Baixar tudo e cortar com ffmpeg.** Mais simples, mas não economiza download. Descartada.
3. **Não cortar, só limitar a busca da IA ao período.** Ainda baixa e transcreve tudo. Descartada.

Para incluir o YouTube seria preciso um plano B com ffmpeg, porque os provedores pagos (Apify, Oxylabs, Videoscale) só entregam o vídeo inteiro. Deixou de ser necessário quando o escopo ficou em Twitch e Kick.

## Como (decidido)

### O período mora na URL da fonte

O período vai na própria URL guardada da fonte, como fragmento: `https://kick.com/canal/videos/<id>#range=3754-9726` (segundos inteiros, início-fim). *Decisão de implementação (minha):* tudo no app já é identificado pela URL. `resolve_local_video_path`, `_build_cache_key`, a limpeza de downloads antigos e as buscas `WHERE s.url = :url` passam a distinguir trechos sem mudança de schema. Uma URL sem `#range=` se comporta exatamente como hoje.

- `backend/src/twitch.py` ganha `parse_vod_range(url) -> Optional[Tuple[int, int]]` e `strip_vod_range(url) -> str`. Os regexes atuais usam `match` (prefixo), então continuam reconhecendo a URL com o fragmento.
- O yt-dlp sempre recebe a URL sem o fragmento.
- O nome do arquivo baixado vira `<id>_<início>-<fim>.mp4` quando há período e continua `<id>.mp4` sem ele. `download_stream_video` e `resolve_local_video_path` usam o mesmo helper (`stream_file_stem(url)`) para não divergirem.
- `fetch_chat` continua com o cache por VOD (`<id>.chat.json`). O chat é do VOD inteiro e serve para qualquer trecho.

### Endpoint de informações

`GET /tasks/stream/info?url=<link>` devolve `{ site, id, title, duration, thumbnail, is_clip }` via `yt_dlp.extract_info(download=False)`. Ele passa pelo proxy genérico do frontend (`frontend/src/app/api/tasks/[...path]/route.ts`), então não precisa de rota nova no Next. Devolve 400 para link não suportado e 502 quando o yt-dlp falha (mensagem curta). Fica declarado antes de `/{task_id}`.

### Criação da task

`POST /tasks/` aceita `source.range = { start, end }` (segundos). O backend valida só para Twitch/Kick VOD (não clip): `0 ≤ start < end`, `end - start ≥ 10`. Quando o período é o VOD inteiro, o frontend não envia `range`. O backend monta a URL com `#range=start-end` antes de criar a fonte. Para outros tipos de link, `range` é ignorado.

### Download

`download_stream_video(url)`: se `parse_vod_range` devolver um período, passa `download_ranges=yt_dlp.utils.download_range_func(None, [(start, end)])` e `force_keyframes_at_cuts=False` (corte por keyframe: rápido, sem reencode, pode sobrar alguns segundos). O `external_downloader` ffmpeg para m3u8 continua.

### Sinais da Twitch

- `chat_signal_lines(url, duration)`: com período, busca o chat até `end`, mantém as mensagens em `[start, end]` e subtrai `start` antes de calcular picos.
- Clips de espectadores (`clips_from_vod` + `align_vod_clip`): o `start`/`end` reportado é deslocado por `-start` antes do alinhamento. Clips com fim ≤ 0 ou início ≥ duração do arquivo são descartados.

### Frontend (`frontend/src/components/home-app.tsx` + componente novo)

- Componente novo `VodRangePicker`. Quando o link é VOD da Twitch ou da Kick (regex no cliente espelhando os do backend, só VOD), chama `/api/tasks/stream/info?url=` com debounce de ~400 ms e mostra "carregando duração...", depois miniatura, título, duração, os dois campos `h:mm:ss`, a barra de duas alças e o total selecionado.
- Campos inválidos (fim ≤ início, fora da duração, menos de 10 s) mostram erro inline e desabilitam o envio.
- Ao trocar o link, o período volta ao padrão.
- Período ≠ VOD inteiro → `source.range` no corpo da criação.

### yt-dlp

Subir em `backend/pyproject.toml` para `yt-dlp[default,curl-cffi]>=2026.12.12` e atualizar o `uv.lock`.

## Restrições

- Windows + uv + `.venv` do launcher. O `uv.lock` precisa ser regenerado, não editado à mão.
- O fork acompanha o upstream (`MarkyADHD/LocalClip`): mudanças pequenas e localizadas facilitam o merge.

## Fica a critério de quem implementar

- O visual exato do componente, desde que siga os componentes de UI que o `home-app.tsx` já usa.
- Testes: unitários em `backend/tests/unit/test_twitch.py` e `test_video_service.py` (parse/strip/stem, opções do yt-dlp, deslocamento do chat e dos clips, validação do `range`), e vitest para a conversão `h:mm:ss` ⇄ segundos e a validação do seletor.
