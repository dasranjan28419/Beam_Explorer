/* Section formulas ported from beam_model.py; all lengths in metres. */
(function(root){
"use strict";
const _circle = r => Array.from({length:96}, (_,i)=>[r*Math.cos(2*Math.PI*i/96),r*Math.sin(2*Math.PI*i/96)]);
const _rect = (b,h) => [[-b/2,-h/2],[b/2,-h/2],[b/2,h/2],[-b/2,h/2]];
const _flanged = (h,b,tw,tf) => (b*h**3-(b-tw)*(h-2*tf)**3)/12;
const calculate_moment_of_inertia_circle=r=>Math.PI*r**4/4;
const calculate_moment_of_inertia_square=a=>a**4/12;
const calculate_moment_of_inertia_rectangle=(b,h)=>b*h**3/12;
const specs={
"circle":{build:(d)=>[_circle(d["r"]),[]],area:(d)=>(Math.PI*(d["r"]**2)),inertia:(d)=>calculate_moment_of_inertia_circle(d["r"]),check:(d)=>null},
"square":{build:(d)=>[_rect(d["a"],d["a"]),[]],area:(d)=>(d["a"]**2),inertia:(d)=>calculate_moment_of_inertia_square(d["a"]),check:(d)=>null},
"rectangle":{build:(d)=>[_rect(d["b"],d["h"]),[]],area:(d)=>(d["b"]*d["h"]),inertia:(d)=>calculate_moment_of_inertia_rectangle(d["b"],d["h"]),check:(d)=>null},
"tube":{build:(d)=>[_circle(d["R"]),[_circle((d["R"]-d["t"]))]],area:(d)=>(Math.PI*((d["R"]**2)-((d["R"]-d["t"])**2))),inertia:(d)=>((Math.PI*((d["R"]**4)-((d["R"]-d["t"])**4)))/4),check:(d)=>((d["t"]>=d["R"])?"The wall thickness t must be smaller than the outer radius R.":null)},
"box":{build:(d)=>[_rect(d["b"],d["h"]),[_rect((d["b"]-(2*d["t"])),(d["h"]-(2*d["t"])))]],area:(d)=>((d["b"]*d["h"])-((d["b"]-(2*d["t"]))*(d["h"]-(2*d["t"])))),inertia:(d)=>(((d["b"]*(d["h"]**3))-((d["b"]-(2*d["t"]))*((d["h"]-(2*d["t"]))**3)))/12),check:(d)=>(((2*d["t"])>=Math.min(d["b"],d["h"]))?"Two walls (2t) must fit inside both the width and the height.":null)},
"ibeam":{build:(d)=>[[[((-d["b"])/2),((-d["h"])/2)],[(d["b"]/2),((-d["h"])/2)],[(d["b"]/2),(((-d["h"])/2)+d["tf"])],[(d["tw"]/2),(((-d["h"])/2)+d["tf"])],[(d["tw"]/2),((d["h"]/2)-d["tf"])],[(d["b"]/2),((d["h"]/2)-d["tf"])],[(d["b"]/2),(d["h"]/2)],[((-d["b"])/2),(d["h"]/2)],[((-d["b"])/2),((d["h"]/2)-d["tf"])],[((-d["tw"])/2),((d["h"]/2)-d["tf"])],[((-d["tw"])/2),(((-d["h"])/2)+d["tf"])],[((-d["b"])/2),(((-d["h"])/2)+d["tf"])]],[]],area:(d)=>(((2*d["b"])*d["tf"])+((d["h"]-(2*d["tf"]))*d["tw"])),inertia:(d)=>_flanged(d["h"],d["b"],d["tw"],d["tf"]),check:(d)=>(((2*d["tf"])>=d["h"])?"Both flanges (2 \u00d7 tf) must fit inside the height h.":((d["tw"]>=d["b"])?"The web thickness tw must be smaller than the flange width b.":null))},
"tsection":{build:(d)=>[[[((-d["tw"])/2),((-d["h"])/2)],[(d["tw"]/2),((-d["h"])/2)],[(d["tw"]/2),((d["h"]/2)-d["tf"])],[(d["b"]/2),((d["h"]/2)-d["tf"])],[(d["b"]/2),(d["h"]/2)],[((-d["b"])/2),(d["h"]/2)],[((-d["b"])/2),((d["h"]/2)-d["tf"])],[((-d["tw"])/2),((d["h"]/2)-d["tf"])]],[]],area:(d)=>((d["b"]*d["tf"])+((d["h"]-d["tf"])*d["tw"])),inertia:null,check:(d)=>((d["tf"]>=d["h"])?"The flange thickness tf must be smaller than the height h.":((d["tw"]>=d["b"])?"The web thickness tw must be smaller than the flange width b.":null))},
"channel":{build:(d)=>[[[((-d["b"])/2),((-d["h"])/2)],[(d["b"]/2),((-d["h"])/2)],[(d["b"]/2),(((-d["h"])/2)+d["tf"])],[(((-d["b"])/2)+d["tw"]),(((-d["h"])/2)+d["tf"])],[(((-d["b"])/2)+d["tw"]),((d["h"]/2)-d["tf"])],[(d["b"]/2),((d["h"]/2)-d["tf"])],[(d["b"]/2),(d["h"]/2)],[((-d["b"])/2),(d["h"]/2)]],[]],area:(d)=>(((2*d["b"])*d["tf"])+((d["h"]-(2*d["tf"]))*d["tw"])),inertia:(d)=>_flanged(d["h"],d["b"],d["tw"],d["tf"]),check:(d)=>(((2*d["tf"])>=d["h"])?"Both flanges (2 \u00d7 tf) must fit inside the height h.":((d["tw"]>=d["b"])?"The web thickness tw must be smaller than the flange width b.":null))},
"angle":{build:(d)=>[[[((-d["b"])/2),((-d["h"])/2)],[(d["b"]/2),((-d["h"])/2)],[(d["b"]/2),(((-d["h"])/2)+d["t"])],[(((-d["b"])/2)+d["t"]),(((-d["h"])/2)+d["t"])],[(((-d["b"])/2)+d["t"]),(d["h"]/2)],[((-d["b"])/2),(d["h"]/2)]],[]],area:(d)=>(d["t"]*((d["b"]+d["h"])-d["t"])),inertia:null,check:(d)=>((d["t"]>=Math.min(d["b"],d["h"]))?"The thickness t must be smaller than both legs.":null)},
};
if(typeof module!=="undefined" && module.exports) module.exports=specs; else root.BeamGeometry=specs;
})(globalThis);
