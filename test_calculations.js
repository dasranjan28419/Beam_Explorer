'use strict';
const assert=require('node:assert/strict'),model=require('./beam_model.js'),expression=require('./expressions.js');
const close=(a,b,rel=1e-10)=>assert.ok(Math.abs(a-b)<=Math.max(1e-15,rel*Math.max(Math.abs(a),Math.abs(b))),`${a} != ${b}`);
const r=.025,I=Math.PI*r**4/4,E=210e9,L=1.3,P=120,w=300,M=25;
const response=model.linearResponse(L,E*I,P,w,M);
close(response.deflection.at(-1),-P*L**3/(3*E*I)-w*L**4/(8*E*I)+M*L**2/(2*E*I));
close(response.moment[0],M-P*L-w*L**2/2);close(response.shear[0],P+w*L);
close(response.deflection[0],0);close(response.slope[0],0);
// Pure end moment has constant curvature and an exact circular centre line.
const rod=model.rodResponse(L,E,I,0,0,M),k=M/(E*I),angle=k*L;
close(rod.phi.at(-1),angle);close(rod.Rx.at(-1),Math.sin(angle)/k,1e-7);close(rod.Ry.at(-1),(1-Math.cos(angle))/k,1e-7);
// Plane-stress invariants survive rotation.
for(const theta of [-90,-31,0,22,90]){
 const m=model.mohrState(12e6,3e6,theta);close(m.sigma_t+m.sigma_t2,12e6);
 close(m.sigma1+m.sigma2,12e6);close(m.sigma1*m.sigma2,-((3e6)**2));
 close((m.sigma_t-m.centre)**2+m.tau_t**2,m.radius**2);
}
for(const [input,expected] of [['-2^2',-4],['2^-2',.25],['2**3**2',512],['where(x<L/2,3,4)',4],['minimum(2,maximum(x,1))',1],['sin(pi/2)+cos(0)+tan(0)+log(e)+sqrt(4)+abs(-2)',7]])close(expression(input,'test',1)(.5),expected);
for(const input of ['globalThis','constructor.constructor("return 1")()','x[0]','x=1','2**33','x<1<2','1/0'])assert.throws(()=>expression(input,'test',1));
assert.throws(()=>expression('1-x','I(x)',1,true));
console.log('Analytical checks passed: cantilever equations, circular rod, Mohr invariants, expression precedence and unsafe-input rejection.');
