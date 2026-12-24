const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsModule = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/pdf-paper.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: exportsModule });
for (const [width, height] of [[612, 1008], [816, 1056], [1200, 400], [595, 842]]) {
 test(`A4 preview contains ${width}x${height} source without clipping or distortion`, () => {
  const page = { getViewport: ({ scale, rotation }) => ({ width: (rotation % 180 ? height : width) * scale, height: (rotation % 180 ? width : height) * scale }) };
  for (const rotation of [0, 90, 180, 270]) {
   const layout = exportsModule.a4PageLayout(page, 1.5, rotation);
   assert.ok(Math.abs(layout.width / layout.height - (rotation % 180 ? 297 / 210 : 210 / 297)) < 0.001);
   assert.ok(layout.x >= -0.001 && layout.y >= -0.001);
   assert.ok(layout.x + layout.viewport.width <= layout.width + 0.001);
   assert.ok(layout.y + layout.viewport.height <= layout.height + 0.001);
  }
 });
}
