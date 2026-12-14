import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
const mime={'.wasm':'application/wasm','.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.json':'application/json'};
const cwd=resolve('..');
const srv=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://127.0.0.1'), idx=url.pathname.indexOf('/',1), name=url.pathname.slice(1,idx), root=resolve(cwd,name), file=resolve(root,'.'+(url.pathname.slice(idx)==='/'?'/index.html':url.pathname.slice(idx)));if(!['estella-baseline-web','estella-first-person-web'].includes(name)||!file.startsWith(root+sep))return res.writeHead(404).end();res.writeHead(200,{'content-type':mime[extname(file)]??'application/octet-stream'}).end(await readFile(file));}catch{res.destroy();}});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});const results={};
try{for(const [variant,folder] of [['baseline','estella-baseline-web'],['redesign','estella-first-person-web']]){
 const p=await b.newPage({viewport:{width:1280,height:720}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const base='http://127.0.0.1:'+srv.address().port+'/'+folder+'/';
 await p.goto(base);
 const ui=p.locator('#match-ui');await ui.waitFor({timeout:40000});
 if(variant==='redesign') assert.equal(await p.locator('.match-brand').count(),1);
 await p.screenshot({path:resolve(cwd,'ink-'+variant+'.png')});
 const outcome=await p.evaluate(()=>{const e=document.querySelector('#match-ui');window.inkTrace=[];new MutationObserver(()=>{
   if(window.inkTrace.length<60)window.inkTrace.push([e.dataset.phase,e.dataset.leg,e.dataset.receiver,document.querySelector('#game-result').textContent]);
 }).observe(e,{attributes:true,attributeFilter:['data-phase','data-leg','data-receiver']});return e.dataset.phase;});
 await p.getByRole('button',{name:'开始对打'}).click();
 await p.waitForFunction(()=>['flight','point'].includes(document.querySelector('#match-ui').dataset.phase),null,{timeout:10000});
 for(let i=0;i<3;i++) await p.keyboard.press('ArrowUp');
 const returned=await p.waitForFunction(()=>{const n=document.querySelector('#match-ui');return n.dataset.phase==='flight'&&n.dataset.receiver==='opponent'&&n.dataset.leg==='3';},null,{timeout:10000}).then(()=>true,()=>false);
 results[variant]={outcome,returned,trace:await p.evaluate(()=>window.inkTrace),errors};
 await p.screenshot({path:resolve(cwd,'ink-'+variant+'-match.png')});await p.close();
}}finally{await writeFile(resolve(cwd,'ink-results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));await b.close();srv.close();}
assert.deepEqual(results.baseline.errors,[]);assert.deepEqual(results.redesign.errors,[]);assert.equal(results.redesign.returned,results.baseline.returned,'Redesign differs from baseline return behavior.');
