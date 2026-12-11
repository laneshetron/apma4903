// Run: node semi_analytic_benchmark.mjs <np> <nt> <action_step> <mode> [slab] [iteration] [tol] [space] [L] [news] [scheme] [gapTol] [localTol] [perturbation JSON] [reduced JSON] [galerkin JSON] [marginal JSON]
// Modes: scan/tick (Euler), mild-tick/mild-continuous (Duhamel).
// Standalone implementation. No dependencies.
function benchmark({n=41,nt=2000,step=.01,mode="scan",slab=4,iteration="picard",tol=1e-10,space="linear",L=5,news="linear",scheme="mild",gapTol=.002,localTol=1e-7,trackSwitches=false,switchProbe=false,perturbationProbe=null,reducedProbe=null,galerkinProbe=null,marginalProbe=null,diagnosticsOnly=false}={}){
 if(!Number.isInteger(n)||n<3||n%2!==1||!Number.isInteger(nt)||nt<1||!Number.isInteger(slab)||slab<1||!(step>0)||Math.abs(.3/step-Math.round(.3/step))>1e-9||!["scan","tick","mild-tick","mild-continuous"].includes(mode))throw Error("Use odd np >=3, positive integer nt/slab, action step dividing .30, and a supported mode");
 if(!["picard","causal","anderson","uniformized"].includes(iteration)||!(tol>0))throw Error("Invalid iteration or tolerance");
 if(!["linear","logit-linear","spectral"].includes(space)||!(L>0)||!Number.isFinite(L)||(!mode.startsWith("mild")&&space!=="linear"))throw Error("Invalid spatial method or logit half-width");
 if(!["linear","spectral","hybrid"].includes(news)||(news!=="linear"&&(space!=="spectral"||iteration==="uniformized")))throw Error("Spectral news requires spectral space and non-uniformized iteration (signed interpolation weights)");
 if(!["mild","split-rk2","split-defect","split-policy","event-policy","fd-rk2"].includes(scheme)||(["split-rk2","split-defect","split-policy"].includes(scheme)&&(!mode.startsWith("mild")||space!=="spectral"||slab!==1))||(["split-policy","event-policy"].includes(scheme)&&(news!=="linear"||mode!=="mild-tick"))||(scheme==="fd-rk2"&&(space!=="linear"||mode!=="mild-tick"))||(scheme==="event-policy"&&(space!=="linear"||slab!==1||!(gapTol>0)||!(localTol>0))))throw Error("Invalid split/event scheme: event-policy requires uniform probability grid, linear news, ticks, slab=1 and positive tolerances");
 const A=12,k=20,D=.3,alpha=.6,gamma=.3,gammaT=.02,lambda=.3,rhos=[.15,.5],mass=Math.log(10),Q=11,S=2*n*Q,dp=1/(n-1),dt=1/nt;
 const logistic=x=>1/(1+Math.exp(-x));
 const p=Array.from({length:n},(_,i)=>space==="linear"?i*dp:i===0?0:i===n-1?1:logistic(-L+2*L*i/(n-1))),idx=(s,i,q)=>(s*n+i)*Q+q,vars=p.map(x=>(alpha*x*(1-x))**2);
 const times=[0,.5,.6,.65,.7,.9],snap=[],start=Date.now();
 function cdf(x){
  const z=Math.abs(x),den=Math.exp(-z*z/2)/Math.sqrt(2*Math.PI);let tail;
  if(z<5){let term=z,sum=z;for(let i=1;i<100;i++){term*=z*z/(2*i+1);sum+=term;if(Math.abs(term)<1e-16*Math.abs(sum))break;}tail=.5-den*sum;}
  else{let v=0;for(let i=80;i>=1;i--)v=i/(z+v);tail=den/(z+v);}
  return x<0?tail:1-tail;
 }
 const norm=.07*Math.sqrt(2*Math.PI)*(cdf(5)-cdf(-.65/.07));
 const hazard=t=>mass*Math.exp(-.5*((t-.65)/.07)**2)/norm;
 const kernels=rhos.map(r=>p.map(x=>[(1-r)*x,x+r*(1-x)].map(y=>{
  if(space==="linear"){let a=y*(n-1),lo=Math.min(n-2,Math.floor(a));return [lo,a-lo];}
  let lo=0,hi=n-1;while(hi-lo>1){let m=(lo+hi)>>1;if(p[m]<=y)lo=m;else hi=m;}return [lo,(y-p[lo])/(p[lo+1]-p[lo])];
 })));
 const rows=p.map(x=>[x,1-x].map(f=>{
  const z0=rhos[0]*f,z1=rhos[1]*f,cap=Math.min(D,f),ds=[0,cap,Math.min(cap,z0),Math.min(cap,z1)];
  for(let j=0;j<=Math.round(D/step);j++)ds.push(Math.min(cap,j*step));
  const grid=[...new Set(ds)].sort((a,b)=>a-b);
  const acts=grid.map(x=>[x,A*Math.exp(-k*x),x<z0-1e-12,x<z1-1e-12]);
  const breaks=tol=>[...new Set([0,cap,...[z0-tol,z1-tol].filter(x=>x>0&&x<cap)])].sort((a,b)=>a-b);
  return {z0,z1,cap,grid,acts,bc:breaks(0),bt:breaks(1e-12)};
 }));
 const terminal=new Float64Array(S);
 for(let s=0;s<2;s++)for(let i=0;i<n;i++)for(let q=0;q<Q;q++)terminal[idx(s,i,q)]=-gammaT*p[i]*(1-p[i])*(q-5)**2;
 function interp(V,s,j,i,side,q){const [lo,w]=kernels[j][i][side];let b=idx(s,lo,q);return (1-w)*V[b]+w*V[b+Q];}
 // y=-W_0(-a); reject stationary points outside the smooth interval.
 function root(d,R,lo,hi){
  if(!R){const x=1/k-d;return x>lo&&x<hi?x:NaN;}
  const a=R/A*Math.exp(1-k*d);
  if(!(a<1/Math.E))return NaN;
  let l=Math.max(0,k*(lo+d)-1),u=Math.min(1,k*(hi+d)-1);
  if(!(l<u)||a<=l*Math.exp(-l)||a>=u*Math.exp(-u))return NaN;
  for(let j=0;j<36;j++){const y=(l+u)/2;if(y*Math.exp(-y)<a)l=y;else u=y;}
  return (1+(l+u)/2)/k-d;
 }
 function opt(row,d,g0,g1,r0,r1,how){
  const {z0,z1,grid,acts}=row;let best=-Infinity,quote=0,limit=false;
  const val=(x,a,i0,i1)=>a*(x+d)+(i0?r0*(x-z0+g0):0)+(i1?r1*(x-z1+g1):0);
  function consider(x,v,isLimit=false){if(v>best||(v===best&&((limit&&!isLimit)||(limit===isLimit&&x<quote)))){best=v;quote=x;limit=isLimit;}}
  function tick(j){if(j>=0&&j<acts.length){const [x,a,b,c]=acts[j];consider(x,val(x,a,b,c));}}
  function lower(x){let l=0,u=grid.length;while(l<u){let m=(l+u)>>1;if(grid[m]<x)l=m+1;else u=m;}return l;}
  if(how==="scan"){for(let j=0;j<acts.length;j++)tick(j);}
  else if(how==="tick"){
   for(const x of row.bt){let j=lower(x);tick(j-1);tick(j);tick(j+1);}
   for(let j=1;j<row.bt.length;j++){let lo=row.bt[j-1],hi=row.bt[j],m=(lo+hi)/2;
    const x=root(d,(m<z0-1e-12?r0:0)+(m<z1-1e-12?r1:0),lo,hi);
    if(Number.isFinite(x)){let a=lower(x);tick(a-1);tick(a);}
   }
  }else{
   for(const x of row.bc)consider(x,val(x,A*Math.exp(-k*x),x<z0,x<z1));
   for(let j=1;j<row.bc.length;j++){let lo=row.bc[j-1],hi=row.bc[j],m=(lo+hi)/2,b=m<z0,c=m<z1;
    for(const x of [lo,hi])consider(x,val(x,A*Math.exp(-k*x),b,c),b!==(x<z0)||c!==(x<z1));
    const x=root(d,(b?r0:0)+(c?r1:0),lo,hi);if(Number.isFinite(x))consider(x,val(x,A*Math.exp(-k*x),b,c));
   }
  }
  return [best,quote,limit];
 }
 const how=mode.endsWith("continuous")?"continuous":mode.endsWith("tick")?"tick":"scan";
 let generatorCalls=0,optimizationCalls=0,fixedPolicyCalls=0,ordinaryFlowCalls=0;
 function generator(V,t,diff=false,quotes=null,limits=null,policy=null,eta=1,riskScale=1){
  generatorCalls++;if(policy)fixedPolicyCalls++;else optimizationCalls++;
  let out=new Float64Array(S),h=eta*hazard(t);
  const J=newsMatrices?applyNews(V):null;
  const get=(s,j,i,side,q)=>J?J[j][side][idx(s,i,q)]:interp(V,s,j,i,side,q);
  for(let s=0;s<2;s++)for(let i=0;i<n;i++){
   const x=p[i],hs=s===0?h:0,variance=vars[i]+(lambda*rhos[0]**2+hs*rhos[1]**2)*x*(1-x);
   for(let q=0;q<Q;q++){
    const j=idx(s,i,q),v=V[j],u0=get(s,0,i,0,q),u1=get(s,0,i,1,q),e0=get(1,1,i,0,q),e1=get(1,1,i,1,q);
    let a=-riskScale*gamma*variance*(q-5)**2+lambda*((1-x)*u0+x*u1-v)+hs*((1-x)*e0+x*e1-v);
    if(diff&&i>0&&i<n-1)a+=.5*vars[i]/(dp*dp)*(V[j-Q]-2*v+V[j+Q]);
    for(let side=0;side<2;side++){
     const sign=side===0?1:-1,qq=q+sign;if(qq<0||qq>=Q){if(quotes)quotes[j*2+side]=NaN;continue;}
     const d=V[j+sign]-v,g0=get(s,0,i,side,qq)-(side===0?u0:u1),g1=get(1,1,i,side,qq)-(side===0?e0:e1),w=side===0?1-x:x;
     let b,y,limit=false;
     if(policy){
      y=policy[j*2+side];const row=rows[i][side];
      b=A*Math.exp(-k*y)*(y+d)+(y<row.z0-1e-12?lambda*w*(y-row.z0+g0):0)+(y<row.z1-1e-12?hs*w*(y-row.z1+g1):0);
     }else [b,y,limit]=opt(rows[i][side],d,g0,g1,lambda*w,hs*w,how);
     a+=b;if(quotes)quotes[j*2+side]=y;if(limits)limits[j*2+side]=limit;
    }out[j]=a;
   }
  }return out;
 }
 // Exact diffusion expectation of piecewise-linear probability basis.
 // Mixture mass m and truncated first moment a on cell [p_j,p_{j+1}]
 // give right weight (a-p_j*m)/dp and left weight m-right.
 function linearPropagator(t){
  if(!t)return null;const sd=alpha*Math.sqrt(t),shift=sd*sd/2,logit=p.map(x=>Math.log(x/(1-x))),matrix=[];
  for(let i=0;i<n;i++){
   if(i===0||i===n-1){matrix.push([[i,1]]);continue;}
   const x=p[i],w=new Float64Array(n);let a0=0,b0=0;
   for(let j=0;j<n-1;j++){
    const a1=j===n-2?1:cdf((logit[j+1]-logit[i]-shift)/sd),b1=j===n-2?1:cdf((logit[j+1]-logit[i]+shift)/sd);
    const first=x*(a1-a0),m=first+(1-x)*(b1-b0),right=(first-p[j]*m)/(p[j+1]-p[j]);
    w[j]+=m-right;w[j+1]+=right;a0=a1;b0=b1;
   }
   let sum=0,mean=0;for(let j=0;j<n;j++){if(w[j]<-1e-9)throw Error("negative diffusion weight");w[j]=Math.max(0,w[j]);sum+=w[j];mean+=p[j]*w[j];}
   if(Math.abs(sum-1)>1e-9||Math.abs(mean-x)>1e-9)throw Error("diffusion moment check");
   matrix.push(Array.from(w,(v,j)=>[j,v/sum]).filter(a=>a[1]>1e-16));
  }return matrix;
 }
 // Dirichlet sine expansion of the lifted Doob-transformed residual.
 // The endpoint values at p=0 and p=1 are stored separately, and their
 // affine-in-p lift is harmonic. The transformed residual is set to zero
 // at x=+-L. Interior DST-I collocation is exact for the retained modes.
 const phi=p.map((_,i)=>Math.cosh((-L+2*L*i/(n-1))/2));
 const basis=space==="spectral"?Array.from({length:n},(_,i)=>Array.from({length:n-2},(_,m)=>Math.sin(Math.PI*i*(m+1)/(n-1)))):null;
 // Evaluate the harmonic-lift sine interpolant at each deterministic news
 // destination. Outside the truncated logit domain use the affine lift,
 // consistently with the imposed zero residual at +-L. No periodic wrap.
 function spectralEvaluation(y){
  const w=new Float64Array(n);w[0]=1-y;w[n-1]=y;
  if(y===0||y===1)return w;
  const x=Math.log(y/(1-y));if(Math.abs(x)>=L)return w;
  const angle=Math.PI*(x+L)/(2*L),ph=Math.cosh(x/2);
  const ys=Array.from({length:n-2},(_,m)=>Math.sin((m+1)*angle));
  for(let j=1;j<n-1;j++){
   let v=0;for(let m=0;m<n-2;m++)v+=ys[m]*basis[j][m];
   v*=2/(n-1)*phi[j]/ph;w[j]=v;w[0]-=v*(1-p[j]);w[n-1]-=v*p[j];
  }
  return w;
 }
 const destinations=rhos.map(r=>[p.map(x=>(1-r)*x),p.map(x=>x+r*(1-x))]);
 const newsMatrices=news!=="linear"?destinations.map((sides,k)=>sides.map((ys,side)=>ys.map((y,i)=>{
  const w=spectralEvaluation(y);
  if(news==="hybrid"){
   // Taper from spectral to positive linear interpolation over the last
   // log-odds unit of the finite domain. Use linear tails, not wraparound.
   const x=Math.abs(Math.log(y/(1-y))),u=Math.max(0,Math.min(1,L-x)),a=u*u*(3-2*u);
   const [lo,b]=kernels[k][i][side];
   for(let j=0;j<n;j++)w[j]*=a;
   w[lo]+=(1-a)*(1-b);w[lo+1]+=(1-a)*b;
  }
  return w;
 }))):null;
 function applyNews(V){
  // Compute each destination for each needed regime/inventory only once;
  // reuse it for the no-fill continuation and the two shifted inventories.
  return newsMatrices.map((sides,kind)=>sides.map(rows=>{
   const out=new Float64Array(S);
   for(let s=kind===1?1:0;s<2;s++)for(let i=0;i<n;i++){
    const b=idx(s,i,0),w=rows[i];
    for(let j=0;j<n;j++){const a=idx(s,j,0),v=w[j];if(v===0)continue;
     for(let q=0;q<Q;q++)out[b+q]+=v*V[a+q];
    }
   }return out;
  }));
 }
 function newsDiagnostics(){
  let massError=0,meanError=0,negativeMass=0,maxQuadraticError=0,maxCentralQuadraticError=0,maxBasisError=0,maxCentralKernelVarianceError=0,maxKernelVarianceError=0,tailRows=0;
  const mid=n>>1,midpointVarianceErrors=[];
  for(let k=0;k<2;k++){
   const second=[new Float64Array(n),new Float64Array(n)];
   for(let side=0;side<2;side++)for(let i=0;i<n;i++){
    const y=destinations[k][side][i],x=Math.log(y/(1-y));
    if(y>0&&y<1&&Math.abs(x)>=L)tailRows++;
    let w;if(newsMatrices)w=newsMatrices[k][side][i];else{w=new Float64Array(n);const [lo,a]=kernels[k][i][side];w[lo]=1-a;w[lo+1]=a;}
    let mass=0,mean=0,neg=0,sq=0,mode1=0;
    for(let j=0;j<n;j++){mass+=w[j];mean+=w[j]*p[j];neg+=Math.max(0,-w[j]);sq+=w[j]*p[j]**2;
     if(j>0&&j<n-1&&basis)mode1+=w[j]*basis[j][0]/phi[j];
    }
    massError=Math.max(massError,Math.abs(mass-1));meanError=Math.max(meanError,Math.abs(mean-y));negativeMass=Math.max(negativeMass,neg);
    const err=Math.abs(sq-y*y);maxQuadraticError=Math.max(maxQuadraticError,err);
    if(p[i]>=.1&&p[i]<=.9)maxCentralQuadraticError=Math.max(maxCentralQuadraticError,err);
    if(basis){const exact=Math.abs(x)<L?Math.sin(Math.PI*(x+L)/(2*L))/Math.cosh(x/2):0;maxBasisError=Math.max(maxBasisError,Math.abs(mode1-exact));}
    second[side][i]=sq;
   }
   for(let i=0;i<n;i++){
    const exact=rhos[k]**2*p[i]*(1-p[i]),estimate=(1-p[i])*second[0][i]+p[i]*second[1][i]-p[i]**2;
    const err=Math.abs(estimate-exact);maxKernelVarianceError=Math.max(maxKernelVarianceError,err);
    if(p[i]>=.1&&p[i]<=.9)maxCentralKernelVarianceError=Math.max(maxCentralKernelVarianceError,err);
    if(i===mid)midpointVarianceErrors.push((estimate-exact)/exact);
   }
  }
  return {massError,meanError,negativeMass,maxQuadraticError,maxCentralQuadraticError,maxBasisError:basis?maxBasisError:null,maxKernelVarianceError,maxCentralKernelVarianceError,midpointVarianceErrors,tailRows};
 }
 function spectralPropagator(t){
  if(!t)return null;
  const decay=Array.from({length:n-2},(_,m)=>Math.exp(-.5*alpha*alpha*t*((Math.PI*(m+1)/(2*L))**2+.25)));
  const matrix=[];
  for(let i=0;i<n;i++){
   if(i===0||i===n-1){matrix.push([[i,1]]);continue;}
   let a=1-p[i],b=p[i],row=[];
   for(let j=1;j<n-1;j++){
    let v=0;for(let m=0;m<n-2;m++)v+=basis[i][m]*decay[m]*basis[j][m];
    v*=2/(n-1)*phi[j]/phi[i];
    a-=v*(1-p[j]);b-=v*p[j];row.push([j,v]);
   }
   row.push([0,a],[n-1,b]);matrix.push(row);
  }return matrix;
 }
 const propagator=space==="spectral"?spectralPropagator:linearPropagator;
 function propagatorDiagnostics(){
  const a=propagator(dt),b=propagator(2*dt);
  const dense=mat=>mat.map(row=>{const d=new Float64Array(n);for(const [j,v] of row)d[j]=v;return d;});
  const M=dense(a),N=dense(b);
  let semigroupError=0,massError=0,meanError=0,negativeMass=0,varianceError=0;
  const mid=n>>1,x=p[mid],logit=Math.log(x/(1-x)),sd=alpha*Math.sqrt(dt),shift=sd*sd/2;
  // Independent normal quadrature for E[p_t^2] (Simpson on +/-10 SD).
  let second=0;const count=4000,dz=20/count;
  for(let j=0;j<=count;j++){
   const z=-10+j*dz,w=j===0||j===count?1:j%2?4:2;
   second+=w*Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*(x*logistic(logit+shift+sd*z)**2+(1-x)*logistic(logit-shift+sd*z)**2);
  }second*=dz/3;
  for(let i=0;i<n;i++){
   let mass=0,mean=0,negative=0,error=0;
   for(let j=0;j<n;j++){
    mass+=M[i][j];mean+=M[i][j]*p[j];negative+=Math.max(0,-M[i][j]);
    let v=0;for(let k=0;k<n;k++)v+=M[i][k]*M[k][j];
    error+=Math.abs(v-N[i][j]);
   }
   massError=Math.max(massError,Math.abs(mass-1));meanError=Math.max(meanError,Math.abs(mean-p[i]));negativeMass=Math.max(negativeMass,negative);semigroupError=Math.max(semigroupError,error);
  }
  let approx=0;for(let j=0;j<n;j++)approx+=M[mid][j]*p[j]**2;
  varianceError=(approx-x*x)/(second-x*x)-1;
  return {semigroupError,massError,meanError,negativeMass,midpointVariance:approx-x*x,exactVariance:second-x*x,relativeVarianceError:varianceError,centerSpacing:p[mid+1]-p[mid]};
 }
 const diagnostic=propagatorDiagnostics(),newsDiagnostic=newsDiagnostics();
 if(diagnosticsOnly)return {n,nt,space,L,news,diagnostic,newsDiagnostic,seconds:(Date.now()-start)/1000};
 function addP(dest,mat,V,scale){
  if(!mat){for(let j=0;j<S;j++)dest[j]+=scale*V[j];return;}
  for(let s=0;s<2;s++)for(let i=0;i<n;i++){let b=idx(s,i,0);for(const [j,w] of mat[i]){let a=idx(s,j,0),r=scale*w;for(let q=0;q<Q;q++)dest[b+q]+=r*V[a+q];}}
 }
 const switching={observations:0,intervalsWithSwitch:0,totalSideChanges:0,pendingSideChanges:0,completedSideChanges:0,centralNeutralChanges:0,maxSimultaneous:0,trace:[],perSide:new Uint32Array(S*2)};
 let lastPolicy=null;
 function observePolicy(V,t){
  const policy=new Float64Array(S*2);generator(V,t,false,policy);
  switching.observations++;
  if(lastPolicy){
   let count=0,pending=0,completed=0,central=0;
   for(let j=0;j<policy.length;j++){
    if(!Number.isFinite(policy[j])||Math.abs(policy[j]-lastPolicy[j])<1e-10)continue;
    count++;switching.perSide[j]++;if(j< n*Q*2)pending++;else completed++;
    if(j===2*idx(0,n>>1,5)||j===2*idx(0,n>>1,5)+1)central++;
   }
   switching.totalSideChanges+=count;switching.pendingSideChanges+=pending;switching.completedSideChanges+=completed;switching.centralNeutralChanges+=central;
   if(count) switching.intervalsWithSwitch++;
   switching.maxSimultaneous=Math.max(switching.maxSimultaneous,count);
   switching.trace.push({t,count,pending,completed,central});
  }
  lastPolicy=policy;
 }
 function capture(V,t){
  if(!times.some(x=>Math.abs(t-x)<dt/10))return;
  const quotes=new Float64Array(S*2),limits=new Uint8Array(S*2);generator(V,t,false,quotes,limits);
  let i=n>>1;snap.push({t,value:V[idx(0,i,5)],quotes:[3,5,7].map(q=>[quotes[2*idx(0,i,q)],quotes[2*idx(0,i,q)+1]]),...(how==='continuous'?{limitingQuotes:[3,5,7].map(q=>[!!limits[2*idx(0,i,q)],!!limits[2*idx(0,i,q)+1]])}:{})});
 }
 // Unconstrained interior ordinary-fill Hamiltonian. This is a
 // mathematical reference field only, never a replacement for the joint
 // bounded quote optimum. Its correction is N(V)-H_int(V).
 function ordinaryField(V){
  const G=new Float64Array(S);
  for(let b=0;b<S;b+=Q)for(let q=0;q<Q;q++){
   const j=b+q,v=V[j];G[j]=A/(k*Math.E)*((q>0?Math.exp(k*(V[j-1]-v)):0)+(q<Q-1?Math.exp(k*(V[j+1]-v)):0));
  }return G;
 }
 // Exact exp(h*(A/e)*adjacency) on the finite inventory path.
 // Positive series, converged to floating point accuracy.
 function inventoryExponential(h){
  const M=Array.from({length:Q},(_,i)=>Float64Array.from({length:Q},(_,j)=>+(i===j)));
  let term=M.map(a=>a.slice());
  for(let m=1;m<=100;m++){
   const next=Array.from({length:Q},()=>new Float64Array(Q));let err=0;
   for(let i=0;i<Q;i++)for(let j=0;j<Q;j++){
    const x=h*A/(Math.E*m)*((i>0?term[i-1][j]:0)+(i<Q-1?term[i+1][j]:0));
    next[i][j]=x;M[i][j]+=x;err=Math.max(err,x);
   }term=next;if(err<1e-16)return M;
  }throw Error("inventory exponential did not converge");
 }
 function ordinaryFlow(V,M){
  ordinaryFlowCalls++;const out=new Float64Array(S);
  for(let b=0;b<S;b+=Q){
   let shift=-Infinity;for(let q=0;q<Q;q++)shift=Math.max(shift,V[b+q]);
   const z=Float64Array.from({length:Q},(_,q)=>Math.exp(k*(V[b+q]-shift)));
   for(let q=0;q<Q;q++){let v=0;for(let j=0;j<Q;j++)v+=M[q][j]*z[j];out[b+q]=shift+Math.log(v)/k;}
  }return out;
 }
 function plus(V,G,h){return Float64Array.from(V,(v,j)=>v+h*G[j]);}
 function residualField(V,t){const G=generator(V,t),H=ordinaryField(V);for(let j=0;j<S;j++)G[j]-=H[j];return G;}
 function midpoint(V,t,h,field){return plus(V,field(plus(V,field(V,t),h/2),t),h);}
 // Frozen policy is an affine CTMC generator F(V)=Q_pi V+r_pi.
 // Uniformization of the augmented affine state gives the exponential
 // flow as a Poisson-weighted sum of repeated affine updates.
 function policyFlow(V,t,h){
  const pred=plus(V,generator(V,t),h/2),policy=new Float64Array(S*2);
  generator(pred,t,false,policy);
  const R=2*A+lambda+hazard(t),z=R*h;
  let current=V,weight=Math.exp(-z),sum=weight,out=Float64Array.from(V,v=>weight*v);
  for(let m=1;m<=100;m++){
   current=plus(current,generator(current,t,false,null,null,policy),1/R);
   weight*=z/m;sum+=weight;
   for(let j=0;j<S;j++)out[j]+=weight*current[j];
   // Poisson upper-tail bound, well below other numerical errors.
   if(m+1>z&&weight*z/(m+1)/(1-z/(m+2))<1e-15){return out;}
  }throw Error("policy exponential did not converge");
 }
 // Exact frozen-policy full finite-difference generator, including
 // diffusion. Separate the affine scheduled-news term so the hazard can
 // be frozen at its exact interval average. No spectral signed weights.
 function compilePolicy(policy){
  const links0=[],links1=[],reward0=new Float64Array(S),reward1=new Float64Array(S);
  let maxRate0=0,maxRate1=0;
  for(let s=0;s<2;s++)for(let i=0;i<n;i++)for(let q=0;q<Q;q++){
   const j=idx(s,i,q),x=p[i],a=[],b=[];
   let r0=-gamma*(vars[i]+lambda*rhos[0]**2*x*(1-x))*(q-5)**2,r1=s===0?-gamma*rhos[1]**2*x*(1-x)*(q-5)**2:0;
   let rate0=0,rate1=0;
   function link(list,to,rate){if(rate>0&&to!==j)list.push([to,rate]);}
   if(i>0&&i<n-1){let v=.5*vars[i]/(dp*dp);link(a,j-Q,v);link(a,j+Q,v);rate0+=2*v;}
   for(let side=0;side<2;side++){
    let qq=q+(side===0?1:-1);if(qq<0||qq>=Q)continue;
    const d=policy[2*j+side],rate=A*Math.exp(-k*d);link(a,idx(s,i,qq),rate);rate0+=rate;r0+=rate*d;
   }
   for(let kind=0;kind<2;kind++){
    if(kind===1&&s===1)continue;
    const rate=kind===0?lambda:1,list=kind===0?a:b,target=kind===0?s:1;
    if(kind===0)rate0+=rate;else rate1+=rate;
    for(let side=0;side<2;side++){
     const w=rate*(side===0?1-x:x),z=rhos[kind]*(side===0?x:1-x),d=policy[2*j+side];
     const hit=Number.isFinite(d)&&d<z-1e-12,qq=q+(hit?(side===0?1:-1):0);
     const [lo,f]=kernels[kind][i][side];link(list,idx(target,lo,qq),w*(1-f));link(list,idx(target,lo+1,qq),w*f);
     if(hit){if(kind===0)r0+=w*(d-z);else r1+=w*(d-z);}
    }
   }
   links0.push(a);links1.push(b);reward0[j]=r0;reward1[j]=r1;
   maxRate0=Math.max(maxRate0,rate0);maxRate1=Math.max(maxRate1,rate1);
  }
  return {links0,links1,reward0,reward1,maxRate0,maxRate1};
 }
 const eventStats={accepted:0,rejected:0,policyRefreshes:0,exactFlows:0,uniformizationTerms:0,maxSampleGap:0,integratedSampleGap:0,maxLocalError:0,minStep:1,maxStep:0,trace:[],compilerCheck:0};
 function compiledField(V,C,h){
  const out=new Float64Array(S);
  for(let j=0;j<S;j++){
   let v=V[j],a=C.reward0[j]+h*C.reward1[j];
   for(const [k,r] of C.links0[j])a+=r*(V[k]-v);
   for(const [k,r] of C.links1[j])a+=h*r*(V[k]-v);
   out[j]=a;
  }return out;
 }
 function meanHazard(t,h){return mass*.07*Math.sqrt(2*Math.PI)/norm*(cdf((t-.65)/.07)-cdf((t-h-.65)/.07))/h;}
 function compiledFlow(V,C,t,h,constantHazard=null){
  const rate=constantHazard??meanHazard(t,h),R=C.maxRate0+rate*C.maxRate1,z=R*h;
  let current=V,weight=Math.exp(-z),out=Float64Array.from(V,v=>weight*v);
  eventStats.exactFlows++;
  for(let m=1;m<=250;m++){
   current=plus(current,compiledField(current,C,rate),1/R);weight*=z/m;
   for(let j=0;j<S;j++)out[j]+=weight*current[j];eventStats.uniformizationTerms++;
   if(m+1>z&&weight*z/(m+1)/(1-z/(m+2))<1e-15)return out;
  }throw Error("compiled policy exponential did not converge");
 }
 function gap(V,t,C){
  const a=generator(V,t,true),b=compiledField(V,C,hazard(t));let g=0;
  for(let j=0;j<S;j++)g=Math.max(g,a[j]-b[j]);
  return g;
 }
 function adaptivePolicy(V){
  let t=1,h=Math.min(.05,1),policy=null,C=null;
  // Always end exactly at diagnostic sample times, to compare like for like.
  const stops=[...times].sort((a,b)=>b-a);let stopIndex=0;
  while(t>1e-12){
   while(stopIndex<stops.length&&stops[stopIndex]>=t-1e-12)stopIndex++;
   const boundary=stopIndex<stops.length?stops[stopIndex]:0;
   if(!C){
    policy=new Float64Array(S*2);const G=generator(V,t,true,policy);
    C=compilePolicy(policy);eventStats.policyRefreshes++;
    const H=compiledField(V,C,hazard(t));for(let j=0;j<S;j++)eventStats.compilerCheck=Math.max(eventStats.compilerCheck,Math.abs(G[j]-H[j]));
   }
   h=Math.min(h,t-boundary,.08);
   if(h<1e-8)throw Error("adaptive step underflow");
   // Full vs two half exponentials estimate time-ordering error of the
   // changing hazard under the same policy. Each exponential includes
   // the full finite-difference diffusion, not operator splitting.
   const full=compiledFlow(V,C,t,h),mid=compiledFlow(V,C,t,h/2),end=compiledFlow(mid,C,t-h/2,h/2);
   let err=0;for(let j=0;j<S;j++)err=Math.max(err,Math.abs(end[j]-full[j])/3);
   const gmid=gap(mid,t-h/2,C),gend=gap(end,t-h,C),g=Math.max(gmid,gend);
   if(err>localTol||g>gapTol){
    eventStats.rejected++;
    h*=Math.max(.15,Math.min(.8,.8*Math.min((localTol/Math.max(err,1e-30))**(1/3),gapTol/Math.max(g,1e-30))));
    continue;
   }
   t-=h;V=end;eventStats.accepted++;
   eventStats.maxSampleGap=Math.max(eventStats.maxSampleGap,g);
   eventStats.integratedSampleGap+=h*(gmid*4+gend)/6;
   eventStats.maxLocalError=Math.max(eventStats.maxLocalError,err);eventStats.minStep=Math.min(eventStats.minStep,h);eventStats.maxStep=Math.max(eventStats.maxStep,h);
   eventStats.trace.push({t,h,gmid,gend,err});
   // Refresh at each accepted interval; the length is controlled by
   // optimality loss, not a predetermined uniform clock. This is a
   // sampled-gap adaptive method, not certified first-root detection.
   C=null;
   if(Math.abs(t-boundary)<1e-10){t=boundary;capture(V,t);}
   h*=Math.max(.6,Math.min(2,.9*Math.min((localTol/Math.max(err,1e-30))**(1/3),gapTol/Math.max(g,1e-30))));
  }return V;
 }
 // Autonomous diagnostic: start from terminal data, freeze hazard at
 // the specified physical time and locate the first detected policy
 // violation by an exact frozen-generator exponential and bracketed
 // search. A scan can miss a crossing followed by re-entry.
 function probeSwitch(t){
  const policy=new Float64Array(S*2);generator(terminal,t,true,policy);
  const C=compilePolicy(policy),h0=hazard(t),epsilon=1e-10,scan=.001;
  function check(h,details=false){
   const V=h===0?terminal:compiledFlow(terminal,C,t,h,h0),a=new Float64Array(S*2),G=generator(V,t,true,a),H=compiledField(V,C,h0);
   let gap=0,changes=0,worst=0,examples=[];
   for(let j=0;j<S;j++)if(G[j]-H[j]>gap){gap=G[j]-H[j];worst=j;}
   for(let j=0;j<a.length;j++)if(Number.isFinite(a[j])&&Math.abs(a[j]-policy[j])>1e-10){changes++;if(examples.length<4){const z=j>>1;examples.push({regime:Math.floor(z/(n*Q)),p:p[Math.floor(z/Q)%n],q:z%Q-5,side:j%2?"ask":"bid",old:policy[j],next:a[j]});}}
   return {h,gap,changes,worst,examples:details?examples:undefined};
  }
  let lo=0,hi=0,found=false;
  for(let m=1;m<=200;m++){hi=m*scan;if(check(hi).gap>epsilon){found=true;break;}lo=hi;}
  if(!found)return {t,hazard:h0,found:false,scan,epsilon};
  const bracket=[lo,hi];
  for(let m=0;m<32;m++){const mid=(lo+hi)/2;if(check(mid).gap>epsilon)hi=mid;else lo=mid;}
  return {t,hazard:h0,found:true,scan,epsilon,initialBracket:bracket,lower:check(lo,true),upper:check(hi,true),elapsedBracketWidth:hi-lo};
 }
 if(switchProbe){
  if(space!=="linear"||news!=="linear"||mode!=="mild-tick")throw Error("Switch probe requires uniform finite differences and linear news");
  return {n,step,probes:[probeSwitch(1),probeSwitch(.65)],seconds:(Date.now()-start)/1000};
 }
 // Perturbation of the *one-shot scheduled hazard* eta*h(t), leaving
 // unscheduled intensity and the original action set unchanged.
 // Discrete Euler coefficient recursion for a fixed base policy.
 // Each coefficient is propagated by the same linear transition matrix.
 function perturbationExperiment({anchors=[0,1],targets=[0,.1,.25,.5,.75,1,1.25,2],order=12,riskTargets=[0,.5,1,2]}={}){
  if(space!=="linear"||news!=="linear"||mode!=="mild-tick")throw Error("Perturbation requires uniform FD, positive news, tick quotes");
  const maxEta=Math.max(1,...anchors,...targets);
  if(dt*(Math.max(...vars)/(dp*dp)+lambda+maxEta*hazard(.65)+2*A)>=1)throw Error("Perturbation Euler CFL violation");
  const mid=idx(0,n>>1,5),measure=(a,b)=>{
   let max=0,sq=0;for(let j=0;j<S;j++){const d=a[j]-b[j];max=Math.max(max,Math.abs(d));sq+=d*d;}
   return {midpoint:a[mid]-b[mid],max,rmse:Math.sqrt(sq/S)};
  };
  function direct(eta,riskScale=1){
   let v=terminal.slice();for(let i=nt-1;i>=0;i--)v=plus(v,generator(v,i*dt,true,null,null,null,eta,riskScale),dt);
   return v;
  }
  // Components of the fixed-policy affine generator. In coefficient
  // equations m>=1, no base reward appears except the eta derivative
  // of the scheduled reward in m=1.
  function update(v,C,h,eta,source=null,baseReward=false,riskSource=false){
   const out=new Float64Array(S);
   for(let j=0;j<S;j++){
    let a=baseReward?C.reward0[j]+eta*h*C.reward1[j]:0;
    for(const [k,r] of C.links0[j])a+=r*(v[k]-v[j]);
    for(const [k,r] of C.links1[j])a+=eta*h*r*(v[k]-v[j]);
    if(source){
     let b=baseReward?0:source.reward?C.reward1[j]:0;
     for(const [k,r] of C.links1[j])b+=r*(source.v[k]-source.v[j]);a+=h*b;
    }
    if(riskSource){const i=Math.floor(j/Q)%n,q=j%Q-5,s=Math.floor(j/(n*Q)),x=p[i];a-=gamma*q*q*(vars[i]+(lambda*rhos[0]**2+(s===0?eta*h*rhos[1]**2:0))*x*(1-x));}
    out[j]=v[j]+dt*a;
   }return out;
  }
  const exact=targets.map(eta=>direct(eta)),exactRisk=riskTargets.map(g=>g===1&&targets.includes(1)?exact[targets.indexOf(1)]:direct(1,g));
  const bank=targets.map(()=>new Float64Array(S).fill(-Infinity)),runs=[];
  for(const anchor of anchors){
   let c=Array.from({length:order+1},(_,m)=>m===0?terminal.slice():new Float64Array(S));
   let fixed=targets.map(()=>terminal.slice()),risk=new Float64Array(S),check=0,completedSensitivity=0;
   for(let i=nt-1;i>=0;i--){
    const t=i*dt,h=hazard(t),policy=new Float64Array(S*2),G=generator(c[0],t,true,policy,null,null,anchor);
    const C=compilePolicy(policy),next=c.map((v,m)=>update(v,C,h,anchor,m?{v:c[m-1],reward:m===1}:null,m===0));
    for(let j=0;j<S;j++)check=Math.max(check,Math.abs(next[0][j]-c[0][j]-dt*G[j]));
    fixed=fixed.map((v,k)=>update(v,C,h,targets[k],null,true));
    if(anchor===1)risk=update(risk,C,h,anchor,null,false,true);
    c=next;
   }
   for(let m=1;m<=order;m++)for(let j=n*Q;j<S;j++)completedSensitivity=Math.max(completedSensitivity,Math.abs(c[m][j]));
   const result={anchor,baseValue:c[0][mid],coefficients:c.map(v=>v[mid]),coefficientNorms:c.map(v=>v.reduce((a,b)=>Math.max(a,Math.abs(b)),0)),compilerCheck:check,completedSensitivity,targets:[]};
   for(let k=0;k<targets.length;k++){
    const eta=targets[k],d=eta-anchor,v=fixed[k],approx=c[0].slice(),orders=[];
    let power=1;
    for(let m=0;m<=order;m++){
     if(m){power*=d;for(let j=0;j<S;j++)approx[j]+=power*c[m][j];}
     if([0,1,2,3,4,6,8,10,12,16,20,order].includes(m))orders.push({order:m,value:approx[mid],vsFixed:measure(approx,v),vsOptimal:measure(approx,exact[k])});
    }
    let maxOverOptimal=0;for(let j=0;j<S;j++){bank[k][j]=Math.max(bank[k][j],v[j]);maxOverOptimal=Math.max(maxOverOptimal,v[j]-exact[k][j]);}
    result.targets.push({eta,optimal:exact[k][mid],fixed:v[mid],policyLoss:measure(exact[k],v),maxOverOptimal,orders});
   }
   if(anchor===1)result.risk=riskTargets.map((g,k)=>{
    const v=plus(c[0],risk,g-1);return {riskScale:g,optimal:exactRisk[k][mid],fixedAffine:v[mid],policyLoss:measure(exactRisk[k],v),sensitivity:risk[mid]};
   });
   runs.push(result);
  }
  return {n,nt,step,order,targets,anchors,runs,policyBank:targets.map((eta,k)=>({eta,value:bank[k][mid],optimal:exact[k][mid],policyLoss:measure(exact[k],bank[k])})),seconds:(Date.now()-start)/1000,optimizationCalls};
 }
 if(perturbationProbe)return perturbationExperiment(perturbationProbe);
 // Tensor Chebyshev regression for the reoptimized value (not a
 // fixed-policy envelope). All reference surfaces use the same spectral
 // split-RK2 discretization; held-out time nodes and parameters are tested.
 function reducedExperiment({trainEta=[.5,.75,1,1.25,1.5],testEta=[.625,.875,1.125,1.375],trainRisk=[1],testParams=null,evaluatePolicy=false,configs=[{pDegree:10,qDegree:4,tDegree:5},{pDegree:16,qDegree:6,tDegree:7},{pDegree:20,qDegree:10,tDegree:9}],panels=[0,.25,.45,.55,.65,.75,.85,1],validationStride=5,artifact=false}={}){
  if(space!=="spectral"||news!=="linear"||mode!=="mild-tick")throw Error("Reduced basis requires spectral diffusion, linear news and tick actions");
  if(trainEta.length<2||panels[0]!==0||panels.at(-1)!==1)throw Error("Invalid reduced basis parameters");
  const P=propagator(dt/2), solve=([eta,risk])=>{
   const snapshots=Array(nt+1);let v=terminal.slice();snapshots[nt]=v;
   for(let i=nt-1;i>=0;i--){const t=(i+.5)*dt,W=new Float64Array(S);addP(W,P,v,1);
    const U=midpoint(W,t,dt,(v,t)=>generator(v,t,false,null,null,null,eta,risk));
    v=new Float64Array(S);addP(v,P,U,1);snapshots[i]=v;
   }return snapshots;
  };
  const trainParams=trainRisk.flatMap(r=>trainEta.map(e=>[e,r])),heldParams=testParams||testEta.map(e=>[e,1]);
  const refStart=Date.now(),train=trainParams.map(solve),tests=heldParams.map(solve),referenceSeconds=(Date.now()-refStart)/1000;
  const cheb=(x,d)=>{const a=new Float64Array(d+1);a[0]=1;if(d)a[1]=x;for(let j=2;j<=d;j++)a[j]=2*x*a[j-1]-a[j-2];return a;};
  // QR-based least squares map, reorthogonalized. Columns are Chebyshev
  // polynomials evaluated at training nodes. Avoid normal equations.
  function fitMap(xs,d,basisFn=x=>cheb(x,d)){
   if(xs.length<=d)throw Error("Too few samples for degree "+d);
   const M=xs.length,K=d+1,bs=xs.map(basisFn),U=[],R=Array.from({length:K},()=>new Float64Array(K));
   for(let j=0;j<K;j++){
    const v=Float64Array.from(bs,a=>a[j]);
    for(let pass=0;pass<2;pass++)for(let k=0;k<j;k++){let dot=0;for(let i=0;i<M;i++)dot+=U[k][i]*v[i];R[k][j]+=dot;for(let i=0;i<M;i++)v[i]-=dot*U[k][i];}
    let r=Math.sqrt(v.reduce((a,b)=>a+b*b,0));if(r<1e-10)throw Error("Rank deficient fit");R[j][j]=r;U.push(Float64Array.from(v,x=>x/r));
   }
   const W=Array.from({length:K},()=>new Float64Array(M));
   for(let j=K-1;j>=0;j--)for(let i=0;i<M;i++){let x=U[j][i];for(let k=j+1;k<K;k++)x-=R[j][k]*W[k][i];W[j][i]=x/R[j][j];}
   return W;
  }
  const ea=trainEta[0],eb=trainEta.at(-1),ex=e=>2*(e-ea)/(eb-ea)-1;
  const ew=fitMap(trainEta.map(ex),trainEta.length-1),ra=trainRisk[0],rb=trainRisk.at(-1),rx=r=>ra===rb?0:2*(r-ra)/(rb-ra)-1,rw=fitMap(trainRisk.map(rx),trainRisk.length-1),RC=trainRisk.length;
  // Use all inventory states; p holdout is a separate regression test.
  const configsOut=[];
  for(const cfg of configs){
   const fitStart=Date.now(),qd=cfg.qDegree,td=cfg.tDegree,ed=trainEta.length-1,QC=qd+1,TC=td+1,EC=ed+1;
   const piece=cfg.pBasis==="piecewise",sine=cfg.pBasis==="sine";
   // A continuous local polynomial basis: piecewise linear hats plus
   // compactly supported (1-z^2) T_m(z) bubbles on symmetric intervals.
   // Pair reflected raw basis functions to get exact parity.
   const knots=cfg.knots||[0,.025,.1,.3,.5,.7,.9,.975,1],nk=knots.length,bubbles=cfg.localDegree?cfg.localDegree-1:1;
   const rawCount=piece?nk+(nk-1)*bubbles:0,descriptors=[];
   if(piece){
    for(let j=0;j<nk;j++){let k=nk-1-j;if(j>k)continue;descriptors.push([j,k,1]);if(j!==k)descriptors.push([j,k,-1]);}
    for(let j=0;j<nk-1;j++)for(let m=0;m<bubbles;m++){
     let k=nk-2-j;if(j>k)continue;const a=nk+j*bubbles+m,b=nk+k*bubbles+m,sign=m%2?-1:1;
     descriptors.push([a,b,sign]);if(a!==b)descriptors.push([a,b,-sign]);
    }
   }
   const pd=piece?descriptors.length-1:cfg.pDegree,PC=pd+1,BC=PC*QC;
   const parity=piece?descriptors.map(([a,b,sign])=>a<nk?(a===b?0:sign===1?0:1):((a-nk)%bubbles+(sign===1?0:1))%2):sine?Array.from({length:PC},(_,a)=>a===0?0:a===1?1:(a-1+1)%2):Array.from({length:PC},(_,a)=>a%2);
   function pBasis(x){
    if(sine){const y=(x+1)/2,out=new Float64Array(PC);out[0]=1;out[1]=x;if(y>0&&y<1){const u=Math.log(y/(1-y));if(Math.abs(u)<L)for(let a=2;a<PC;a++)out[a]=Math.sin((a-1)*Math.PI*(u+L)/(2*L))/Math.cosh(u/2);}return out;}
    if(!piece)return cheb(x,pd);
    const y=(x+1)/2;let j=0;while(j<nk-2&&y>knots[j+1])j++;
    const v=(y-knots[j])/(knots[j+1]-knots[j]),z=2*v-1,raw=new Float64Array(rawCount);
    raw[j]=1-v;raw[j+1]=v;const b=cheb(z,bubbles-1);for(let m=0;m<bubbles;m++)raw[nk+j*bubbles+m]=(1-z*z)*b[m];
    return Float64Array.from(descriptors,([a,b,sign])=>a===b?raw[a]:raw[a]+sign*raw[b]);
   }
   const pi=Array.from({length:n},(_,i)=>i).filter(i=>!cfg.holdoutP||i%2===0||i===n-1),pw=fitMap(pi.map(i=>2*p[i]-1),pd,pBasis),qw=fitMap(Array.from({length:Q},(_,q)=>(q-5)/5),qd);
   const pq=p.map(x=>pBasis(2*x-1)),qq=Array.from({length:Q},(_,q)=>cheb((q-5)/5,qd));
   // Exact terminal lift, and mirror symmetry: discard odd total p/q degree.
   function project(v){
    const out=new Float64Array(2*BC);
    for(let s=0;s<2;s++){
     const tmp=new Float64Array(PC*Q);
     for(let a=0;a<PC;a++)for(let k=0;k<pi.length;k++)for(let q=0;q<Q;q++)tmp[a*Q+q]+=pw[a][k]*(v[idx(s,pi[k],q)]-terminal[idx(s,pi[k],q)]);
     for(let a=0;a<PC;a++)for(let b=0;b<QC;b++)if((parity[a]+b)%2===0)for(let q=0;q<Q;q++)out[s*BC+a*QC+b]+=qw[b][q]*tmp[a*Q+q];
    }return out;
   }
   const blocks=[];
   for(let b=0;b<panels.length-1;b++){
    const left=panels[b],right=panels[b+1],tx=t=>2*(t-left)/(right-left)-1;
    const ti=Array.from({length:nt+1},(_,i)=>i).filter(i=>i%2===0&&i*dt>=left-1e-10&&i*dt<=right+1e-10);
    const tw=fitMap(ti.map(i=>tx(i*dt)),td);
    const coeff=new Float64Array(2*RC*EC*TC*BC);
    // Completed regime is independent of eta; keep only its constant term.
    for(let e=0;e<trainParams.length;e++){
     const ei=e%EC,ri=Math.floor(e/EC),samples=ti.map(i=>project(train[e][i]));
     for(let s=0;s<2;s++)for(let l=0;l<TC;l++)for(let k=0;k<BC;k++){
      let v=0;for(let j=0;j<ti.length;j++)v+=tw[l][j]*samples[j][s*BC+k];
      for(let g=0;g<RC;g++){
       if(s===1){if(ei===0)coeff[(((s*RC+g)*EC)*TC+l)*BC+k]+=rw[g][ri]*v;}
       else for(let m=0;m<EC;m++)coeff[(((s*RC+g)*EC+m)*TC+l)*BC+k]+=rw[g][ri]*ew[m][ei]*v;
      }
     }
    }blocks.push({left,right,coeff});
   }
   // Match shared endpoint traces by an affine correction within each
   // time panel. Average two traces at shared knots; enforce zero lift
   // residual at maturity. This adds no basis functions.
   if(cfg.continuousTime){
    for(let m=0;m<2*RC*EC;m++)for(let k=0;k<BC;k++){
     const traces=blocks.map(b=>{
      let a=0,z=0;for(let l=0;l<TC;l++){const v=b.coeff[(m*TC+l)*BC+k];a+=l%2?-v:v;z+=v;}return [a,z];
     });
     const shared=[traces[0][0],...traces.slice(1).map((v,i)=>(traces[i][1]+v[0])/2),0];
     for(let b=0;b<blocks.length;b++){
      const dl=shared[b]-traces[b][0],dr=shared[b+1]-traces[b][1];
      blocks[b].coeff[(m*TC)*BC+k]+=(dl+dr)/2;blocks[b].coeff[(m*TC+1)*BC+k]+=(dr-dl)/2;
     }
    }
   }
   const coefficients=(t,eta,risk=1)=>{
    const b=blocks.find(b=>t<=b.right+1e-12)||blocks.at(-1),tb=cheb(2*(t-b.left)/(b.right-b.left)-1,td),eb=cheb(ex(eta),ed),gb=cheb(rx(risk),RC-1),out=new Float64Array(2*BC);
    for(let s=0;s<2;s++)for(let g=0;g<RC;g++)for(let m=0;m<(s===1?1:EC);m++)for(let l=0;l<TC;l++)for(let k=0;k<BC;k++)out[s*BC+k]+=gb[g]*eb[m]*tb[l]*b.coeff[(((s*RC+g)*EC+m)*TC+l)*BC+k];
    return out;
   };
   function surface(t,eta,risk=1){
    if(t===1)return terminal.slice();
    const c=coefficients(t,eta,risk),out=terminal.slice();
    for(let s=0;s<2;s++)for(let i=0;i<n;i++)for(let q=0;q<Q;q++){let a=0;for(let r=0;r<PC;r++)for(let d=0;d<QC;d++)a+=c[s*BC+r*QC+d]*pq[i][r]*qq[q][d];out[idx(s,i,q)]+=a;}
    return out;
   }
   const fitSeconds=(Date.now()-fitStart)/1000;
   function validate(data,params,heldEta){
    let count=0,sq=0,max=0,centralMax=0,heldPMax=0,quoteCount=0,quoteMatch=0,quoteWithinTick=0,quoteSq=0,gapSum=0,gapMax=0,gapCount=0,maxInitial=0,midInitialMax=0,terminalLimitMax=0,perEta=[];
    for(let e=0;e<params.length;e++){
     const [eta,risk]=params[e];let er={eta,riskScale:risk,max:0,sq:0,count:0,quoteCount:0,quoteMatch:0,gapMax:0,initial:null};
     for(let i=0;i<=nt;i++){
      // Odd time indices are genuine held-out training time samples.
      if(!heldEta&&i!==0&&i!==nt&&i%2===0)continue;
      if(i!==0&&i!==nt&&i%validationStride!==0)continue;
      const t=i*dt,V=data[e][i],U=surface(t,eta,risk),refPolicy=new Float64Array(S*2),newPolicy=new Float64Array(S*2);
      const G=generator(V,t,false,refPolicy,null,null,eta,risk);
      generator(U,t,false,newPolicy,null,null,eta,risk);
      const F=generator(V,t,false,null,null,newPolicy,eta,risk);
      for(let j=0;j<S;j++){
       const d=U[j]-V[j],ip=Math.floor(j/Q)%n;count++;sq+=d*d;max=Math.max(max,Math.abs(d));er.count++;er.sq+=d*d;er.max=Math.max(er.max,Math.abs(d));
       if(p[ip]>=.1&&p[ip]<=.9)centralMax=Math.max(centralMax,Math.abs(d));
       if(cfg.holdoutP&&ip%2===1)heldPMax=Math.max(heldPMax,Math.abs(d));
       if(i===0)maxInitial=Math.max(maxInitial,Math.abs(d));
       const gap=Math.max(0,G[j]-F[j]);gapSum+=gap;gapCount++;gapMax=Math.max(gapMax,gap);er.gapMax=Math.max(er.gapMax,gap);
       for(let side=0;side<2;side++){const k=2*j+side;if(!Number.isFinite(refPolicy[k]))continue;
        const dd=Math.abs(newPolicy[k]-refPolicy[k]);quoteCount++;er.quoteCount++;quoteSq+=dd*dd;
        if(dd<1e-10){quoteMatch++;er.quoteMatch++;}
        if(dd<=step+1e-10)quoteWithinTick++;
       }
      }
      if(i===0){let j=idx(0,n>>1,5);er.initial={reference:V[j],approx:U[j],difference:U[j]-V[j]};midInitialMax=Math.max(midInitialMax,Math.abs(U[j]-V[j]));}
     }
     perEta.push({...er,rmse:Math.sqrt(er.sq/er.count),quoteMatchRate:er.quoteMatch/er.quoteCount});
    }
    return {count,rmse:Math.sqrt(sq/count),max,centralMax,heldPMax,maxInitial,midInitialMax,quoteMatchRate:quoteMatch/quoteCount,quoteWithinTickRate:quoteWithinTick/quoteCount,quoteRMSE:Math.sqrt(quoteSq/quoteCount),meanHamiltonianGap:gapSum/gapCount,maxHamiltonianGap:gapMax,perEta};
   }
   // Check panel jumps and the limit at maturity (terminal value itself exact).
   let panelJump=0,terminalLimit=0;
   for(const [e,risk] of [...trainParams,...heldParams]){
    for(const t of panels.slice(1,-1)){const a=surface(t-1e-9,e,risk),b=surface(t+1e-9,e,risk);for(let j=0;j<S;j++)panelJump=Math.max(panelJump,Math.abs(a[j]-b[j]));}
    const a=surface(1-1e-9,e,risk);for(let j=0;j<S;j++)terminalLimit=Math.max(terminalLimit,Math.abs(a[j]-terminal[j]));
   }
   const pairs=Array.from({length:PC},(_,a)=>Array.from({length:QC},(_,b)=>(parity[a]+b)%2===0?1:0).reduce((a,b)=>a+b,0)).reduce((a,b)=>a+b,0);
   const coefficientCount=blocks.length*RC*(EC+1)*TC*pairs;
   const result={...cfg,pBasisCount:PC,fitSeconds,coefficientCount,rawCount:trainParams.length*(nt+1)*S,compression:trainParams.length*(nt+1)*S/coefficientCount,panelJump,terminalLimit,train:validate(train,trainParams,false),test:validate(tests,heldParams,true)};
   if(evaluatePolicy){
    // Reintegrate under a policy obtained solely from the analytical
    // surrogate at each midpoint. No reoptimization against its actual
    // evolving value. This is same-grid spectral policy evaluation,
    // not a certified lower bound (signed diffusion).
    result.policyEvaluation=heldParams.map(([eta,risk],e)=>{
     let v=terminal.slice();
     for(let i=nt-1;i>=0;i--){
      const t=(i+.5)*dt,W=new Float64Array(S);addP(W,P,v,1);
      const policy=new Float64Array(S*2);generator(surface(t,eta,risk),t,false,policy,null,null,eta,risk);
      const U=midpoint(W,t,dt,(v,t)=>generator(v,t,false,null,null,policy,eta,risk));
      v=new Float64Array(S);addP(v,P,U,1);
     }
     const ref=tests[e][0],j=idx(0,n>>1,5);let max=0;
     for(let k=0;k<S;k++)max=Math.max(max,Math.abs(v[k]-ref[k]));
     return {eta,riskScale:risk,reference:ref[j],policyValue:v[j],difference:v[j]-ref[j],maxSurfaceDifference:max};
    });
   }
   if(artifact){
    // Pack only parity-compatible coefficients and no redundant eta terms.
    const active=[];for(let a=0;a<PC;a++)for(let d=0;d<QC;d++)if((parity[a]+d)%2===0)active.push(a*QC+d);
    result.model={panels,trainEta,trainRisk,L,config:cfg,pBasisCount:PC,active,blocks:blocks.map(b=>{
     const packed=[];for(let s=0;s<2;s++)for(let g=0;g<RC;g++)for(let m=0;m<(s===1?1:EC);m++)for(let l=0;l<TC;l++)for(const k of active)packed.push(b.coeff[(((s*RC+g)*EC+m)*TC+l)*BC+k]);
     return {left:b.left,right:b.right,coeff:packed};
    })};
   }
   configsOut.push(result);
  }
  return {n,nt,step,L,trainEta,testEta,trainRisk,heldParams,panels,referenceSeconds,seconds:(Date.now()-start)/1000,configs:configsOut};
 }
 if(reducedProbe)return reducedExperiment(reducedProbe);
 // Intrusive reduced-order HJB. No snapshot fitting. For spectral
 // space, lift by the freely diffused exact terminal data P_tau G.
 // Retain harmonic endpoint modes + low Doob sine modes and discrete
 // orthonormal inventory polynomials. Project the joint Hamiltonian.
 // For linear space use a projected monotone FD Euler benchmark with
 // exact terminal lift and an a posteriori discrete Bellman bound.
 function galerkinExperiment({configs=[{pModes:8,qDegree:2},{pModes:16,qDegree:4},{pModes:24,qDegree:6},{pModes:32,qDegree:8}],eta=1,riskScale=1,validationStride=5,evaluatePolicy=true,reference=true}={}){
  if(!["spectral","linear"].includes(space)||news!=="linear"||mode!=="mild-tick")throw Error("Galerkin probe requires spectral or uniform FD space, linear news, tick actions");
  const isSpectral=space==="spectral";
  if(!isSpectral&&dt*(Math.max(...vars)/(dp*dp)+lambda+eta*hazard(.65)+2*A)>=1)throw Error("FD Euler comparison CFL violation");
  // Orthonormal discrete polynomials on the finite inventory grid.
  function orthogonal(xs,degree){
   const U=[];
   for(let j=0;j<=degree;j++){
    const v=Float64Array.from(xs,x=>x**j);
    for(let pass=0;pass<2;pass++)for(const u of U){let dot=0;for(let i=0;i<v.length;i++)dot+=u[i]*v[i];for(let i=0;i<v.length;i++)v[i]-=dot*u[i];}
    const norm=Math.sqrt(v.reduce((a,b)=>a+b*b,0));if(norm<1e-12)throw Error("Rank-deficient basis");
    U.push(Float64Array.from(v,x=>x/norm));
   }return U;
  }
  const qb=orthogonal(Array.from({length:Q},(_,j)=>(j-5)/5),Q-1);
  const mid=idx(0,n>>1,5), snapshots=[];
  const P=isSpectral?propagator(dt/2):null;
  const refStart=Date.now();let ref=terminal.slice();
  if(reference){
   snapshots[nt]=ref;
   for(let i=nt-1;i>=0;i--){
    if(isSpectral){const W=new Float64Array(S);addP(W,P,ref,1);const U=midpoint(W,(i+.5)*dt,dt,(v,t)=>generator(v,t,false,null,null,null,eta,riskScale));ref=new Float64Array(S);addP(ref,P,U,1);}
    else ref=plus(ref,generator(ref,i*dt,true,null,null,null,eta,riskScale),dt);
    snapshots[i]=ref;
   }
  }
  const referenceSeconds=(Date.now()-refStart)/1000;
  const results=[];
  for(const cfg of configs){
   const M=cfg.pModes,K=cfg.qDegree+1,B=M+2,BC=B*K,C=2*BC;
   if(M<0||M>n-2||K<1||K>Q)throw Error("Invalid retained rank");
   const pParity=Array.from({length:B},(_,a)=>a===0?0:a===1?1:(a%2));
   const pb=isSpectral?Array.from({length:B},(_,a)=>Float64Array.from(p,(x,i)=>a===0?1:a===1?2*x-1:i===0||i===n-1?0:basis[i][a-2]/phi[i])):orthogonal(p.map(x=>2*x-1),B-1);
   // P and E form a left inverse on the retained space. In spectral
   // coordinates use exact endpoint lift and DST projection; in uniform
   // coordinates use orthogonal nodal least squares.
   function project(v){
    const a=new Float64Array(C),tmp=new Float64Array(B*Q);
    for(let s=0;s<2;s++){
     tmp.fill(0);
     for(let q=0;q<Q;q++){
      if(isSpectral){
       const l=v[idx(s,0,q)],r=v[idx(s,n-1,q)];
       tmp[q]=(l+r)/2;tmp[Q+q]=(r-l)/2;
       for(let m=0;m<M;m++){let z=0;for(let i=1;i<n-1;i++)z+=basis[i][m]*phi[i]*(v[idx(s,i,q)]-(1-p[i])*l-p[i]*r);tmp[(m+2)*Q+q]=2*z/(n-1);}
      }else for(let a=0;a<B;a++){let z=0;for(let i=0;i<n;i++)z+=pb[a][i]*v[idx(s,i,q)];tmp[a*Q+q]=z;}
     }
     for(let a0=0;a0<B;a0++)for(let b=0;b<K;b++)if(((isSpectral?pParity[a0]:a0%2)+b)%2===0){
      let z=0;for(let q=0;q<Q;q++)z+=qb[b][q]*tmp[a0*Q+q];a[s*BC+a0*K+b]=z;
     }
    }return a;
   }
   function lift(a,base){
    const out=base.slice(),tmp=new Float64Array(B*Q);
    for(let s=0;s<2;s++){
     tmp.fill(0);for(let r=0;r<B;r++)for(let q=0;q<Q;q++)for(let b=0;b<K;b++)tmp[r*Q+q]+=a[s*BC+r*K+b]*qb[b][q];
     for(let i=0;i<n;i++)for(let q=0;q<Q;q++){let z=0;for(let r=0;r<B;r++)z+=pb[r][i]*tmp[r*Q+q];out[idx(s,i,q)]+=z;}
    }return out;
   }
   // Exact spectral terminal lift evaluated for all modes, no fit.
   const gt=isSpectral?Array.from({length:n-2},(_,m)=>2/(n-1)*p.reduce((a,x,i)=>a+(i===0||i===n-1?0:basis[i][m]*phi[i]*(-gammaT*x*(1-x))),0)):null;
   const mu=m=>.5*alpha*alpha*((Math.PI*m/(2*L))**2+.25);
   function base(tau,derivative=false){
    if(!isSpectral)return derivative?new Float64Array(S):terminal;
    const b=new Float64Array(S);
    for(let i=1;i<n-1;i++){
     let z=0;for(let m=0;m<n-2;m++)z+=gt[m]*Math.exp(-mu(m+1)*tau)*basis[i][m]/phi[i]*(derivative?-mu(m+1):1);
     for(let s=0;s<2;s++)for(let q=0;q<Q;q++)b[idx(s,i,q)]=z*(q-5)**2;
    }return b;
   }
   const decay=Float64Array.from({length:C},(_,j)=>isSpectral&&Math.floor((j%BC)/K)>=2?mu(Math.floor((j%BC)/K)-1):0);
   const fac=(d,h)=>d===0?h:-Math.expm1(-d*h)/d;
   function advance(a,F,h){return Float64Array.from(a,(v,j)=>Math.exp(-decay[j]*h)*v+fac(decay[j],h)*F[j]);}
   function field(a,tau,t){const u=lift(a,base(tau));return project(generator(u,t,!isSpectral,null,null,null,eta,riskScale));}
   const solveStart=Date.now(),callStart=optimizationCalls,sol=Array(nt+1);let a=new Float64Array(C);
   sol[nt]=terminal.slice();
   let defectSum=0,maxDefect=0,lowerCorrection=0,upperCorrection=0;
   for(let i=nt-1;i>=0;i--){
    const tau=(nt-i-1)*dt;
    if(isSpectral){
     const F=field(a,tau,(i+1)*dt),half=advance(a,F,dt/2),Fmid=field(half,tau+dt/2,(i+.5)*dt);
     a=advance(a,Fmid,dt);
    }else a=advance(a,field(a,tau,i*dt),dt);
    sol[i]=lift(a,base(tau+dt));
    if(!sol[i].every(Number.isFinite))throw Error("Nonfinite Galerkin solution");
   }
   const solveSeconds=(Date.now()-solveStart)/1000,solveCalls=optimizationCalls-callStart;
   // Discrete residual against full reference update (not a fit error).
   // On monotone FD Euler this telescopes into a rigorous grid error bound
   // up to floating point roundoff. Spectral defect is diagnostic only.
   let sumSq=0,count=0,maxError=0,initialMax=0,quoteCount=0,quoteMatch=0,withinTick=0,gapSum=0,gapMax=0,gapCount=0;
   for(let i=nt-1;i>=0;i--){
    const prev=sol[i+1],u=sol[i],t=i*dt;
    let full;
    if(isSpectral){const W=new Float64Array(S);addP(W,P,prev,1);const U=midpoint(W,(i+.5)*dt,dt,(v,t)=>generator(v,t,false,null,null,null,eta,riskScale));full=new Float64Array(S);addP(full,P,U,1);}
    else full=plus(prev,generator(prev,t,true,null,null,null,eta,riskScale),dt);
    let defect=0,lo=Infinity,hi=-Infinity;for(let j=0;j<S;j++){const d=full[j]-u[j];defect=Math.max(defect,Math.abs(d));lo=Math.min(lo,d);hi=Math.max(hi,d);}
    lowerCorrection+=lo;upperCorrection+=hi;defectSum+=defect;maxDefect=Math.max(maxDefect,defect);
    if(i%validationStride!==0||!reference)continue;
    const v=snapshots[i],pi=new Float64Array(S*2),pj=new Float64Array(S*2);
    const G=generator(v,t,false,pi,null,null,eta,riskScale);generator(u,t,false,pj,null,null,eta,riskScale);
    const F=generator(v,t,false,null,null,pj,eta,riskScale);
    for(let j=0;j<S;j++){
     const d=u[j]-v[j];sumSq+=d*d;count++;maxError=Math.max(maxError,Math.abs(d));if(i===0)initialMax=Math.max(initialMax,Math.abs(d));
     const gap=Math.max(0,G[j]-F[j]);gapSum+=gap;gapCount++;gapMax=Math.max(gapMax,gap);
     for(let k=2*j;k<2*j+2;k++)if(Number.isFinite(pi[k])){const e=Math.abs(pi[k]-pj[k]);quoteCount++;if(e<1e-10)quoteMatch++;if(e<=step+1e-10)withinTick++;}
    }
   }
   let policy=null;
   if(evaluatePolicy&&reference){
    let v=terminal.slice(),policyGapBound=0;
    for(let i=nt-1;i>=0;i--){
     const pi=new Float64Array(S*2);
     if(isSpectral){
      const W=new Float64Array(S);addP(W,P,v,1);
      // Midpoint continuation interpolated between Galerkin endpoints.
      const midV=Float64Array.from(sol[i],(x,j)=>(x+sol[i+1][j])/2);
      generator(midV,(i+.5)*dt,false,pi,null,null,eta,riskScale);
      const U=midpoint(W,(i+.5)*dt,dt,(v,t)=>generator(v,t,false,null,null,pi,eta,riskScale));v=new Float64Array(S);addP(v,P,U,1);
     }else{generator(sol[i+1],i*dt,true,pi,null,null,eta,riskScale);const F=generator(v,i*dt,true,null,null,pi,eta,riskScale),G=generator(v,i*dt,true,null,null,null,eta,riskScale);let gap=0;for(let j=0;j<S;j++)gap=Math.max(gap,G[j]-F[j]);policyGapBound+=dt*gap;v=plus(v,F,dt); }
    }
    let max=0;for(let j=0;j<S;j++)max=Math.max(max,Math.abs(v[j]-ref[j]));
    policy={value:v[mid],difference:v[mid]-ref[mid],maxSurfaceDifference:max,certifiedPolicyGap:!isSpectral?policyGapBound:null};
   }
   const active=2*Array.from({length:B},(_,r)=>Array.from({length:K},(_,d)=>(((isSpectral?pParity[r]:r%2)+d)%2===0?1:0)).reduce((x,y)=>x+y,0)).reduce((x,y)=>x+y,0);
   results.push({...cfg,activeCoefficients:active,rawStates:S,solveSeconds,solveCalls,value:sol[0][mid],referenceValue:reference?ref[mid]:null,initialMax,rmse:Math.sqrt(sumSq/count),maxError,quoteMatchRate:quoteMatch/quoteCount,withinTickRate:withinTick/quoteCount,meanHamiltonianGap:gapSum/gapCount,maxHamiltonianGap:gapMax,defectSum,maxDefect,certifiedDiscreteBound:!isSpectral?defectSum:null,certifiedCorrectionInterval:!isSpectral?[lowerCorrection,upperCorrection]:null,policy});
  }
  return {n,nt,step,L,space,eta,riskScale,referenceSeconds,seconds:(Date.now()-start)/1000,results};
 }
 if(galerkinProbe)return galerkinExperiment(galerkinProbe);
 // Exact inventory-edge quotient system. No absolute continuation
 // values are reconstructed in the marginal Hamiltonian.
 function marginalExperiment({eta=1,riskScale=1,validate=true,checkMonotone=true,orders=[2,4,6,8],includeAverage=true}={}){
  if(!["linear","spectral"].includes(space)||news!=="linear"||mode!=="mild-tick")throw Error("Marginal probe requires linear news, spectral or uniform FD space, tick actions");
  const spectral=space==="spectral",E=Q-1,N=2*n*E,B=2*n,ix=(s,i,e)=>(s*n+i)*E+e,bi=(s,i)=>s*n+i;
  if(!spectral&&dt*(Math.max(...vars)/(dp*dp)+lambda+eta*hazard(.65)+2*A)>=1)throw Error("Marginal FD CFL violation");
  const P=spectral?propagator(dt/2):null;
  function difference(v){const u=new Float64Array(N);for(let b=0;b<B;b++)for(let e=0;e<E;e++)u[b*E+e]=v[b*Q+e+1]-v[b*Q+e];return u;}
  function average(v){const u=new Float64Array(B);for(let b=0;b<B;b++){for(let q=0;q<Q;q++)u[b]+=v[b*Q+q];u[b]/=Q;}return u;}
  function combine(m,c){const v=new Float64Array(S);for(let b=0;b<B;b++){let a=c[b];for(let e=0;e<E;e++)a-=(E-e)*m[b*E+e]/Q;v[b*Q]=a;for(let e=0;e<E;e++)v[b*Q+e+1]=v[b*Q+e]+m[b*E+e];}return v;}
  function prop(u,width){if(!P)return u.slice();const v=new Float64Array(u.length);for(let s=0;s<2;s++)for(let i=0;i<n;i++)for(const [j,w] of P[i])for(let e=0;e<width;e++)v[(s*n+i)*width+e]+=w*u[(s*n+j)*width+e];return v;}
  function jump(u,width,s,i,kind,side,e){const [lo,w]=kernels[kind][i][side],target=kind===1?1:s,b=(target*n+lo)*width+e;return (1-w)*u[b]+w*u[b+width];}
  let calls=0;
  // H(q) consists only of optimized ordinary/stale terms and risk.
  // Each edge appears as a bid at its lower endpoint and a negative
  // ask at its upper endpoint. Compute each edge-side pair once.
  function field(m,t,c=null,quotes=null){
   calls++;const dm=new Float64Array(N),dc=c?new Float64Array(B):null,h=eta*hazard(t),H=new Float64Array(Q);
   for(let s=0;s<2;s++)for(let i=0;i<n;i++){
    const x=p[i],hs=s===0?h:0,b=bi(s,i),variance=vars[i]+(lambda*rhos[0]**2+hs*rhos[1]**2)*x*(1-x);
    for(let q=0;q<Q;q++)H[q]=-riskScale*gamma*variance*(q-5)**2;
    if(quotes){quotes[2*idx(s,i,0)+1]=NaN;quotes[2*idx(s,i,Q-1)]=NaN;}
    for(let e=0;e<E;e++){
     const j=ix(s,i,e),d=m[j],u0=jump(m,E,s,i,0,0,e),u1=jump(m,E,s,i,0,1,e),v0=jump(m,E,s,i,1,0,e),v1=jump(m,E,s,i,1,1,e);
     const [hb,bid]=opt(rows[i][0],d,u0,v0,lambda*(1-x),hs*(1-x),how);
     const [ha,ask]=opt(rows[i][1],-d,-u1,-v1,lambda*x,hs*x,how);
     H[e]+=hb;H[e+1]+=ha;
     dm[j]=lambda*((1-x)*u0+x*u1-d)+hs*((1-x)*v0+x*v1-d);
     if(!spectral&&i>0&&i<n-1)dm[j]+=.5*vars[i]/(dp*dp)*(m[j-E]-2*d+m[j+E]);
     if(quotes){quotes[2*idx(s,i,e)]=bid;quotes[2*idx(s,i,e+1)+1]=ask;}
    }
    for(let e=0;e<E;e++)dm[ix(s,i,e)]+=H[e+1]-H[e];
    if(c){const d=c[b];dc[b]=lambda*((1-x)*jump(c,1,s,i,0,0,0)+x*jump(c,1,s,i,0,1,0)-d)+hs*((1-x)*jump(c,1,s,i,1,0,0)+x*jump(c,1,s,i,1,1,0)-d)+H.reduce((a,b)=>a+b,0)/Q;
     if(!spectral&&i>0&&i<n-1)dc[b]+=.5*vars[i]/(dp*dp)*(c[b-1]-2*d+c[b+1]);
    }
   }return {dm,dc};
  }
  const m0=difference(terminal),c0=average(terminal),refSnaps=[],edgeSnaps=[];
  let v=terminal.slice(),refSeconds=0;
  if(validate){const start=Date.now();refSnaps[nt]=v;for(let i=nt-1;i>=0;i--){
   if(spectral){const W=new Float64Array(S);addP(W,P,v,1);const U=midpoint(W,(i+.5)*dt,dt,(v,t)=>generator(v,t,false,null,null,null,eta,riskScale));v=new Float64Array(S);addP(v,P,U,1);}
   else v=plus(v,generator(v,i*dt,true,null,null,null,eta,riskScale),dt);
   refSnaps[i]=v;
  }refSeconds=(Date.now()-start)/1000;}
  let m=m0.slice(),c=includeAverage?c0.slice():null;const solveStart=Date.now(),initialCalls=calls;edgeSnaps[nt]={m,c};
  for(let i=nt-1;i>=0;i--){
   if(spectral){const t=(i+.5)*dt,W=prop(m,E),C=c?prop(c,1):null,F=field(W,t,C),Z=field(plus(W,F.dm,dt/2),t,C?plus(C,F.dc,dt/2):null);
    m=prop(plus(W,Z.dm,dt),E);if(C)c=prop(plus(C,Z.dc,dt),1);
   }else{const F=field(m,i*dt,c);m=plus(m,F.dm,dt);if(c)c=plus(c,F.dc,dt);}
   edgeSnaps[i]={m,c};
  }
  const solveSeconds=(Date.now()-solveStart)/1000,solveCalls=calls-initialCalls;
  let maxEdgeError=0,maxValueError=0,maxFieldError=0,maxAverageError=0,quoteCount=0,quoteMatch=0,tieQuoteMismatch=0,maxGap=0;
  const sample=[];
  if(validate)for(let i=0;i<=nt;i+=Math.max(1,Math.floor(nt/20))){
   const t=i*dt,V=refSnaps[i],r=difference(V),a=average(V),u=edgeSnaps[i],pi=new Float64Array(S*2),pj=new Float64Array(S*2);
   const G=generator(V,t,!spectral,pi,null,null,eta,riskScale),F=field(r,t,a),D=difference(G),C=average(G);
   for(let j=0;j<N;j++){maxEdgeError=Math.max(maxEdgeError,Math.abs(r[j]-u.m[j]));maxFieldError=Math.max(maxFieldError,Math.abs(D[j]-F.dm[j]));}
   for(let j=0;j<B;j++)maxAverageError=Math.max(maxAverageError,Math.abs(C[j]-F.dc[j]));
   if(u.c){const z=combine(u.m,u.c);for(let j=0;j<S;j++)maxValueError=Math.max(maxValueError,Math.abs(z[j]-V[j]));}
   field(u.m,t,null,pj);const G0=generator(V,t,false,null,null,null,eta,riskScale),Fp=generator(V,t,false,null,null,pj,eta,riskScale);
   for(let j=0;j<S;j++)maxGap=Math.max(maxGap,G0[j]-Fp[j]);
   for(let j=0;j<pi.length;j++)if(Number.isFinite(pi[j])){quoteCount++;if(Math.abs(pi[j]-pj[j])<1e-10)quoteMatch++;else if(Math.abs(G0[j>>1]-Fp[j>>1])<1e-10)tieQuoteMismatch++;}
   if([0,.5,.6,.65,.7,.9,1].some(x=>Math.abs(x-t)<1e-10)){const b=bi(0,n>>1);sample.push({t,marginals:Array.from(u.m.slice(b*E,b*E+E)),quotes:[-2,0,2].map(q=>[pj[2*idx(0,n>>1,q+5)],pj[2*idx(0,n>>1,q+5)+1]])});}
  }
  // Cooperative off-diagonal test: increase one edge at a time on
  // representative states, check all other edge derivatives.
  let monotone=null;
  if(checkMonotone){
   let min=Infinity,neg=0,checked=0;
   for(const i of [0,Math.round(.65*nt),nt]){
    const u=edgeSnaps[i].m,t=i*dt,F=field(u,t).dm;
    for(let j=0;j<N;j+=Math.max(1,Math.floor(N/40))){
     const z=u.slice();z[j]+=1e-5;const G=field(z,t).dm;
     for(let k=0;k<N;k++)if(k!==j){const a=(G[k]-F[k])/1e-5;min=Math.min(min,a);if(a<-1e-8)neg++;checked++;}
    }
   }monotone={minOffDiagonalDifferenceQuotient:min,negativeCount:neg,checked};
  }
  // Approximate marginal by discrete inventory polynomials only (no
  // training). Orthogonal projection is applied to every stage, with
  // parity across reflected p/edge indices preserved automatically.
  const pol=[];
  for(let d=0;d<E;d++){const v=Float64Array.from({length:E},(_,e)=>((e-(E-1)/2)/((E-1)/2))**d);for(let pass=0;pass<2;pass++)for(const u of pol){let a=0;for(let e=0;e<E;e++)a+=v[e]*u[e];for(let e=0;e<E;e++)v[e]-=a*u[e];}const a=Math.hypot(...v);pol.push(Float64Array.from(v,x=>x/a));}
  const reduced=[];
  for(const degree of orders){
   if(!Number.isInteger(degree)||degree<1||degree>=E)throw Error("Invalid marginal polynomial degree");
   function project(u){const z=new Float64Array(N);for(let b=0;b<B;b++)for(let d=0;d<=degree;d++){let a=0;for(let e=0;e<E;e++)a+=pol[d][e]*u[b*E+e];for(let e=0;e<E;e++)z[b*E+e]+=a*pol[d][e];}return z;}
   let u=m0.slice(),count=0,match=0,within=0,err=0,gap=0,avgGap=0,gapCount=0;const tic=Date.now();
   const paths=Array(nt+1);paths[nt]=u;
   for(let i=nt-1;i>=0;i--){
    if(spectral){const t=(i+.5)*dt,W=prop(u,E),F=project(field(W,t).dm),Z=project(field(plus(W,F,dt/2),t).dm);u=prop(plus(W,Z,dt),E);}
    else u=plus(u,project(field(u,i*dt).dm),dt);
    paths[i]=u;
   }
   const elapsed=(Date.now()-tic)/1000;
   for(let i=0;i<=nt;i+=Math.max(1,Math.floor(nt/20))){
    const a=paths[i],b=edgeSnaps[i].m,t=i*dt,pi=new Float64Array(S*2),pj=new Float64Array(S*2);field(a,t,null,pj);field(b,t,null,pi);
    for(let j=0;j<N;j++)err=Math.max(err,Math.abs(a[j]-b[j]));
    for(let j=0;j<pi.length;j++)if(Number.isFinite(pi[j])){const d=Math.abs(pi[j]-pj[j]);count++;if(d<1e-10)match++;if(d<=step+1e-10)within++;}
    if(validate){const V=refSnaps[i],G=generator(V,t,false,null,null,null,eta,riskScale),F=generator(V,t,false,null,null,pj,eta,riskScale);for(let j=0;j<S;j++){const g=Math.max(0,G[j]-F[j]);gap=Math.max(gap,g);avgGap+=g;gapCount++;}}
   }
   let policy=null;
   if(validate){
    let w=terminal.slice(),bound=0;
    for(let i=nt-1;i>=0;i--){const pi=new Float64Array(S*2);
     if(spectral){const t=(i+.5)*dt,M=Float64Array.from(paths[i],(v,j)=>(v+paths[i+1][j])/2);field(M,t,null,pi);const W=new Float64Array(S);addP(W,P,w,1);const U=midpoint(W,t,dt,(v,t)=>generator(v,t,false,null,null,pi,eta,riskScale));w=new Float64Array(S);addP(w,P,U,1);}
     else{field(paths[i+1],i*dt,null,pi);const G=generator(w,i*dt,true,null,null,null,eta,riskScale),F=generator(w,i*dt,true,null,null,pi,eta,riskScale);let g=0;for(let j=0;j<S;j++)g=Math.max(g,G[j]-F[j]);bound+=dt*g;w=plus(w,F,dt);}
    }const k=idx(0,n>>1,5);policy={value:w[k],difference:w[k]-v[k],certifiedGap:spectral?null:bound};
   }
   reduced.push({degree,coefficients:B*(degree+1),seconds:elapsed,maxEdgeError:err,quoteMatch:match/count,withinTick:within/count,maxGap:gap,meanGap:gapCount?avgGap/gapCount:null,policy});
  }
  const k=idx(0,n>>1,5);
  return {n,nt,space,eta,riskScale,states:S,edgeStates:N,averageStates:B,includeAverage,solveSeconds,solveCalls,refSeconds,referenceValue:validate?v[k]:null,reconstructedValue:c?combine(m,c)[k]:null,maxEdgeError,maxValueError,maxFieldError,maxAverageFieldError:maxAverageError,quoteMatch:quoteCount?quoteMatch/quoteCount:null,tieQuoteMismatch,maxGap,monotone,sample,reduced,seconds:(Date.now()-start)/1000};
 }
 if(marginalProbe)return marginalExperiment(marginalProbe);
 let V=terminal.slice(),iterations=0,maxIterationDifference=0,maxResidual=0,maxNodeIterations=0; const slabStats=[];
 if(trackSwitches)observePolicy(V,1);
 if(scheme==="event-policy"){V=adaptivePolicy(V);}
 else if(scheme==="fd-rk2"){
  if(dt*(Math.max(...vars)/(dp*dp)+lambda+hazard(.65)+2*A)>=1)throw Error("FD RK2 CFL violation");
  for(let i=nt-1;i>=0;i--){const G=generator(V,(i+1)*dt,true);V=plus(V,generator(plus(V,G,dt/2),(i+.5)*dt,true),dt);capture(V,i*dt);}
 }
 else if(scheme!=="mild"){
  const P=propagator(dt/2),M=scheme==="split-defect"?inventoryExponential(dt/2):null;
  for(let i=nt-1;i>=0;i--){
   const t=(i+.5)*dt,W=new Float64Array(S);addP(W,P,V,1);
   let U;
   if(scheme==="split-rk2")U=midpoint(W,t,dt,(v,t)=>generator(v,t));
   else if(scheme==="split-defect"){
    U=ordinaryFlow(midpoint(ordinaryFlow(W,M),t,dt,residualField),M);
   }else U=policyFlow(W,t,dt);
   V=new Float64Array(S);addP(V,P,U,1);
   for(let j=0;j<S;j++)if(!Number.isFinite(V[j])||Math.abs(V[j])>100)throw Error("split instability at "+i);
   if(trackSwitches)observePolicy(V,i*dt);
   capture(V,i*dt);
  }
 }else if(!mode.startsWith("mild")){
  if(dt*(Math.max(...vars)/(dp*dp)+lambda+hazard(.65)+2*A)>=1)throw Error("Euler CFL violation");
  for(let i=nt-1;i>=0;i--){let G=generator(V,i*dt,true);for(let j=0;j<S;j++)V[j]+=dt*G[j];capture(V,i*dt);}
 }else{
  if(nt%slab!==0)throw Error("nt not divisible by slab");const mats=Array.from({length:slab+1},(_,j)=>propagator(j*dt));
  for(let end=nt;end>0;end-=slab){
   const callStart=generatorCalls,iterStart=iterations;
   const initial=[V],first=generator(V,end*dt);let cur=[V],Ns=[first];
   if(iteration==="picard"){
   for(let j=1;j<=slab;j++){let b=new Float64Array(S);addP(b,mats[j],V,1);initial.push(b);cur.push(b);Ns.push(generator(b,(end-j)*dt));}
   let done=false;
   for(let it=0;it<100;it++){
    let next=[V],newN=[first],err=0;
    for(let j=1;j<=slab;j++){
     let b=initial[j].slice();for(let l=0;l<=j;l++)addP(b,mats[j-l],Ns[l],dt*(l===0||l===j?.5:1));
     for(let z=0;z<S;z++)err=Math.max(err,Math.abs(b[z]-cur[j][z]));
     next.push(b);newN.push(generator(b,(end-j)*dt));
    }
    cur=next;Ns=newN;iterations++;
    if(err<tol){done=true;maxIterationDifference=Math.max(maxIterationDifference,err);break;}
   }
   if(!done)throw Error("Picard nonconvergence at "+end);
   for(let j=1;j<=slab;j++){
    let b=initial[j].slice();for(let l=0;l<=j;l++)addP(b,mats[j-l],Ns[l],dt*(l===0||l===j?.5:1));
    for(let z=0;z<S;z++)maxResidual=Math.max(maxResidual,Math.abs(b[z]-cur[j][z]));
   }
   }else{
    // Causal quadrature: only the current endpoint term is implicit.
    for(let j=1;j<=slab;j++){
     const t=(end-j)*dt,base=new Float64Array(S);
     const rate=2*A+lambda+hazard(t), shift=.5*dt*rate;
     addP(base,mats[j],V,1);
     for(let l=0;l<j;l++)addP(base,mats[j-l],Ns[l],dt*(l===0?.5:1));
     let x=base.slice(),prevR=null,prevF=null,done=false,prevNorm=Infinity;
     for(let it=1;it<=100;it++){
      const G=generator(x,t),F=base.slice(),r=new Float64Array(S);
      let err=0;
      for(let z=0;z<S;z++){F[z]+=.5*dt*G[z];r[z]=F[z]-x[z];err=Math.max(err,Math.abs(r[z]));}
      iterations++;
      if(err<tol){maxResidual=Math.max(maxResidual,err);maxIterationDifference=Math.max(maxIterationDifference,err);maxNodeIterations=Math.max(maxNodeIterations,it);cur.push(x);Ns.push(G);done=true;break;}
      let next=F;
      if(iteration==="uniformized"){next=F.slice();for(let z=0;z<S;z++)next[z]=(F[z]+shift*x[z])/(1+shift);}
      // Depth-one Anderson mixing with coefficient clipping and history reset.
      if(iteration==="anderson"&&prevR&&err<=1.2*prevNorm){
       let num=0,den=0;for(let z=0;z<S;z++){let d=r[z]-prevR[z];num+=r[z]*d;den+=d*d;}
       if(den>0){const beta=num/den;if(Math.abs(beta)<=2){next=F.slice();for(let z=0;z<S;z++)next[z]-=beta*(F[z]-prevF[z]);}}
      }
      if(err>1.2*prevNorm){prevR=null;prevF=null;}else{prevR=r;prevF=F;}
      prevNorm=err;x=next;
     }
     if(!done)throw Error("Causal fixed point nonconvergence at "+t);
    }
   }
   slabStats.push({end:end*dt,iterations:iterations-iterStart,generatorCalls:generatorCalls-callStart});
   for(let j=1;j<=slab;j++)capture(cur[j],(end-j)*dt);
   V=cur[slab];
  }
 }
 return {n,nt,step,mode,slab,iteration,tol,space,L,news,scheme,...(scheme==="event-policy"?{gapTol,localTol,eventStats}:{}),...(trackSwitches?{switching:{...switching,perSide:Array.from(switching.perSide),activeSides:4*n*(Q-1)}}:{}),diagnostic,newsDiagnostic,generatorCalls,optimizationCalls,fixedPolicyCalls,ordinaryFlowCalls,maxResidual,maxNodeIterations,slabStats,value:V[idx(0,n>>1,5)],seconds:(Date.now()-start)/1000,iterations,maxIterationDifference,slices:snap.sort((a,b)=>a.t-b.t),initialSurface:Array.from(V)};
}

if(typeof process!=="undefined" && process.argv[1]?.endsWith("semi_analytic_benchmark.mjs")){
 const [n,nt,step,mode,slab,iteration,tol,space,L,news,scheme,gapTol,localTol,probe,reduced,galerkin,marginal]=process.argv.slice(2);
 console.log(JSON.stringify(benchmark({n:+n||41,nt:+nt||2000,step:+step||.01,mode:mode||"scan",slab:+slab||4,iteration:iteration||"picard",tol:+tol||1e-10,space:space||"linear",L:+L||5,news:news||"linear",scheme:scheme||"mild",gapTol:+gapTol||.002,localTol:+localTol||1e-7,perturbationProbe:probe?JSON.parse(probe):null,reducedProbe:reduced?JSON.parse(reduced):null,galerkinProbe:galerkin?JSON.parse(galerkin):null,marginalProbe:marginal?JSON.parse(marginal):null}),null,2));
}
