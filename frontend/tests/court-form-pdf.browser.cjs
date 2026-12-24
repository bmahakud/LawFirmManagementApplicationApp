// Local PDF.js + synthetic PDF only; all external requests blocked.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright'));
(async () => {
 const bytes = Array.from(fs.readFileSync(0));
 const browser = await chromium.launch({ headless: true, ...(process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
 try {
  const page = await browser.newPage({ acceptDownloads: true });
  await page.route('**/*', route => route.abort());
  await page.route('http://pdf-test.invalid/', route => route.fulfill({ contentType: 'text/html', body: '<html><body><canvas></canvas></body></html>' }));
  for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
   await page.route('http://pdf-test.invalid/' + file, route => route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.resolve(__dirname, '../public/pdfjs', file)) }));
  }
  await page.goto('http://pdf-test.invalid/');
  const result = await page.evaluate(async bytes => {
   const pdfjs = await import('/pdf.min.mjs');
   pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
   const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
   window.syntheticPdfUrl = url;
   const doc = await pdfjs.getDocument({ url }).promise;
   const page = await doc.getPage(1);
   const viewport = page.getViewport({ scale: 1 });
   const canvas = document.querySelector('canvas');
   canvas.width = viewport.width; canvas.height = viewport.height;
   await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
   return { pages: doc.numPages, width: canvas.width, text: (await page.getTextContent()).items.map(item => item.str).join(' ') };
  }, bytes);
  assert.equal(result.pages, 1);
  assert.ok(result.width > 0);
  assert.match(result.text, /SYNTHETIC/);
  const downloadPromise = page.waitForEvent('download');
  await page.evaluate(() => { const link = document.createElement('a'); link.href = window.syntheticPdfUrl; link.download = 'synthetic-court-form.pdf'; link.click(); });
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'synthetic-court-form.pdf');
  assert.equal(await download.failure(), null);
  await page.evaluate(() => URL.revokeObjectURL(window.syntheticPdfUrl));
  console.log('PASS: local PDF renders and downloads without another protected API navigation.');
 } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exit(1); });
