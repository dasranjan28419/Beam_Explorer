/* Node adapter for the unmodified browser Worker script. No maths in this file. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),{Worker}=require('node:worker_threads');
const requests=JSON.parse(fs.readFileSync(0,'utf8'));
const worker=new Worker(`
 const {parentPort}=require('node:worker_threads'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const context=vm.createContext({structuredClone,console});
 context.self=context;
 context.importScripts=(...files)=>files.forEach(f=>vm.runInContext(fs.readFileSync(path.join(${JSON.stringify(__dirname)},f),'utf8'),context,{filename:f}));
 context.postMessage=message=>parentPort.postMessage(message);
 context.importScripts('calculation_worker.js');
 parentPort.on('message',data=>context.onmessage({data}));
`,{eval:true});
let config,index=0;const results=[];
worker.on('error',e=>{console.error(e);process.exitCode=1;worker.terminate();});
worker.on('message',reply=>{
 if(reply.id===0){if(!reply.ok)throw Error(reply.error);config=reply.data;}
 else results.push(reply);
 if(index<requests.length){worker.postMessage({id:index+1,type:'analyze',request:requests[index++]});}
 else{if(results.length)results[0].config=config;process.stdout.write(JSON.stringify(results));worker.terminate();}
});
worker.postMessage({id:0,type:'config'});
