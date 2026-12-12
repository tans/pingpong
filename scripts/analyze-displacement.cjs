'use strict';
const fs=require('node:fs');
const {analyze}=require('../src/hardware/displacement');
const file=process.argv[2];
if(!file){console.error('用法：node scripts/analyze-displacement.cjs pingpong-displacement-test.json');process.exit(1);}
const data=JSON.parse(fs.readFileSync(file,'utf8'));
if(data.format!=='pingpong-displacement-test'||data.version!==1||!Array.isArray(data.trials))throw Error('不是球拍位移测试记录');
console.log(JSON.stringify(data.trials.map(trial=>({direction:trial.direction,result:analyze(trial.samples,trial.direction,trial.expectedCm)})),null,2));
