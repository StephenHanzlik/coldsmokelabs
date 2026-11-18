---
name: feat
description: Start a new feature in the companion repo. Branches fresh from origin/main in its own worktree, builds the feature, serves a frontend so the user can see it (and says which port), and tears the frontend down when the work is done. Use when the user types /feat or asks to start a new feature.
---

# /feat: a new feature, start to finish

Other Claude sessions share this checkout, the Docker stack, and the local
Postgres. Work in your own worktree, serve your own frontend, and leave
everything else running.

## 1. Branch fresh from main, in a worktree

- `git fetch origin`, then create a worktree from `origin/main` on a new
  branch: `git worktree add -b feat/<short-name> <scratchpad>/<short-name> origin/main`.
  Name the branch from the request, in kebab case (`feat/route-forecast`).
- The main checkout (`/Users/stephenhanzlik/ws/companion`) is the user's
  IDE, and it stays on `main`. Never `git checkout` another branch there and
  never commit there. Do every edit, build, and commit in the worktree.
- Set up the worktree:
  - Frontend: if `frontend/package-lock.json` matches the main checkout's,
    symlink `frontend/node_modules` to the main checkout's. Otherwise run
    `npm ci` in the worktree.
  - Backend: run `sqlc generate` in `backend/`. `internal/db/` is gitignored,
    so a fresh worktree doesn't build without it.

## 2. Build it

Follow CLAUDE.md: the naming constraint, the Oxford comma, and the gotchas.
Before showing anything, check that these pass:

- `go vet ./...` and `go test ./...` in `backend/`. The integration tests
  need Colima's Docker, which `DOCKER_HOST` already points to. The full run
  takes a few minutes, so run it in the background.
- `npx tsc -p tsconfig.app.json --noEmit`, `npx vitest run`, and
  `npm run build` in `frontend/`.

## 3. Show it: serve a frontend and say where

- Pick a free port from 5190 to 5199 (`lsof -iTCP:<port> -sTCP:LISTEN` should
  print nothing). Don't use 5173 or 5174: those are the Docker frontends.
- By default, serve mock mode from the worktree in the background:
  `VITE_MOCK_API=1 npx vite --port <port> --strictPort` in `frontend/`.
  Confirm it answers (`curl -s -o /dev/null -w "%{http_code}" http://localhost:<port>/`).
- If the feature needs backend changes that mock mode can't show, also run
  the worktree's backend natively on a spare port from 8090:
  `DATABASE_URL=<compose Postgres> PORT=<port> COOKIE_SECURE=false ALLOWED_ORIGINS=http://localhost:<frontend port> go run ./cmd/server`.
  Then serve the frontend with `VITE_API_URL=http://localhost:<backend port>`
  instead of mock mode. Don't run migrations on the shared database without
  asking the user first.
- Tell the user the URL, deep-linked to the screen that shows the feature
  (for example `http://localhost:5191/#/trips/mock-trip-berthoud/plan`),
  what to look at there, and any account caveats (for example, a feature
  that only shows for a trip in a particular phase).
- Look at it yourself in the browser before handing it over, if the session
  can.

## 4. Ship it when asked

Commit, push, and open a PR only when the user asks. Use the attribution
lines the session gives you, and the Oxford comma in the commit message and
PR description.

## 5. Tear down when done

When the user says "all done" (or that the PR is merged), finish the
feature without being asked again:

- Stop the frontend you started (TaskStop on its background task), and any
  backend you started. Confirm the ports are free.
- Check that the PR merged: `gh pr view <number> --json state -q .state`
  should print `MERGED`.
- Check that the merge is on main: `git fetch origin`, then
  `git merge-base --is-ancestor "$(gh pr view <number> --json mergeCommit -q .mergeCommit.oid)" origin/main`
  should exit 0.
- If both pass: delete the `node_modules` symlink, `git worktree remove` the
  worktree, then `git branch -D <branch>` from the main checkout. Use `-D`
  because `-d` refuses a squashed or rebased merge. Only the local branch
  goes; GitHub handles the remote one.
- If the main checkout is on `main`, bring it up to date with
  `git pull --ff-only`. If it is on another branch, tell the user; don't
  switch it yourself, since it may hold their uncommitted work.
- If a check fails, keep the worktree and the branch, and tell the user what
  `gh` or `git` reported.
- Leave the Docker stack (`coldsmokelabs-*` on 5173, 5174, 8080, and 5432),
  Postgres, and other sessions' worktrees running. Usually only the frontend
  comes down.
- Tell the user what you tore down and what you left running.
