# Synthetic browser test. Run from the app directory with Playwright installed.
from pathlib import Path
import threading, http.server, socketserver, functools, os
from playwright.sync_api import sync_playwright
root=Path.cwd()
mock="""<script>
(function(){
let records={}, photos={}, serial=0;
IOStore.init=()=>{IOStore.mode='firebase';IOStore.user={uid:'owner',role:'owner',name:'Test owner'};IOStore.jobsReady=true;return Promise.resolve()};
IOStore.inventorySession=()=>{const u=IOStore.user;return {uid:u.uid,role:u.role,projectId:'demo-inventory',valid:()=>IOStore.user===u,getToken:()=>Promise.resolve('synthetic')}};
IOStore.staffMembers=()=>Promise.resolve([{uid:'david',name:'Test supervisor',role:'supervisor'}]);
IOStore.crm={load:()=>Promise.resolve({clients:[],leads:[],settings:{}})};
const orig=window.fetch;
window.fetch=(url,opts)=>{if(!String(url).includes('firestore.googleapis.com'))return orig(url,opts);
let body=opts.body?JSON.parse(opts.body):null;
let result={};
if(url.endsWith(':runQuery')) {
  let assigned=body.structuredQuery.where?.fieldFilter.value.stringValue;
  result=Object.values(records).filter(x=>!assigned||x.fields.assignedUid.stringValue===assigned).map(document=>({document}));
} else if(url.endsWith(':commit')) {
  for(let w of body.writes){let id=w.update.name.split('/').pop(), table=w.update.name.includes('/inventoryPhotos/')?photos:records;
  if(w.currentDocument?.updateTime && table[id]?.updateTime!==w.currentDocument.updateTime)return Promise.resolve(new Response('{}',{status:412}));
  let fields={...(w.updateMask?table[id]?.fields:{}),...w.update.fields};
  for(let t of w.updateTransforms)fields[t.fieldPath]={timestampValue:new Date().toISOString()};
  table[id]={name:w.update.name,fields,updateTime:'v'+(++serial)};
  } 
} else if(url.includes('/inventoryPhotos/'))result=photos[url.split('/').pop()];
return Promise.resolve(new Response(JSON.stringify(result),{status:200,headers:{'Content-Type':'application/json'}}));
};
})();
</script>"""
source=(root/'index.html').read_text()
html=source.replace('<script src="firebase-config.js?v=4"></script>','<script>window.IO_CONFIG={};</script>').replace('<script src="app.js?v=17"></script>',mock+'<script src="app.js?v=17"></script>')
class Handler(http.server.SimpleHTTPRequestHandler):
 def do_GET(self):
  if self.path=='/preview.html':
   buf=html.encode();self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(buf)
  else: super().do_GET()
 def log_message(self,*args):pass
server=socketserver.TCPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_address[1]}/preview.html'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/tmp/chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(url.rsplit('/',1)[0]) else route.abort())
 errors=[];page.on('pageerror',lambda exc:errors.append(str(exc)))
 page.on('dialog',lambda dialog:dialog.accept())
 page.goto(url)
 page.locator('[data-action="nav-more"]').click()
 page.locator('[data-view="inventory"]').click()
 page.get_by_role('button',name='+ Add item',exact=True).click()
 page.locator('#inv-name').fill('Synthetic shop towels')
 page.locator('#inv-loc').select_option('trailer')
 page.locator('#inv-type').select_option('consumable')
 page.locator('#inv-qty').fill('4')
 page.locator('#inv-min').fill('2')
 assert page.locator('#inv-assignee').input_value()=='david'
 page.get_by_role('button',name='Save item').click()
 page.get_by_role('heading',name='Synthetic shop towels ×4').wait_for()
 page.get_by_role('button',name='Count / QC').click()
 page.locator('#inv-qty').fill('1')
 page.get_by_role('button',name='Record inspection').click()
 page.get_by_role('heading',name='Synthetic shop towels ×1').wait_for()
 page.get_by_role('button',name='Open item').click()
 page.get_by_role('button',name='Request restock').click()
 page.get_by_text('Restock requested',exact=True).wait_for()
 page.locator('#inv-search').fill('not found')
 page.get_by_text('No matching items.').wait_for()
 page.locator('#inv-search').fill('')
 page.screenshot(path='/tmp/iohs-inventory-mobile.png',full_page=True)
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
 page.set_viewport_size({'width':1440,'height':900})
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
 page.screenshot(path='/tmp/iohs-inventory-desktop.png',full_page=True)
 page.evaluate("IOInventory.reset(); IOStore.user={uid:'david',role:'supervisor',name:'Test supervisor'}; IO.boot()")
 page.locator('[data-view="inventory"]').click()
 page.get_by_role('heading',name='Synthetic shop towels ×1').wait_for()
 page.get_by_role('button',name='Open item').click()
 assert page.get_by_role('button',name='Archive item').count()==0
 page.evaluate("IOInventory.reset(); IOStore.user={uid:'field',role:'field'};IO.boot()")
 assert page.locator('[data-view="inventory"]').count()==0
 assert 'Synthetic shop towels' not in page.locator('#view').inner_text()
 assert not errors, errors
 print('PASS: mobile owner menu, supervisor tab, create, count, restock, search, desktop sizing, field access exclusion.')
 browser.close()
server.shutdown()
