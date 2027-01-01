/* Owner-only CRM views. CRM data exists only in this module's memory and is
   discarded whenever the verified Firebase staff session changes. */
(function(root){
  'use strict';
  var IO=root.IO, model=root.IOCRM, transport=root.IOCRMStore, esc=IO.esc;
  var state={data:null,loading:false,error:'',generation:0};
  var labels={new:'New inquiry',qualified:'Qualified',consultation:'Consultation',estimating:'Design & estimating',proposal:'Proposal submitted',won:'Contract awarded',lost:'Lost'};
  var sources={referral:'Referral',website:'Website',google:'Google',designer:'Designer',architect:'Architect',social:'Social media',repeat:'Repeat client',other:'Other'};
  function allowed(){return IO.role()==='owner'&&IOStore.mode==='firebase'&&!!IOStore.crm;}
  function current(){return /^crm/.test(IO.state.view||'');}
  function reset(){state={data:null,loading:false,error:'',generation:state.generation+1};if(current()){var el=document.getElementById('view');if(el)el.innerHTML='';}}
  root.IOCRMUI={reset:reset};
  function access(){if(!allowed())throw Error('An active project manager connection is required.');}
  function refresh(){if(current()&&allowed())IO.render(true);}
  function load(){
    if(!allowed()||state.loading)return Promise.resolve();
    var g=state.generation;state.loading=true;state.error='';
    return IOStore.crm.load().then(function(data){if(g!==state.generation||!allowed())return;state.data=data;state.loading=false;refresh();},function(err){
      if(g!==state.generation||!allowed())return;
      state.data=null;state.loading=false;state.error=err.message||'CRM could not load.';refresh();
    });
  }
  function ensure(){if(allowed()&&!state.loading&&!state.data&&!state.error)load();}
  function gate(){
    if(!allowed())return '<div class="empty">Project manager access and a verified online Firebase connection are required.</div>';
    if(state.error)return '<div class="card"><b>CRM unavailable</b><p class="small muted">'+esc(state.error)+'</p><button class="btn" data-action="crm-refresh">Try again</button></div>';
    if(!state.data)return '<div class="empty" role="status">Loading CRM…</div>';
    return '';
  }
  function clients(){return state.data?state.data.clients:[];}
  function leads(){return state.data?state.data.leads:[];}
  function client(id){return clients().find(function(c){return c.id===id;});}
  function lead(id){return leads().find(function(l){return l.id===id;});}
  function mustClient(id){var c=client(id);if(!c)throw Error('Client not found. Refresh CRM.');return c;}
  function mustLead(id){var l=lead(id);if(!l)throw Error('Opportunity not found. Refresh CRM.');return l;}
  function id(el,k){return el.getAttribute('data-'+k);}
  function field(name){return document.getElementById(name).value;}
  function currency(c){return c===null?'Not estimated':(c/100).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});}
  function today(){return IO.today();}
  function dt(n){return n?new Date(n).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'Not recorded';}
  function button(label,action,attrs,style){return '<button type="button" class="btn '+(style||'')+'" data-action="'+action+'"'+Object.keys(attrs||{}).map(function(k){return ' data-'+k+'="'+esc(attrs[k])+'"';}).join('')+'>'+esc(label)+'</button>';}
  function head(title,right){return '<div class="crm-head"><h2>'+esc(title)+'</h2><div class="btn-row">'+(right||'')+'</div></div>';}
  function metric(label,value){return '<div class="card crm-metric"><span class="tiny">'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>';}
  function safeSearch(s){return esc(s.toLowerCase());}
  function reviewButton(c){return button('Request Google review','crm-review',{client:c.id});}
  function contactActions(c){
    if(!c)return '';
    var raw=String(c.phone||'').trim(),digits=raw.replace(/[ .()\-]/g,'');
    var phone=/^\+?[0-9]{7,15}$/.test(digits)?digits:'';
    var email=String(c.email||'').trim(),mail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email.split('@').map(encodeURIComponent).join('@'):'';
    var links=(phone?'<a class="btn crm-contact" href="tel:'+esc(phone)+'" aria-label="Call '+esc(c.name)+'">Call</a><a class="btn crm-contact" href="sms:'+esc(phone)+'" aria-label="Text '+esc(c.name)+'">Text</a>':'')+
      (mail?'<a class="btn crm-contact" href="mailto:'+esc(mail)+'" aria-label="Email '+esc(c.name)+'">Email</a>':'');
    return links?'<div class="crm-contact-row" aria-label="Contact client">'+links+'</div>':'';
  }
  function clientCard(c){
    return '<article class="card crm-card" data-crm-search="'+safeSearch([c.name,c.email,c.phone,c.address].join(' '))+'"><div class="spread"><b>'+esc(c.name)+'</b></div><p class="small muted">'+esc(c.email||c.phone)+(c.address?' · '+esc(c.address):'')+'</p><p class="tiny">Review request: '+esc(dt(c.reviewRequestedAt))+'</p>'+contactActions(c)+'<div class="btn-row">'+button('Open client','crm-client',{client:c.id},'primary')+reviewButton(c)+'</div></article>';
  }
  function leadCard(l){
    var c=client(l.clientId),due=l.followUp&&l.followUp<=today()&&['won','lost'].indexOf(l.stage)<0&&!l.archived;
    return '<article class="card crm-card" data-crm-stage="'+esc(l.stage)+'" data-crm-search="'+safeSearch([l.name,c?c.name:'',l.scope,sources[l.source]].join(' '))+'"><div class="spread"><span class="pill '+(l.stage==='won'?'done':l.archived?'warn':'')+'">'+esc(l.archived?'Archived':labels[l.stage])+'</span><b>'+esc(currency(l.estimatedCents))+'</b></div><h3>'+esc(l.name)+'</h3><p class="small muted">'+esc(c?c.name:'Client not in loaded set')+' · '+esc(sources[l.source]||l.source)+'</p>'+(l.followUp?'<span class="pill '+(due?'warn':'')+'">Follow-up '+esc(l.followUp)+'</span>':'')+'<div class="btn-row crm-actions">'+button('Open opportunity','crm-lead',{lead:l.id},'primary')+'</div></article>';
  }
  function search(){return '<label class="f" for="crm-search">Search</label><input class="input" id="crm-search" type="search" placeholder="Search clients or projects" autocomplete="off"/>';}
  function wireSearch(el){
    var input=el.querySelector('#crm-search'),select=el.querySelector('#crm-stage-filter');
    function apply(){
      var term=input?input.value.toLowerCase().trim():'',stage=select?select.value:'',count=0;
      el.querySelectorAll('[data-crm-search]').forEach(function(card){var ok=(!term||card.dataset.crmSearch.indexOf(term)>=0)&&(!stage||card.dataset.crmStage===stage);card.hidden=!ok;if(ok)count++;});
      var empty=el.querySelector('#crm-no-matches');if(empty)empty.hidden=count>0;
    }
    if(input)input.addEventListener('input',apply);
    if(select)select.addEventListener('change',apply);
    apply();
  }
  function option(value,label,selected){return '<option value="'+esc(value)+'"'+(value===selected?' selected':'')+'>'+esc(label)+'</option>';}
  function listTabs(tab){return '<div class="seg crm-tabs">'+[['pipeline','Pipeline'],['clients','Clients'],['followups','Follow-ups'],['archive','Archived']].map(function(x){return '<button class="'+(tab===x[0]?'active':'')+'" data-action="crm-tab" data-tab="'+x[0]+'">'+x[1]+'</button>';}).join('')+'</div>';}
  IO.views.crm={title:'CRM & sales',nav:'crm',form:true,after:function(el){ensure();wireSearch(el);},render:function(p){
    var top=head('CRM & sales',button('Refresh','crm-refresh')+button('Review settings','crm-settings'));
    if(gate())return top+gate();
    var tab=p.tab||'pipeline',sum=model.summary(leads(),today()),partial=state.data.truncated;
    var html=top+button('+ Quick lead','crm-quick-lead',{},'primary block crm-quick-button')+'<div class="crm-metrics">'+metric('Open pipeline',currency(sum.pipelineCents))+metric('Proposals',currency(sum.proposalCents))+metric('Open opportunities',sum.activeCount)+metric('Follow-ups due',sum.overdueCount+sum.dueTodayCount)+'</div><p class="tiny muted">'+(partial?'Partial totals: the first 1,000 records per collection are loaded. ':'')+(sum.unknownValueCount?sum.unknownValueCount+' open opportunities have no estimate. ':'')+'Estimated opportunity values, not revenue.</p>'+listTabs(tab);
    if(partial)html+='<div class="card small">Some records are outside this initial view. Search and totals apply only to loaded records.</div>';
    if(tab==='clients'){html+=head('Clients',button('+ New client','crm-new-client',{},'primary'))+search()+'<div class="crm-grid">'+clients().slice().sort(function(a,b){return a.name.localeCompare(b.name);}).map(clientCard).join('')+'</div>';}
    else {
      var rows=leads().filter(function(l){if(tab==='archive')return l.archived;if(l.archived)return false;if(tab==='followups')return ['won','lost'].indexOf(l.stage)<0&&l.followUp;return true;});
      rows.sort(function(a,b){return tab==='followups'?a.followUp.localeCompare(b.followUp):b.updatedAt-a.updatedAt;});
      html+=head(tab==='followups'?'Follow-ups':tab==='archive'?'Archived opportunities':'Opportunities',tab==='archive'?'':button('+ New opportunity','crm-new-lead',{},'primary')+button('+ New client','crm-new-client'));
      html+=search()+(tab==='pipeline'?'<label class="f" for="crm-stage-filter">Stage</label><select class="input" id="crm-stage-filter">'+option('','All stages','')+model.STAGES.map(function(s){return option(s,labels[s],'');}).join('')+'</select>':'')+'<div class="crm-grid">'+rows.map(leadCard).join('')+'</div>';
    }
    return html+'<p class="empty" id="crm-no-matches" hidden>No matching records.</p>';
  }};
  function textInput(key,label,value,max,type){return '<label class="f" for="'+key+'">'+esc(label)+'</label><input class="input" id="'+key+'" type="'+(type||'text')+'" maxlength="'+max+'" value="'+esc(value||'')+'" autocomplete="off"/>';}
  // One screen for an incoming call. No required estimate or address; save atomically.
  IO.views.crmQuickLead={title:'Quick lead',nav:'crm',form:true,after:function(el){
    ensure();var existing=el.querySelector('#quick-existing'),fresh=el.querySelector('#quick-new-fields');
    if(existing&&fresh){var toggle=function(){fresh.hidden=!!existing.value;};existing.addEventListener('change',toggle);toggle();}
  },render:function(){
    if(gate())return gate();
    var contact=clients().length?'<label class="f" for="quick-existing">Client</label><select class="input" id="quick-existing"><option value="">New caller</option>'+clients().slice().sort(function(a,b){return a.name.localeCompare(b.name);}).map(function(c){return option(c.id,c.name+(c.phone?' · '+c.phone:''),'');}).join('')+'</select>':'<input type="hidden" id="quick-existing" value=""/>';
    return head('Quick lead')+'<form class="card crm-form crm-quick-form" onsubmit="return false">'+contact+
      '<div id="quick-new-fields">'+textInput('quick-name','Caller name',null,150)+textInput('quick-phone','Phone number',null,40,'tel')+'<details class="crm-quick-details"><summary>Email and project address (optional)</summary>'+textInput('quick-email','Email',null,254,'email')+textInput('quick-address','Project address',null,300)+'</details></div>'+
      textInput('quick-project','What are they calling about?',null,180)+'<label class="f" for="quick-notes">Call notes (optional)</label><textarea class="input" rows="3" id="quick-notes" maxlength="2000" placeholder="Scope, timing, budget or other details…"></textarea>'+
      '<details class="crm-quick-details"><summary>Lead source, estimate and follow-up (optional)</summary><label class="f" for="quick-source">Lead source</label><select id="quick-source" class="input">'+model.SOURCES.map(function(src){return option(src,sources[src], 'other');}).join('')+'</select><label class="f" for="quick-value">Estimated project value ($)</label><input class="input" id="quick-value" inputmode="decimal" placeholder="Unknown"/>'+textInput('quick-follow','Next follow-up',null,10,'date')+'</details>'+
      '<p class="small muted">Name and phone or email are required for a new caller. Everything else can be filled in later.</p>'+button('Save lead','crm-save-quick',{},'primary block crm-quick-button')+'</form>';
  }};
  IO.views.crmClientForm={title:'Client',nav:'crm',form:true,after:ensure,render:function(p){
    if(gate())return gate();var c=p.id?client(p.id):null;if(p.id&&!c)return '<div class="empty">Client not found.</div>';
    return head(c?'Edit client':'New client')+'<form class="card crm-form" onsubmit="return false">'+textInput('crm-name','Client name',c?.name,150)+textInput('crm-email','Email',c?.email,254,'email')+textInput('crm-phone','Phone',c?.phone,40,'tel')+textInput('crm-address','Project / mailing address',c?.address,300)+'<p class="small muted">At least one contact method is required.</p>'+button('Save client','crm-save-client',{},'primary block')+'</form>';
  }};
  IO.views.crmClient={title:'Client profile',nav:'crm',form:true,after:ensure,render:function(p){
    if(gate())return gate();var c=client(p.id);if(!c)return '<div class="empty">Client not found.</div>';
    return head(c.name,button('Edit client','crm-edit-client',{client:c.id})+reviewButton(c))+'<div class="card"><p class="small muted">Contact details</p><p>'+esc(c.email||'No email')+'</p><p>'+esc(c.phone||'No phone')+'</p><p>'+esc(c.address||'No address')+'</p>'+contactActions(c)+'<p class="small muted">Review request: '+esc(dt(c.reviewRequestedAt))+'</p></div>'+head('Opportunities',button('+ New opportunity','crm-new-lead',{client:c.id},'primary'))+'<div class="crm-grid">'+leads().filter(function(l){return l.clientId===c.id;}).map(leadCard).join('')+'</div>';
  }};
  IO.views.crmLeadForm={title:'Opportunity',nav:'crm',form:true,after:ensure,render:function(p){
    if(gate())return gate();var l=p.id?lead(p.id):null;if(p.id&&!l)return '<div class="empty">Opportunity not found.</div>';
    if(!l&&!clients().length)return '<div class="card">Create a client first.'+button('+ New client','crm-new-client',{},'primary')+'</div>';
    return head(l?'Edit opportunity':'New opportunity')+'<form class="card crm-form" onsubmit="return false">'+(l?'<p class="small muted">Client: '+esc(client(l.clientId)?.name||'Unavailable')+'</p>':'<label class="f" for="crm-client-id">Client</label><select class="input" id="crm-client-id">'+clients().map(function(c){return option(c.id,c.name,p.clientId);}).join('')+'</select>')+textInput('crm-name','Project name',l?.name,180)+'<label class="f" for="crm-scope">Scope / notes</label><textarea class="input" id="crm-scope" maxlength="2000" rows="4">'+esc(l?.scope||'')+'</textarea><label class="f" for="crm-source">Lead source</label><select id="crm-source" class="input">'+model.SOURCES.map(function(s){return option(s,sources[s],l?.source||'referral');}).join('')+'</select><label class="f" for="crm-value">Estimated project value ($)</label><input class="input" id="crm-value" inputmode="decimal" placeholder="Unknown" value="'+esc(l?.estimatedCents!=null?(l.estimatedCents/100).toFixed(2):'')+'"/>'+textInput('crm-follow','Next follow-up',l?.followUp,10,'date')+'<p class="small muted">Leave the value blank until you have an estimate.</p>'+button('Save opportunity','crm-save-lead',{},'primary block')+'</form>';
  }};
  IO.views.crmLead={title:'Opportunity',nav:'crm',form:true,after:ensure,render:function(p){
    if(gate())return gate();var l=lead(p.id);if(!l)return '<div class="empty">Opportunity not found.</div>';var c=client(l.clientId);
    var closed=['won','lost'].indexOf(l.stage)>=0;
    return head(l.name,(!l.archived?button('Edit','crm-edit-lead',{lead:l.id}):'')+(c?button('Client profile','crm-client',{client:c.id}):''))+'<div class="card"><div class="spread"><span class="pill '+(l.stage==='won'?'done':'')+'">'+esc(labels[l.stage])+'</span><b>'+esc(currency(l.estimatedCents))+'</b></div><p>'+esc(c?.name||'Client not loaded')+'</p>'+contactActions(c)+'<p class="small muted">'+esc(sources[l.source])+' · Follow-up: '+esc(l.followUp||'Not set')+'</p><p class="crm-notes">'+esc(l.scope||'No scope recorded.')+'</p>'+(!l.archived&&!closed?'<label class="f" for="crm-stage">Change stage</label><select class="input" id="crm-stage">'+model.STAGES.map(function(s){return option(s,labels[s],l.stage);}).join('')+'</select>'+button('Save stage','crm-stage',{lead:l.id},'primary block'):'')+(!l.archived&&closed?button('Reopen as qualified','crm-reopen',{lead:l.id}):'')+'<p class="small muted">'+(l.stage==='won'?'Awarded opportunity; an active QC project is not created automatically.':'')+'</p>'+button(l.archived?'Restore opportunity':'Archive opportunity','crm-archive',{lead:l.id})+'</div>';
  }};
  IO.views.crmSettings={title:'Review settings',nav:'crm',form:true,after:ensure,render:function(){
    if(gate())return gate();return head('Google review link')+'<div class="card crm-form"><p class="small muted">Use the direct review link from the official Inside Out Home Solutions Google Business Profile. Open Read reviews → Get more reviews → Copy link.</p>'+textInput('crm-review-link','Google review link',state.data.settings.link,500,'url')+'<p><a href="https://support.google.com/business/answer/16816815" target="_blank" rel="noopener noreferrer">Google instructions</a></p>'+button('Save review link','crm-save-settings',{},'primary block')+'</div>';
  }};
  IO.views.crmReview={title:'Request Google review',nav:'crm',form:true,after:ensure,render:function(p){
    if(gate())return gate();var c=client(p.id);if(!c)return '<div class="empty">Client not found.</div>';
    if(!state.data.settings.link)return head('Request Google review')+'<div class="card"><p>Set up the official IOHS Google review link first.</p>'+button('Configure review link','crm-settings',{},'primary')+'</div>';
    var msg=transport.draft(c,state.data.settings.link);
    var mail=c.email?'mailto:'+c.email.split('@').map(encodeURIComponent).join('@')+'?subject='+encodeURIComponent('Thank you from Inside Out Home Solutions')+'&body='+encodeURIComponent(msg):'';
    return head('Request Google review')+'<div class="card crm-form"><b>'+esc(c.name)+'</b><p class="small muted">Ask only customers with genuine IOHS experience. Invite honest feedback; do not offer incentives.</p><label class="f" for="crm-review-message">Review invitation</label><textarea class="input crm-message" id="crm-review-message" readonly rows="8">'+esc(msg)+'</textarea><div class="btn-row">'+button('Copy message','crm-copy-review',{},'primary')+(navigator.share?button('Share / text','crm-share-review',{}):'')+(mail?'<a class="btn" href="'+esc(mail)+'">Open email draft</a>':'')+'</div><p class="small muted">Opening a draft or sharing does not confirm delivery. Record only after you actually send the request.</p><p class="tiny">Last marked sent: '+esc(dt(c.reviewRequestedAt))+'</p>'+button('Mark request as sent','crm-mark-review',{client:c.id})+'</div>';
  }};
  function go(view,params){access();IO.go(view,params||{});}
  function finish(el,promise,msg){
    var g=state.generation;el.disabled=true;
    return promise.then(function(){
      if(g!==state.generation||!allowed())return;
      state.data=null;state.error='';IO.toast(msg);return load();
    }).catch(function(e){if(g===state.generation&&allowed()){el.disabled=false;IO.fail(e);}});
  }
  function now(){return Date.now();}
  function cents(value){value=value.trim();if(!value)return null;if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(value))throw Error('Enter a dollar amount with up to two decimal places.');var parts=value.split('.');return Number(parts[0])*100+Number((parts[1]||'').padEnd(2,'0'));}
  IO.actions['crm-refresh']=function(){access();if(state.loading)return;state.data=null;state.error='';IO.render(true);return load();};
  IO.actions['crm-tab']=function(el){access();IO.go('crm',{tab:id(el,'tab')},{replace:true});};
  IO.actions['crm-quick-lead']=function(){go('crmQuickLead',{clientId:IOStore.newId('c'),leadId:IOStore.newId('l')});};
  IO.actions['crm-save-quick']=function(el){
    access();if(el.disabled)return;
    var p=IO.state.params,t=now(),existing=field('quick-existing'),c=null;
    if(existing)mustClient(existing);
    else{
      c=model.client({id:p.clientId,name:field('quick-name'),email:field('quick-email'),phone:field('quick-phone'),address:field('quick-address'),createdAt:t,updatedAt:t});
      var phone=function(n){return String(n||'').replace(/[^0-9]/g,'').replace(/^1(?=\d{10}$)/,'');};
      var same=clients().find(function(x){return (c.phone&&phone(c.phone)&&phone(c.phone)===phone(x.phone))||(c.email&&c.email.toLowerCase()===x.email.toLowerCase());});
      if(same){if(!root.confirm('This contact matches '+same.name+'. Use the existing client and save the new inquiry?'))return;existing=same.id;c=null;}
    }
    var l=model.lead({id:p.leadId,clientId:existing||c.id,name:field('quick-project').trim()||'New phone inquiry',scope:field('quick-notes'),source:field('quick-source'),stage:'new',estimatedCents:cents(field('quick-value')),followUp:field('quick-follow'),archived:false,createdAt:t,updatedAt:t});
    var g=state.generation,view=IO.state.view,params=IO.state.params;
    return finish(el,IOStore.crm.quickLead(c,l).then(function(result){if(g===state.generation&&allowed()&&IO.state.view===view&&IO.state.params===params)IO.go('crmLead',{id:l.id},{replace:true});return result;}),'Lead saved');
  };
  IO.actions['crm-new-client']=function(){go('crmClientForm',{newId:IOStore.newId('c')});};
  IO.actions['crm-edit-client']=function(el){go('crmClientForm',{id:id(el,'client')});};
  IO.actions['crm-client']=function(el){go('crmClient',{id:id(el,'client')});};
  IO.actions['crm-lead']=function(el){go('crmLead',{id:id(el,'lead')});};
  IO.actions['crm-new-lead']=function(el){go('crmLeadForm',{clientId:id(el,'client'),newId:IOStore.newId('l')});};
  IO.actions['crm-edit-lead']=function(el){go('crmLeadForm',{id:id(el,'lead')});};
  IO.actions['crm-settings']=function(){go('crmSettings');};
  IO.actions['crm-review']=function(el){go('crmReview',{id:id(el,'client')});};
  IO.actions['crm-save-client']=function(el){
    access();var p=IO.state.params,old=p.id?mustClient(p.id):null,t=now(),r=Object.assign({},old||{id:p.newId,createdAt:t},{name:field('crm-name'),email:field('crm-email'),phone:field('crm-phone'),address:field('crm-address'),updatedAt:t});
    var g=state.generation, view=IO.state.view, params=IO.state.params;
    return finish(el,(old?IOStore.crm.saveClient(r):IOStore.crm.createClient(r)).then(function(result){if(g===state.generation&&allowed()&&IO.state.view===view&&IO.state.params===params)IO.go('crmClient',{id:r.id},{replace:true});return result;}),'Client saved');
  };
  IO.actions['crm-save-lead']=function(el){
    access();var p=IO.state.params,old=p.id?mustLead(p.id):null,t=now(),r=Object.assign({},old||{id:p.newId,createdAt:t,clientId:field('crm-client-id'),stage:'new',archived:false},{name:field('crm-name'),scope:field('crm-scope'),source:field('crm-source'),estimatedCents:cents(field('crm-value')),followUp:field('crm-follow'),updatedAt:t});
    var g=state.generation,view=IO.state.view,params=IO.state.params;
    return finish(el,(old?IOStore.crm.saveLead(r):IOStore.crm.createLead(r)).then(function(result){if(g===state.generation&&allowed()&&IO.state.view===view&&IO.state.params===params)IO.go('crmLead',{id:r.id},{replace:true});return result;}),'Opportunity saved');
  };
  IO.actions['crm-stage']=function(el){access();var l=mustLead(id(el,'lead')),s=field('crm-stage');if(s===l.stage)return;if(['won','lost'].indexOf(s)>=0&&!root.confirm('Mark this opportunity '+labels[s].toLowerCase()+'?'))return;return finish(el,IOStore.crm.stage(l,s),'Stage updated');};
  IO.actions['crm-reopen']=function(el){access();var l=mustLead(id(el,'lead'));if(!root.confirm('Reopen this opportunity as qualified?'))return;return finish(el,IOStore.crm.reopen(l),'Opportunity reopened');};
  IO.actions['crm-archive']=function(el){access();var l=mustLead(id(el,'lead'));if(!root.confirm(l.archived?'Restore this opportunity?':'Archive this opportunity?'))return;return finish(el,IOStore.crm.archive(l,!l.archived),l.archived?'Opportunity restored':'Opportunity archived');};
  IO.actions['crm-save-settings']=function(el){access();var link=transport.reviewLink(field('crm-review-link'));return finish(el,IOStore.crm.saveReviewLink(link,state.data.settings._version),'Review link saved');};
  IO.actions['crm-copy-review']=function(){access();var msg=document.getElementById('crm-review-message');if(navigator.clipboard&&navigator.clipboard.writeText)return navigator.clipboard.writeText(msg.value).then(function(){IO.toast('Message copied');},function(){msg.select();IO.toast('Select and copy the message');});msg.select();if(document.execCommand&&document.execCommand('copy'))IO.toast('Message copied');else IO.toast('Select and copy the message');};
  IO.actions['crm-share-review']=function(){access();if(!navigator.share)return;var msg=field('crm-review-message');return navigator.share({text:msg}).catch(function(e){if(e.name!=='AbortError')IO.toast('Unable to share. Copy the message instead.',true);});};
  IO.actions['crm-mark-review']=function(el){access();var c=mustClient(id(el,'client'));if(!root.confirm('Confirm you actually sent this review invitation. Record it as sent?'))return;return finish(el,IOStore.crm.markReview(c),'Review request recorded');};
})(window);
