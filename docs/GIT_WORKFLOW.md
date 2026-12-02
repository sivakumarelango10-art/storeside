# Git Workflow

## Branches

- `main`: production-ready; Elango coordinates releases.
- `dev`: shared integration branch.
- `feature/admin-panel`: Elango.
- `feature/frontend`: Dhakshatha.
- `feature/backend`: Gopi.

Developers push directly to their own feature branches. Integration into `dev` is coordinated. Do not require pull requests if the team chooses direct integration, but perform review and CI checks before merging. Protect `main` from direct pushes where repository settings allow.

## First-time setup

```bash
git clone https://github.com/sivakumarelango10-art/storeside.git
cd storeside
git fetch origin
git switch dev
git pull --ff-only origin dev
pnpm install
```

Create the assigned branch if it does not already exist:

Elango:
```bash
git switch -c feature/admin-panel
```

Dhakshatha:
```bash
git switch -c feature/frontend
```

Gopi:
```bash
git switch -c feature/backend
```

If the remote feature branch already exists, use `git switch --track origin/feature/<name>` instead of creating it again.

## Daily work

Before starting a session, commit or safely stash local changes, then synchronize:

```bash
git status
git fetch origin
git switch YOUR_FEATURE_BRANCH
git pull --rebase origin YOUR_FEATURE_BRANCH
git merge origin/dev
```

Resolve conflicts deliberately, run tests, then push.

```bash
git add .
git commit -m "feat(scope): describe change"
git push -u origin YOUR_FEATURE_BRANCH
```

If the branch has already been published, coordinate before rewriting its history. Never force-push shared branches.

## Integration to dev

1. Developer announces completed feature and branch.
2. Run lint, typecheck, tests and build locally/CI.
3. Elango or delegated integrator fetches latest refs.
4. Integrate one feature at a time into `dev`, resolving conflicts.
5. Run integration checks and smoke tests.
6. Push `dev` only after it is green.

For direct integration without PRs:
```bash
git switch dev
git pull --ff-only origin dev
git merge --no-ff origin/feature/BRANCH_NAME
# run checks
git push origin dev
```

## Release

Only release tested `dev` to `main`. Tag releases where useful. Never force-push `main`.

## Commit conventions

Use Conventional Commit-style messages:
- feat: new feature
- fix: bug fix
- chore: tooling/configuration
- docs: documentation
- test: tests
- refactor: code restructure

## Conflict avoidance

- Each developer owns defined directories.
- Gopi alone coordinates schema/migration changes.
- Shared contracts changes require notification to frontend and admin owners.
- Do not edit lockfiles/package manifests concurrently without coordination.
- Never commit `.env`, access tokens, service-role keys, database passwords or payment secrets.
- Use separate GitHub accounts with repository collaborator access for attribution; do not share one account password.
