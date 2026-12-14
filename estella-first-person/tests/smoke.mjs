import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
const root=resolve(process.argv[2]??'dist'),match=process.argv.includes('--match');
const mime={'.wasm':'application/wasm','.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://127.0.0.1');const f=resolve(root,'.'+decodeURIComponent(u.pathname==='/'?'/index.html':u.pathname));
  if(!f.startsWith(root+sep)){res.writeHead(404).end();return}
  const body=await readFile(f);res.writeHead(200,{'content-type':mime[extname(f)]??'application/octet-stream'}).end(body);
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 if(match){
  const ui=page.locator('#match-ui');
  await ui.waitFor({timeout:40000});
  await page.getByRole('button',{name:'开始对打'}).click();
  await page.keyboard.press('ArrowUp');await page.keyboard.press('ArrowUp');await page.keyboard.press('ArrowUp');
  await page.waitForFunction(()=>{
   const n=document.getElementById('match-ui');
   return n?.dataset.phase==='flight'&&n.dataset.receiver==='opponent'&&n.dataset.leg==='3';
  },null,{timeout:20000});
  console.log('Estella first-person match: real table bounce and authorized pointer-side return');
 }else{
  const get=()=>JSON.parse(document.documentElement.dataset.pingpongCourt??'{}');
  await page.waitForFunction(()=>{
   const p=JSON.parse(document.documentElement.dataset.pingpongCourt??'{}');return p.Table?.positive>0&&p.Floor?.positive>0;
  },null,{timeout:40000});
  const p=await page.evaluate(get);
  assert(p.Table.impactY!==null&&Math.abs(p.Table.impactY)<4,JSON.stringify(p));
  assert(p.Floor.impactY!==null&&Math.abs(p.Floor.impactY+76)<4,JSON.stringify(p));
  console.log('Estella 3D: expected table and floor colliders reported contact and positive outbound velocity');
 }
 assert.deepEqual(errors,[]);
 if(process.argv[3])await page.screenshot({path:process.argv[3]});
} finally {await browser?.close();server.close()}
