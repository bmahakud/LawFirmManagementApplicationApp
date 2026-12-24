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
   const items = (await page.getTextContent()).items;
   return { pages: doc.numPages, width: canvas.width, height: canvas.height, text: items.map(item => item.str).join(' '), items: items.map(item => ({ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, height: item.height })) };
  }, bytes);
  assert.equal(result.pages, 1);
  assert.ok(result.width > 0);
  assert.match(result.text, /SYNTHETIC/);
  assert.match(result.text, /Synthetic Respondent 01/);
  assert.match(result.text, /Synthetic Respondent 12/);
  assert.doesNotMatch(result.text, /continued details/);
  const partyLines = result.items.filter(item => /Synthetic Respondent/.test(item.text));
  assert.ok(new Set(partyLines.map(item => item.y)).size > 1, 'Party names wrap onto multiple lines');
  for (const item of partyLines) {
   assert.ok(item.y > 0 && item.y < result.height, 'Party lines remain on the original sheet');
   assert.ok(item.x >= 0 && item.x + item.width <= result.width + 2, 'Party lines do not clip horizontally');
  }
  const artifactDir = path.resolve(__dirname, '../../docs/screenshots/court-form-reflow');
  fs.mkdirSync(artifactDir, { recursive: true });
  await page.setViewportSize({ width: 900, height: 1450 });
  await page.locator('canvas').screenshot({ path: path.join(artifactDir, process.argv[2] + '.png') });
  await page.evaluate(() => URL.revokeObjectURL(window.syntheticPdfUrl));
  console.log('PASS: all parties wrap in place on one rendered sheet without horizontal clipping.');
 } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exit(1); });
