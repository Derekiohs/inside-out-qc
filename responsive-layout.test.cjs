const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8');
function harness(role){
  const classes=new Set();
  const el={app:{classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name)}},view:{dataset:{}},nav:{hidden:true},sync:{}};
  const IO={role:()=>role,esc:String,views:{team:{nav:'team'},today:{nav:'today'}},state:{view:'team',stack:[]},actions:{}};
  const context={window:{IO,addEventListener(){}},document:{getElementById:id=>el[id],addEventListener(){}},IOStore:{mode:'firebase',pending:0,jobs:()=>[],onChange(){},init:()=>new Promise(()=>{})},IOJobs:{flags:()=>[]},navigator:{onLine:true},setInterval(){},location:{protocol:'http:'}};
  vm.runInNewContext(src,context);
  return {IO,el,classes,setRole:r=>{role=r}};
}
test('owner has desktop-aware navigation with accessible current page and approved logo',()=>{
  const h=harness('owner');h.IO.renderNav();
  assert.ok(h.classes.has('signed-in'));assert.equal(h.el.view.dataset.screen,'team');
  assert.equal(h.el.nav.hidden,false);assert.match(h.el.nav.innerHTML,/iohs-horizontal\.webp/);
  assert.match(h.el.nav.innerHTML,/aria-current="page" data-action="nav" data-view="team"/);
});
test('supervisor and field navigation remain scoped; signout hides navigation and desktop sidebar',()=>{
  const h=harness('supervisor');h.IO.state.view='today';h.IO.renderNav();
  assert.ok(h.classes.has('signed-in'));assert.doesNotMatch(h.el.nav.innerHTML,/data-view="team"|data-view="templates"/);
  h.setRole('field');h.IO.renderNav();assert.doesNotMatch(h.el.nav.innerHTML,/data-view="team"/);
  h.setRole(null);h.IO.state.view='signin';h.IO.renderNav();
  assert.equal(h.el.nav.hidden,true);assert.equal(h.classes.has('signed-in'),false);assert.equal(h.el.view.dataset.screen,'signin');
});
test('responsive stylesheet, approved image and updated shell cache are wired; activity stays disabled',()=>{
  const html=fs.readFileSync('index.html','utf8'),css=fs.readFileSync('brand-layout.css','utf8'),sw=fs.readFileSync('sw.js','utf8');
  assert.match(html,/brand-layout\.css\?v=1/);assert.match(html,/app\.js\?v=9/);
  assert.match(html,/iohs-horizontal\.webp/);assert.match(sw,/\.\/brand-layout\.css/);
  assert.match(sw,/\.\/iohs-horizontal\.webp/);assert.match(sw,/io-shell-v18/);
  assert.match(css,/@media \(min-width:960px\)/);assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(html,/<script src="activity\.js/);
  const m=JSON.parse(fs.readFileSync('manifest.json','utf8'));assert.equal(m.orientation,'any');assert.equal(m.theme_color,'#181815');
  const buf=fs.readFileSync('iohs-horizontal.webp');assert.equal(buf.subarray(0,4).toString(),'RIFF');assert.equal(buf.subarray(8,12).toString(),'WEBP');
});
