/* Transport failures, recovery, coalescing, and validation errors must reach UI. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
class FakeWorker{
 static instances=[];
 constructor(url){assert.equal(url,'calculation_worker.js');this.sent=[];FakeWorker.instances.push(this);}
 postMessage(message){this.sent.push(message);}
 terminate(){this.terminated=true;}
 reply(message){this.onmessage({data:message});}
}
async function main(){
 const context=vm.createContext({Worker:FakeWorker});vm.runInContext(read('worker_client.js'),context);
 const first=context.BeamWorker.request('config'),second=context.BeamWorker.request('analyze',{L:1});
 let worker=FakeWorker.instances[0];assert.equal(worker.sent.length,2);
 const [a,b]=worker.sent;
 worker.reply({id:b.id,ok:true,data:{L:1}});worker.reply({id:a.id,ok:true,data:{materials:[]}});
 assert.equal((await second).data.L,1);assert.equal((await first).data.materials.length,0);
 const bad=context.BeamWorker.request('analyze',{L:-1});
 worker.reply({id:worker.sent.at(-1).id,ok:false,error:'Beam length must be positive.'});
 assert.equal((await bad).ok,false);
 const pending=context.BeamWorker.request('analyze',{});
 const rejection=assert.rejects(pending,/worker crashed/);worker.onerror({message:'worker crashed'});await rejection;
 assert.ok(worker.terminated);
 const recovered=context.BeamWorker.request('config');worker=FakeWorker.instances[1];
 worker.reply({id:worker.sent[0].id,ok:true,data:{ready:true}});assert.ok((await recovered).data.ready);
 const invalidMessage=context.BeamWorker.request('config');const invalidRejection=assert.rejects(invalidMessage,/Could not read/);
 worker.onmessageerror();await invalidRejection;
 // Execute the actual UI pump with a deferred worker bridge. Only the newest
 // slider input is queued, and invalid user inputs preserve the last good plot.
 const source=read('app.js'),jobs=[],drawn=[],warnings=[];
 const ui=vm.createContext({
  BeamWorker:{request:(type,req)=>new Promise(resolve=>jobs.push({type,req,resolve}))},
  requestBody:()=>({L:ui.length}),length:1,
  onResult:(data,req)=>drawn.push(req.L),onInputError:msg=>warnings.push(msg),showServerProblem:()=>{},
 });
 vm.runInContext(source.slice(source.indexOf('  const net ='),source.indexOf('  // If the worker fails')),ui);
 ui.analyze();assert.equal(jobs.length,1);ui.length=2;ui.analyze();ui.length=3;ui.analyze();
 jobs[0].resolve({ok:true,data:{}});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(jobs.length,2);assert.equal(jobs[1].req.L,3);
 jobs[1].resolve({ok:false,error:'Invalid I(x)'});await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(drawn,[]);assert.deepEqual(warnings,['Invalid I(x)']);
 ui.length=4;ui.analyze();jobs[2].resolve({ok:true,data:{}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(drawn,[4]);
 // Superseded errors must not revert newer controls.
 ui.length=5;ui.analyze();ui.length=6;ui.analyze();
 jobs[3].resolve({ok:false,error:'Stale invalid length'});
 await new Promise(resolve=>setImmediate(resolve));
 jobs[4].resolve({ok:true,data:{}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(drawn,[4,6]);assert.deepEqual(warnings,['Invalid I(x)']);
 assert.ok(!source.includes('fetch('));assert.ok(source.includes("BeamWorker.request('config')"));
 const html=read('index.html');assert.ok(html.indexOf('worker_client.js')<html.indexOf('src="app.js"'));
 console.log('Worker bridge checks passed: correlated replies, input errors, crash recovery, malformed messages, coalesced sliders, and browser-only transport.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
