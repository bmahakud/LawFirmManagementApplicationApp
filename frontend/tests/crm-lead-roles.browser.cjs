const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright'));
(async () => {
  const base = 'http://127.0.0.1:3212';
  const browser = await chromium.launch({headless: true, ...(process.platform === 'darwin' ? {executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'} : {})});
  try {
    for (const [prefix, role] of [['super-admin', 'super_admin'], ['firm-admin', 'admin']]) {
      const actor = {id:'synthetic-owner', user_type:role, first_name:'Synthetic', last_name:'Owner', firm:'synthetic-firm'};
      const context = await browser.newContext({viewport:{width:1440,height:1000}});
      await context.addInitScript(user => {
        localStorage.setItem('auth_token','synthetic-ui-only');
        localStorage.setItem('user_details',JSON.stringify(user));
      }, actor);
      const page = await context.newPage();
      let posted;
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/api/')) {
          if (url.pathname === '/api/leads/assignment-options/') return route.fulfill({json:{
            assignees:[{id:actor.id,name:'Synthetic Owner',is_self:true},{id:'synthetic-advocate',name:'Synthetic Advocate',is_self:false}],clients:[]
          }});
          if (url.pathname === '/api/leads/' && route.request().method() === 'POST') {
            posted = route.request().postDataJSON();
            return route.fulfill({status:201,json:{id:'synthetic-lead',...posted}});
          }
          if (url.pathname === '/api/users/me/') return route.fulfill({json:actor});
          return route.fulfill({json:{results:[],count:0,next:null,unread_count:0}});
        }
        if (url.origin === base) return route.continue();
        return route.abort();
      });
      await page.goto(`${base}/${prefix}/crm`);
      await page.getByRole('button',{name:'Add Lead',exact:true}).click();
      const handler = page.locator('#crm-lead-handler');
      await handler.selectOption('synthetic-advocate');
      assert.equal(await handler.locator('option').count(),3);
      await page.getByPlaceholder('e.g. Rajesh Kumar',{exact:true}).fill('Synthetic Prospect');
      await page.getByPlaceholder('e.g. 9876543210',{exact:true}).fill('0000000000');
      await page.getByPlaceholder('e.g. Commercial Contract Dispute / Property Recovery').fill('Synthetic assigned matter');
      await page.getByRole('button',{name:'Save to Pipeline',exact:true}).click();
      await page.waitForFunction(() => !document.querySelector('#crm-lead-handler'));
      assert.equal(posted.assigned_advocate,'synthetic-advocate');
      assert.equal(posted.title,'Synthetic assigned matter');
      console.log(`PASS: ${role} CRM route, handler choices and submitted assignment`);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode=1; });
