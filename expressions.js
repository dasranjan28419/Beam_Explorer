/* Bounded arithmetic parser. Never uses eval/Function or executes user code. */
(function(root){
'use strict';
function spatialFunction(expression, name, L, positive=false) {
  const syntax=()=>new Error(`Check ${name}: use numbers, x, L and functions such as sin(x) or sqrt(x).`);
  const invalid=()=>new Error(`${name} must return ${positive?'positive and finite':'finite'} numbers along the whole beam. Check the expression.`);
  if(typeof expression!=='string'||!expression.trim()||expression.trim().length>300) throw syntax();
  const input=expression.replace(/\^/g,'**'), tokens=[];
  const re=/\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([a-zA-Z_]\w*)|(\*\*|<=|>=|==|!=|[+\-*/(),<>]))/gy;
  let pos=0, nodes=0;
  while(pos<input.length) {
    if(!input.slice(pos).trim())break;
    re.lastIndex=pos;const m=re.exec(input);if(!m)throw syntax();
    tokens.push(m[1]?{value:Number(m[1]),number:true}:{value:m[2]||m[3]});pos=re.lastIndex;
  }
  let i=0;
  const peek=()=>tokens[i]?.value;
  const take=x=>{if(peek()!==x)throw syntax();i++;};
  const node=f=>{if(++nodes>45)throw syntax();return f;};
  const funcs={sin:Math.sin,cos:Math.cos,tan:Math.tan,exp:Math.exp,log:Math.log,sqrt:Math.sqrt,abs:Math.abs,minimum:Math.min,maximum:Math.max,where:(c,a,b)=>c?a:b};
  function atom(){
    const token=tokens[i++];if(!token)throw syntax();
    if(token.number)return node(()=>token.value);
    if(token.value==='('){const f=compare();take(')');return f;}
    if(['x','L','pi','e'].includes(token.value))return node(x=>({x,L,pi:Math.PI,e:Math.E})[token.value]);
    if(Object.hasOwn(funcs,token.value)){
      take('(');const args=[];if(peek()!==')'){args.push(compare());while(peek()===','){i++;args.push(compare());}}take(')');
      const count=token.value==='where'?3:['minimum','maximum'].includes(token.value)?2:1;
      if(args.length!==count)throw syntax();
      return node(x=>funcs[token.value](...args.map(f=>f(x))));
    }
    throw syntax();
  }
  function power(){const a=atom();if(peek()!=='**')return a;i++;const b=unary();return node(x=>{const p=b(x);if(Math.abs(p)>32)throw invalid();return a(x)**p;});}
  function unary(){if(peek()==='+'||peek()==='-'){const sign=peek()==='-'?-1:1;i++;const f=unary();return node(x=>sign*f(x));}return power();}
  function product(){let a=unary();while(peek()==='*'||peek()==='/'){const op=peek();i++;const b=unary(),left=a;a=node(x=>op==='*'?left(x)*b(x):left(x)/b(x));}return a;}
  function sum(){let a=product();while(peek()==='+'||peek()==='-'){const op=peek();i++;const b=product(),left=a;a=node(x=>op==='+'?left(x)+b(x):left(x)-b(x));}return a;}
  function compare(){const a=sum(),op=peek();if(!['<','<=','>','>=','==','!='].includes(op))return a;i++;const b=sum();return node(x=>{const l=a(x),r=b(x);return {'<':()=>l<r,'<=':()=>l<=r,'>':()=>l>r,'>=':()=>l>=r,'==':()=>l===r,'!=':()=>l!==r}[op]();});}
  const tree=compare();if(i!==tokens.length)throw syntax();
  const fn=x=>{let value;try{value=Number(tree(x));}catch(e){throw invalid();}if(!Number.isFinite(value)||(positive&&value<=0))throw invalid();return value;};
  for(let k=0;k<=2000;k++)fn(L*k/2000);
  return fn;
}
if(typeof module!=='undefined'&&module.exports)module.exports=spatialFunction;else root.BeamExpression=spatialFunction;
})(globalThis);
