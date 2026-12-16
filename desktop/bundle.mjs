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
.replace('<title>湖畔乒乓 · 人机 11 分赛</title>','<title>湖畔乒乓 · 11 分赛 · 桌面版</title>')
.replace('移动鼠标、滑动屏幕或按方向键接球','连实体拍后，在球到身前时挥拍。拍面决定回球方向；也可用鼠标或键盘。')
.replace('</style>','.native-paddle-picker{max-width:170px;background:#363630;color:#f5e9d0;padding:8px;border-radius:6px}</style>');
writeFileSync(resolve(dist,'index.html'),html);
