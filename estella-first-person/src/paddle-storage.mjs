// paddle-session owns JSON serialization. Preserve the same-origin legacy format.
export function storageForPaddle(storage){
 return {
   get:key=>{try{return storage.getItem(key);}catch{return null;}},
   set:(key,value)=>storage.setItem(key,value),
 };
}
