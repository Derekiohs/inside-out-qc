/* IOHS Inventory. Uses the verified staff session; no local storage, no extra
   services. Small photos are stored separately to keep list queries light.
   Item IDs and assignments are immutable; owner can archive, supervisors edit
   their assigned records. All writes use optimistic preconditions. */
(function(root){
  'use strict';
  var IO=root.IO, esc=IO.esc, store=root.IOStore;
  var LOC={truck:'Work truck',trailer:'Trailer'}, TYPE={tool:'Tool',equipment:'Equipment',consumable:'Consumable',safety:'Safety / PPE'},
    COND={good:'Good',damaged:'Damaged',missing:'Missing',service:'Needs service'};
  var state={generation:0,rows:null,staff:[],loading:false,error:'',location:'all',filter:'all',search:'',truncated:false,busy:false};
  function allowed(){return store.mode==='firebase'&&['owner','supervisor'].indexOf(IO.role())>=0&&!!store.inventorySession;}
  function owner(){return IO.role()==='owner';}
  function current(){return /^inventory/.test(IO.state.view||'');}
  function reset(){state={generation:state.generation+1,rows:null,staff:[],loading:false,error:'',location:'all',filter:'all',search:'',truncated:false,busy:false};if(current()){var e=document.getElementById('view');if(e)e.innerHTML='';}}
  root.IOInventory={reset:reset};
  function session(){var s=store.inventorySession();if(!s||!s.valid())throw Error('Sign in with an active project manager or supervisor account.');return s;}
  function safeId(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v))throw Error('Invalid inventory identifier.');return v;}
  function base(s){return 'projects/'+safeId(s.projectId)+'/databases/(default)/documents';}
  function send(s,suffix,method,body){
    return Promise.resolve().then(function(){if(!s.valid())throw Error('Staff session changed.');return s.getToken();}).then(function(token){
      if(!s.valid())throw Error('Staff session changed.');
      var opts={method:method||'GET',cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token}};
      if(body){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
      return root.fetch('https://firestore.googleapis.com/v1/'+base(s)+suffix,opts);
    }).then(function(res){if(!s.valid())throw Error('Staff session changed.');if(!res.ok){
      if(res.status===401||res.status===403)throw Error('Inventory access is unavailable. Verify staff access and inventory rules.');
      if(res.status===409||res.status===412)throw Error('This inventory item changed on another device. Refresh and try again.');
      throw Error('Inventory request could not be confirmed ('+res.status+'). Refresh before retrying.');
    }return res.json();}).then(function(data){if(!s.valid())throw Error('Staff session changed.');return data;});
  }
  function encode(v){if(v===null)return {nullValue:null};if(typeof v==='string')return {stringValue:v};if(typeof v==='boolean')return {booleanValue:v};if(Number.isSafeInteger(v))return {integerValue:String(v)};throw Error('Invalid inventory field.');}
  function fields(data){var f={};Object.keys(data).forEach(function(k){f[k]=encode(data[k]);});return f;}
  function decode(d){var v={id:safeId(d.name.split('/').pop()),_version:d.updateTime};Object.keys(d.fields||{}).forEach(function(k){var x=d.fields[k];v[k]='stringValue'in x?x.stringValue:'integerValue'in x?Number(x.integerValue):'booleanValue'in x?x.booleanValue:'timestampValue'in x?x.timestampValue:null;});return v;}
  function query(s){
    var q={from:[{collectionId:'inventoryItems'}],orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:501};
    if(s.role!=='owner')q.where={fieldFilter:{field:{fieldPath:'assignedUid'},op:'EQUAL',value:{stringValue:s.uid}}};
    return send(s,':runQuery','POST',{structuredQuery:q}).then(function(result){
      var rows=result.filter(function(x){return x.document;}).map(function(x){return decode(x.document);});
      return {rows:rows.slice(0,500),truncated:rows.length>500};
    });
  }
  function write(s,path,id,data,version,transforms){
    var f=fields(data), w={update:{name:base(s)+'/'+path+'/'+safeId(id),fields:f},
      updateTransforms:transforms.map(function(k){return {fieldPath:k,setToServerValue:'REQUEST_TIME'};})};
    if(version){w.currentDocument={updateTime:version};w.updateMask={fieldPaths:Object.keys(f)};}else if(version===null){w.currentDocument={exists:false};}
    return w;
  }
  function commit(s,writes){return send(s,':commit','POST',{writes:writes});}
  function reload(){
    if(!allowed()||state.loading)return Promise.resolve();
    var g=state.generation,s=session();state.loading=true;state.error='';
    return Promise.all([query(s),s.role==='owner'?store.staffMembers():Promise.resolve([])]).then(function(x){
      if(g!==state.generation||!s.valid())return;
      state.rows=x[0].rows;state.truncated=x[0].truncated;state.staff=x[1].filter(function(m){return m.role==='supervisor';});state.loading=false;
      if(current()&&IO.state.view==='inventory')IO.render(true);
    },function(e){if(g!==state.generation||!allowed())return;state.rows=null;state.staff=[];state.loading=false;state.error=e.message||'Inventory could not load.';if(IO.state.view==='inventory')IO.render(true);});
  }
  function ensure(){if(allowed()&&!state.rows&&!state.error&&!state.loading)reload();}
  function find(id){return (state.rows||[]).find(function(r){return r.id===id;});}
  function must(id){var r=find(safeId(id));if(!r)throw Error('Inventory item not found. Refresh inventory.');return r;}
  function nameOf(uid){if(store.user&&uid===store.user.uid)return store.user.name||'My inventory';var m=state.staff.find(function(a){return a.uid===uid;});return m?m.name:'Former or unavailable staff';}
  function due(r){return !r.lastCheckedAt||Date.now()-Date.parse(r.lastCheckedAt)>=30*86400000;}
  function low(r){return r.type==='consumable'&&r.qty<=r.minQty;}
  function issues(r){return r.condition!=='good'||r.replenishment||low(r);}
  function fmt(date){return date?new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'Not counted';}
  function btn(label,action,attrs,style){return '<button type="button" class="btn '+(style||'')+'" data-action="'+action+'"'+Object.keys(attrs||{}).map(function(k){return ' data-'+k+'="'+esc(attrs[k])+'"';}).join('')+'>'+esc(label)+'</button>';}
  function val(id){return document.getElementById(id).value;}
  function options(obj,v){return Object.keys(obj).map(function(k){return '<option value="'+esc(k)+'"'+(k===v?' selected':'')+'>'+esc(obj[k])+'</option>';}).join('');}
  function select(label,id,obj,v){return '<label class="f" for="'+id+'">'+esc(label)+'</label><select class="input" id="'+id+'">'+options(obj,v)+'</select>';}
  function input(label,id,value,max,type){return '<label class="f" for="'+id+'">'+esc(label)+'</label><input class="input" id="'+id+'" '+(type==='number'?'type="number" min="0" max="9999" step="1" inputmode="numeric"':'maxlength="'+max+'"')+' value="'+esc(value)+'">';}
  function text(label,id,value,max){return '<label class="f" for="'+id+'">'+esc(label)+'</label><textarea class="input" id="'+id+'" maxlength="'+max+'">'+esc(value)+'</textarea>';}
  function card(r){
    var tag=r.archived?'Archived':r.condition!=='good'?COND[r.condition]:r.replenishment?'Restock requested':low(r)?'Low stock':'Good';
    return '<article class="card inv-item"><div class="spread inv-item-top"><span class="small muted">'+esc(TYPE[r.type])+' · '+esc(LOC[r.location])+'</span><span class="pill '+(issues(r)?'warn':'done')+'">'+esc(tag)+'</span></div><h3>'+esc(r.name)+' <span class="inv-qty">×'+esc(r.qty)+'</span></h3>'+
      '<p class="small muted">'+esc(owner()?nameOf(r.assignedUid)+' · ':'')+'Last count: '+esc(fmt(r.lastCheckedAt))+(due(r)&&!r.archived?' · Due':'')+'</p>'+
      (r.serial?'<p class="tiny">Serial: '+esc(r.serial)+'</p>':'')+
      '<div class="btn-row">'+btn('Open item','inv-open',{id:r.id})+(!r.archived?btn('Count / QC','inv-check',{id:r.id},'primary'):'')+'</div></article>';
  }
  function visible(r){
    var filter=state.filter, q=state.search.toLowerCase().trim();
    return (filter==='archived'?r.archived:!r.archived)&&(state.location==='all'||r.location===state.location)&&
      (filter==='issue'?issues(r):filter==='due'?due(r):true)&&(!q||[r.name,r.serial,TYPE[r.type],nameOf(r.assignedUid)].join(' ').toLowerCase().includes(q));
  }
  function updateList(){var list=document.getElementById('inv-list');if(!list||!state.rows)return;var rows=state.rows.filter(visible).sort(function(a,b){return Number(issues(b))-Number(issues(a))||a.name.localeCompare(b.name);});list.innerHTML=rows.length?rows.map(card).join(''):'<div class="empty">No matching items.</div>';}
  IO.views.inventory={title:'Inventory',nav:'inventory',form:true,render:function(){
    if(!allowed())return '<div class="empty">Inventory requires an active manager or supervisor connection.</div>';
    if(state.error)return '<div class="card"><b>Inventory unavailable</b><p class="small muted">'+esc(state.error)+'</p>'+btn('Try again','inv-refresh')+'</div>';
    if(!state.rows)return '<div class="empty" role="status">Loading inventory…</div>';
    var live=state.rows.filter(function(r){return !r.archived;}), trouble=live.filter(issues).length, toCount=live.filter(due).length;
    return '<section class="inv-head"><div><h2>Truck &amp; trailer inventory</h2><p class="small muted">'+(owner()?'Company equipment, condition and replenishment':'Your assigned equipment and monthly counts')+'</p></div><div class="btn-row">'+btn('Refresh','inv-refresh')+btn('+ Add item','inv-new',{},'primary')+'</div></section>'+
      '<div class="inv-metrics"><div class="card"><span class="small muted">Active items</span><strong>'+live.length+'</strong></div><div class="card"><span class="small muted">Need attention</span><strong>'+trouble+'</strong></div><div class="card"><span class="small muted">Count due</span><strong>'+toCount+'</strong></div></div>'+
      '<div class="card inv-filters"><label class="f" for="inv-search">Find an item</label><input class="input" id="inv-search" placeholder="Name, serial, category…" value="'+esc(state.search)+'">'+select('Location','inv-location',Object.assign({all:'All locations'},LOC),state.location)+select('Show','inv-filter',{all:'Active items',issue:'Needs attention',due:'Count due',archived:'Archived'},state.filter)+'</div>'+
      (state.truncated?'<p class="small muted">Showing the first 500 items. Ask the administrator if more are needed.</p>':'')+'<div id="inv-list" class="inv-list"></div>';
  },after:function(el){ensure();if(!state.rows)return;updateList();var q=el.querySelector('#inv-search'),l=el.querySelector('#inv-location'),f=el.querySelector('#inv-filter');q.oninput=function(){state.search=q.value;updateList();};l.onchange=function(){state.location=l.value;updateList();};f.onchange=function(){state.filter=f.value;updateList();};}};
  function formPhoto(r){return '<label class="f" for="inv-photo">Equipment photo (optional)</label><input class="input" id="inv-photo" type="file" accept="image/*" capture="environment">'+(r&&r.hasPhoto?'<p class="small muted">Existing photo retained unless you select a new one.</p>':'');}
  IO.views.inventoryForm={title:'Inventory item',nav:'inventory',form:true,render:function(p){
    if(!allowed()||!state.rows)return '<div class="empty">Return to inventory and refresh.</div>';
    var r=p.id?must(p.id):{name:'',location:state.location==='trailer'?'trailer':'truck',type:'tool',qty:1,minQty:0,condition:'good',serial:'',notes:'',assignedUid:store.user.uid,replenishment:false};
    if(r.archived)return '<div class="empty">Restore this item before editing.</div>';
    var staff={};staff[store.user.uid]='My inventory';state.staff.forEach(function(a){staff[a.uid]=a.name;});
    if(owner()&&!p.id&&state.staff.length===1)r.assignedUid=state.staff[0].uid;
    return '<div class="card inv-form"><h2>'+esc(p.id?'Edit item':'Add equipment')+'</h2>'+
      (owner()&&!p.id?select('Assigned to','inv-assignee',staff,r.assignedUid):'<p class="small muted">Assigned to '+esc(nameOf(r.assignedUid))+'</p>')+
      input('Item name','inv-name',r.name,120)+select('Location','inv-loc',LOC,r.location)+select('Category','inv-type',TYPE,r.type)+
      '<div class="inv-pair">'+input('Quantity','inv-qty',r.qty,4,'number')+input('Minimum stock (consumables)','inv-min',r.minQty,4,'number')+'</div>'+
      select('Condition','inv-cond',COND,r.condition)+input('Serial / asset number','inv-serial',r.serial,120)+text('Notes','inv-notes',r.notes,1000)+formPhoto(r)+
      '<div class="btn-row" style="margin-top:18px">'+btn('Cancel','back')+btn('Save item','inv-save',p.id?{id:r.id}:{},'primary')+'</div></div>';
  }};
  IO.views.inventoryDetail={title:'Equipment details',nav:'inventory',form:true,render:function(p){
    if(!allowed())return '<div class="empty">Inventory access required.</div>';var r=must(p.id);
    return '<div class="card inv-form"><div class="spread"><span class="pill '+(issues(r)?'warn':'done')+'">'+esc(r.archived?'Archived':COND[r.condition])+'</span><span class="small muted">'+esc(LOC[r.location])+'</span></div><h2>'+esc(r.name)+'</h2><p class="small muted">'+esc(TYPE[r.type])+' · '+esc(nameOf(r.assignedUid))+'</p>'+
      '<div class="inv-pair"><div><span class="small muted">Quantity</span><h3>'+esc(r.qty)+'</h3></div><div><span class="small muted">Last count</span><h3>'+esc(fmt(r.lastCheckedAt))+'</h3></div></div>'+
      (r.serial?'<p><b>Serial:</b> '+esc(r.serial)+'</p>':'')+(r.notes?'<p><b>Notes:</b> '+esc(r.notes)+'</p>':'')+
      (r.hasPhoto?'<div id="inv-photo-view" class="inv-photo-view"><p class="small muted">Loading photo…</p></div>':'')+
      (r.archived?(owner()?btn('Restore item','inv-archive',{id:r.id},'primary'):''):'<div class="btn-row">'+btn('Edit','inv-edit',{id:r.id})+btn('Count / QC','inv-check',{id:r.id},'primary')+'</div>'+
      (r.type==='consumable'?'<div class="btn-row" style="margin-top:10px">'+btn(r.replenishment?'Clear restock request':'Request restock','inv-restock',{id:r.id})+'</div>':'')+
      (owner()?'<div style="margin-top:18px">'+btn('Archive item','inv-archive',{id:r.id},'danger')+'</div>':''))+'</div>';
  },after:function(el,p){if(!allowed())return;var r=find(p.id),target=el.querySelector('#inv-photo-view');if(!r||!target)return;var s=session();send(s,'/inventoryPhotos/'+safeId(r.id)).then(function(doc){
    if(!s.valid()||IO.state.view!=='inventoryDetail'||IO.state.params.id!==r.id||!target.isConnected)return;
    var f=doc.fields&&doc.fields.jpeg&&doc.fields.jpeg.stringValue;
    if(typeof f!=='string'||f.length>160000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(f))throw Error('Invalid photo.');
    var img=document.createElement('img');img.alt='Equipment photo';img.src=f;target.replaceChildren(img);
  }).catch(function(){if(s.valid()&&target.isConnected)target.textContent='Photo could not be loaded.';});}};
  IO.views.inventoryCheck={title:'Item count',nav:'inventory',form:true,render:function(p){
    if(!allowed())return '<div class="empty">Inventory access required.</div>';var r=must(p.id);if(r.archived)return '<div class="empty">Archived item.</div>';
    return '<div class="card inv-form"><h2>'+esc(r.name)+'</h2><p class="small muted">Record actual quantity and condition. No approval is needed.</p>'+input('Actual quantity','inv-qty',r.qty,4,'number')+select('Condition','inv-cond',COND,r.condition)+text('Condition / count notes','inv-notes',r.notes,1000)+
      '<div class="btn-row" style="margin-top:16px">'+btn('Cancel','back')+btn('Record inspection','inv-save-check',{id:r.id},'primary')+'</div></div>';
  }};
  function clean(v,max,required){v=String(v||'').trim();if(v.length>max||required&&!v)throw Error(required?'Enter a valid item name.':'Text is too long.');return v;}
  function qty(id){var v=val(id);if(!/^\d{1,4}$/.test(v)||Number(v)>9999)throw Error('Enter a whole quantity from 0 to 9,999.');return Number(v);}
  function enumValue(v,values){if(!Object.prototype.hasOwnProperty.call(values,v))throw Error('Choose a valid option.');return v;}
  function photo(file){
    if(!file)return Promise.resolve(null);
    if(file.size>25*1024*1024)return Promise.reject(Error('Choose a photo under 25 MB.'));
    return new Promise(function(resolve,reject){
      var url=URL.createObjectURL(file),img=new Image();
      img.onerror=function(){URL.revokeObjectURL(url);reject(Error('Choose a JPEG or PNG photo.'));};
      img.onload=function(){URL.revokeObjectURL(url);try{
        var ratio=Math.min(1,640/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*ratio));c.height=Math.max(1,Math.round(img.height*ratio));
        var ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
        var data=c.toDataURL('image/jpeg',0.7);if(data.length>160000)data=c.toDataURL('image/jpeg',0.4);
        if(data.length>160000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data))throw Error('Photo too large; use a smaller image.');
        resolve(data);
      }catch(e){reject(e);}};img.src=url;
    });
  }
  function saved(s,el,work){
    if(state.busy)return Promise.resolve();state.busy=true;el.disabled=true;
    var g=state.generation;return Promise.resolve().then(work).then(function(){
      if(!s.valid()||g!==state.generation)return;
      IO.toast('Inventory saved');state.rows=null;state.error='';state.loading=false;
      IO.go('inventory',{}, {root:true});return reload();
    },function(e){if(s.valid()&&g===state.generation)IO.toast(e.message||'Unable to save inventory.',true);}).finally(function(){if(g===state.generation){state.busy=false;el.disabled=false;}});
  }
  IO.actions['inv-refresh']=function(){if(!allowed())return;state.error='';state.rows=null;IO.render(true);return reload();};
  IO.actions['inv-new']=function(){if(allowed()&&state.rows)IO.go('inventoryForm',{});};
  IO.actions['inv-open']=function(el){if(allowed())IO.go('inventoryDetail',{id:must(el.dataset.id).id});};
  IO.actions['inv-edit']=function(el){if(allowed())IO.go('inventoryForm',{id:must(el.dataset.id).id});};
  IO.actions['inv-check']=function(el){if(allowed())IO.go('inventoryCheck',{id:must(el.dataset.id).id});};
  IO.actions['inv-save']=function(el){
    var s=session(),r=el.dataset.id?must(el.dataset.id):null,id=r?r.id:store.newId('inv');
    var d={name:clean(val('inv-name'),120,true),location:enumValue(val('inv-loc'),LOC),type:enumValue(val('inv-type'),TYPE),qty:qty('inv-qty'),minQty:qty('inv-min'),condition:enumValue(val('inv-cond'),COND),serial:clean(val('inv-serial'),120),notes:clean(val('inv-notes'),1000),updatedBy:s.uid,hasPhoto:!!(r&&r.hasPhoto)};
    if(d.type!=='consumable')d.minQty=0;
    var transforms=['updatedAt'];
    if(!r){d.assignedUid=owner()?safeId(val('inv-assignee')):s.uid;if(d.assignedUid!==s.uid&&!state.staff.some(function(m){return m.uid===d.assignedUid;}))throw Error('Select active supervisor.');
      Object.assign(d,{createdBy:s.uid,archived:false,replenishment:false,lastCheckedAt:null,checkedBy:''});transforms.push('createdAt');}
    else if(r.type==='consumable'&&d.type!=='consumable')d.replenishment=false;
    if(r&&r.archived)throw Error('Restore item first.');
    var file=document.getElementById('inv-photo').files[0];
    return saved(s,el,function(){return photo(file).then(function(jpeg){
      if(jpeg)d.hasPhoto=true;var writes=[write(s,'inventoryItems',id,d,r?r._version:null,transforms)];
      if(jpeg)writes.push(write(s,'inventoryPhotos',id,{jpeg:jpeg},undefined,['updatedAt']));
      return commit(s,writes);
    });});
  };
  IO.actions['inv-save-check']=function(el){var s=session(),r=must(el.dataset.id);if(r.archived)throw Error('Archived item.');
    var d={qty:qty('inv-qty'),condition:enumValue(val('inv-cond'),COND),notes:clean(val('inv-notes'),1000),checkedBy:s.uid,updatedBy:s.uid};
    return saved(s,el,function(){return commit(s,[write(s,'inventoryItems',r.id,d,r._version,['lastCheckedAt','updatedAt'])]);});};
  IO.actions['inv-restock']=function(el){var s=session(),r=must(el.dataset.id);if(r.archived||r.type!=='consumable')throw Error('Restock applies to active consumables.');
    return saved(s,el,function(){return commit(s,[write(s,'inventoryItems',r.id,{replenishment:!r.replenishment,updatedBy:s.uid},r._version,['updatedAt'])]);});};
  IO.actions['inv-archive']=function(el){var s=session(),r=must(el.dataset.id);if(s.role!=='owner')throw Error('Owner access required.');
    if(!r.archived&&!root.confirm('Archive this item? Its record and photo will be retained.'))return;
    return saved(s,el,function(){return commit(s,[write(s,'inventoryItems',r.id,{archived:!r.archived,updatedBy:s.uid},r._version,['updatedAt'])]);});};
})(window);
