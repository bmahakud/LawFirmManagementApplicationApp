// Actual parent bridge/cache, synthetic PDF transport and simulated DocuMind iframe.
const assert=require('node:assert/strict'),path=require('node:path'),http=require('node:http');
const deps=path.resolve(__dirname,'../../../Document-Mindmap/node_modules');
const {build}=require(path.join(deps,'esbuild')),{chromium}=require(path.join(deps,'playwright'));
(async()=>{
 const root=path.resolve(__dirname,'..'),id='11111111-1111-4111-8111-111111111111';
 let bundle,downloads=0,details=0,frames=0,revision='pdf-v1',allowed=true,workspaceRevision=1;
 const detail=()=>({id,case_id:'synthetic-case',access:'edit',pdf_revision:revision,revision:workspaceRevision,document_title:'Synthetic PDF',workspace_snapshot:{},annotations:[]});
 const pdf=Buffer.from('%PDF-1.4 SYNTHETIC CACHE FIXTURE');
 const iframe=`<script>
 let n=0;const pending=new Map();function request(action){return new Promise((resolve,reject)=>{const requestId=String(++n);pending.set(requestId,{resolve,reject});parent.postMessage({type:'DOCU_MIND_SHARED_REQUEST',requestId,action},location.origin);});}
 addEventListener('message',e=>{if(e.data?.type==='DOCU_MIND_SHARED_RESULT'){const p=pending.get(e.data.requestId);if(p){pending.delete(e.data.requestId);e.data.error?p.reject(e.data.error):p.resolve(e.data.result);}}});
 (async()=>{await request('detail');const buffer=await request('pdf');document.body.textContent='Ready '+buffer.byteLength;parent.postMessage({type:'DOCU_MIND_SHARED_READY'},location.origin);})();
 </script>`;
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://synthetic.invalid');
  const json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));};
  if(url.pathname==='/bundle.js'){res.setHeader('Content-Type','text/javascript');return res.end(bundle.outputFiles[0].contents);}
  if(url.pathname.startsWith('/shared/')){frames++;res.setHeader('Content-Type','text/html');return res.end('<html><body>'+iframe+'</body></html>');}
  if(url.pathname.startsWith('/api/')){
   if(url.pathname.endsWith('/pdf/')){downloads++;res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Length',pdf.length);return res.end(pdf);}
   if(url.pathname.endsWith('/ensure-case-draft/'))return json(detail());
   details++;if(!allowed){res.statusCode=403;return json({detail:'Access revoked for synthetic test'});}return json(detail());
  }
  res.setHeader('Content-Type','text/html');res.end('<html><body><div id="root"></div><script>window.process={env:{}}</script><script src="/bundle.js"></script></body></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{DocuMindIntegration}from'./components/platform/DocuMindIntegration';import{loadSharedDraftPdf}from'./lib/shared-draft-pdf';import{clearDocumentSessionCache}from'./lib/document-session-cache';const root=createRoot(document.getElementById('root'));window.mountDraft=reviewId=>root.render(<DocuMindIntegration caseId="synthetic-case" reviewId={reviewId}/>);window.closeDraft=()=>root.render(<div>Closed</div>);window.readPdf=async()=>new TextDecoder().decode(await loadSharedDraftPdf('${id}',{caseId:'synthetic-case'}));window.clearPrivateCache=clearDocumentSessionCache;`,resolveDir:root,loader:'tsx'},alias:{'@':root},plugins:[{name:'synthetic-router',setup(b){b.onResolve({filter:/^next\/navigation$/},()=>({path:'navigation',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'const router={replace(){}};export const useRouter=()=>router;',loader:'js'}));}}],bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_API_BASE_URL':'""','process.env.NEXT_PUBLIC_DOCU_MIND_URL':JSON.stringify(origin)}});
 const browser=await chromium.launch({headless:true,...(process.platform==='darwin'?{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}:{})});
 try{
  const context=await browser.newContext();const page=await context.newPage();page.setDefaultTimeout(10000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin);await page.waitForFunction(()=>!!window.mountDraft);
  await page.evaluate(()=>{localStorage.setItem('auth_token','synthetic-session');localStorage.setItem('user_details',JSON.stringify({id:'alice',firm:'firm-a',user_type:'advocate'}));window.mountDraft();});
  const ready=async()=>page.frameLocator('iframe').getByText('Ready '+pdf.length,{exact:true}).waitFor();
  await ready();assert.equal(downloads,1);assert.equal(frames,1);
  await page.evaluate(id=>window.mountDraft(id),id);await page.waitForTimeout(150);assert.equal(frames,1,'Shared URL handoff keeps the same iframe');
  await page.evaluate(()=>window.closeDraft());await page.locator('iframe').waitFor({state:'detached'});
  const before=details;await page.evaluate(()=>window.mountDraft());await ready();assert.equal(downloads,1,'Reopening reuses PDF');assert.ok(details>before,'Access still revalidated');
  workspaceRevision++;assert.ok((await page.evaluate(()=>window.readPdf())).startsWith('%PDF'));assert.equal(downloads,1,'Workspace-only revision does not redownload');
  await page.reload();await page.waitForFunction(()=>!!window.readPdf);await page.evaluate(()=>window.readPdf());assert.equal(downloads,1,'Normal refresh retains private IndexedDB cache');
  revision='pdf-v2';await page.evaluate(()=>Promise.all([window.readPdf(),window.readPdf()]));assert.equal(downloads,2,'New PDF revision downloads once, even concurrently');
  allowed=false;const denied=await page.evaluate(()=>window.readPdf().then(()=>false,()=>true));assert.equal(denied,true);assert.equal(downloads,2,'Revoked access cannot read cached PDF');
  allowed=true;await page.evaluate(()=>window.readPdf());assert.equal(downloads,3,'Revocation cleared cached bytes');
  await page.evaluate(()=>{localStorage.setItem('user_details',JSON.stringify({id:'bob',firm:'firm-b',user_type:'advocate'}));return window.readPdf();});assert.equal(downloads,4,'Account/firm boundary does not reuse bytes');
  await page.evaluate(()=>window.clearPrivateCache());await page.evaluate(()=>window.readPdf());assert.equal(downloads,5,'Logout cache clearing removes bytes');
  revision=undefined;await page.evaluate(()=>window.readPdf());await page.evaluate(()=>window.readPdf());assert.equal(downloads,7,'Unknown PDF revisions are never reused');
  console.log('PASS: shared bridge reuse, stable URL handoff, reopen/refresh cache, workspace revisions, PDF invalidation, concurrent download deduplication, revoked access, session isolation and unknown-revision safety');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
