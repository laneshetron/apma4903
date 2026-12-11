// Standalone evaluation of a packed sine-basis reduced model exported by
// semi_analytic_benchmark.mjs (reducedProbe.artifact=true). No solver calls.
const cheb=(x,d)=>{const a=new Float64Array(d+1);a[0]=1;if(d)a[1]=x;for(let j=2;j<=d;j++)a[j]=2*x*a[j-1]-a[j-2];return a;};
const scale=(x,a)=>a[0]===a.at(-1)?0:2*(x-a[0])/(a.at(-1)-a[0])-1;
export function prepareValue(model,t,eta=1,riskScale=1){
 if(model.config.pBasis!=="sine")throw Error("Standalone evaluator supports sine models only");
 if(!Number.isFinite(t)||t<0||t>1||!Number.isFinite(eta)||eta<model.trainEta[0]||eta>model.trainEta.at(-1)||!Number.isFinite(riskScale)||riskScale<model.trainRisk[0]||riskScale>model.trainRisk.at(-1))throw Error("Outside fitted time/parameter range");
 const {L,active,config}=model,PC=model.pBasisCount,QC=config.qDegree+1,BC=PC*QC,EC=model.trainEta.length,RC=model.trainRisk.length,TC=config.tDegree+1;
 const b=model.blocks.find(b=>t<=b.right+1e-12)||model.blocks.at(-1),tb=cheb(2*(t-b.left)/(b.right-b.left)-1,TC-1),eb=cheb(scale(eta,model.trainEta),EC-1),gb=cheb(scale(riskScale,model.trainRisk),RC-1),c=new Float64Array(2*BC);
 let j=0;
 for(let s=0;s<2;s++)for(let g=0;g<RC;g++)for(let m=0;m<(s===1?1:EC);m++)for(let l=0;l<TC;l++)for(const k of active)c[s*BC+k]+=gb[g]*eb[m]*tb[l]*b.coeff[j++];
 if(j!==b.coeff.length)throw Error("Malformed coefficient block");
 return function value(s,p,q){
  if(![0,1].includes(s)||!Number.isFinite(p)||p<0||p>1||!Number.isInteger(q)||q<-5||q>5)throw Error("Outside state domain");
  let v=-.02*q*q*p*(1-p);if(t===1)return v;
  const pb=new Float64Array(PC),qb=cheb(q/5,QC-1);pb[0]=1;pb[1]=2*p-1;
  if(p>0&&p<1){const x=Math.log(p/(1-p));if(Math.abs(x)<L)for(let a=2;a<PC;a++)pb[a]=Math.sin((a-1)*Math.PI*(x+L)/(2*L))/Math.cosh(x/2);}
  for(const k of active)v+=c[s*BC+k]*pb[Math.floor(k/QC)]*qb[k%QC];return v;
 };
}
// Direct joint Hamiltonian using analytical continuation at both news
// destinations, with the same augmented finite quote set as the reference.
// The surrogate is fitted to a linear-news-interpolation solver; direct
// off-grid use is a distinct policy and must be validated independently.
export function quoteFromValue(value,{s,p,q,t,eta=1,step=.005}){
 const A=12,k=20,D=.3,lambda=.3,h=13.12284015907404*eta*Math.exp(-.5*((t-.65)/.07)**2),rates=[lambda,s===0?h:0],rho=[.15,.5];
 if(!Number.isFinite(step)||step<=0||Math.abs(D/step-Math.round(D/step))>1e-9)throw Error("Invalid tick grid");
 const v=value(s,p,q),distances=[];
 for(let side=0;side<2;side++){
  const qq=q+(side===0?1:-1);if(qq<-5||qq>5){distances.push(null);continue;}
  const w=side===0?1-p:p,f=side===0?p:1-p,cap=Math.min(D,f),z=rho.map(r=>r*f),d=value(s,p,qq)-v;
  const g=rho.map((r,j)=>{const y=side===0?(1-r)*p:p+r*(1-p),ss=j===0?s:1;return value(ss,y,qq)-value(ss,y,q);});
  const actions=[0,cap,...z.map(a=>Math.min(cap,a))];for(let j=0;j<=Math.round(D/step);j++)actions.push(Math.min(cap,j*step));
  let best=-Infinity,delta=0;for(const x of actions){let a=A*Math.exp(-k*x)*(x+d);for(let j=0;j<2;j++)if(x<z[j]-1e-12)a+=rates[j]*w*(x-z[j]+g[j]);if(a>best||(a===best&&x<delta)){best=a;delta=x;}}
  distances.push(delta);
 }
 return {bidDistance:distances[0],askDistance:distances[1],bid:distances[0]===null?null:p-distances[0],ask:distances[1]===null?null:p+distances[1]};
}
