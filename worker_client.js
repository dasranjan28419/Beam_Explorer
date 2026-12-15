/* Small promise bridge; request coalescing remains in app.js. */
(function(root){
'use strict';
let worker=null,nextId=0;
const pending=new Map();
function fail(error){
  if(worker)worker.terminate();worker=null;
  for(const {reject} of pending.values())reject(error);
  pending.clear();
}
function ensureWorker(){
  if(worker)return worker;
  worker=new Worker('calculation_worker.js');
  worker.onmessage=({data})=>{
    const job=pending.get(data.id);if(!job)return;
    pending.delete(data.id);job.resolve(data);
  };
  worker.onerror=event=>fail(new Error(event.message||'The calculation worker could not start.'));
  worker.onmessageerror=()=>fail(new Error('Could not read the calculation result.'));
  return worker;
}
function request(type,request){
  return new Promise((resolve,reject)=>{
    let active;
    try{active=ensureWorker();}catch(error){reject(error);return;}
    const id=++nextId;pending.set(id,{resolve,reject});
    try{active.postMessage({id,type,request});}catch(error){pending.delete(id);reject(error);}
  });
}
root.BeamWorker={request};
})(globalThis);
