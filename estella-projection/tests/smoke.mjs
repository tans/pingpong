import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { stat, readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
const root=resolve(process.argv[2]??'dist');
const mime={'.wasm':'application/wasm','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.png':'image/png'};
const server=createServer(async (req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1'),file=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+sep)||!(await stat(file)).isFile()){res.writeHead(404).end();return}
  res.writeHead(200,{'content-type':mime[extname(file)]??'application/octet-stream'}).end(await readFile(file));
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser,page;const errors=[];
try{
 browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 page=await browser.newPage({viewport:{width:1280,height:720}});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')console.error(m.text())});
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 const hud=page.locator('#pingpong-hud');
 await hud.waitFor({timeout:35_000});
 assert(await page.locator('canvas').count()>0);
 await page.getByRole('button',{name:'空格试玩'}).click();
 const state=kind=>page.waitForFunction(k=>document.getElementById('pingpong-hud')?.dataset.rallyState===k,kind,{timeout:45_000});
 await state('waiting');
 assert.equal(await hud.getAttribute('data-bounce'),'table');
 await page.keyboard.press('Space');
 await state('return');
 assert.match(await page.locator('#count').textContent(),/回球 1/);
 await page.waitForFunction(()=>{
   const snap=JSON.parse(document.getElementById('pingpong-hud')?.dataset.rallySnapshot??'{}');
   return snap.state==='waiting'&&snap.npcReturns===1&&snap.points===0&&snap.npcPoints===0;
 },null,{timeout:45000});
 await page.keyboard.press('Shift+Space');
 await state('point');
 await page.waitForFunction(()=>document.getElementById('pingpong-hud')?.dataset.bounce==='floor');
 if(process.argv[3])await page.screenshot({path:process.argv[3]});
 assert.deepEqual(errors,[]);
 console.log('Estella web build: keyboard rally, Box2D table/floor contacts, heavy point passed');
}catch(e){
 if(page){console.error('Rally snapshot:',await page.locator('#pingpong-hud').getAttribute('data-rally-snapshot').catch(()=>null));console.error('Browser errors:',errors);if(process.argv[3])await page.screenshot({path:process.argv[3]}).catch(()=>{});}
 throw e;
}finally{await browser?.close();server.close()}
