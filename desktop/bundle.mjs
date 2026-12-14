import {cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'..'), dist=resolve(here,'dist');
mkdirSync(dist,{recursive:true});
cpSync(resolve(root,'src'),resolve(dist,'src'),{recursive:true});
cpSync(resolve(here,'native-ble.js'),resolve(dist,'native-ble.js'));
let html=readFileSync(resolve(root,'index.html'),'utf8');
const browserBle='<script src="./src/hardware/browser-ble.js?v=nine-axis-trace-1"></script>';
if(!html.includes(browserBle))throw Error('网页蓝牙入口已变动，需要更新桌面打包器');
html=html.replace(browserBle,'<script src="./native-ble.js"></script>');
html=html.replace('data-theme="dark"','data-theme="dark" data-desktop="true"')
.replace('<title>乒乓对打 · 人机 11 分赛</title>','<title>Pingpong · 桌面版</title>')
.replace('移动鼠标、滑动屏幕或按方向键接球','连实体拍后，在球到身前时挥拍。拍面决定回球方向；也可用鼠标或键盘。')
.replace('</style>','#motion-lab{display:none}.native-paddle-picker{max-width:170px;background:#363630;color:#f5e9d0;padding:8px;border-radius:6px}</style>');
writeFileSync(resolve(dist,'index.html'),html);
const browser=resolve(dist,'src/browser.js');
writeFileSync(browser,readFileSync(browser,'utf8')
  .replace("createRecorder('网页训练')","createRecorder('桌面训练')")
  .replace("source:'browser',build:'h5-nine-axis-trace-20261212.1'","source:'desktop',build:'desktop-motion-v2'"));
