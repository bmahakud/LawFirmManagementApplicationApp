# AntLegal / DocuMind deployment on separate servers

Prepared for the public origins already configured in this repository:

| Service | Public origin | Server | Repository |
| --- | --- | --- | --- |
| AntLegal frontend and Django API | https://antlegal.anthemgt.com | 157.245.101.58 | `~/LawFirmManagementApplicationApp` |
| DocuMind | https://mindmap.diracai.com | 128.199.17.132 | `~/document-mindmap-mobile` |

These are separate browser origins. Do not configure DocuMind's production backend URL as localhost: its backend is on the other server.

## Status and changes

Public, unauthenticated HEAD checks returned HTTPS 200 for both domains. The currently deployed DocuMind CSP permits the AntLegal origin and has no conflicting X-Frame-Options header. This only checks public response headers; the server environment, PM2 working directories and installed Nginx configuration were not inspected. No servers were modified or restarted.

Changes prepared locally:

- DocuMind iframe parents are configurable with exact `DOCUMIND_FRAME_ANCESTORS` origins. Production defaults permit the two domains above; local development ports are included only outside production.
- DocuMind document/media proxies accept `ANTLEGAL_BACKEND_ORIGIN`, with trailing-slash normalization.
- AntLegal's private Next.js proxy target is configurable through `ANTLEGAL_BACKEND_ORIGIN`.
- The remaining document-load message uses DocuMind's exact target origin instead of a wildcard. Shared-history messages already validate both sender origin and iframe window. Authentication remains in AntLegal; the shared editor receives scoped results through the bridge, not the login token.
- Django recognizes HTTPS forwarded by the trusted Nginx proxy; the Nginx example explicitly overwrites X-Forwarded-Proto.
- The existing hardcoded SMTP password was removed from Django settings. Set `EMAIL_HOST_PASSWORD` privately in the backend environment before restarting. Rotate the old credential; it has existed in source history.
- Safe production environment examples exist in `frontend/.env.production.example` and DocuMind `apps/mobile/.env.production.example`. They contain public URLs only.

## Before pulling on the servers

1. Revoke the GitHub token pasted into chat and replace it privately. Use SSH/deploy keys or a credential manager. Do not put tokens into commands, Git remote URLs, documentation or committed files.
2. Commit and push the reviewed application changes in **both repositories**. At preparation time, the shared-history migration `backend/documents/migrations/0028_shared_version_history.py` was present but **untracked**, along with other newly created history files. A server's `git pull` cannot receive untracked or unpushed files. Include the actual implementation and migration, not only this configuration update.
3. Back up the production PostgreSQL database and stored documents using your established backup procedure before migrations. Do not publish backup contents.
4. Use a supported Node version compatible with both lockfiles. Node 22.13+ or Node 24 is suitable for the checked dependencies. Node 20 is end-of-life; use a maintained LTS release for production. The installed DocuMind jsdom/PDF dependencies require at least Node 20.19 when using Node 20; the older root engine minimum alone is insufficient. If moving Node versions, ensure PM2 is available and its application interpreter uses the chosen version before restart.
5. Keep existing environment files and secrets. Merge the values below; do not overwrite an existing production environment with an example file. Next.js public variables must be correct **before building**. A stale `.env.local` or PM2 environment can override `.env.production.local`.

## Production environment values

On the AntLegal server, merge into `frontend/.env.production.local`:

```dotenv
NEXT_PUBLIC_DOCU_MIND_URL=https://mindmap.diracai.com
NEXT_PUBLIC_LAWFIRM_APP_URL=https://antlegal.anthemgt.com
NEXT_PUBLIC_API_BASE_URL=https://antlegal.anthemgt.com
ANTLEGAL_BACKEND_ORIGIN=http://127.0.0.1:8000
```

Nginx normally routes `/api/` directly to the Gunicorn Unix socket. The last value is only the Next.js fallback target; change it if you deliberately use another internal Django HTTP upstream. Do not expose Gunicorn publicly for this fallback.

On the same server, merge into the existing `backend/.env`:

```dotenv
DEBUG=False
ALLOWED_HOSTS=antlegal.anthemgt.com
CORS_ALLOWED_ORIGINS=https://antlegal.anthemgt.com,https://mindmap.diracai.com
CSRF_TRUSTED_ORIGINS=https://antlegal.anthemgt.com,https://mindmap.diracai.com
```

Keep the existing production `SECRET_KEY`, PostgreSQL/storage/provider configuration and other integrations. Add `EMAIL_HOST_PASSWORD` with the rotated mail credential privately. Never copy a development database configuration onto production.

On DocuMind's server, merge into `apps/mobile/.env.production.local`:

```dotenv
NEXT_PUBLIC_LAWFIRM_APP_URL=https://antlegal.anthemgt.com
NEXT_PUBLIC_API_URL=https://antlegal.anthemgt.com
ANTLEGAL_BACKEND_ORIGIN=https://antlegal.anthemgt.com
DOCUMIND_FRAME_ANCESTORS=https://antlegal.anthemgt.com,https://mindmap.diracai.com
```

For other domains, replace these public URLs consistently and update Django host/CORS/CSRF settings. Frame ancestor values must be exact origins without paths, trailing slashes or wildcards. Both sites need valid HTTPS certificates. Do not add X-Frame-Options SAMEORIGIN/DENY on DocuMind's Nginx location: it is intentionally embedded cross-origin. Retain protection on unrelated backend endpoints.

## Deployment order and commands

Deploy **Django first, AntLegal frontend second, DocuMind last**, so the API and parent bridge are ready before the new editor is published. Stop on any failed pull, check, migration or build. Commands assume an existing working PM2 installation under the selected Node version; keep your current port and working-directory configuration.

### 1. AntLegal backend

```sh
ssh sammy@157.245.101.58
cd ~/LawFirmManagementApplicationApp
git pull --ff-only
source backend/venv/bin/activate
pip install -r backend/requirements.txt
cd backend
python manage.py check
python manage.py check --deploy
python manage.py migrate --plan
python manage.py migrate
python manage.py collectstatic --noinput
sudo systemctl restart gunicorn.service
sudo systemctl is-active gunicorn.service
```

Review deployment-check warnings before proceeding. Verify the pull includes migration `0028_shared_version_history.py`. If Git reports local changes, resolve them first; do not discard application files. The user's previous restore of generated `frontend/next-env.d.ts` is only appropriate if that specific tracked generated file blocks the pull.

If updating the installed Nginx config, merge the trusted forwarding settings from `deploy/nginx.conf`, preserve existing certificates/upstreams, then validate before reloading:

```sh
sudo nginx -t
sudo systemctl reload nginx
```

Do not blindly replace a working production Nginx configuration with the repository example. Nginx configuration is not automatically installed by `git pull`.

### 2. AntLegal frontend (same server, already pulled)

```sh
cd ~/LawFirmManagementApplicationApp/frontend
nvm use 22
npm ci
./node_modules/.bin/tsc --noEmit --incremental false
npm run build
pm2 restart lawfirm-frontend --update-env
pm2 status
```

Use the installed supported Node version selected above (`nvm install 22` once if needed). A second `git pull` inside `frontend` is unnecessary. Both projects currently ignore TypeScript build errors in Next.js configuration, so keep the explicit typecheck.

### 3. DocuMind

```sh
ssh sammy@128.199.17.132
cd ~/document-mindmap-mobile
git pull --ff-only
nvm use 22
npm ci
npm run typecheck
npm run build
pm2 restart document-mobile --update-env
pm2 status
```

Install and build at the **repository root**, not only `apps/mobile`: this is an npm workspace and its root build also compiles `@workspace/domain`. Preserve PM2's existing mobile app working directory and upstream port. `npm ci` uses the committed root lockfile without updating dependency versions.

If PM2 has stale public URL environment variables, update its configured environment as well as the `.env.production.local` files, rebuild, then restart. `--update-env` updates inherited process environment; it does not rebuild values already compiled into browser JavaScript.

## Post-deployment checks

- Sign in to AntLegal as an authorized Owner/Editor and open a case's drafting workspace. Confirm the HTTPS DocuMind iframe loads, the PDF and excerpts appear, and there are no CSP, mixed-content or CORS errors.
- Edit a note. Wait for Saved, reload, and verify the edit remains. Open Version History, name a version and test restoration on a disposable test draft. Verify these controls stay inside the selected row.
- With a second authorized editor, verify attribution and updates. Confirm Viewer/Commenter accounts cannot open or restore history.
- Verify Imported Cases and the existing matter tabs still filter correctly.
- Verify mail using a test account after configuring the rotated SMTP password.
- If errors occur, inspect server logs locally without sharing tokens, environment dumps, headers containing credentials, or case/document content. Do not delete database/media data or reverse migrations as an automatic recovery step.

## Validation performed locally

- Production configuration checks: `node --test apps/mobile/deployment-config.test.mjs` — 5 passed (default/custom parent origins, development compatibility, invalid origins and remote proxy targets).
- Both frontend TypeScript checks passed.
- `RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests`: 26 PostgreSQL/API/real-browser tests passed; Django system checks were clean.
- Django RequestFactory verification passed for forwarded HTTPS and absolute public URLs.
- Public HTTPS header checks passed for the two existing domains as described above.
- The shared-history PostgreSQL/browser test suite is run against local services and an isolated database; it does not prove production server environment or uploaded configuration is correct.
- Production builds, Nginx validation and deployment remain server-side steps; no production build was run over the active local development build directories.

References: [Node.js release status](https://nodejs.org/en/about/previous-releases), [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables), [PM2 environment updates](https://pm2.keymetrics.io/docs/usage/process-management/).
