# Login image transfer improvement

Checked locally on 28 December 2026. No production deployment or backend change.

## Evidence

- The supplied Chrome timing shows about 0.54 seconds waiting for the server and 49.21 seconds receiving `courtlogin.png`. This distinguishes slow body transfer from a 49-second backend processing delay.
- A public, unauthenticated production GET returned HTTP 200, 1,724,211 bytes, `Content-Type: image/png`, and `Cache-Control: public, max-age=0`.
- One read-only transfer from the development connection measured 0.221 seconds to first byte and 0.621 seconds total. The reported long transfer is not reproduced consistently from this connection. This is not evidence that every visitor or protected document download is fast.
- The login used the PNG as an inline background, including when the decorative panel was hidden. Runtime Google Fonts imports and automatic link prefetching added background requests.

## Changes

- Preserve the original PNG for existing references/metadata. Login uses optimized WebP derivatives with content hashes: 13,586 bytes (768px) and 43,052 bytes (1536px), over 97% smaller than the observed production PNG.
- Load decorative artwork only at desktop widths; choose the larger image for large/high-density displays. A solid background remains available while the image transfers.
- Cache only `/login-artwork/` with `public, max-age=31536000, immutable`. This directory must contain content-hashed public decorative assets only. Generate a new filename whenever artwork changes. Do not apply this cache policy to cases, private files, authentication or APIs.
- Self-host the same DM Sans/DM Serif Display fonts through Next.js font compilation instead of runtime Google Fonts imports; Latin subset, swap display, no additional root-wide font preloads.
- Disable login link prefetching so registration, legal pages and forgot-password routes do not compete with login resources. Clicking links still works normally.

## Verification

Passed:

- `./node_modules/.bin/tsc --noEmit --incremental false`
- `npm run build` with local application/backend URL overrides; existing build configuration skips its own TypeScript validation, so the separate TypeScript check was also run.
- `node tests/login-assets.browser.cjs` against the locally built Next.js server on port 3212. Desktop and retina fetched exactly the appropriate 13,586/43,052-byte artwork, with the expected immutable headers. Mobile fetched no decorative artwork. All three loaded a usable login form without the old PNG, external fonts, automatic route prefetches or runtime errors. No credentials were submitted and backend requests were blocked.
- `git diff --check`

Changed files: `app/login/page.tsx`, `next.config.ts`, two `public/login-artwork/*.webp` assets, `tests/login-assets.browser.cjs`, and this report. No dependencies, migrations, environment variables or authentication changes.

The browser test reuses Playwright from the neighboring DocuMind checkout, following the existing frontend test convention. Its target is restricted to localhost/127.0.0.1.

## Deployment and limits

Commit/push the changes and new assets, then use the existing frontend pull/build/PM2 restart workflow. No backend restart or Nginx modification is required for these changes. Reload login after deployment and inspect `/login-artwork/...webp`; the old PNG URL itself remains unchanged.

This addresses the demonstrated public login asset. Private PDF generation, authenticated document delivery, PNG export/rendering, server bandwidth limits and individual visitor connectivity are separate paths and were not claimed fixed by this change. If another file remains slow, capture its request URL (without tokens), byte size, status, and Timing breakdown to identify generation time versus transfer time without exposing document contents.
