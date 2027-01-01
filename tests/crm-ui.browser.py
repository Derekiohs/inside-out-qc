"""Local synthetic CRM browser smoke test; never contacts production."""
from pathlib import Path
import threading, http.server, socketserver, functools, os, re
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
source=(root/'index.html').read_text()
mock=r'''// Test fixture only; no real credentials or live data.
(function(){
 var now=Date.now(), clients=[{id:'c-sample',name:'Example Customer',email:'example@example.invalid',phone:'555-0100',address:'Example neighborhood',createdAt:now,updatedAt:now,reviewRequestedAt:null,_version:'v1'}],leads=[],settings={link:'',_version:null};
 IOStore.init=function(){IOStore.mode='firebase';IOStore.user={uid:'test',role:'owner'};IOStore.jobsReady=true;return Promise.resolve();};
 IOStore.teamDirectory=()=>Promise.resolve([]);
 var inventory=[],purchaseRows=[];
 IOStore.inventory={load:()=>Promise.resolve(clone({items:inventory,truncated:false})),save:r=>Promise.resolve().then(()=>{const id=r.id;const normalized=IOInventoryStore.normalize(r);update(inventory,{...normalized,id,updatedAt:new Date().toISOString()});return id;}),loadPurchases:()=>Promise.resolve(clone({items:purchaseRows,truncated:false})),importPurchases:async rows=>{var imported=0;for(var r of rows){var id=await IOInventoryStore.purchaseId(r);if(!purchaseRows.some(x=>x.id===id)){purchaseRows.push({...r,id,status:'pending',_version:'p1'});imported++;}}return {imported,skipped:rows.length-imported};},review:async(p,status,v)=>{if(status==='verified'){await IOStore.inventory.save({...IOInventoryStore.reviewItem(p,v),id:'purchase_'+p.id});}var r=purchaseRows.find(x=>x.id===p.id);r.status=status;r.reviewNote=v.notes;}};
 function clone(x){return JSON.parse(JSON.stringify(x));}
 function update(a,r){var i=a.findIndex(x=>x.id===r.id);r._version='v'+Date.now();if(i<0)a.push(clone(r));else a[i]=clone(r);return Promise.resolve();}
 IOStore.crm={load:()=>Promise.resolve(clone({clients,leads,settings,truncated:false})),quickLead:(c,l)=>Promise.resolve().then(()=>{if(c)update(clients,c);return update(leads,l)}),createClient:r=>update(clients,r),saveClient:r=>update(clients,r),createLead:r=>update(leads,r),saveLead:r=>update(leads,r),stage:(r,stage)=>update(leads,{...r,stage}),reopen:r=>update(leads,{...r,stage:'qualified'}),archive:(r,archived)=>update(leads,{...r,archived}),saveReviewLink:link=>{settings={link,_version:'v1'};return Promise.resolve()},markReview:r=>update(clients,{...r,reviewRequestedAt:Date.now()})};
})();
'''
html=re.sub(r'<script src="firebase-config\.js\?v=\d+"></script>', '<script>window.IO_CONFIG={};</script>', source)
html=re.sub(r'<script src="app\.js\?v=\d+"></script>', lambda match: '<script>'+mock+'</script>'+match.group(), html)
class Handler(http.server.SimpleHTTPRequestHandler):
 def do_GET(self):
  if self.path=='/preview.html':
   buf=html.encode(); self.send_response(200); self.send_header('Content-Type','text/html');self.send_header('Content-Length',str(len(buf)));self.end_headers();self.wfile.write(buf)
  else: super().do_GET()
 def log_message(self,*args): pass
server=socketserver.TCPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_address[1]}/preview.html'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
 page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(url.rsplit('/',1)[0]) else route.abort())
 errors=[];page.on('pageerror',lambda exc:errors.append(str(exc)))
 page.on('dialog',lambda dialog:dialog.accept())
 page.goto(url)
 # Verify four equal-width owner destinations, no horizontal scrolling, and all
 # former destinations accessible on phone. Data remains synthetic.
 more=page.locator('[data-action="nav-more"]')
 overflow=page.locator('#nav-overflow')
 for width in (320, 375, 390, 430, 768):
  page.set_viewport_size({'width':width,'height':844})
  visible=page.locator('#nav button:visible')
  assert visible.count()==4, (width, visible.count())
  assert all(v.bounding_box()['width']>=44 and v.bounding_box()['height']>=44 for v in visible.all())
  assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), width
  more.click()
  assert overflow.is_visible() and more.get_attribute('aria-expanded')=='true'
  assert overflow.locator('button:visible').count()==6
  assert all(v.bounding_box()['height']>=44 for v in overflow.locator('button').all())
  panel=overflow.bounding_box()
  assert panel['x']>=0 and panel['x']+panel['width']<=width and panel['y']>=0
  page.keyboard.press('Escape')
  assert not overflow.is_visible()
  assert more.get_attribute('aria-expanded')=='false'
 page.set_viewport_size({'width':390,'height':844})
 page.evaluate("window.originalFlags=IOJobs.flags;IOJobs.flags=()=>[{},{}];IO.renderNav()")
 assert more.locator('.badge').inner_text()=='2'
 more.click()
 assert overflow.locator('[data-view="flags"] .badge').inner_text()=='2'
 page.evaluate('IO.renderNav()')
 assert overflow.is_visible()
 page.evaluate('IOJobs.flags=window.originalFlags;IO.renderNav()')
 assert overflow.is_visible()
 page.screenshot(path='/tmp/iohs-nav-menu.png')
 page.locator('#title').click()
 assert not overflow.is_visible()
 page.screenshot(path='/tmp/iohs-nav-closed.png')
 for dest in ('calendar','flags','team','inventory','templates','settings'):
  more.click()
  overflow.locator('[data-view="'+dest+'"]').click()
  assert not overflow.is_visible()
  assert more.get_attribute('class').find('active')>=0
  assert page.locator('#view').get_attribute('data-screen')==dest, (dest,page.locator('#view').get_attribute('data-screen'),errors)
 page.locator('[data-view="overview"]').click()
 page.get_by_role('button',name='+ Quick lead',exact=True).click()
 page.locator('#quick-name').fill('Synthetic phone caller')
 page.locator('#quick-phone').fill('555-0101')
 page.locator('#quick-project').fill('Kitchen inquiry')
 page.locator('#quick-notes').fill('Call back after measuring')
 page.get_by_role('button',name='Save lead',exact=True).click()
 page.get_by_role('heading',name='Kitchen inquiry').wait_for()
 assert 'New inquiry' in page.locator('#view').inner_text()
 page.locator('[data-action="nav"][data-view="crm"]').click()
 page.get_by_role('button',name='+ Quick lead',exact=True).click()
 page.locator('#quick-existing').select_option(label='Synthetic phone caller · 555-0101')
 page.locator('#quick-project').fill('Second inquiry')
 page.get_by_role('button',name='Save lead',exact=True).click()
 page.get_by_role('heading',name='Second inquiry').wait_for()
 page.locator('[data-action="nav"][data-view="crm"]').click()
 page.get_by_text('Estimated opportunity values, not revenue.').wait_for()
 page.get_by_role('button',name='Clients',exact=True).click()
 page.get_by_role('button',name='+ New client',exact=True).click()
 page.locator('#crm-name').fill('Synthetic Mobile Client')
 page.locator('#crm-email').fill('mobile@example.invalid')
 page.locator('#crm-phone').fill('+1 (555) 010-0123')
 page.get_by_role('button',name='Save client',exact=True).click()
 page.get_by_role('heading',name='Synthetic Mobile Client').wait_for()
 assert page.get_by_role('link',name='Call Synthetic Mobile Client').get_attribute('href')=='tel:+15550100123'
 assert page.get_by_role('link',name='Text Synthetic Mobile Client').get_attribute('href')=='sms:+15550100123'
 assert page.get_by_role('link',name='Email Synthetic Mobile Client').get_attribute('href')=='mailto:mobile@example.invalid'
 page.get_by_role('button',name='+ New opportunity',exact=True).click()
 page.locator('#crm-name').fill('Synthetic renovation')
 page.locator('#crm-value').fill('250000')
 page.locator('#crm-follow').fill('2027-01-15')
 page.get_by_role('button',name='Save opportunity',exact=True).click()
 page.get_by_role('heading',name='Synthetic renovation').wait_for()
 page.locator('#crm-stage').select_option('proposal')
 page.get_by_role('button',name='Save stage').click()
 page.get_by_text('Proposal submitted',exact=True).first.wait_for()
 page.get_by_role('button',name='Client profile').click()
 page.get_by_role('button',name='Request Google review').click()
 page.get_by_role('button',name='Configure review link').click()
 page.locator('#crm-review-link').fill('https://g.page/r/SyntheticReview/review')
 page.get_by_role('button',name='Save review link').click()
 page.get_by_text('Review link saved').wait_for()
 page.locator('#back').click()
 page.locator('#crm-review-message').wait_for()
 message=page.locator('#crm-review-message').input_value()
 assert 'Synthetic Mobile Client' in message and 'honest feedback' in message and 'https://g.page/r/SyntheticReview/review' in message
 assert 'Not recorded' in page.locator('#view').inner_text()
 page.get_by_role('button',name='Mark request as sent').click()
 page.wait_for_function("!document.querySelector('#view').innerText.includes('Not recorded')")
 page.locator('[data-action="nav"][data-view="crm"]').click()
 page.get_by_text('Estimated opportunity values, not revenue.').wait_for()
 assert '$250,000' in page.locator('#view').inner_text()
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Mobile horizontal page overflow'
 page.set_viewport_size({'width':1440,'height':900})
 assert not more.is_visible()
 assert page.locator('#nav button:visible').count()==9
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Desktop horizontal page overflow'
 page.locator('[data-view="settings"]').click()
 page.get_by_role('button',name='Check for update').click()
 page.locator('#app-update').wait_for()
 page.evaluate("IOStore.pending=1")
 page.get_by_role('button',name='Refresh app').click()
 page.get_by_text('Wait until pending uploads have finished before refreshing.',exact=True).wait_for()
 assert page.locator('#app-update').is_visible()
 page.evaluate("IOStore.pending=0")
 page.evaluate("IOStore.user={uid:'field',role:'field'}; IOCRMUI.reset();IO.boot()")
 assert page.locator('[data-action="nav"][data-view="crm"]').count()==0
 page.set_viewport_size({'width':320,'height':700})
 assert page.locator('#nav button:visible').count()==4 and not more.count()
 assert not page.locator('[data-view="inventory"]').count()
 assert not page.locator('[data-view="team"]').count()
 page.evaluate("IOStore.user={uid:'supervisor',role:'supervisor'};IO.boot()")
 assert page.locator('#nav button:visible').count()==4 and more.count()==1
 more.click()
 assert overflow.locator('[data-view="inventory"]').is_visible()
 assert overflow.locator('[data-view="settings"]').is_visible()
 overflow.locator('[data-view="inventory"]').click()
 page.get_by_role('button',name='+ Add item',exact=True).click()
 page.locator('#inv-name').fill('Synthetic drill')
 page.locator('#inv-model').fill('EXAMPLE-01')
 page.locator('#inv-truckQty').fill('1')
 page.locator('#inv-truckMin').fill('2')
 page.locator('#inv-trailerQty').fill('3')
 page.locator('#inv-trailerSpot').fill('Shelf A')
 page.get_by_role('button',name='Save item',exact=True).click()
 page.get_by_role('heading',name='Synthetic drill').wait_for()
 assert 'Restock 1' in page.locator('.inv-card').inner_text()
 page.get_by_role('button',name='Transfer',exact=True).click()
 page.locator('#inv-from').select_option('trailer')
 page.locator('#inv-amount').fill('1')
 page.get_by_role('button',name='Confirm transfer',exact=True).click()
 page.get_by_role('heading',name='Synthetic drill').wait_for()
 assert page.locator('.inv-qty strong').all_text_contents()==['2','2']
 assert 'Restock 1' not in page.locator('.inv-card').inner_text()
 page.locator('#inv-search').fill('no match')
 assert not page.locator('.inv-card').is_visible()
 page.locator('#inv-search').fill('')
 assert page.locator('.inv-card').is_visible()
 page.set_viewport_size({'width':390,'height':844})
 page.screenshot(path='/tmp/iohs-inventory-preview.png')
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
 page.get_by_role('button',name='Update counts',exact=True).click()
 page.locator('#inv-truckQty').fill('0')
 page.locator('#inv-trailerQty').fill('0')
 page.get_by_role('button',name='Save item',exact=True).click()
 page.get_by_role('heading',name='Synthetic drill').wait_for()
 page.get_by_role('button',name='Update counts',exact=True).click()
 page.get_by_role('button',name='Archive empty item',exact=True).click()
 page.locator('#inv-filter').wait_for()
 page.locator('#inv-filter').select_option('archived')
 page.get_by_role('heading',name='Synthetic drill').wait_for()
 page.get_by_role('button',name='Restore',exact=True).click()
 page.locator('#inv-filter').wait_for()
 page.locator('#inv-filter').select_option('active')
 page.get_by_role('heading',name='Synthetic drill').wait_for()

 # Purchase CSV flow with synthetic data only; supervisor cannot import.
 page.get_by_role('button',name='Purchased tools · Pending verification').click()
 page.get_by_text('No pending purchases.').wait_for()
 assert page.get_by_role('button',name='Import purchase CSV').count()==0
 page.evaluate("IOStore.user={uid:'test',role:'owner'};IOInventoryUI.reset();IO.boot()")
 more.click()
 overflow.locator('[data-view="inventory"]').click()
 page.get_by_role('button',name='Purchased tools · Pending verification').click()
 page.get_by_role('button',name='Import purchase CSV').click()
 page.locator('#inv-csv').set_input_files({'name':'sample.csv','mimeType':'text/csv','buffer':b'item_name,barcode_or_model,category,historical_purchase_qty,unit,vendor,purchase_date,receipt_reference\nExample purchased drill,EX-PUR-01,power,5,kit,Example,2026-01-01,EX-1\nExample purchased shelf,EX-PUR-02,other,3,shelf,Example,2026-02-01,EX-2'})
 page.get_by_text('2 purchase rows ready').wait_for()
 page.get_by_role('button',name='Import for verification').click()
 page.get_by_role('heading',name='Example purchased drill').wait_for()
 assert page.locator('.inv-review-summary strong').all_text_contents()==['2','0']
 page.evaluate("IOStore.user={uid:'supervisor',role:'supervisor'};IOInventoryUI.reset();IO.boot()")
 more.click()
 overflow.locator('[data-view="inventory"]').click()
 page.get_by_role('button',name='Purchased tools · Pending verification').click()
 page.get_by_role('heading',name='Example purchased drill').wait_for()
 assert page.get_by_role('button',name='Import purchase CSV').count()==0
 page.screenshot(path='/tmp/iohs-purchase-pending.png')
 page.locator('[data-inv-purchase]').filter(has_text='Example purchased drill').get_by_role('button',name='Verify physical count').click()
 assert page.locator('#inv-verifyTrailer').input_value()==''
 page.locator('#inv-verifyTruck').fill('0')
 page.locator('#inv-verifyTrailer').fill('2')
 page.locator('#inv-verifyCondition').select_option('ready')
 page.locator('#inv-verifyTrailerSpot').fill('Shelf A')
 page.screenshot(path='/tmp/iohs-purchase-review.png')
 page.get_by_role('button',name='Confirm and add to inventory').click()
 page.get_by_role('heading',name='Example purchased shelf').wait_for()
 assert page.locator('.inv-review-summary strong').all_text_contents()==['1','1']
 page.get_by_role('button',name='Reviewed',exact=True).click()
 page.get_by_role('heading',name='Example purchased drill').wait_for()
 more.click()
 overflow.locator('[data-view="inventory"]').click()
 page.get_by_role('heading',name='Example purchased drill').wait_for()
 assert page.locator('.inv-card').filter(has_text='Example purchased drill').locator('.inv-qty strong').all_text_contents()==['0','2']
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
 page.evaluate("IOStore.user={uid:'field',role:'field'};IOInventoryUI.reset(); IO.boot()")
 assert page.locator('[data-view="inventory"]').count()==0
 page.evaluate("IO.go('inventory',{}, {root:true})")
 assert 'available to the owner and field supervisor' in page.locator('#view').inner_text()
 assert 'Synthetic drill' not in page.locator('#view').inner_text()
 assert 'Synthetic Mobile Client' not in page.locator('#view').inner_text()
 assert not errors, errors
 print('PASS: mobile + desktop CRM navigation, native call/text/email links, atomic quick lead UI for new/existing caller, create client, create opportunity, stage change, review link configuration, draft creation, manual sent marker, pipeline totals, overflow, role isolation, inventory add/count/transfer/search/archive/restore.')
 browser.close()
server.shutdown()
