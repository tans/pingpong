'use strict';
const fs=require('node:fs');
const marker='<meta name="paddle-telemetry" content="disabled">';
function mark(html){
 if(/<meta\s+[^>]*\bname\s*=\s*["']paddle-telemetry["']/i.test(html)){
  if(html.includes(marker))return html;
  throw Error('Unexpected enabled or customized paddle telemetry marker in export');
 }
 if(!/<head(?:\s[^>]*)?>/i.test(html))throw Error('Missing head in Estella export');
 return html.replace(/<head(?:\s[^>]*)?>/i,head=>head+'\n    '+marker);
}
module.exports={mark,marker};
if(require.main===module){
 const file=process.argv[2];if(!file)throw Error('Pass generated Estella index.html');
 const html=fs.readFileSync(file,'utf8'),out=mark(html);
 if(html!==out)fs.writeFileSync(file,out);
}
