'use strict';
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
function startBrowser(staticRoot) {
  const html=fs.readFileSync(path.join(staticRoot,'index.html'),'utf8');
  const scripts=[...html.matchAll(/<script src="\.\/(.*?)"><\/script>/g)].map(m=>m[1]);
  const drawing = [];
  const ctx = new Proxy({}, {get:(_,n) => n==='fillText'?message=>drawing.push(message):()=>{},set:()=>true});
  function node() {
    return {textContent:'', hidden:false, events:{}, addEventListener(k,fn){this.events[k]=fn;},
      focus(){}, classList:{toggle(){}}, getContext:()=>ctx,clientWidth:410,clientHeight:810,
      getBoundingClientRect:()=>({left:0,top:0}),setPointerCapture(){}};
  }
  const names=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
  const els=new Map([...names].map(n=>[n,node()]));
  els.set('canvas',node());els.set('status',node());
  const center=node();center.dataset={action:'center',label:'校正拍面'};
  const storage=new Map();let next, now=0;
  const win={document:{
    querySelector:s=>s==='#bluetooth [role="status"]'?els.get('status'):els.get(s.replace(/^#/,'') )??null,
    querySelectorAll:()=>[center],getElementById:n=>els.get(n),addEventListener(){},
  }, navigator:{},requestAnimationFrame:f=>{next=f;},addEventListener(){},performance:{now:()=>now},
  indexedDB:{open:()=>({})},AbortController,
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}, console,setTimeout,clearTimeout};
  win.window=win;const sandbox=vm.createContext(win);
  for(const file of scripts)vm.runInContext(fs.readFileSync(path.join(staticRoot,file.split('?')[0]),'utf8'),sandbox,{filename:file});
  return {els,drawing,frame(v){now=v;assert.equal(typeof next,'function');next(now);}};
}
test('browser entry starts the match and toggles the on-court recording',()=>{
  const a=startBrowser(path.resolve(__dirname,'..'));
  a.frame(0);
  a.els.get('play-match').events.click();
  a.frame(16);
  assert.equal(a.els.get('play-match').hidden,true);
  const toggle=a.els.get('trace-toggle');toggle.onclick();
  a.frame(32);
  assert.equal(toggle.textContent,'停录');
  assert(a.drawing.some(s=>s.startsWith('LIVE ·')));
  let scored=false, restarted=false;
  for(let at=96;at<120000;at+=64){
    a.frame(at);
    const score=a.els.get('match-status').textContent;
    if(score.includes('11 电脑'))scored=true;
    if(scored && score==='你 0 比 0 电脑'){restarted=true;break;}
  }
  assert(scored && restarted, 'a finished game restarts while recording');
  assert.equal(toggle.textContent,'停录');
  toggle.onclick();a.frame(120001);
  assert.equal(toggle.textContent,'运动记录');
  assert.equal(a.els.get('trace-export').hidden,false);
});
