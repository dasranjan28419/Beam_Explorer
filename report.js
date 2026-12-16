/* Standalone, printable report. No theme, network or live application dependencies. */
(function(root) {
'use strict';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number = v => Number.isFinite(v) ? Number(v.toPrecision(6)).toLocaleString('en-US', {maximumSignificantDigits:6}) : '—';
function build(data, context) {
  const {request:req, units, material, section, created, unitSystem} = context;
  const val = (v,q) => v / units.factors[q];
  const text = (v,q) => `${number(val(v,q))} ${units.labels[q]}`;
  const table = (headers,rows) => `<table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const block = (title,body) => `<section><h2>${esc(title)}</h2>${body}</section>`;
  const conditions = (headers,rows) => `<dl class="conditions">${rows.map(([key,value])=>`<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
  const tables = [], extremaRows = [];
  const comparisons = { mohr: [], element: [], depth: [], sigma: [], tau: [], vm: [] };
  const pair = (title,views) => block(title,`<div class="report-pair">${views.map(view=>`<article>${view}</article>`).join('')}</div>`);
  function pointExtrema(points,axis=1) {
    let max=points[0],min=points[0],absolute=points[0];
    for(const point of points){
      if(point[axis]>max[axis])max=point;
      if(point[axis]<min[axis])min=point;
      if(Math.abs(point[axis])>Math.abs(absolute[axis]))absolute=point;
    }
    return {max,min,absolute};
  }
  function plotExtrema(title,series,xlabel,ylabel,axis=1) {
    return series.map(s=>{
      const e=pointExtrema(s.points,axis),coordinate=axis===1?0:1;
      const valueLabel=axis===1?ylabel:xlabel,positionLabel=axis===1?xlabel:ylabel;
      const value=p=>number(p[axis]),at=p=>`${positionLabel}: ${number(p[coordinate])}`;
      extremaRows.push([title,s.name,`Maximum ${valueLabel}: ${value(e.max)}`,at(e.max)],
        [title,s.name,`Maximum magnitude ${valueLabel}: ${number(Math.abs(e.absolute[axis]))} (signed value ${value(e.absolute)})`,at(e.absolute)]);
      return `<p class="plot-extrema"><b>${esc(s.name)}</b>: maximum ${esc(valueLabel)} = ${esc(value(e.max))} at ${esc(at(e.max))}; maximum magnitude = ${esc(number(Math.abs(e.absolute[axis])))} (signed value ${esc(value(e.absolute))}) at ${esc(at(e.absolute))}.</p>`;
    }).join('');
  }
  const colors = ['#2867a4','#bd4a35'];
  const models = [{name:'Simple theory',response:data.linear,x:data.linear.x,shapeX:data.linear.x,shapeY:data.linear.deflection,mohr:data.mohr,field:data.field}];
  if(data.rod) models.push({name:'Rod model',response:data.rod,x:data.rod.s,shapeX:data.rod.Rx,shapeY:data.rod.Ry,mohr:data.mohr_rod,field:data.field_rod});
  let plotIndex = 0;
  function plot(title,series,xlabel,ylabel,equalAxes=false,options={}) {
    const width=options.paired?520:760,height=options.paired?440:360;
    const left=92,right=width-38,top=options.paired?62:40,bottom=height-75;
    const W=right-left,H=bottom-top;
    const points=series.flatMap(s=>s.points),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    let xmin=Math.min(0,...xs),xmax=Math.max(...xs),ymin=Math.min(0,...ys),ymax=Math.max(0,...ys);
    if(xmax===xmin)xmax=xmin+1;
    if(ymin===ymax){ymin-=1;ymax+=1;}
    const pad=(ymax-ymin)*.08;ymin-=pad;ymax+=pad;
    if(options.bounds)({xmin,xmax,ymin,ymax}=options.bounds);
    if(equalAxes){
      const scale=Math.max((xmax-xmin)/W,(ymax-ymin)/H);
      const cx=(xmin+xmax)/2,cy=(ymin+ymax)/2;
      xmin=cx-W*scale/2;xmax=cx+W*scale/2;ymin=cy-H*scale/2;ymax=cy+H*scale/2;
    }
    const sx=x=>left+(x-xmin)/(xmax-xmin)*W,sy=y=>bottom-(y-ymin)/(ymax-ymin)*H;
    const ticks=Array.from({length:5},(_,i)=>i/4);
    const id=`report-plot-${++plotIndex}`;
    const grid=ticks.map(f=>{
      const x=xmin+f*(xmax-xmin),y=ymin+f*(ymax-ymin);
      return `<path d="M${sx(x)},${top}V${bottom} M${left},${sy(y)}H${right}" stroke="#ddd" fill="none"/><text class="axis-tick" x="${sx(x)}" y="${bottom+22}" text-anchor="middle">${esc(number(x))}</text><text class="axis-tick" x="85" y="${sy(y)+4}" text-anchor="end">${esc(number(y))}</text>`;
    }).join('');
    return block(title,`<svg role="img" aria-labelledby="${id}" viewBox="0 0 ${width} ${height}"><title id="${id}">${esc(title)}</title>${grid}<path d="M${left},${sy(0)}H${right} M${left},${top}V${bottom}" stroke="#555" fill="none"/>${series.map((s,i)=>`<path d="${s.points.map(([x,y],j)=>`${j?'L':'M'}${sx(x)},${sy(y)}`).join(' ')}" fill="none" stroke="${colors[i%2]}" stroke-width="2" ${i===0&&series.length>1?'stroke-dasharray="6 4"':''}/><text x="${options.paired?left:110+i*290}" y="${options.paired?22+i*22:22}" fill="${colors[i%2]}">${esc(s.name)}</text>`).join('')}<text x="${(left+right)/2}" y="${height-18}" text-anchor="middle">${esc(xlabel)}</text><text transform="translate(17 ${(top+bottom)/2}) rotate(-90)" text-anchor="middle">${esc(ylabel)}</text></svg>${options.summary || plotExtrema(title,series,xlabel,ylabel,options.extremaAxis ?? 1)}`);
  }
  function dimensionedSection() {
    const outer=data.section.outer,holes=data.section.holes;
    const xs=outer.map(p=>p[0]),ys=outer.map(p=>p[1]);
    const w=Math.max(...xs)-Math.min(...xs),h=Math.max(...ys)-Math.min(...ys);
    const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
    const scale=Math.min(250/w,230/h),sx=x=>260+x*scale,sy=y=>185-y*scale;
    const path=points=>points.map(([x,y],i)=>`${i?'L':'M'}${sx(x-cx)},${sy(y-cy)}`).join(' ')+'Z';
    const line=(a,b,extra='')=>`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#475569" stroke-width="1.2" ${extra}/>`;
    const marks=(context.dimensionMarks||[]).map(({key,a,b,side})=>{
      const start=[sx(a[0]),sy(a[1])],end=[sx(b[0]),sy(b[1])];
      let p=start,q=end,label,anchor='middle',rotate='',guides='';
      if(side==='bottom'){
        p=[start[0],sy(-h/2)+28];q=[end[0],p[1]];label=[260,p[1]+18];guides=line(start,p)+line(end,q);
      }else if(side==='right'){
        p=[sx(w/2)+28,start[1]];q=[p[0],end[1]];label=[p[0]+18,185];guides=line(start,p)+line(end,q);
        rotate=`transform="rotate(-90 ${label[0]} ${label[1]})"`;
      }else{
        const mid=[(start[0]+end[0])/2,(start[1]+end[1])/2];
        const target=side==='left'?[sx(-w/2)-28,mid[1]]:[260,sy(h/2)-28];
        label=side==='left'?[target[0]-6,target[1]]:[target[0],target[1]-8];anchor=side==='left'?'end':'middle';
        guides=line(mid,target,'stroke-dasharray="4 3"');
      }
      const dx=q[0]-p[0],dy=q[1]-p[1],length=Math.hypot(dx,dy)||1,tick=[-dy/length*4,dx/length*4];
      return `<g data-dimension="${esc(key)}">${guides}${line(p,q)}${[p,q].map(v=>line([v[0]-tick[0],v[1]-tick[1]],[v[0]+tick[0],v[1]+tick[1]])).join('')}<text x="${label[0]}" y="${label[1]}" ${rotate} text-anchor="${anchor}" dominant-baseline="middle" style="font-size:14px;paint-order:stroke;stroke:white;stroke-width:3px;stroke-linejoin:round">${esc(key)} = ${esc(text(req.dims[key],'length'))}</text></g>`;
    }).join('');
    return `<svg class="dimensioned-section" viewBox="0 0 520 390" role="img" aria-label="${esc(section)} with section dimensions"><path d="${[outer,...holes].map(path).join(' ')}" fill="#d8e3ec" fill-rule="evenodd" stroke="#334155" stroke-width="1.8"/>${marks}</svg><p class="section-dimensions">${Object.entries(req.dims).map(([key,value])=>`${esc(key)} = ${esc(text(value,'length'))}`).join(' · ')}</p>`;
  }
  let body = block('Conditions', conditions(['Condition','Value'],[
    ['Source lesson',req.level],['Support','Cantilever: fixed at x = 0, free at x = L'],['Length',text(data.L,'length')],
    ['Material',material],['Young’s modulus E',text(data.E,'E')],['Cross-section',section],
    ...Object.entries(req.dims).map(([key,v])=>[`Section dimension ${key}`,text(v,'length')]),
    ['Area A',text(data.section.area,'area')],['Second moment of area I at x = 0',text(data.section.I,'inertia')],
    ['Calculated section I',text(data.section.calculated_I,'inertia')],['Manual I override',req.I_override==null?'None':text(req.I_override,'inertia')],
    ['Type of load',req.level===0?'Unloaded':req.level===1?'Point load':req.level===2?'Distributed load':req.load_type],
    ['Point force P',text(data.P,'force')],['Distributed load w (mean if spatial)',text(data.w,'dist_load')],
    ['End moment M₀',text(data.M0,'moment')],['Axial force F',text(data.F,'force')],
    ['Spatial properties',data.advanced?'Enabled':'Disabled'],
    ...(data.advanced?[['I(x)',`${req.i_expr || data.section.I} [${req.i_expr_unit}]`],['w(x)',`${req.w_expr || data.w} [${req.w_expr_unit}]`]]:[]),
    ['Selected x',text(data.mohr.x,'length')],['Selected y (from neutral axis)',text(data.mohr.y,'deflection')],['Element angle θ',`${req.theta}°`],['Display units',unitSystem],
  ])+'<p>Positive P and w act downward; downward deflection is negative. Positive M₀ turns counter-clockwise; positive F pulls. Simple theory uses small bends; the rod model follows large rotations with loads in its local frame. Beam shapes below use true physical coordinates.</p>');
  const beamView=context.viewImage && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(context.viewImage)
    ? `<img class="beam-view" alt="Current 3D beam and load arrows" src="${context.viewImage}"><p>${esc(context.viewLabel)} view. Deformation scale: ×${esc(number(context.drawScale))}.</p>`
    : '<p>Beam view unavailable.</p>';
  body=`<section id="reportOverview" class="report-overview"><article><h2>Current beam view</h2>${beamView}</article><article><h2>Chosen cross-section</h2><p>${esc(section)}</p>${dimensionedSection()}</article></section>`+body;
  if(data.rod_error) body+=`<p class="warning">Rod model unavailable: ${esc(data.rod_error)}. Simple theory results follow.</p>`;
  tables.push(block('Result summary',table(['Model','Tip horizontal position','Tip deflection','Wall shear','Wall moment','Tip axial force'],models.map(m=>[m.name,text(m.shapeX.at(-1),'length'),text(m.shapeY.at(-1),'deflection'),text(m.response.shear[0],'force'),text(m.response.moment[0],'moment'),text(m.response.axial.at(-1),'force')]))));
  body+=plot('Bent shape',models.map(m=>({name:m.name,points:m.shapeX.map((x,i)=>[val(x,'length'),val(m.shapeY[i],'length')])})),`Horizontal position (${units.labels.length})`,`Height (${units.labels.length})`,true);
  for(const [key,title,q] of [['deflection','Deflection','deflection'],['moment','Bending moment','moment'],['shear','Shear force','force'],['axial','Axial force','force']]) {
    const values=m=>key==='deflection'?m.shapeY:m.response[key];
    body+=plot(title,models.map(m=>({name:m.name,points:m.x.map((x,i)=>[val(x,'length'),val(values(m)[i],q)])})),`Position x / rod arc length s (${units.labels.length})`,`${title} (${units.labels[q]})`);
  }
  if(data.spatial) {
    body+=plot('Spatial second moment of area', [{name:'I(x)',points:data.spatial.x.map((x,i)=>[val(x,'length'),val(data.spatial.I[i],'inertia')])}],`Position (${units.labels.length})`,`I (${units.labels.inertia})`);
    body+=plot('Distributed loading', [{name:'w(x)',points:data.spatial.x.map((x,i)=>[val(x,'length'),val(data.spatial.w[i],'dist_load')])}],`Position (${units.labels.length})`,`w (${units.labels.dist_load})`);
    tables.push(block('Distributed load total',table(['Total distributed load'],[[text(data.spatial.total_w,'force')]])));
  }
  const circlePoints=models.flatMap(m=>[[val(m.mohr.centre-m.mohr.radius,'stress'),-val(m.mohr.radius,'stress')],[val(m.mohr.centre+m.mohr.radius,'stress'),val(m.mohr.radius,'stress')]]);
  const circlePad=Math.max(...circlePoints.flat().map(Math.abs),1e-6)*.12;
  const mohrBounds={xmin:Math.min(...circlePoints.map(p=>p[0]))-circlePad,xmax:Math.max(...circlePoints.map(p=>p[0]))+circlePad,
    ymin:Math.min(...circlePoints.map(p=>p[1]))-circlePad,ymax:Math.max(...circlePoints.map(p=>p[1]))+circlePad};
  for(const m of models) {
    const p=m.mohr;
    const location=`x / s = ${text(p.x,'length')}, y = ${text(p.y,'deflection')}`;
    const maxNormal=Math.abs(p.sigma1)>=Math.abs(p.sigma2)?{value:p.sigma1,angle:p.theta_p}:{value:p.sigma2,angle:p.theta_p+90};
    const mohrSummary=`Maximum normal stress σ₁ = ${text(p.sigma1,'stress')} at θ = ${number(p.theta_p)}°; maximum shear τmax = ${text(p.tau_max,'stress')} at θ = ${number(p.theta_p-45)}°. Maximum normal stress magnitude = ${text(Math.abs(maxNormal.value),'stress')} (signed value ${text(maxNormal.value,'stress')}) at θ = ${number(maxNormal.angle)}°. Point: ${location}.`;
    extremaRows.push(['Mohr’s circle',m.name,`Maximum normal stress magnitude (signed value) = ${text(maxNormal.value,'stress')}`,`${location}, θ = ${number(maxNormal.angle)}°`],
      ['Mohr’s circle',m.name,`σ₁ = ${text(p.sigma1,'stress')}`,`${location}, θ = ${number(p.theta_p)}°`],
      ['Mohr’s circle',m.name,`τmax = ${text(p.tau_max,'stress')}`,`${location}, θ = ${number(p.theta_p-45)}°`]);
    comparisons.mohr.push(plot(`Mohr’s circle · ${m.name}`, [{name:'Circle',points:Array.from({length:181},(_,i)=>{const a=i*Math.PI/90;return [val(p.centre+p.radius*Math.cos(a),'stress'),val(p.radius*Math.sin(a),'stress')];})}, {name:`Rotated plane θ = ${p.theta}°`,points:[[val(p.centre,'stress'),0],[val(p.sigma_t,'stress'),val(p.tau_t,'stress')]]}],`Normal stress σ (${units.labels.stress})`,`Shear stress τ (${units.labels.stress})`,true,{paired:true,bounds:mohrBounds,summary:`<p class="plot-extrema">${esc(mohrSummary)}</p>`}));
    tables.push(block(`Point stress values · ${m.name}`,table(['Stress quantity','Value'],[['σx',p.sigma_x],['τxy',p.tau_xy],['σ₁',p.sigma1],['σ₂',p.sigma2],['σθ',p.sigma_t],['σθ+90°',p.sigma_t2],['τθ',p.tau_t],['τmax',p.tau_max]].map(([k,v])=>[k,text(v,'stress')]).concat([['Principal angle θp',`${number(p.theta_p)}°`]]))));
    // Element diagram shares the UI's convention: positive normal stress points outwards.
    const arrow=(x,y,dx,dy,value,color)=>{
      const sign=Math.sign(value);if(!sign)return '';
      const a=sign>0?[x,y]:[x+dx,y+dy],b=sign>0?[x+dx,y+dy]:[x,y];
      return `<path d="M${a[0]},${a[1]}L${b[0]},${b[1]}" stroke="${color}" stroke-width="3" marker-end="url(#element-head)"/>`;
    };
    const face=p.sigma_t>=p.sigma_t2?{value:p.sigma_t,angle:p.theta}:{value:p.sigma_t2,angle:p.theta+90};
    extremaRows.push(['Stress element',m.name,`Maximum normal stress on displayed faces = ${text(face.value,'stress')}`,`${location}, face normal θ = ${number(face.angle)}°`]);
    comparisons.element.push(block(`Stress element · ${m.name}`,`<svg viewBox="0 0 760 340" role="img" aria-label="Rotated stress element"><defs><marker id="element-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z"/></marker></defs><g transform="translate(380 170) rotate(${-p.theta})"><rect x="-55" y="-55" width="110" height="110" fill="#edf3f7" stroke="#333"/>${arrow(58,0,55,0,p.sigma_t,colors[0])}${arrow(-58,0,-55,0,p.sigma_t,colors[0])}${arrow(0,-58,0,-55,p.sigma_t2,colors[0])}${arrow(0,58,0,55,p.sigma_t2,colors[0])}${arrow(70,24,0,-48,p.tau_t,colors[1])}${arrow(-70,-24,0,48,p.tau_t,colors[1])}${arrow(-24,-70,48,0,p.tau_t,colors[1])}${arrow(24,70,-48,0,p.tau_t,colors[1])}<text x="120" y="5">x′</text><text x="5" y="-120">y′</text></g></svg><p>θ = ${esc(p.theta)}°. Blue: normal stress. Red: shear stress. Arrow lengths indicate direction. Values are in the tables at the end.</p><p class="plot-extrema">Maximum normal stress on the displayed faces = ${esc(text(face.value,'stress'))} at face normal θ = ${esc(number(face.angle))}°; maximum magnitude = ${esc(text(Math.max(Math.abs(p.sigma_t),Math.abs(p.sigma_t2)),'stress'))}; shear = ${esc(text(p.tau_t,'stress'))}. Point: ${esc(location)}; θ = ${esc(number(p.theta))}°.</p>`));
    comparisons.depth.push(plot(`Along section height · ${m.name}`, [{name:'Normal stress σ',points:p.depth.y.map((y,i)=>[val(p.depth.sigma[i],'stress'),val(y,'deflection')])},{name:'Shear stress τ',points:p.depth.y.map((y,i)=>[val(p.depth.tau[i],'stress'),val(y,'deflection')])}],`Stress (${units.labels.stress})`,`Section height y (${units.labels.deflection})`,false,{paired:true,extremaAxis:0}));
    for(const [key,title] of [['sigma','Normal stress σ'],['tau','Shear stress τ'],['vm','von Mises stress']]) {
      const field=m.field,values=field[key];
      const bound=Math.max(...models.flatMap(model=>model.field[key].flat().map(Math.abs)),1e-9);
      const low=key==='vm'?0:-bound,high=bound,span=high-low;
      const points=values.flatMap((row,i)=>row.map((v,j)=>[field.xs[i],field.ys[j],v]));
      const stats=pointExtrema(points,2);
      const at=point=>`x / s = ${text(point[0],'length')}, y = ${text(point[1],'deflection')}`;
      const summary=`Maximum = ${text(stats.max[2],'stress')} at ${at(stats.max)}; maximum magnitude = ${text(Math.abs(stats.absolute[2]),'stress')} (signed value ${text(stats.absolute[2],'stress')}) at ${at(stats.absolute)}.`;
      extremaRows.push([`${title} contour`,m.name,`Maximum = ${text(stats.max[2],'stress')}`,at(stats.max)],
        [`${title} contour`,m.name,`Maximum magnitude (signed value) = ${text(stats.absolute[2],'stress')}`,at(stats.absolute)]);
      const y0=field.ys[0],y1=field.ys.at(-1),dx=630/(field.xs.length-1),dy=235/(field.ys.length-1);
      const cells=values.slice(0,-1).map((row,i)=>row.slice(0,-1).map((v,j)=>`<rect x="${85+i*dx}" y="${40+(field.ys.length-2-j)*dy}" width="${dx+.2}" height="${dy+.2}" fill="hsl(${240-240*(v-low)/span} 65% 48%)"/>`).join('')).join('');
      comparisons[key].push(block(`${title} contour · ${m.name}`,`<svg viewBox="0 0 760 360" role="img" aria-label="${esc(title)} contour">${cells}<text x="85" y="300">0</text><text x="660" y="300">${esc(text(data.L,'length'))}</text><text x="8" y="50">${esc(number(val(y1,'deflection')))}</text><text x="8" y="275">${esc(number(val(y0,'deflection')))}</text><text x="300" y="326">Position x / rod arc length s (${esc(units.labels.length)})</text><text x="85" y="20">Height y (${esc(units.labels.deflection)})</text></svg><p>Color scale: blue = ${esc(text(low,'stress'))} → red = ${esc(text(high,'stress'))}. Section shown in reference coordinates; both models share this color scale.</p><p class="plot-extrema">${esc(summary)}</p>`));
    }
    tables.push(block(`Calculated values along the beam · ${m.name}`,table([`x / s (${units.labels.length})`,`Horizontal position (${units.labels.length})`,`Height (${units.labels.deflection})`,m.response.phi?'Angle φ (rad)':'Slope dy/dx',`V (${units.labels.force})`,`M (${units.labels.moment})`,`N (${units.labels.force})`],m.x.map((x,i)=>[number(val(x,'length')),number(val(m.shapeX[i],'length')),number(val(m.shapeY[i],'deflection')),number((m.response.phi||m.response.slope)[i]),number(val(m.response.shear[i],'force')),number(val(m.response.moment[i],'moment')),number(val(m.response.axial[i],'force'))]))));
    tables.push(block(`Calculated values along section height · ${m.name}`,table([`y (${units.labels.deflection})`,`σ (${units.labels.stress})`,`τ (${units.labels.stress})`],p.depth.y.map((y,i)=>[number(val(y,'deflection')),number(val(p.depth.sigma[i],'stress')),number(val(p.depth.tau[i],'stress'))]))));
  }
  body+=pair('Mohr’s circle comparison',comparisons.mohr);
  body+=pair('Stress element comparison',comparisons.element);
  body+=pair('Along section height comparison',comparisons.depth);
  for(const [key,title] of [['sigma','Normal stress σ'],['tau','Shear stress τ'],['vm','von Mises stress']])body+=pair(`${title} contour comparison`,comparisons[key]);
  body+='<div id="valueTables"><h2>Tables of values</h2><p>Extrema use the plotted calculation samples; Mohr stress limits are analytical. Where several positions tie, the first sampled position is listed. Maximum magnitude includes the sign of the governing value.</p>';
  body+=block('Plot maxima and positions',table(['Plot','Model / series','Value','Position'],extremaRows));
  body+=tables.join('')+'</div>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Beam analysis report</title><style>body{font:14px system-ui,sans-serif;color:#17232c;background:white;max-width:1000px;margin:24px auto;padding:0 20px}h1{font-size:28px}h2{font-size:19px;margin-top:26px}.report-overview{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:20px;align-items:start;break-inside:avoid}.report-overview article{min-width:0}.report-overview .dimensioned-section{display:block;width:100%;height:auto}.section-dimensions{font-size:12px;line-height:1.6}.conditions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 20px}.conditions div{border-bottom:1px solid #ddd;padding:6px 0}.conditions dt{font-weight:600}.conditions dd{margin:3px 0 0}.report-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;align-items:start}.report-pair article{min-width:0}.report-pair h2{font-size:15px}.report-pair svg text{font-size:17px}.report-pair svg .axis-tick{font-size:13px}.plot-extrema{font-size:12px;line-height:1.5;margin:6px 0 12px}.report-pair>article>section{break-inside:avoid}#valueTables{break-before:page}table{width:100%;border-collapse:collapse;margin:12px 0;font-variant-numeric:tabular-nums}th,td{text-align:left;border-bottom:1px solid #ccd3d9;padding:6px 8px}th{background:#edf1f4}.beam-view{display:block;max-width:100%;max-height:480px;margin:auto;background:#eef2f0;break-inside:avoid}svg{width:100%;height:auto;max-height:480px}svg text{font:12px system-ui,sans-serif}section{margin-bottom:24px}button{font:inherit;padding:10px 18px;cursor:pointer}.warning{color:#8a3419}thead{display:table-header-group}tr{break-inside:avoid}@media print{body{margin:0;max-width:none;padding:0}.tools{display:none}.report-pair{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;break-inside:avoid}.plot-extrema{font-size:10px}svg{break-inside:avoid}h2{break-after:avoid}section{break-inside:auto}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}@page{size:A4;margin:14mm}</style></head><body>${context.embedded ? '' : '<div class="tools"><button onclick="window.print()">Print / Save as PDF</button><p>Choose Save as PDF in your browser’s print dialog.</p></div>'}<h1>Beam analysis report</h1><p>Created ${esc(created)} · Snapshot of the current beam and loading conditions.</p>${body}</body></html>`;
}
const api={build};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BeamReport=api;
})(globalThis);
