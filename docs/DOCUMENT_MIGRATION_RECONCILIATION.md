# Document migration history reconciliation

Production supplied eight applied but untracked document migrations. Their exact Python definitions were restored from the supplied terminal output, preserving names and dependencies. The chain ends at `0030_merge_20261222_0940`.

Replaying that graph leaves `UserDocument.document_type` without the `personalized_document` and `court_form` choices. The generated `0031_alter_userdocument_document_type` restores those choices. A state comparison confirms that no other field options change, and no old choices are removed. This migration does not rewrite stored document records or files.

Verification: 40 focused tests passed against an isolated SQLite database; Django checks passed; the complete graph applied during test database setup; `makemigrations documents --dry-run --check` reported no changes. SQLite `sqlmigrate documents 0031` produced a no-op. Production PostgreSQL was not accessed; review its `sqlmigrate` output before applying.

## Prevention

Commit all restored migration files, 0031, and the deployment changes together. Do not generate new migrations on production. The deployment workflow now checks for missing migrations before connecting to the server; manual backend deployment scripts also check before applying migrations.

`deploy/update_code.py` checks all untracked-file conflicts before updating. Equivalent Python migration definitions (ignoring comments/formatting) are backed up outside the repository and replaced by their tracked Git equivalents. Different definitions stop the update before moving files. Failed updates restore moved files. No database, environment or service operations occur in this helper. The legacy safe deployment script no longer automatically resets Git history on errors.

## One-time production reconciliation after pushing

From the production repository root, fetch the reviewed helper without first checking out files that conflict with the server copies:

```sh
cd ~/LawFirmManagementApplicationApp
git fetch origin
update_script=$(mktemp)
git show origin/main:deploy/update_code.py > "$update_script"
python3 "$update_script" --repo . --target origin/main
rm -f "$update_script"
```

Proceed only if the update succeeds. If tracked local files differ, review/stash them first; the helper deliberately preserves them. If migration definitions differ, retain both versions and investigate rather than deleting or faking migration history.

Then, using the normal production environment:

```sh
source backend/venv/bin/activate
python backend/manage.py makemigrations --check --dry-run
python backend/manage.py migrate --plan
python backend/manage.py migrate
python backend/manage.py migrate --check
```

Finish the regular static collection, frontend build and service restarts. The eight old migrations remain applied; only 0031 is newly applied if it has not already been applied. On subsequent deployments the equivalent server migrations are tracked, so this specific untracked migration collision no longer recurs. Future model changes must include reviewed migrations in the same commit.

Deployment helper tests: 5 passed, covering equivalent-file backups, different-file rejection, tracked edits, repeat updates, and restoration after an update fails. Both deployment shell scripts and the workflow's SSH shell passed syntax checks. Repository-wide `makemigrations --check --dry-run` reports no changes. The document migration state test passes. CI and production SSH deployment were not executed locally.

## Generated/local files previously tracked

The frontend `.env.local` and generated `next-env.d.ts` were tracked despite existing ignore rules. They are now removed from Git tracking; local copies remain on disk. This prevents future environment-file deletion and generated-type-file changes from blocking updates.

On a production checkout that still tracks them, preserve the two known modifications once before running the reconciliation helper:

```sh
git stash push -m "pre-deploy local environment deletion and generated types" -- frontend/.env.local frontend/next-env.d.ts
```

Do not use `-u`: the server-only migration files and private untracked files must remain available for reconciliation. Do not pop this stash after updating: it preserves obsolete generated-file changes and the intended environment-file deletion, both resolved by the incoming untracking commit. Next.js regenerates `next-env.d.ts` when building. Keep production-specific frontend settings in the server's ignored production environment file.
