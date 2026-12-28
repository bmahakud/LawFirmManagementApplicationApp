// Public login route only. Never sends credentials or contacts a backend.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright'));
const base = new URL(process.env.LOGIN_TEST_URL || 'http://127.0.0.1:3212');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Local app only');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
  try {
    for (const [name, viewport, deviceScaleFactor] of [
      ['desktop', { width: 1440, height: 1000 }, 1],
      ['retina', { width: 1440, height: 1000 }, 2],
      ['mobile', { width: 390, height: 844 }, 1],
    ]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor });
      const page = await context.newPage();
      const requests = [], errors = [], external = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => requests.push(request.url()));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== base.origin) { external.push(url.origin); return route.abort(); }
        if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
        return route.continue();
      });
      await page.goto(new URL('/login', base).href, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Sign In to Portal' }).waitFor();
      await page.getByLabel('Email or Username').fill('synthetic@example.invalid');
      assert.equal(await page.getByLabel('Email or Username').inputValue(), 'synthetic@example.invalid');
      const artwork = requests.filter(url => new URL(url).pathname.startsWith('/login-artwork/'));
      assert.equal(artwork.length, name === 'mobile' ? 0 : 1, `${name}: only required artwork loaded`);
      assert.ok(!requests.some(url => url.includes('courtlogin.png')), 'Original PNG not requested');
      assert.ok(!requests.some(url => new URL(url).searchParams.has('_rsc')), 'Login links do not prefetch other routes');
      assert.deepEqual(external, [], 'No Google Fonts or external requests');
      assert.deepEqual(errors, [], 'No runtime errors');
      if (artwork.length) {
        assert.match(artwork[0], name === 'retina' ? /court-1536\./ : /court-768\./);
        const response = await context.request.get(artwork[0]);
        assert.equal(response.status(), 200);
        assert.match(response.headers()['cache-control'], /max-age=31536000, immutable/);
        const bytes = (await response.body()).length;
        assert.ok(bytes < 45000, 'Artwork stays below 45KB');
        console.log(`${name}: artwork ${bytes} bytes; immutable cache; no PNG/external font/prefetch requests`);
      } else console.log('mobile: no decorative image downloaded; login form usable');
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
