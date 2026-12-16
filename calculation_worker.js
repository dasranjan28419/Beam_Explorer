/* All physics runs off the browser's rendering thread. No network requests. */
'use strict';
importScripts('config.js','geometry.js','expressions.js','numerics.js','beam_model.js');
self.onmessage = ({data: message}) => {
  const {id,type,request}=message;
  try {
    let data;
    if(type==='config')data=BeamModel.config();
    else if(type==='analyze')data=BeamModel.analyze(request);
    else if(type==='report')data=BeamModel.report(request);
    else throw new Error('Unknown calculation request.');
    self.postMessage({id,ok:true,data});
  } catch(error) {
    self.postMessage({id,ok:false,error:error.message||'The calculation could not be completed.'});
  }
};
