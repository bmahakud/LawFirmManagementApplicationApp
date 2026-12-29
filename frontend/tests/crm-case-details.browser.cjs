const assert=require('node:assert/strict');const path=require('node:path');
const {chromium}=require(path.resolve(__dirname,'../../../Document-Mindmap/node_modules/playwright'));
(async()=>{
 const base='http://127.0.0.1:3212',id='11111111-1111-4111-8111-111111111111';let saves=0;
 let record={id,case_title:'Synthetic CRM matter',category:'pre_litigation',case_type:'',court_name:'',filing_date:null,case_number:'REF-1',case_year:'2026',is_registered:false,filing_stage:'filing',is_lead_converted:true,access:'manage',status:'open',priority:'medium',client_name:'Synthetic Client',documents:[],hearings:[],drafts:[]};
 const actor={id:'synthetic-user',user_type:'advocate',first_name:'Synthetic',last_name:'Advocate',email:'synthetic@example.invalid'};
 const browser=await chromium.launch({headless:true,...(process.platform==='darwin'?{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}:{})});
 let testPage;
 try{
 const context=await browser.newContext({viewport:{width:1500,height:1000}});await context.addInitScript(actor=>{localStorage.setItem('auth_token','synthetic-ui-only');localStorage.setItem('user_details',JSON.stringify(actor));},actor);
 const page=await context.newPage();testPage=page;page.setDefaultTimeout(10000);page.on('pageerror',error=>console.error('Synthetic UI error:',error.message));await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.pathname.startsWith('/api/')){
 if(url.pathname.replace(/\/$/,'').endsWith('/cases/'+id)){if(route.request().method()==='PATCH'){saves++;record={...record,...route.request().postDataJSON()};}return route.fulfill({json:record});}
 if(url.pathname==='/api/users/me/')return route.fulfill({json:actor});return route.fulfill({json:{results:[],count:0,unread_count:0}});
 }if(url.origin===base)return route.continue();return route.abort();});
 await page.goto(`${base}/advocate/cases/${id}`);
 const dialog=page.getByRole('dialog',{name:'Please Fill Up Required Case Details'});await dialog.waitFor();
 console.log('CRM dialog opened');
 const box=await dialog.boundingBox();assert.ok(box.width>=1050,'Wide desktop dialog');
 await dialog.locator('#case-required-filing_date').fill('');await dialog.getByRole('button',{name:'Save & Continue'}).click();
 for(const text of ['Please enter the court name.','Please select a case type.','Please enter the filing date.'])await dialog.getByText(text,{exact:true}).waitFor();
 console.log('CRM required warnings verified');
 assert.equal(saves,0,'Missing required data cannot save');await page.waitForFunction(()=>document.activeElement.id==='case-required-court_name');
 await page.setViewportSize({width:390,height:844});const mobile=await dialog.boundingBox();assert.ok(mobile.width<=374,'Mobile dialog fits');
 await dialog.locator('#case-required-court_name').fill('Synthetic Court');await dialog.locator('#case-required-filing_date').fill('2026-12-29');
 console.log('CRM mobile fields filled');
 await dialog.getByText('Select Case Type...',{exact:true}).click();await dialog.getByText('WP(C)',{exact:true}).first().click();
 await dialog.getByRole('button',{name:'Save & Continue'}).click();await dialog.waitFor({state:'hidden'});assert.equal(saves,1,'Valid data saves once');
 console.log('PASS: wide desktop, mobile fit, required markers and inline warnings, first-error focus, blocked invalid save and valid save');
 }catch(error){if(testPage)await testPage.screenshot({path:'/tmp/antlegal-crm-dialog.png'});throw error;}finally{await browser.close();}
})().catch(error=>{console.error(String(error.message).split('Call log:')[0]);process.exitCode=1;});
