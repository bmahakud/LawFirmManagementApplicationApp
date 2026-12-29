// Actual sharing component; synthetic API fixtures only.
const assert=require('node:assert/strict'),path=require('node:path'),http=require('node:http');
const deps=path.resolve(__dirname,'../../../Document-Mindmap/node_modules');
const {build}=require(path.join(deps,'esbuild')),{chromium}=require(path.join(deps,'playwright'));
(async()=>{
 const root=path.resolve(__dirname,'..');
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import Dialog from './components/platform/AnnotationShareDialog';window.openSharing=()=>createRoot(document.getElementById('root')).render(<Dialog manageId="synthetic-share" onClose={()=>{}}/>);`,resolveDir:root,loader:'tsx'},alias:{'@':root},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_API_BASE_URL':'""'}});
 const server=http.createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');return res.end(bundle.outputFiles[0].contents);}res.setHeader('Content-Type','text/html');res.end('<html><body><div id="root"></div><script>window.process={env:{}}</script><script src="/bundle.js"></script></body></html>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true,...(process.platform==='darwin'?{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}:{})});
 try{
  for(const oldGrant of [false,true]){
   const context=await browser.newContext();const page=await context.newPage();page.on('pageerror',error=>console.error('UI:',error.message));
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname.startsWith('/api/')){
     if(url.pathname.endsWith('/eligible-recipients/'))return route.fulfill({json:[
      {id:'assigned',name:'Synthetic Advocate',email:'advocate@example.invalid',role:'advocate',is_case_person:true,is_firm_member:true,default_access:'edit',effective_access:'edit',access_source:'assignment',granted_access:oldGrant?'view':null},
      {id:'super',name:'Synthetic Super Admin',email:'super@example.invalid',role:'super_admin',is_case_person:false,is_firm_member:true,default_access:'view',effective_access:'view',access_source:'hierarchy'},
      {id:'client',name:'Synthetic Client',email:'client@example.invalid',role:'client',is_case_person:true,is_firm_member:false,default_access:null},
     ]});
     return route.fulfill({json:{id:'synthetic-share',case_id:'synthetic-case',document_title:'Synthetic Draft',document_identifier:'doc-master-synthetic-case',owner_name:'Synthetic Owner',owner_email:'owner@example.invalid',access:'manage',recipients:oldGrant?[{id:'assigned',name:'Synthetic Advocate',email:'advocate@example.invalid',role:'advocate',access:'view'}]:[]}});
    }return route.continue();
   });
   await page.goto(origin);await page.waitForFunction(()=>typeof window.openSharing==='function',{},{timeout:5000});await page.evaluate(()=>{localStorage.setItem('auth_token','synthetic');localStorage.setItem('user_details',JSON.stringify({id:'owner',first_name:'Synthetic',last_name:'Owner',user_type:'admin'}));window.openSharing();});
   const section=page.getByRole('region',{name:'People with access'});
   await section.getByText('Can edit (default)',{exact:true}).waitFor();
   assert.equal(await section.getByText('Synthetic Advocate',{exact:true}).count(),1);
   await section.getByText('Edit access from case assignment',{exact:true}).waitFor();
   assert.equal(await section.getByText('Synthetic Client',{exact:true}).count(),0);
   if(oldGrant){await section.getByRole('button',{name:'Use assignment access'}).click();await section.getByText('Can edit (default)',{exact:true}).waitFor();}
   await page.getByPlaceholder('Add firm or case people by email or name').click();
   assert.equal(await page.getByText('Synthetic Advocate',{exact:true}).count(),1);
   console.log('PASS: automatic assigned editor, restricted client and hierarchy viewer'+(oldGrant?', historical lower grant':''));
   await context.close();
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
