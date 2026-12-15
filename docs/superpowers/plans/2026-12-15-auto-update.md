# Atualização automática — Plano

**Spec:** `docs/superpowers/specs/2026-12-15-auto-update-design.md`

1. **`backend/src/updater.py` + `tests/unit/test_updater.py`**: `current_version(run) -> {sha, short, date}|None`; `check(run, refresh) -> {current, latest, behind, changes[<=10], supported, error}`; `is_updating(state_dir)`; `start_update(root, state_dir, target, spawn)` grava a trava e chama `spawn(cmd)` com o script, `-Repo` e `-Target`; `async jobs_running(pool) -> int`. O git e o spawn são injetáveis.
2. **Rotas `GET/POST /admin/update`** em `admin.py` + `tests/unit/test_admin_update.py`: ocupado → `busy: true`; POST com 409 nos casos do spec.
3. **`Update LocalClip.ps1`** (raiz).
4. **Frontend**: `src/app/api/update/route.ts`; `src/components/app/update-status.tsx` + teste (mostra a versão; atualiza sozinho quando `behind>0 && !busy && !updating`; não atualiza quando ocupado; mostra "Atualizando…" e recarrega quando a versão muda); entra no rodapé do `app-shell.tsx`.

Review Focus: sem rede/fetch falhando (só mostra a versão); instalação que não é clone git; duas abas disparando ao mesmo tempo (trava); atualização que não aplica (o app volta na versão antiga e a tela não fica presa); trava vencida após 20 min.
