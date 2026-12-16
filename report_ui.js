/* Modal report preview; physics and the active beam stay in the parent app. */
(function(root) {
'use strict';
function mount({$, snapshot, generate, build}) {
  const dialog=$('#reportWorkspace'), trigger=$('#reportLevel'), create=$('#createReport');
  const print=$('#printReport'), preview=$('#reportPreview'), status=$('#reportStatus');
  const loading=$('#reportLoading'), elapsed=$('#reportElapsed');
  let generation=0, timer=null, busy=false;
  function stopLoading() {
    if(timer!==null)clearInterval(timer);
    timer=null;busy=false;loading.hidden=true;create.disabled=false;
    dialog.setAttribute('aria-busy','false');
  }
  function finishClose() {
    generation++;stopLoading();preview.onload=null;
    trigger.classList.remove('active');trigger.setAttribute('aria-expanded','false');
    trigger.focus();
  }
  function close() { if(dialog.open)dialog.close(); }
  dialog.addEventListener('close',finishClose);
  $('#closeReport').addEventListener('click',close);
  trigger.addEventListener('click',()=>{
    if(dialog.open)return;
    generation++;stopLoading();print.hidden=true;preview.hidden=true;
    preview.onload=null;preview.removeAttribute('srcdoc');
    status.textContent='Choose Generate report to begin.';
    dialog.showModal();trigger.classList.add('active');trigger.setAttribute('aria-expanded','true');
    create.focus();
  });
  create.addEventListener('click',async()=>{
    if(busy)return;
    const token=++generation;
    print.hidden=true;preview.hidden=true;loading.hidden=false;create.disabled=true;busy=true;
    dialog.setAttribute('aria-busy','true');
    elapsed.textContent='0 seconds elapsed';status.textContent='Calculating the current beam and loads…';
    const started=Date.now();
    timer=setInterval(()=>{elapsed.textContent=`${Math.floor((Date.now()-started)/1000)} seconds elapsed`;},250);
    try {
      const context=snapshot(),data=await generate(context.request);
      if(token!==generation||!dialog.open)return;
      status.textContent='Preparing plots and report preview…';
      const html=build(data,context);
      preview.onload=()=>{
        if(token!==generation||!dialog.open)return;
        preview.onload=null;stopLoading();preview.hidden=false;print.hidden=false;
        elapsed.textContent=`${((Date.now()-started)/1000).toFixed(1)} seconds`;
        status.textContent=`Report ready in ${elapsed.textContent}. Use Print / Save as PDF.`;
      };
      preview.srcdoc=html;
    } catch(error) {
      if(token!==generation||!dialog.open)return;
      stopLoading();status.textContent=`Could not generate report: ${error.message}`;
    }
  });
  print.addEventListener('click',()=>{
    if(print.hidden||busy)return;
    try { preview.contentWindow.focus();preview.contentWindow.print(); }
    catch(error) { status.textContent=`Could not open print dialog: ${error.message}`; }
  });
  return {close};
}
const api={mount};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BeamReportUI=api;
})(globalThis);
