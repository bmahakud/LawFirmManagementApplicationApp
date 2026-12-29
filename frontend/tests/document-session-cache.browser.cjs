// Real preview component, real PDF.js and synthetic PDFs. No external/private API.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http');
const dep=path.resolve(__dirname,'../../../Document-Mindmap/node_modules');
const {build}=require(path.join(dep,'esbuild'));const {chromium}=require(path.join(dep,'playwright'));const {PDFDocument,StandardFonts}=require(path.join(dep,'pdf-lib'));
(async()=>{
 const root=path.resolve(__dirname,'..');
 const bundle=await build({stdin:{contents:`
 import React from 'react';import{createRoot}from'react-dom/client';
 import Viewer from './components/platform/DocumentViewer';
 import{clearDocumentSessionCache}from './lib/document-session-cache';
 window.clearCache=clearDocumentSessionCache;let mounted;
 window.openPreview=(url,revision)=>{if(mounted)mounted.unmount();mounted=createRoot(document.getElementById('root'));mounted.render(<Viewer url={url} cacheRevision={revision} caseId="synthetic-case" title="Synthetic PDF"/>)};
 window.closePreview=()=>{mounted?.unmount();mounted=null};
 `,resolveDir:root,loader:'tsx'},alias:{'@':root},bundle:true,format:'iife',platform:'browser',write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_API_BASE_URL':'""'}});
 const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);pdf.addPage([595,842]).drawText('SYNTHETIC SESSION CACHE TEST',{x:45,y:750,size:18,font});const pdfBytes=Buffer.from(await pdf.save());let downloads=0;
 const server=http.createServer(async(req,res)=>{try{
  const url=new URL(req.url,'http://local.invalid');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end('<html><meta charset="utf-8"><body><div id="root" style="height:800px"></div><script src="/bundle.js"></script></body></html>');}
  if(url.pathname==='/bundle.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');return res.end(bundle.outputFiles[0].contents);}
  if(url.pathname==='/synthetic.pdf'){downloads++;res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Length',pdfBytes.length);return res.end(pdfBytes);}
  if(url.pathname.startsWith('/pdfjs/')||url.pathname.startsWith('/pdf-fonts/')){const file=path.resolve(root,'public','.'+url.pathname);if(!file.startsWith(path.join(root,'public')+path.sep))throw Error('Invalid path');res.setHeader('Content-Type',file.endsWith('.mjs')?'text/javascript':'application/octet-stream');return res.end(await fs.readFile(file));}
  res.writeHead(404);res.end();
 }catch{res.writeHead(404);res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true,...(process.platform==='darwin'?{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}:{})});
 try{
  const context=await browser.newContext();const page=await context.newPage();const external=[];
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||url.startsWith('blob:'))return route.continue();external.push(new URL(url).origin);return route.abort();});
  await page.goto(origin);await page.waitForFunction(()=>!!window.openPreview);
  await page.evaluate(()=>{localStorage.setItem('auth_token','synthetic-alice');localStorage.setItem('user_details',JSON.stringify({id:'alice',firm:'firm-a',user_type:'advocate'}));});
  const open=async(signature,revision)=>{await page.evaluate(({signature,revision})=>window.openPreview('/synthetic.pdf?X-Amz-Signature='+signature,revision),{signature,revision});await page.waitForFunction(()=>document.querySelector('.pdf-page-canvas,canvas')?.width>0);await page.waitForTimeout(150);};
  await open('first','v1');assert.equal(downloads,1);
  const downloadEvent=page.waitForEvent('download');await page.getByTitle('Download PDF',{exact:true}).click();
  const saved=await downloadEvent;assert.equal(await saved.failure(),null);assert.equal(downloads,1,'Toolbar download reuses preview bytes');
  await page.evaluate(()=>window.closePreview());await open('renewed-signature','v1');assert.equal(downloads,1,'Back/reopen must not download again');
  await page.reload();await page.waitForFunction(()=>!!window.openPreview);await open('after-refresh','v1');
  assert.equal(downloads,1,'Normal page refresh must reuse stored PDF bytes');
  const persisted=await page.evaluate(()=>new Promise((resolve,reject)=>{const open=indexedDB.open('antlegal-document-session');open.onsuccess=()=>{const tx=open.result.transaction('documents','readonly');const request=tx.objectStore('documents').getAll();request.onsuccess=()=>resolve(request.result.map(row=>({keys:Object.keys(row).sort(),id:row.id,session:row.session,size:row.blob.size})));request.onerror=()=>reject(Error('Cache read failed'));};open.onerror=()=>reject(Error('Cache database unavailable'));}));
  assert.equal(persisted.length,1);assert.deepEqual(persisted[0].keys,['blob','id','session','touched']);assert.match(persisted[0].id,/^[a-f0-9]{64}$/);assert.match(persisted[0].session,/^[a-f0-9]{64}$/);
  await page.evaluate(()=>window.closePreview());await open('same-file','v2');assert.equal(downloads,2,'New revision must download');
  const other=await context.newPage();await other.goto(origin);
  await other.evaluate(()=>localStorage.removeItem('auth_token'));
  await page.waitForTimeout(100);await page.evaluate(()=>window.closePreview());
  await other.evaluate(()=>localStorage.setItem('auth_token','synthetic-alice'));
  await page.waitForTimeout(100);await other.close();await open('after-other-tab-logout','v2');assert.equal(downloads,3,'Cross-tab logout purges private cache');
  await page.evaluate(()=>{window.closePreview();window.clearCache();localStorage.removeItem('auth_token');localStorage.removeItem('user_details');localStorage.setItem('auth_token','synthetic-alice-new');localStorage.setItem('user_details',JSON.stringify({id:'alice',firm:'firm-a',user_type:'advocate'}));});
  await page.waitForFunction(()=>new Promise(resolve=>{const open=indexedDB.open('antlegal-document-session');open.onsuccess=()=>{const request=open.result.transaction('documents','readonly').objectStore('documents').count();request.onsuccess=()=>resolve(request.result===0);};open.onerror=()=>resolve(false);}));
  await open('after-logout','v2');assert.equal(downloads,4,'Logout clears cached bytes');
  await page.evaluate(()=>{window.closePreview();localStorage.setItem('auth_token','synthetic-bob');localStorage.setItem('user_details',JSON.stringify({id:'bob',firm:'firm-b',user_type:'advocate'}));});
  await open('new-user','v2');assert.equal(downloads,5,'Another account cannot reuse private cache');
  assert.deepEqual(external,[]);console.log('PASS: real PDF preview renders; reopen and renewed signatures reuse bytes; normal refresh retains stored bytes without saving auth tokens; toolbar download reuses bytes; revisions/cross-tab logout/logout/account changes download fresh; no external requests');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(String(error.message).split('Call log:')[0]);process.exitCode=1;});
