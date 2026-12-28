// Actual local AntLegal + DocuMind + isolated Django API; synthetic assets only.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright'));
(async () => {
 let input;
 if (process.argv.includes('--offline')) {
  const { PDFDocument, StandardFonts } = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/pdf-lib'));
  const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([612,792]).drawText('SYNTHETIC LOADING TEST',{x:50,y:700,font,size:18});
  const id='11111111-1111-4111-8111-111111111111',caseId='22222222-2222-4222-8222-222222222222',doc='doc-case-33333333-3333-4333-8333-333333333333';
  const old=`https://assets.synthetic.invalid/media/draft_versions/excerpts/${caseId}/fixture.png?expired=1`;
  input={offline:true,api_url:'http://127.0.0.1:9',share_id:id,pdf:Buffer.from(await pdf.save()),actor:{token:'synthetic-offline-token',user:{id:'offline-user',username:'synthetic',first_name:'Synthetic',last_name:'Viewer',user_type:'paralegal'}},review:{id,case_id:caseId,document_identifier:doc,document_title:'Synthetic Loading PDF',shared_by:'Synthetic Owner',access:'view',revision:1,pdf_revision:'synthetic-pdf-v1',annotations:[],excerpt_urls:{[old]:'https://assets.synthetic.invalid/excerpt.png?attempt=0'},workspace_snapshot:{workspaceId:'synthetic-load',activeDocumentId:doc,activeWorkspaceBoardId:'default-board',workspaceBoards:[{id:'default-board',documentId:doc,name:'Workspace 1',createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:00Z'}],nodes:[{id:'loading-picture',workspaceId:'synthetic-load',kind:'excerpt',documentId:doc,workspaceBoardId:'default-board',title:'Synthetic picture',imageUrl:old,x:40,y:40,width:300,height:160,sourcePageNumber:1,targetSurface:'workspace'}]}}};
 } else input=JSON.parse(fs.readFileSync(0,'utf8'));
 const app = process.env.DRAFT_TEST_APP_URL || 'http://127.0.0.1:3212';
 const documind = process.env.DRAFT_TEST_DOCUMIND_URL || 'http://127.0.0.1:3211';
 for (const value of [app, documind, input.api_url]) assert.ok(['localhost', '127.0.0.1'].includes(new URL(value).hostname));
 console.log('Synthetic browser: launching Chrome');
 const browser = await chromium.launch({headless:true,...(process.platform==='darwin'?{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}:{})});
 let releasePdf, releaseWorker, workerSeen;
 const pdfGate = new Promise(resolve=>{releasePdf=resolve});
 const workerGate = new Promise(resolve=>{releaseWorker=resolve});
 const workerStarted = new Promise(resolve=>{workerSeen=resolve});
 let pdfRequests=0, renewals=0, imageFailures=0;
 try {
  const context=await browser.newContext({viewport:{width:1500,height:1000}});
  await context.addInitScript(actor=>{localStorage.setItem('auth_token',actor.token);localStorage.setItem('user_details',JSON.stringify(actor.user));},input.actor);
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.pathname.startsWith('/api/')){
    // Keep this test focused on real share transport; unrelated global dashboards
    // and client directory APIs are not part of the document loading workflow.
    if (!url.pathname.startsWith('/api/documents/annotation-shares/') && url.pathname !== '/api/users/me/') return route.fulfill({contentType:'application/json',body:JSON.stringify({results:[],count:0,unread_count:0})});
    if(url.pathname.endsWith('/excerpt-url/')) renewals++;
    if(input.offline){
     if(url.pathname.endsWith('/pdf/')){pdfRequests++;await pdfGate;return route.fulfill({contentType:'application/pdf',headers:{'content-length':String(input.pdf.length)},body:input.pdf});}
     if(url.pathname.endsWith('/excerpt-url/'))return route.fulfill({json:{url:'https://assets.synthetic.invalid/excerpt.png?attempt=1'}});
     if(url.pathname==='/api/users/me/')return route.fulfill({json:input.actor.user});
     if(url.pathname.endsWith('/sync/'))return route.fulfill({json:url.searchParams.has('revision')?{changed:false,revision:1,access:'view'}:{changed:true,detail:input.review,comments:[]}});
     return route.fulfill({json:input.review});
    }
    let response;
    try { response=await route.fetch({url:input.api_url+url.pathname+url.search,headers:{...request.headers(),host:new URL(input.api_url).host}}); }
    catch { return route.fulfill({status:503,contentType:'application/json',body:'{"detail":"Synthetic local API connection failed"}'}); }
    if(url.pathname.endsWith('/pdf/')){pdfRequests++;await pdfGate;}
    return route.fulfill({response});
   }
   if(url.hostname==='assets.synthetic.invalid'){
    if(url.searchParams.get('attempt')!=='1'){imageFailures++;return route.fulfill({status:403,body:'Synthetic expired link'});}
    return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X9sAAAAASUVORK5CYII=','base64')});
   }
   if(url.origin===documind && url.pathname==='/pdfjs/pdf.worker.min.mjs'){workerSeen();await workerGate;}
   if([app,documind].includes(url.origin))return route.continue();
   return route.abort();
  });
  console.log('Synthetic browser: context ready');
  const page=await context.newPage();
  await page.goto(app+'/shared-annotations/'+input.share_id,{waitUntil:'domcontentloaded'});
  console.log('Synthetic browser: parent page loaded');
  const loader=page.getByRole('progressbar',{name:'Loading LiquidText draft'});
  await loader.waitFor({timeout:30000});
  let workerDeadline;
  try { await Promise.race([workerStarted,new Promise((_,reject)=>{workerDeadline=setTimeout(()=>reject(new Error('Worker did not start while PDF was held')),20000)})]); } finally { clearTimeout(workerDeadline); }
  assert.ok(await loader.isVisible(),'Loader covers initial PDF transfer');
  console.log('Synthetic browser: worker requested before PDF release');
  releasePdf();
  await page.getByText('PDF downloaded. Preparing pages and workspace…',{exact:true}).waitFor({timeout:20000});
  assert.ok(await loader.isVisible(),'Loader remains while worker/rendering is held');
  releaseWorker();
  await loader.waitFor({state:'hidden',timeout:30000});
  const frame=page.frameLocator('iframe[title="DocuMind shared draft"]');
  await frame.locator('.pdf-page-canvas').first().waitFor();
  await frame.locator('[data-node-id="loading-picture"] img').waitFor();
  await page.waitForFunction(()=>{
   const iframe=document.querySelector('iframe');
   // Cross-origin image state is checked through the frame locator below.
   return Boolean(iframe);
  });
  const image=frame.locator('[data-node-id="loading-picture"] img');
  await image.evaluate(img=>img.complete&&img.naturalWidth?true:new Promise((resolve,reject)=>{img.addEventListener('load',()=>resolve(true),{once:true});setTimeout(()=>reject(new Error('Picture did not recover')),15000)}));
  assert.ok(await image.evaluate(img=>img.naturalWidth>0));
  assert.ok(imageFailures>=1,'Synthetic expired link tested');assert.equal(renewals,1,'One authenticated renewal');
  await page.waitForTimeout(3500);assert.equal(pdfRequests,1,'Unchanged sync must not redownload PDF');
  const workerResponse=await context.request.get(documind+'/pdfjs/pdf.worker.min.mjs?v=5.6.205-p2');
  assert.match(workerResponse.headers()['cache-control'],/max-age=31536000, immutable/);
  console.log('PASS: parallel worker; transfer/render progress; 403 recovery via permission bridge; no duplicate PDF download; versioned worker cache ('+(input.offline?'synthetic API responses':'actual isolated Django API')+')');
 }finally{releasePdf();releaseWorker();await browser.close();}
})().catch(error=>{console.error(String(error.message).split('Call log:')[0]);process.exitCode=1;});
