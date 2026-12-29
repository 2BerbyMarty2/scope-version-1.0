---
name: push
description: Push this repository to GitHub by switching the gh account to the repository owner, pushing, and switching back. Use when the user asks to push, publish commits, "push it" or "commit and push", or when a push fails with 403 / "Permission denied".
---

# Push S.C.O.P.E.

`origin` is `2BerbyMarty2/scope-version-1.0`. The everyday gh account, `vidura-create`, cannot write
to it (403), so the push has to run as `2BerbyMarty2`. Asking for a push covers this one switch and
the switch back. It does not cover anything else done as `2BerbyMarty2`.

Git's credential helper is `gh auth git-credential`, so `gh auth switch` changes who pushes.

## 1. Check before switching

```bash
git fetch origin            # works as vidura-create
git status -sb              # branch, ahead/behind, uncommitted files
git log --stat origin/main..HEAD
```

- **Uncommitted changes:** they are not pushed. Say so; commit only if the user asked.
- **Nothing ahead:** stop, there is nothing to push.
- **Behind or diverged:** `git pull --rebase` on a clean tree, then run the tests again. On a
  conflict, `git rebase --abort` and ask. Never force-push unless the user asks for it by name.
- **What is going out:** look through the file list for secrets (`.env`, keys, `agent.json`),
  anything under `data/` or `runs/`, images or datasets, and model weights. Only
  `models/leaf-detection-v1/` belongs in git. A file over 100 MB is rejected by GitHub. If something
  should not be there, stop and ask: once pushed it stays in history.
- **Tags:** `v1` is frozen. Never move, delete or re-push it, and don't use `--tags`.

## 2. Tests

If code changed and these haven't passed since the last edit:

```bash
corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test
```

For changes in `vision/`, `file_manager/`, `dataset_export/` or `computer_diagnostics/`, also run
`.venv/bin/python -m unittest discover -s <package>/tests -t .`. If anything fails, report it and
don't push.

## 3. Switch, push, switch back

Run as **one** command, so the account is restored even when the push fails:

```bash
before=$(gh api user -q .login)
gh auth switch --user 2BerbyMarty2 && git push origin HEAD; result=$?
gh auth switch --user "$before"
echo "push exit: $result, active account: $(gh api user -q .login)"
```

Don't pipe `git push` into `tail` or similar: it hides the exit code.

## 4. Confirm and report

`git status -sb` should no longer say `ahead`. Report the commit range pushed and that the active
account is back to what it was. If the switch back failed, say so first and give the command.

## When it fails

| Message | Cause and fix |
|---|---|
| `403` / `Permission denied` | The switch didn't apply. Check `gh auth status`, and that `git config --get-all credential.https://github.com.helper` still ends in `gh auth git-credential`. |
| `not logged in` / invalid token | The user has to run `gh auth login` for that account. Don't handle tokens yourself. |
| `rejected (non-fast-forward)` | Someone else pushed. Go back to step 1. |
| `GH001: Large files detected` | A file is over 100 MB. Ask before rewriting any commit. |
| `protected branch` | Ask whether to open a pull request instead. |

Don't work around a failure by changing the remote URL, putting a token in it, or changing
`git config user.name` / `user.email`: the commit author stays `vidura-create`.
