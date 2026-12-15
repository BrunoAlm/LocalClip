# Atualização automática a partir do fork

## Intenção
O usuário quer que o LocalClip se atualize sozinho a partir de `BrunoAlm/LocalClip` e mostre a versão atual no canto inferior esquerdo, sem passos manuais.

## Decidido com o usuário
- A versão atual (commit curto + data) aparece no rodapé da barra lateral, no lugar de "Runs on this PC", com um botão "verificar agora".
- Atualiza sozinho, sem clique: com o app aberto, verifica ao abrir e a cada 10 min; havendo versão nova e nada rodando, atualiza.
- Nada rodando = nenhuma task `queued`/`processing` e nenhum job na fila do arq (`localclip_tasks`, `localclip_fast`) nem em andamento (`arq:in-progress:*`).
- Durante a atualização a tela mostra "Atualizando para a versão X…" e recarrega sozinha quando o app volta.

## Abordagens
1. **Escolhida:** o backend verifica com `git fetch <fork> main` e inicia um processo separado (`Update LocalClip.ps1`, criado via WMI para não morrer quando `Close LocalClip.ps1` derruba a árvore do backend). Esse processo fecha tudo, aplica a versão e roda o launcher (`uv sync`, build, start).
2. Só `git pull` sem reiniciar: o código novo não entra em uso. Descartada.
3. Baixar um zip do GitHub: perde o `git pull` incremental que o launcher já usa. Descartada.

## Como
- `backend/src/updater.py`: `REPO_URL` (env `LOCALCLIP_UPDATE_REPO`, padrão o fork), `current_version`, `check` (cache de 10 min), `is_updating` (trava `.localclip/updating`, vencida após 20 min), `start_update`, `jobs_running`.
- `GET /admin/update[?refresh=1]` → `{current, latest, behind, changes, busy, updating, supported, error}`; `POST /admin/update` → 409 se não houver o que fazer, se estiver ocupado ou já atualizando; senão inicia e devolve `{started, target}`.
- `Update LocalClip.ps1`: espera 2 s, fecha tudo, `remote set-url origin`, `fetch`, `merge --ff-only FETCH_HEAD` (se falhar, `reset --keep FETCH_HEAD`, que não apaga mudanças locais), remove a trava, roda `LocalClip.ps1 -NoBrowser`. Log em `.localclip/update.log`.
- Frontend: rota `/api/update` (GET/POST) e componente `UpdateStatus` no rodapé da barra lateral.

## Não objetivos
- Atualizar com o app fechado (o launcher já faz `git pull` ao abrir).
- Atualizar o `LocalClip.exe` (o app desktop já verifica os releases).

## Anti-objetivos
- Reiniciar no meio de um processamento.
- Apagar mudanças locais.
- Travar a interface se a verificação falhar (sem rede): só mostra a versão.
