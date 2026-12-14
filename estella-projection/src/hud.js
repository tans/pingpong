export function mountHud(){
 const node=document.createElement('div');
 node.id='pingpong-hud';
 node.innerHTML=`<style>
#pingpong-hud{position:fixed;inset:0;z-index:10;pointer-events:none;color:#262626;font-family:system-ui,sans-serif}
#pingpong-hud header{position:absolute;top:16px;left:18px;right:18px;display:flex;justify-content:space-between;gap:10px;letter-spacing:.08em;font-size:clamp(12px,1.5vw,18px);font-weight:800}
#pingpong-hud #call{position:absolute;top:14%;left:5%;right:5%;text-align:center;font-size:clamp(21px,4vw,56px);font-weight:850}
#pingpong-hud footer{position:absolute;bottom:12px;left:12px;right:12px;display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
#pingpong-hud button{pointer-events:auto;border:1px solid #242424;background:#fff;color:#151515;padding:7px 12px;font:inherit;font-weight:650;cursor:pointer;border-radius:3px}
#pingpong-hud button:disabled{opacity:.48;cursor:default}
#pingpong-hud #status{flex-basis:100%;text-align:center;font-size:12px;margin:0;min-height:16px}
#pingpong-hud #rate-readout{position:absolute;right:12px;top:49px;font:600 clamp(10px,1.4vw,13px) ui-monospace,monospace;background:#fff;color:#404040;padding:.25em .4em;border:1px solid #d7d7d7;border-radius:3px;max-width:95%;text-align:right}
#pingpong-hud .names{position:absolute;bottom:17%;left:5%;right:5%;display:flex;justify-content:space-between;font-weight:800;font-size:clamp(10px,1.8vw,22px)}
</style><header><span>PINGPONG / 投影对拉</span><span id="count"></span></header><span id="rate-readout">实收 — Hz · 未连接</span><div id="call"></div><div class="names"><span>SMILE</span><span>PECO · 你</span></div>
<footer><button id="connect">连接球拍</button><button id="demo">空格试玩</button><button id="full">全屏</button><button id="swing-export">导出挥拍记录</button><span id="swing-readout" title="传感器推断的挥拍状态">未连接球拍</span><p id="status" role="status">普通挥拍对拉，重挥打超级球。无需卡时机。</p></footer>`;
 document.body.append(node);
}
const write=(id,s)=>{const el=document.getElementById(id);if(el&&el.textContent!==s)el.textContent=s};
export function paintHud(v){
 const root=document.getElementById('pingpong-hud');
 if(root){root.dataset.rallyState=v.state;root.dataset.bounce=v.bounce?.kind??'';root.dataset.rallySnapshot=JSON.stringify({state:v.state,ball:v.ball,hit:v.hit,points:v.points,npcPoints:v.npcPoints,npcReturns:v.npcReturns,landings:v.landings,age:v.age,bounce:v.bounce?.kind,trace:v.trace});}
 write('count',`你 ${v.points} : ${v.npcPoints} SMILE　回球 ${v.hit}`);
 write('call',v.state==='idle'?'挥拍对拉':v.state==='point'?'得一分':v.state==='lost'?'没接住':
  v.state==='return'&&v.playerSuper&&v.age<460?'你的超级球':
  ['incoming','waiting'].includes(v.state)&&v.npcSuper?'SMILE · 超级球':v.state==='waiting'?'等你挥拍':'');
}
