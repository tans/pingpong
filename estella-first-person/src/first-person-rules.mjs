
export const MATCH_TO=11;
// Normal flights cross the court in well under two seconds. Bound dead balls
// even if a resting body never emits another Jolt contact-enter event.
export const MAX_FLIGHT_MS=3500;
const other=side=>side==='player'?'opponent':'player';
// Accept chronological solver contacts, independent of DOM and Bluetooth clocks.
// Positive world Z is the player's side, as in the legacy camera/game.
export function firstPersonJudge({target=MATCH_TO}={}){
 const score={player:0,opponent:0};
 let phase='ready',receiver='player',landed=false,net=false,winner=null,reason=null,sequence=0,last=-Infinity,legStarted=-Infinity;
 function beginLeg(side,at){
  receiver=side;landed=net=false;phase='flight';last=legStarted=at;sequence++;
 }
 function point(side,why){
  score[side]++;winner=side;reason=why;phase=score[side]>=target?'finished':'point';
  return {kind:'point',winner,reason,finished:phase==='finished'};
 }
 function endAsOut(at){
  last=at;return point(landed?other(receiver):receiver,landed?'漏接':net?'回球下网':'出界');
 }
 return {
  serve(at){
   if(!Number.isFinite(at)||at<last||phase==='finished'||phase==='flight')return false;
   winner=reason=null;beginLeg('player',at);return true;
  },
  tick(at){
   if(phase!=='flight'||!Number.isFinite(at)||at<last||at-legStarted<MAX_FLIGHT_MS)return null;
   return endAsOut(at);
  },
  restart(){phase='ready';score.player=score.opponent=0;winner=reason=null;last=-Infinity;sequence++;},
  contact({kind,at,leg=sequence,z,top=true,side,authorized=false}){
   if(phase!=='flight'||leg!==sequence||!Number.isFinite(at)||at<last)return null;
   if(kind==='net'){net=true;last=at;return {kind:'net'}}
   if(kind==='table'){
    if(!top||!Number.isFinite(z))return null;
    last=at;
    if(landed)return point(other(receiver),'两跳');
    if((z>=0)!==(receiver==='player'))return point(receiver,net?'回球下网':'未落对方球台');
    landed=true;return {kind:'bounce',receiver};
   }
   if(kind==='paddle'){
    if(!landed||side!==receiver||!authorized)return null;
    const sender=receiver;beginLeg(other(receiver),at);return {kind:'return',sender,receiver};
   }
   if(kind==='floor'||kind==='out')return endAsOut(at);
   return null;
  },
  view(){return {phase,receiver,landed,net,winner,reason,leg:sequence,score:{...score}}},
 };
}
