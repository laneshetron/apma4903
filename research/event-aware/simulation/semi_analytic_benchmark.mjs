// Run: node semi_analytic_benchmark.mjs <np> <nt> <action_step> <mode> [slab] [iteration] [tol]
// Modes: scan/tick (Euler), mild-tick/mild-continuous (Duhamel).
// Standalone implementation. No dependencies.
function benchmark({n=41,nt=2000,step=.01,mode="scan",slab=4,iteration="picard",tol=1e-10}={}){
 if(!Number.isInteger(n)||n<3||n%2!==1||!Number.isInteger(nt)||nt<1||!Number.isInteger(slab)||slab<1||!(step>0)||Math.abs(.3/step-Math.round(.3/step))>1e-9||!["scan","tick","mild-tick","mild-continuous"].includes(mode))throw Error("Use odd np >=3, positive integer nt/slab, action step dividing .30, and a supported mode");
 if(!["picard","causal","anderson","uniformized"].includes(iteration)||!(tol>0))throw Error("Invalid iteration or tolerance");
 const A=12,k=20,D=.3,alpha=.6,gamma=.3,gammaT=.02,lambda=.3,rhos=[.15,.5],mass=Math.log(10),Q=11,S=2*n*Q,dp=1/(n-1),dt=1/nt;
 const p=Array.from({length:n},(_,i)=>i*dp),idx=(s,i,q)=>(s*n+i)*Q+q,vars=p.map(x=>(alpha*x*(1-x))**2);
 const times=[0,.5,.6,.65,.7,.9],snap=[],start=Date.now();
 function cdf(x){
  const z=Math.abs(x),den=Math.exp(-z*z/2)/Math.sqrt(2*Math.PI);let tail;
  if(z<5){let term=z,sum=z;for(let i=1;i<100;i++){term*=z*z/(2*i+1);sum+=term;if(Math.abs(term)<1e-16*Math.abs(sum))break;}tail=.5-den*sum;}
  else{let v=0;for(let i=80;i>=1;i--)v=i/(z+v);tail=den/(z+v);}
  return x<0?tail:1-tail;
 }
 const norm=.07*Math.sqrt(2*Math.PI)*(cdf(5)-cdf(-.65/.07));
 const hazard=t=>mass*Math.exp(-.5*((t-.65)/.07)**2)/norm;
 const kernels=rhos.map(r=>p.map(x=>[(1-r)*x,x+r*(1-x)].map(y=>{let a=y*(n-1),lo=Math.min(n-2,Math.floor(a));return [lo,a-lo];})));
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
 let generatorCalls=0;
 function generator(V,t,diff=false,quotes=null,limits=null){
  generatorCalls++;
  let out=new Float64Array(S),h=hazard(t);
  for(let s=0;s<2;s++)for(let i=0;i<n;i++){
   const x=p[i],hs=s===0?h:0,variance=vars[i]+(lambda*rhos[0]**2+hs*rhos[1]**2)*x*(1-x);
   for(let q=0;q<Q;q++){
    const j=idx(s,i,q),v=V[j],u0=interp(V,s,0,i,0,q),u1=interp(V,s,0,i,1,q),e0=interp(V,1,1,i,0,q),e1=interp(V,1,1,i,1,q);
    let a=-gamma*variance*(q-5)**2+lambda*((1-x)*u0+x*u1-v)+hs*((1-x)*e0+x*e1-v);
    if(diff&&i>0&&i<n-1)a+=.5*vars[i]/(dp*dp)*(V[j-Q]-2*v+V[j+Q]);
    for(let side=0;side<2;side++){
     const sign=side===0?1:-1,qq=q+sign;if(qq<0||qq>=Q){if(quotes)quotes[j*2+side]=NaN;continue;}
     const d=V[j+sign]-v,g0=interp(V,s,0,i,side,qq)-(side===0?u0:u1),g1=interp(V,1,1,i,side,qq)-(side===0?e0:e1),w=side===0?1-x:x;
     let [b,y,limit]=opt(rows[i][side],d,g0,g1,lambda*w,hs*w,how);a+=b;if(quotes)quotes[j*2+side]=y;if(limits)limits[j*2+side]=limit;
    }out[j]=a;
   }
  }return out;
 }
 // Exact diffusion expectation of piecewise-linear probability basis.
 // Mixture mass m and truncated first moment a on cell [p_j,p_{j+1}]
 // give right weight (a-p_j*m)/dp and left weight m-right.
 function propagator(t){
  if(!t)return null;const sd=alpha*Math.sqrt(t),shift=sd*sd/2,logit=p.map(x=>Math.log(x/(1-x))),matrix=[];
  for(let i=0;i<n;i++){
   if(i===0||i===n-1){matrix.push([[i,1]]);continue;}
   const x=p[i],w=new Float64Array(n);let a0=0,b0=0;
   for(let j=0;j<n-1;j++){
    const a1=j===n-2?1:cdf((logit[j+1]-logit[i]-shift)/sd),b1=j===n-2?1:cdf((logit[j+1]-logit[i]+shift)/sd);
    const first=x*(a1-a0),m=first+(1-x)*(b1-b0),right=(first-p[j]*m)/dp;
    w[j]+=m-right;w[j+1]+=right;a0=a1;b0=b1;
   }
   let sum=0,mean=0;for(let j=0;j<n;j++){if(w[j]<-1e-9)throw Error("negative diffusion weight");w[j]=Math.max(0,w[j]);sum+=w[j];mean+=p[j]*w[j];}
   if(Math.abs(sum-1)>1e-9||Math.abs(mean-x)>1e-9)throw Error("diffusion moment check");
   matrix.push(Array.from(w,(v,j)=>[j,v/sum]).filter(a=>a[1]>1e-16));
  }return matrix;
 }
 function addP(dest,mat,V,scale){
  if(!mat){for(let j=0;j<S;j++)dest[j]+=scale*V[j];return;}
  for(let s=0;s<2;s++)for(let i=0;i<n;i++){let b=idx(s,i,0);for(const [j,w] of mat[i]){let a=idx(s,j,0),r=scale*w;for(let q=0;q<Q;q++)dest[b+q]+=r*V[a+q];}}
 }
 function capture(V,t){
  if(!times.some(x=>Math.abs(t-x)<dt/10))return;
  const quotes=new Float64Array(S*2),limits=new Uint8Array(S*2);generator(V,t,false,quotes,limits);
  let i=n>>1;snap.push({t,value:V[idx(0,i,5)],quotes:[3,5,7].map(q=>[quotes[2*idx(0,i,q)],quotes[2*idx(0,i,q)+1]]),...(how==='continuous'?{limitingQuotes:[3,5,7].map(q=>[!!limits[2*idx(0,i,q)],!!limits[2*idx(0,i,q)+1]])}:{})});
 }
 let V=terminal.slice(),iterations=0,maxIterationDifference=0,maxResidual=0,maxNodeIterations=0; const slabStats=[];
 if(!mode.startsWith("mild")){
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
 return {n,nt,step,mode,slab,iteration,tol,generatorCalls,maxResidual,maxNodeIterations,slabStats,value:V[idx(0,n>>1,5)],seconds:(Date.now()-start)/1000,iterations,maxIterationDifference,slices:snap.sort((a,b)=>a.t-b.t),initialSurface:Array.from(V)};
}

if(typeof process!=="undefined" && process.argv[1]?.endsWith("semi_analytic_benchmark.mjs")){
 const [n,nt,step,mode,slab,iteration,tol]=process.argv.slice(2);
 console.log(JSON.stringify(benchmark({n:+n||41,nt:+nt||2000,step:+step||.01,mode:mode||"scan",slab:+slab||4,iteration:iteration||"picard",tol:+tol||1e-10}),null,2));
}
