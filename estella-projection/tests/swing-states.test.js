import test from 'node:test';
import assert from 'node:assert/strict';
import {createSwingStates} from '../src/swing-states.js';
const capture=()=>{
 const actions=[],trace=[];
 const swing=createSwingStates({
  onCue:t=>{actions.push(['cue',t]);return 7;},
  onCommit:(t,power,token)=>actions.push(['commit',t,power,token]),
  onState:e=>trace.push(e.state),
 });
 return {swing,actions,trace};
};
test('real BT50 trace: cue now, same pulse upgraded with peak at +89 ms',()=>{
 const {swing,actions,trace}=capture();
 [[7956,2,.01],[8031,31,.014],[8151,224,.135]].forEach(x=>swing.push(...x));
 assert.deepEqual(actions,[['cue',8151]]);
 swing.push(8240,1137,5.231);swing.advance(8310);
 assert.deepEqual(actions,[['cue',8151],['commit',8151,1,7]]);
 assert(trace.includes('accelerating')&&trace.includes('peak'));
});
test('quiet adjustments do not swing; weak pulses finish once and rearm for the next swing',()=>{
 const {swing,actions}=capture();
 [[0,3,.03],[100,11,.04],[200,18,.05],[300,90,.18],[399,13,.03]].forEach(x=>swing.push(...x));
 swing.advance(430);swing.push(605,91,.33);swing.advance(725);swing.push(750,89,.31);
 assert.equal(actions.filter(e=>e[0]==='cue').length,2);
 assert.equal(actions.filter(e=>e[0]==='commit').length,2);
 assert(actions[1][2]<.59&&actions[3][2]<.59);
});
test('cancelling a session discards pending data',()=>{
 const {swing,actions}=capture();
 swing.push(0,2,.01);swing.push(100,90,.18);swing.reset();swing.advance(220);
 assert.deepEqual(actions,[['cue',100]]);
});
