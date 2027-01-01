/* Shared truck/trailer inventory UI. All data remains in memory during a verified session. */
(function(root){
  'use strict';
  var IO=root.IO, model=root.IOInventoryStore, esc=IO.esc;
  var state={data:null,error:'',loading:false,saving:false,generation:0,loadedAt:0};
  var purchases={data:null,error:'',loading:false,preview:null};
  var categories={power:'Power tools',hand:'Hand tools',qc:'QC & measuring',safety:'Safety',consumables:'Consumables',other:'Other'};
  var conditions={ready:'Ready',service:'Needs service',damaged:'Damaged'};
  function allowed(){return IOStore.mode==='firebase'&&['owner','supervisor'].includes(IO.role())&&!!IOStore.inventory;}
  function current(){return /^inventory/.test(IO.state.view||'');}
  function reset(){purchases={data:null,error:'',loading:false,preview:null};state={data:null,error:'',loading:false,saving:false,generation:state.generation+1,loadedAt:0};if(current()){var el=document.getElementById('view');if(el)el.innerHTML='';}}
  root.IOInventoryUI={reset:reset,saving:function(){return state.saving;},enter:function(){if(!state.loading&&!state.saving){state.data=null;state.error='';}}};
  function access(){if(!allowed())throw Error('Verified owner or supervisor access is required.');}
  function load(){
    if(!allowed()||state.loading||state.saving)return;
    var g=state.generation;state.loading=true;state.error='';
    Promise.resolve().then(function(){return IOStore.inventory.load();}).then(function(data){
      if(g!==state.generation||!allowed())return;state.data=data;state.loadedAt=Date.now();state.loading=false;
      if(IO.state.view==='inventory')IO.render(true);
    },function(err){
      if(g!==state.generation||!allowed())return;state.data=null;state.loading=false;state.error=err.message||'Inventory is unavailable.';
      if(current())IO.render(true);
    });
  }
  function ensure(){if(allowed()&&!state.data&&!state.loading&&!state.error)load();}
  function gate(){
    if(!allowed())return '<div class="empty">Inventory is available to the owner and field supervisor.</div>';
    if(state.error)return '<div class="card"><b>Inventory unavailable</b><p class="small muted">'+esc(state.error)+'</p>'+btn('Try again','inv-refresh')+'</div>';
    if(!state.data)return '<div class="empty" role="status">Loading inventory…</div>';
    return '';
  }
  function btn(label,action,style,id){return '<button type="button" class="btn '+(style||'')+'" data-action="'+action+'"'+(id?' data-item="'+esc(id)+'"':'')+'>'+esc(label)+'</button>';}
  function fromEl(el){return el.getAttribute('data-item');}
  function item(id){access();var r=state.data?.items.find(function(x){return x.id===id;});if(!r)throw Error('Item not found. Refresh Inventory.');return r;}
  function formValue(id){return document.getElementById(id).value;}
  function input(key,label,value,max,type){return '<label class="f" for="inv-'+key+'">'+esc(label)+'</label><input class="input" id="inv-'+key+'" type="'+(type||'text')+'" maxlength="'+max+'" value="'+esc(value==null?'':value)+'" autocomplete="off"/>';}
  function count(key,label,value){return '<label class="f" for="inv-'+key+'">'+esc(label)+'</label><input class="input" id="inv-'+key+'" type="number" inputmode="numeric" min="0" max="99999" step="1" value="'+esc(value)+'" required/>';}
  function select(key,label,options,value){return '<label class="f" for="inv-'+key+'">'+esc(label)+'</label><select class="input" id="inv-'+key+'">'+Object.keys(options).map(function(k){return '<option value="'+esc(k)+'"'+(k===value?' selected':'')+'>'+esc(options[k])+'</option>';}).join('')+'</select>';}
  function qty(r,loc){return '<div class="inv-qty"><span class="tiny">'+(loc==='truck'?'Truck':'Trailer')+'</span><strong>'+r[loc+'Qty']+'</strong>'+(r[loc+'Min']?'<span class="tiny">Target '+r[loc+'Min']+'</span>':'')+(r[loc+'Spot']?'<span class="tiny">'+esc(r[loc+'Spot'])+'</span>':'')+(r[loc+'Qty']<r[loc+'Min']?'<span class="pill warn">Restock '+(r[loc+'Min']-r[loc+'Qty'])+'</span>':'')+'</div>';}
  function card(r){
    var search=[r.name,r.model,categories[r.category],r.truckSpot,r.trailerSpot].join(' ').toLowerCase();
    return '<article class="card inv-card" data-inv-search="'+esc(search)+'"><div class="spread inv-card-title"><h3>'+esc(r.name)+'</h3><span class="pill '+(r.archived?'':r.condition==='ready'?'done':'warn')+'">'+esc(r.archived?'Archived':conditions[r.condition])+'</span></div>'+
      '<p class="tiny">'+esc(categories[r.category]+(r.model?' · '+r.model:''))+'</p>'+
      '<div class="inv-quantities">'+qty(r,'truck')+qty(r,'trailer')+'</div>'+
      (r.notes?'<p class="small inv-notes">'+esc(r.notes)+'</p>':'')+
      '<p class="tiny">Updated '+esc(r.updatedAt?new Date(r.updatedAt).toLocaleDateString(): 'just now')+'</p>'+
      '<div class="btn-row inv-actions">'+(r.archived?btn('Restore','inv-restore','',r.id):btn('Update counts','inv-edit','primary',r.id)+btn('Transfer','inv-transfer','',r.id))+'</div></article>';
  }
  function location(p){return ['truck','trailer'].includes(p.location)?p.location:'all';}
  function filter(p){return ['attention','archived'].includes(p.filter)?p.filter:'active';}
  function wire(el){
    ensure();var s=el.querySelector('#inv-search'),f=el.querySelector('#inv-filter');
    if(s)s.addEventListener('input',function(){
      var term=s.value.toLowerCase().trim(),n=0;
      el.querySelectorAll('[data-inv-search]').forEach(function(c){c.hidden=!c.dataset.invSearch.includes(term);if(!c.hidden)n++;});
      el.querySelector('#inv-no-results').hidden=n>0;
    });
    if(f)f.addEventListener('change',function(){IO.go('inventory',{location:location(IO.state.params),filter:f.value},{replace:true});});
  }
  IO.views.inventory={title:'Inventory',nav:'inventory',form:true,after:wire,render:function(p){
    var out='<div class="inv-header"><h2>Inventory</h2>'+btn('Refresh','inv-refresh','sm')+'</div>';
    if(gate())return out+gate();
    var loc=location(p),sel=filter(p),all=state.data.items,active=all.filter(function(r){return !r.archived;});
    var rows=all.filter(function(r){
      if(sel==='archived')return r.archived;
      if(r.archived||(sel==='attention'&&!model.needsAttention(r)))return false;
      return loc==='all'||r[loc+'Qty']>0||r[loc+'Min']>0||!!r[loc+'Spot'];
    }).sort(function(a,b){return a.name.localeCompare(b.name);});
    out+='<div class="inv-summary">'+[['Truck items',active.filter(function(r){return r.truckQty>0;}).length],['Trailer items',active.filter(function(r){return r.trailerQty>0;}).length],['Need attention',active.filter(model.needsAttention).length]].map(function(x){return '<div class="inv-stat card"><span class="tiny">'+x[0]+'</span><strong>'+x[1]+'</strong></div>';}).join('')+'</div>'+
      '<div class="seg inv-tabs" aria-label="Inventory location">'+[['all','All'],['truck','Truck'],['trailer','Trailer']].map(function(x){return '<button data-action="inv-location" data-location="'+x[0]+'" aria-pressed="'+(loc===x[0])+'" class="'+(loc===x[0]?'active':'')+'">'+x[1]+'</button>';}).join('')+'</div>'+
      '<div class="inv-purchase-link">'+btn('Purchased tools · Pending verification','inv-purchases','block')+'</div>'+
      '<div class="inv-controls">'+btn('+ Add item','inv-new','primary block')+'<input class="input" id="inv-search" type="search" aria-label="Search inventory" placeholder="Search tools, SKU or location"/>'+
      '<select class="input" id="inv-filter" aria-label="Filter inventory">'+[['active','Active items'],['attention','Needs attention'],['archived','Archived items']].map(function(x){return '<option value="'+x[0]+'"'+(sel===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>'+
      '<p class="tiny inv-sync">Synced '+esc(new Date(state.loadedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}))+' · Online saves only'+(state.data.truncated?' · Partial list (first 1,000 items)':'')+'</p>';
    if(!active.length&&!all.length)out+='<div class="card"><b>Start your inventory</b><p class="small muted">Add a tool or supply and enter the actual counts in the truck and trailer. Nothing has been pre-counted.</p></div>';
    return out+'<div class="inv-grid">'+rows.map(card).join('')+'</div><p id="inv-no-results" class="empty"'+(rows.length?' hidden':'')+'>No matching items.</p>';
  }};
  var blank={name:'',model:'',category:'power',condition:'ready',truckQty:0,trailerQty:0,truckMin:0,trailerMin:0,truckSpot:'',trailerSpot:'',notes:'',archived:false};
  IO.views.inventoryForm={title:'Inventory item',nav:'inventory',form:true,after:ensure,render:function(p){
    if(gate())return gate();var r=p.id?item(p.id):blank;
    return '<h2>'+esc(p.id?r.name:'Add inventory item')+'</h2><form class="card inv-form" onsubmit="return false">'+
      input('name','Item name',r.name,120)+input('model','Model / SKU / serial (optional)',r.model,100)+select('category','Category',categories,r.category)+select('condition','Condition',conditions,r.condition)+
      '<h3>Truck</h3><div class="inv-count-fields"><div>'+count('truckQty','Current quantity',r.truckQty)+'</div><div>'+count('truckMin','Target minimum',r.truckMin)+'</div></div>'+input('truckSpot','Storage location',r.truckSpot,100)+
      '<h3>Trailer</h3><div class="inv-count-fields"><div>'+count('trailerQty','Current quantity',r.trailerQty)+'</div><div>'+count('trailerMin','Target minimum',r.trailerMin)+'</div></div>'+input('trailerSpot','Storage location',r.trailerSpot,100)+
      '<label class="f" for="inv-notes">Notes</label><textarea class="input" id="inv-notes" maxlength="500">'+esc(r.notes)+'</textarea>'+
      '<p class="small muted">Enter verified quantities. Set minimums to zero if no replenishment target is needed.</p>'+btn('Save item','inv-save','primary block')+
      (p.id&&!r.truckQty&&!r.trailerQty?btn('Archive empty item','inv-archive','block',r.id):'')+'</form>';
  }};
  IO.views.inventoryTransfer={title:'Transfer inventory',nav:'inventory',form:true,after:ensure,render:function(p){
    if(gate())return gate();var r=item(p.id),source=r.trailerQty?'trailer':'truck';
    return '<h2>'+esc(r.name)+'</h2><div class="card inv-form"><div class="inv-quantities">'+qty(r,'truck')+qty(r,'trailer')+'</div>'+
      select('from','Move from',{truck:'Truck → Trailer',trailer:'Trailer → Truck'},source)+count('amount','Quantity to move',1)+
      '<p class="small muted">Both locations update together. Total quantity stays the same.</p>'+btn('Confirm transfer','inv-save-transfer','primary block')+'</div>';
  }};
  function canSave(){access();if(!navigator.onLine)throw Error('Connect to the internet to save inventory.');if(state.saving)throw Error('An inventory save is already in progress.');}
  async function save(el,r){
    canSave();model.normalize(r);
    var generation=state.generation,view=IO.state.view,params=IO.state.params;
    state.saving=true;el.disabled=true;
    try{await IOStore.inventory.save(r);}
    catch(e){if(generation===state.generation){el.disabled=false;IO.toast(e.message||'Save failed. Refresh before retrying.',true);}return;}
    finally{if(generation===state.generation)state.saving=false;}
    if(generation!==state.generation||!allowed())return;
    state.data=null;state.error='';state.loadedAt=0;
    IO.toast('Inventory saved');
    if(IO.state.view===view&&IO.state.params===params)IO.go('inventory',params.returnTo||{},{root:true});
    else if(IO.state.view==='inventory')IO.render(true);
  }
  // Purchase review is deliberately isolated from stock loading and count editing.
  function purchaseLoad(){
    if(!allowed()||purchases.loading||purchases.data||purchases.error||state.saving)return;
    var g=state.generation;purchases.loading=true;
    Promise.resolve().then(()=>IOStore.inventory.loadPurchases()).then(function(data){
      if(g!==state.generation||!allowed())return;purchases.data=data;purchases.loading=false;
      if(IO.state.view==='inventoryPurchases')IO.render(true);
    },function(e){if(g!==state.generation||!allowed())return;purchases.loading=false;purchases.error=e.message||'Purchases unavailable.';
      if(IO.state.view==='inventoryPurchases')IO.render(true);});
  }
  function pendingItem(id){access();var r=purchases.data?.items.find(x=>x.id===id&&x.status==='pending');if(!r)throw Error('Purchase is no longer pending. Refresh.');return r;}
  function purchaseCard(r){
    var search=[r.name,r.model,r.vendor,r.receipt].join(' ').toLowerCase();
    return '<article class="card inv-card" data-inv-purchase="'+esc(search)+'"><div class="spread inv-card-title"><h3>'+esc(r.name)+'</h3><span class="pill '+(r.status==='pending'?'warn':'done')+'">'+esc(r.status==='pending'?'Pending':r.status==='verified'?'Verified':r.status==='not_found'?'Not found':'Already recorded')+'</span></div>'+
      '<p class="tiny">'+esc(r.vendor+' · '+r.date+' · '+r.model)+'</p><div class="inv-purchased"><strong>'+r.purchasedQty+'</strong> '+esc(r.unit)+'(s) purchased <span class="tiny">Historical count</span></div>'+
      (r.status==='pending'?btn('Verify physical count','inv-verify','primary block',r.id):'<p class="small">'+esc(r.reviewNote||'Physical count recorded')+'</p>')+'</article>';
  }
  IO.views.inventoryPurchases={title:'Purchased tools',nav:'inventory',form:true,after:function(el){
    purchaseLoad();var search=el.querySelector('#inv-purchase-search');if(search)search.addEventListener('input',function(){var q=search.value.toLowerCase().trim();el.querySelectorAll('[data-inv-purchase]').forEach(c=>c.hidden=!c.dataset.invPurchase.includes(q));});
  },render:function(p){
    if(!allowed())return '<div class="empty">Inventory is available to the owner and field supervisor.</div>';
    var out='<div class="inv-header"><h2>Purchased tools</h2>'+btn('Refresh','inv-purchase-refresh','sm')+'</div><p class="small muted">Historical purchases are not stock until you physically verify them.</p>';
    if(purchases.error)return out+'<div class="card"><b>Purchase review unavailable</b><p class="small">'+esc(purchases.error)+'</p></div>';
    if(!purchases.data)return out+'<p class="empty" role="status">Loading purchases…</p>';
    var all=purchases.data.items,pending=all.filter(r=>r.status==='pending'),closed=all.filter(r=>r.status!=='pending'),done=p.reviewed===true;
    out+='<div class="inv-summary inv-review-summary"><div class="inv-stat card"><span class="tiny">Pending verification</span><strong>'+pending.length+'</strong></div><div class="inv-stat card"><span class="tiny">Reviewed</span><strong>'+closed.length+'</strong></div></div>'+
      '<div class="seg inv-tabs" aria-label="Purchase status"><button data-action="inv-purchase-filter" data-reviewed="false" aria-pressed="'+!done+'" class="'+(!done?'active':'')+'">Pending</button><button data-action="inv-purchase-filter" data-reviewed="true" aria-pressed="'+done+'" class="'+(done?'active':'')+'">Reviewed</button></div>'+
      (IO.role()==='owner'?'<div class="inv-purchase-link">'+btn('Import purchase CSV','inv-import-open','block')+'</div>':'')+
      (purchases.data.truncated?'<p class="small">Partial list; refresh before importing.</p>':'')+
      '<input class="input" id="inv-purchase-search" type="search" placeholder="Search purchased tools" aria-label="Search purchased tools"/>';
    var rows=(done?closed:pending).slice().sort((a,b)=>a.name.localeCompare(b.name));
    return out+'<div class="inv-grid inv-purchase-list">'+rows.map(purchaseCard).join('')+'</div>'+(rows.length?'':'<p class="empty">No '+(done?'reviewed':'pending')+' purchases.</p>');
  }};
  IO.views.inventoryImport={title:'Import purchases',nav:'inventory',form:true,after:function(el){
    var file=el.querySelector('#inv-csv');if(file)file.addEventListener('change',async function(){
      var g=state.generation,selected=file.files[0];if(!selected)return;
      try{if(selected.size>1000000)throw Error('CSV must be under 1 MB.');var rows=model.csvRows(await selected.text());
        if(g!==state.generation||IO.state.view!=='inventoryImport')return;purchases.preview=rows;IO.render(true);
      }catch(e){if(g===state.generation){purchases.preview=null;IO.toast(e.message,true);}}
    });
  },render:function(){
    if(!allowed()||IO.role()!=='owner')return '<p class="empty">Only the owner can import purchases.</p>';
    var preview=purchases.preview;
    return '<h2>Import purchase CSV</h2><div class="card inv-form"><p class="small">Select a prepared purchase CSV. Only item, model, category, vendor, date, receipt reference, purchased quantity and unit are imported. Re-importing the same receipt/item skips duplicates.</p><label class="f" for="inv-csv">Purchase CSV</label><input id="inv-csv" class="input" type="file" accept=".csv,text/csv"/>'+
      (preview?'<h3>'+preview.length+' purchase rows ready</h3><p class="small">No confirmed stock counts will be changed.</p>'+btn('Import for verification','inv-import-save','primary block'):'')+'</div>';
  }};
  IO.views.inventoryVerify={title:'Verify purchase',nav:'inventory',form:true,render:function(p){
    if(!allowed())return '<p class="empty">Inventory is available to the owner and field supervisor.</p>';
    var r=pendingItem(p.id),matches=state.data?.items.filter(x=>model.matchesPurchase(r,x))||[],related=purchases.data.items.filter(x=>x.model.toLowerCase()===r.model.toLowerCase());
    return '<h2>'+esc(r.name)+'</h2><div class="card inv-form"><p class="small">'+esc(r.vendor+' · '+r.date+' · '+r.model)+'</p><div class="inv-purchased"><strong>'+r.purchasedQty+'</strong> '+esc(r.unit)+'(s) purchased <span class="tiny">Not a current count</span></div>'+
      (related.length>1?'<p class="small">There are '+related.length+' receipt lines for this model ('+related.reduce((n,x)=>n+x.purchasedQty,0)+' historically purchased). Count all physical units once. Review the remaining receipt lines as already recorded after checking the inventory.</p>':'')+
      (matches.length?'<p class="small">Matching inventory already exists: '+esc(matches.map(x=>x.name).join(', '))+'. Check its physical count first; do not create a duplicate.</p>':'')+
      '<h3>Physical count</h3><div class="inv-count-fields"><div>'+count('verifyTruck','Truck quantity','')+'</div><div>'+count('verifyTrailer','Trailer quantity','')+'</div></div>'+select('verifyCondition','Condition',Object.assign({'':'Choose condition'},conditions),'')+
      input('verifyTruckSpot','Truck storage (optional)','',100)+input('verifyTrailerSpot','Trailer storage (optional)','',100)+
      '<label class="f" for="inv-reviewNote">Review note</label><textarea class="input" id="inv-reviewNote" maxlength="300" placeholder="Required if not found or already recorded"></textarea>'+
      (matches.length?'':btn('Confirm and add to inventory','inv-review-confirm','primary block'))+
      btn('Not found','inv-review-not-found','block')+btn('Already recorded','inv-review-existing','block')+'</div>';
  }};
  function purchaseReturn(){purchases.data=null;purchases.error='';state.data=null;state.error='';IO.go('inventoryPurchases',{},{root:true});}
  async function purchaseSave(el,op){
    canSave();var g=state.generation;state.saving=true;el.disabled=true;
    try{var result=await op();if(g!==state.generation||!allowed())return;state.saving=false;el.disabled=false;purchaseReturn();IO.toast(result||'Purchase reviewed');}
    catch(e){if(g===state.generation){el.disabled=false;IO.toast(e.message||'Purchase request failed. Refresh before retrying.',true);}}
    finally{if(g===state.generation)state.saving=false;}
  }
  IO.actions['inv-purchases']=function(){access();purchases.data=null;purchases.error='';IO.go('inventoryPurchases',{},{root:true});};
  IO.actions['inv-purchase-refresh']=function(){access();if(state.saving||purchases.loading)return;purchases.data=null;purchases.error='';IO.go('inventoryPurchases',IO.state.params,{replace:true});};
  IO.actions['inv-purchase-filter']=function(el){access();IO.go('inventoryPurchases',{reviewed:el.dataset.reviewed==='true'},{replace:true});};
  IO.actions['inv-import-open']=function(){access();if(IO.role()!=='owner')throw Error('Only the owner can import purchases.');purchases.preview=null;IO.go('inventoryImport',{});};
  IO.actions['inv-import-save']=function(el){if(IO.role()!=='owner'||!purchases.preview)throw Error('Select a CSV first.');return purchaseSave(el,async()=>{var r=await IOStore.inventory.importPurchases(purchases.preview);purchases.preview=null;return r.imported+' imported · '+r.skipped+' duplicates skipped';});};
  IO.actions['inv-verify']=function(el){var r=pendingItem(fromEl(el));IO.go('inventoryVerify',{id:r.id});};
  function reviewAction(el,status){
    var r=pendingItem(IO.state.params.id),v={notes:formValue('inv-reviewNote')};
    if(status==='verified'){v.truckQty=formValue('inv-verifyTruck');v.trailerQty=formValue('inv-verifyTrailer');v.condition=formValue('inv-verifyCondition');v.truckSpot=formValue('inv-verifyTruckSpot');v.trailerSpot=formValue('inv-verifyTrailerSpot');model.reviewItem(r,v);}
    return purchaseSave(el,()=>IOStore.inventory.review(r,status,v));
  }
  IO.actions['inv-review-confirm']=el=>reviewAction(el,'verified');
  IO.actions['inv-review-not-found']=el=>reviewAction(el,'not_found');
  IO.actions['inv-review-existing']=el=>reviewAction(el,'already_recorded');
  IO.actions['inv-refresh']=function(){access();if(state.saving)return;state.data=null;state.error='';IO.go('inventory',IO.state.view==='inventory'?IO.state.params:{},{root:true});};
  IO.actions['inv-location']=function(el){access();IO.go('inventory',{location:el.getAttribute('data-location'),filter:filter(IO.state.params)},{replace:true});};
  IO.actions['inv-new']=function(){access();IO.go('inventoryForm',{newId:model.newId(),returnTo:IO.state.params});};
  IO.actions['inv-edit']=function(el){var r=item(fromEl(el));if(!r.archived)IO.go('inventoryForm',{id:r.id,returnTo:IO.state.params});};
  IO.actions['inv-transfer']=function(el){var r=item(fromEl(el));if(!r.archived)IO.go('inventoryTransfer',{id:r.id,returnTo:IO.state.params});};
  IO.actions['inv-save']=function(el){
    var p=IO.state.params,r=p.id?item(p.id):Object.assign({},blank,{id:p.newId});
    var values={};['name','model','category','condition','truckQty','truckMin','truckSpot','trailerQty','trailerMin','trailerSpot','notes'].forEach(function(k){values[k]=formValue('inv-'+k);});
    return save(el,Object.assign({},r,values));
  };
  IO.actions['inv-save-transfer']=function(el){return save(el,model.transfer(item(IO.state.params.id),formValue('inv-from'),formValue('inv-amount')));};
  IO.actions['inv-archive']=function(el){var r=item(fromEl(el));if(root.confirm('Archive this empty item? It can be restored later.'))return save(el,Object.assign({},r,{archived:true}));};
  IO.actions['inv-restore']=function(el){return save(el,Object.assign({},item(fromEl(el)),{archived:false}));};
})(window);
