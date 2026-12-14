import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
const root=resolve(process.argv[2]??'dist');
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
 const get=()=>JSON.parse(document.documentElement.dataset.pingpongCourt??'{}');
 await page.waitForFunction(()=>{const p=JSON.parse(document.documentElement.dataset.pingpongCourt??'{}');return p.Table?.positive>0&&p.Floor?.positive>0},{},{timeout:40000});
 const p=await page.evaluate(get);
 assert(p.Table.low>-2&&p.Table.low<7,JSON.stringify(p));
 assert(p.Floor.low>-80&&p.Floor.low<-69,JSON.stringify(p));
 assert.deepEqual(errors,[]);
 if(process.argv[3])await page.screenshot({path:process.argv[3]});
 console.log('Estella 3D: independent table and floor balls both reversed their vertical velocity');
} finally {await browser?.close();server.close()}
