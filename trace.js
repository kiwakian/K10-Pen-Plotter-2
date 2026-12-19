/* Local raster tracing. The factory is also run inside a disposable Web Worker. */
(function (root, factory) {
  const api=factory();
  api.workerSource=()=> 'const tracer = ('+factory.toString()+')();' +
    'self.onmessage = e => { try { const r=tracer.trace(e.data, label=>self.postMessage({type:"progress",label})); self.postMessage({type:"result",result:r}); } catch(error) { self.postMessage({type:"error",message:error.message}); } };';
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.PlotterTrace=api;
})(typeof globalThis!=='undefined'?globalThis:this, function () {
  'use strict';
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  function simplify(p,tolerance) {
    if (p.length<3) return p;
    const keep=new Uint8Array(p.length), stack=[[0,p.length-1]], t2=tolerance*tolerance;
    keep[0]=keep[p.length-1]=1;
    while (stack.length) {
      const [a,b]=stack.pop(), u=p[a], v=p[b], dx=v[0]-u[0], dy=v[1]-u[1], len=dx*dx+dy*dy;
      let best=t2, index=-1;
      for (let i=a+1;i<b;i++) {
        const q=p[i], t=len?clamp(((q[0]-u[0])*dx+(q[1]-u[1])*dy)/len,0,1):0;
        const d=(q[0]-u[0]-t*dx)**2+(q[1]-u[1]-t*dy)**2;
        if (d>best) {best=d;index=i;}
      }
      if (index!==-1) {keep[index]=1;stack.push([a,index],[index,b]);}
    }
    return p.filter((_,i)=>keep[i]);
  }
  function length(p) {
    let n=0;
    for (let i=1;i<p.length;i++) n+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]);
    return n;
  }
  function smooth(p,strength) {
    if (p.length<4 || !strength) return p;
    const closed=p[0][0]===p[p.length-1][0] && p[0][1]===p[p.length-1][1];
    const a=closed?p.slice(0,-1):p, radius=.15+strength*.025, out=[];
    if (a.length<3) return p;
    if (!closed) out.push(a[0]);
    for (let i=closed?0:1;i<(closed?a.length:a.length-1);i++) {
      const u=a[(i+a.length-1)%a.length], v=a[i], w=a[(i+1)%a.length];
      const lu=Math.hypot(u[0]-v[0],u[1]-v[1]), lw=Math.hypot(w[0]-v[0],w[1]-v[1]);
      if (!lu || !lw) {out.push(v);continue;}
      // Limit corner rounding in image pixels so long straight edges stay intact.
      const ru=Math.min(radius,lu*.3)/lu, rw=Math.min(radius,lw*.3)/lw;
      const start=[v[0]+(u[0]-v[0])*ru,v[1]+(u[1]-v[1])*ru];
      const end=[v[0]+(w[0]-v[0])*rw,v[1]+(w[1]-v[1])*rw];
      out.push(start);
      for (const t of [.25,.5,.75,1]) {
        const q=1-t;
        out.push([q*q*start[0]+2*q*t*v[0]+t*t*end[0],q*q*start[1]+2*q*t*v[1]+t*t*end[1]]);
      }
    }
    out.push(closed?out[0]:a[a.length-1]);
    return out;
  }
  function removeBg(rgba,w,h) {
    // Estimate the most common quantized border colour, then flood only from the border.
    const hist=new Map();
    function key(i) {return ((rgba[i*4]>>4)<<8)|((rgba[i*4+1]>>4)<<4)|(rgba[i*4+2]>>4);}
    function vote(i) {const k=key(i);hist.set(k,(hist.get(k)||0)+1);}
    for (let x=0;x<w;x++) {vote(x);vote((h-1)*w+x);}
    for (let y=1;y<h-1;y++) {vote(y*w);vote(y*w+w-1);}
    let best=0, votes=-1;
    for (const [k,n] of hist) if (n>votes) {best=k;votes=n;}
    const r=((best>>8)&15)*16+8,g=((best>>4)&15)*16+8,b=(best&15)*16+8;
    const seen=new Uint8Array(w*h), queue=new Int32Array(w*h);
    let head=0,tail=0;
    function add(i) {
      if (seen[i]) return;
      seen[i]=1;
      const j=i*4, d=(rgba[j]-r)**2+(rgba[j+1]-g)**2+(rgba[j+2]-b)**2;
      if (rgba[j+3]<20 || d<3*30**2) {seen[i]=2;queue[tail++]=i;}
    }
    for (let x=0;x<w;x++) {add(x);add((h-1)*w+x);}
    for (let y=1;y<h-1;y++) {add(y*w);add(y*w+w-1);}
    while (head<tail) {
      const i=queue[head++], x=i%w, y=(i/w)|0;
      if (x) add(i-1); if (x<w-1) add(i+1); if (y) add(i-w); if (y<h-1) add(i+w);
    }
    return seen;
  }
  function grayImage(rgba,w,h,s) {
    const bg=s.removeBackground?removeBg(rgba,w,h):null, gray=new Uint8Array(w*h);
    const contrast=(259*(s.contrast+255))/(255*(259-s.contrast));
    for (let i=0;i<gray.length;i++) {
      const j=i*4, alpha=rgba[j+3]/255;
      let v=(0.2126*rgba[j]+0.7152*rgba[j+1]+0.0722*rgba[j+2])*alpha+255*(1-alpha);
      v=clamp(contrast*(v-128)+128+s.brightness*2.55,0,255);
      if (s.invert) v=255-v;
      if (bg && bg[i]===2) v=255;
      gray[i]=v;
    }
    return gray;
  }
  function binary(gray,threshold) {
    return Uint8Array.from(gray,v=>v<threshold?1:0);
  }
  function contours(mask,w,h) {
    const stride=w+1, edges=new Uint8Array(stride*(h+1));
    function edge(x,y,d) {edges[y*stride+x]|=1<<d;}
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const i=y*w+x;
      if (!mask[i]) continue;
      if (!y || !mask[i-w]) edge(x,y,0);
      if (x===w-1 || !mask[i+1]) edge(x+1,y,1);
      if (y===h-1 || !mask[i+w]) edge(x+1,y+1,2);
      if (!x || !mask[i-1]) edge(x,y+1,3);
    }
    const paths=[], dx=[1,0,-1,0],dy=[0,1,0,-1];
    for (let y=0;y<=h;y++) for (let x=0;x<=w;x++) {
      while (edges[y*stride+x]) {
        let cx=x,cy=y,d=0;
        while (!(edges[cy*stride+cx]&(1<<d))) d++;
        const p=[[cx,cy]];
        do {
          edges[cy*stride+cx]&=~(1<<d); cx+=dx[d]; cy+=dy[d]; p.push([cx,cy]);
          if (cx===x && cy===y) break;
          const e=edges[cy*stride+cx];
          const choices=[(d+1)%4,d,(d+3)%4,(d+2)%4];
          d=choices.find(k=>e&(1<<k));
        } while (d!==undefined);
        if (p.length>3) paths.push(p);
        if (paths.length>50000) throw Error('Too many regions. Reduce detail or adjust the threshold.');
      }
    }
    return paths;
  }
  function edgeMask(gray,w,h,threshold) {
    const stride=w+4, rows=h+4, padded=new Uint8Array(stride*rows), mag=new Float32Array(stride*rows);
    const dir=new Uint8Array(stride*rows), out=new Uint8Array(w*h);
    padded.fill(255);
    for (let y=0;y<h;y++) padded.set(gray.subarray(y*w,(y+1)*w),(y+2)*stride+2);
    for (let y=1;y<rows-1;y++) for (let x=1;x<stride-1;x++) {
      const i=y*stride+x;
      const gx=-padded[i-stride-1]+padded[i-stride+1]-2*padded[i-1]+2*padded[i+1]-padded[i+stride-1]+padded[i+stride+1];
      const gy=-padded[i-stride-1]-2*padded[i-stride]-padded[i-stride+1]+padded[i+stride-1]+2*padded[i+stride]+padded[i+stride+1];
      mag[i]=Math.hypot(gx,gy);
      dir[i]=((Math.round(Math.atan2(gy,gx)*4/Math.PI)%4)+4)%4;
    }
    const offsets=[1,stride+1,stride,stride-1], cut=Math.max(20,threshold*3);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const i=(y+2)*stride+x+2, d=offsets[dir[i]];
      if (mag[i]>=cut && mag[i]>=mag[i-d] && mag[i]>mag[i+d]) out[y*w+x]=1;
    }
    return out;
  }
  function closeGaps(mask,w,h) {
    const dil=new Uint8Array(mask.length), out=new Uint8Array(mask.length);
    for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++) {
      const i=y*w+x;
      for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) if (mask[i+dy*w+dx]) dil[i]=1;
    }
    for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++) {
      const i=y*w+x; let on=1;
      for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) if (!dil[i+dy*w+dx]) on=0;
      out[i]=on;
    }
    return out;
  }
  function thin(mask,w,h) {
    // Only pixels near a change can become removable on the next iteration.
    const stride=w+2, a=new Uint8Array(stride*(h+2)), flags=new Uint8Array(a.length);
    const offsets=[-stride,-stride+1,1,stride+1,stride,stride-1,-1,-stride-1];
    let active=[];
    for (let y=0;y<h;y++) a.set(mask.subarray(y*w,(y+1)*w),(y+1)*stride+1);
    for (let y=1;y<=h;y++) for (let x=1;x<=w;x++) {
      const i=y*stride+x;
      if (a[i] && (!a[i-1] || !a[i+1] || !a[i-stride] || !a[i+stride])) active.push(i);
    }
    for (let iter=0;active.length && iter<2000;iter++) {
      const next=[], remove=[];
      for (let pass=0;pass<2;pass++) {
        remove.length=0;
        const candidates=pass===0?active:active.concat(next);
        for (const i of candidates) {
          if (!a[i]) continue;
          const n=offsets.map(d=>a[i+d]);
          const sum=n[0]+n[1]+n[2]+n[3]+n[4]+n[5]+n[6]+n[7];
          if (sum<2 || sum>6) continue;
          let transitions=0;
          for (let k=0;k<8;k++) if (!n[k] && n[(k+1)%8]) transitions++;
          if (transitions!==1) continue;
          if (pass===0 ? n[0]*n[2]*n[4] || n[2]*n[4]*n[6] : n[0]*n[2]*n[6] || n[0]*n[4]*n[6]) continue;
          remove.push(i);
        }
        for (const i of remove) {
          if (!a[i]) continue;
          a[i]=0;
          for (const d of offsets) {
            const j=i+d;
            if (a[j] && !flags[j]) {flags[j]=1;next.push(j);}
          }
        }
      }
      for (const i of next) flags[i]=0;
      active=next;
    }
    const out=new Uint8Array(w*h);
    for (let y=0;y<h;y++) out.set(a.subarray((y+1)*stride+1,(y+1)*stride+1+w),y*w);
    return out;
  }
  function skeletonPaths(a,w,h) {
    const dx=[1,1,0,-1,-1,-1,0,1],dy=[0,1,1,1,0,-1,-1,-1], used=new Uint8Array(a.length);
    function neighbours(i) {
      const x=i%w,y=(i/w)|0, ns=[];
      for (let k=0;k<8;k++) {
        const xx=x+dx[k], yy=y+dy[k];
        if (xx<0 || yy<0 || xx>=w || yy>=h || !a[yy*w+xx]) continue;
        if (k%2 && (a[y*w+xx] || a[yy*w+x])) continue;
        ns.push([yy*w+xx,k]);
      }
      return ns;
    }
    function walk(start,next,dir) {
      const p=[[start%w+.5,((start/w)|0)+.5]];
      let prev=start, cur=next, d=dir;
      while (true) {
        used[prev]|=1<<d; used[cur]|=1<<((d+4)%8);
        p.push([cur%w+.5,((cur/w)|0)+.5]);
        if (cur===start) break;
        const ns=neighbours(cur);
        if (ns.length!==2) break;
        const next=ns.find(([j,k])=>!(used[cur]&(1<<k)));
        if (!next) break;
        prev=cur; cur=next[0]; d=next[1];
      }
      return p;
    }
    const paths=[];
    function add(p) {
      paths.push(p);
      if (paths.length>50000) throw Error('Too many line branches. Adjust the threshold.');
    }
    for (let i=0;i<a.length;i++) if (a[i]) {
      const ns=neighbours(i);
      if (ns.length===2) continue;
      for (const [j,k] of ns) if (!(used[i]&(1<<k))) add(walk(i,j,k));
    }
    for (let i=0;i<a.length;i++) if (a[i] && used[i]) {
      // A cycle may have been visited from another branch already.
      for (const [j,k] of neighbours(i)) if (!(used[i]&(1<<k))) add(walk(i,j,k));
    } else if (a[i]) {
      for (const [j,k] of neighbours(i)) if (!(used[i]&(1<<k))) add(walk(i,j,k));
    }
    return paths;
  }
  function hatch(gray,w,h,s) {
    const paths=[], spacing=Math.max(3,Math.max(w,h)/(30+s.detail*1.35));
    const levels=[0.22,0.43,0.64,0.82], angles=[Math.PI/4,-Math.PI/4,0,Math.PI/2];
    for (let layer=0;layer<4;layer++) {
      const c=Math.cos(angles[layer]), sn=Math.sin(angles[layer]);
      const corners=[[0,0],[w,0],[0,h],[w,h]].map(([x,y])=>[x*c+y*sn,-x*sn+y*c]);
      const minU=Math.min(...corners.map(p=>p[0])), maxU=Math.max(...corners.map(p=>p[0]));
      const minV=Math.min(...corners.map(p=>p[1])), maxV=Math.max(...corners.map(p=>p[1]));
      const step=Math.max(1,spacing/5);
      for (let v=minV;v<=maxV;v+=spacing) {
        let start=null, end=null;
        function flush() {
          if (start && end && Math.hypot(end[0]-start[0],end[1]-start[1])>=spacing*.6) paths.push([start,end]);
          start=end=null;
        }
        for (let u=minU;u<=maxU;u+=step) {
          const x=u*c-v*sn, y=u*sn+v*c, ix=Math.floor(x), iy=Math.floor(y);
          const darkness=ix>=0 && iy>=0 && ix<w && iy<h ? 1-gray[iy*w+ix]/255 : 0;
          if (darkness>=levels[layer] && darkness>=(255-s.threshold)/255*.55) {
            if (!start) start=[x,y]; end=[x,y];
          } else flush();
        }
        flush();
      }
    }
    return paths;
  }
  function orderPaths(paths) {
    const pending=paths.slice(), ordered=[];
    let x=0,y=0;
    const dist=(p)=>(p[0]-x)**2+(p[1]-y)**2;
    while (pending.length) {
      let index=0, reverse=false, pivot=0, best=Infinity;
      for (let i=0;i<pending.length;i++) {
        const p=pending[i], a=dist(p[0]), b=dist(p[p.length-1]);
        const closed=p.length>2 && p[0][0]===p[p.length-1][0] && p[0][1]===p[p.length-1][1];
        if (closed) {
          for (let j=0;j<p.length-1;j++) {
            const d=dist(p[j]);
            if (d<best) {best=d;index=i;reverse=false;pivot=j;}
          }
        } else {
          if (a<best) {best=a;index=i;reverse=false;pivot=0;}
          if (b<best) {best=b;index=i;reverse=true;pivot=0;}
        }
      }
      let p=pending.splice(index,1)[0];
      if (pivot) {
        const ring=p.slice(0,-1);
        p=ring.slice(pivot).concat(ring.slice(0,pivot));
        p.push(p[0]);
      }
      if (reverse) p.reverse();
      ordered.push(p);[x,y]=p[p.length-1];
    }
    return ordered;
  }
  function trace({pixels,width:w,height:h,originalWidth,originalHeight,settings:s}, progress=()=>{}) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w<1 || h<1 || w*h>2000000)
      throw Error('Image dimensions exceed the tracing limit.');
    const rgba=new Uint8ClampedArray(pixels);
    if (rgba.length!==w*h*4) throw Error('Invalid image pixels.');
    progress('Preparing image');
    const gray=grayImage(rgba,w,h,s);
    progress('Tracing vectors');
    let paths;
    if (s.mode==='hatch') paths=hatch(gray,w,h,s);
    else if (s.mode==='bw') paths=contours(binary(gray,s.threshold),w,h);
    else if (s.mode==='outline') {
      const mask=edgeMask(gray,w,h,s.threshold);
      paths=skeletonPaths(thin(mask,w,h),w,h);
    } else {
      const mask=binary(gray,s.threshold);
      paths=skeletonPaths(thin(s.mode==='line'?closeGaps(mask,w,h):mask,w,h),w,h);
    }
    progress('Optimising paths');
    const tolerance=0.4+(100-s.detail)*.035;
    const minLength=s.mode==='center'?2+(100-s.detail)*.10:1+(100-s.detail)*.045;
    paths=paths.filter(p=>length(p)>=minLength)
      .map(p=>simplify(smooth(simplify(p,tolerance),s.smoothing),tolerance*.7))
      .filter(p=>p.length>=2 && length(p)>=minLength);
    // The plotter importer accepts at most 3,000 strokes and 20,000 segments.
    let omitted=0;
    if (paths.length>3000) {
      omitted=paths.length-3000;
      paths.sort((a,b)=>length(b)-length(a));
      paths=paths.slice(0,3000);
    }
    let points=paths.reduce((n,p)=>n+p.length,0), tol=tolerance;
    while (points>18000 && tol<32) {
      tol*=1.5; paths=paths.map(p=>simplify(p,tol));
      points=paths.reduce((n,p)=>n+p.length,0);
    }
    if (points>18000) throw Error('Too much detail. Lower the detail setting and try again.');
    if (!paths.length) throw Error('No paths found. Adjust the threshold or conversion mode.');
    paths=orderPaths(paths);
    const ow=originalWidth||w, oh=originalHeight||h, sx=ow/w, sy=oh/h;
    const fmt=n=>Number(n.toFixed(2));
    const d=paths.map(p=>p.map(([x,y],i)=>(i?'L':'M')+fmt(x*sx)+' '+fmt(y*sy)).join(' ')).join(' ');
    const filled=s.mode==='bw';
    const paint=filled?'fill="black" fill-rule="evenodd"':'fill="none" stroke="black" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+ow+'" height="'+oh+'" viewBox="0 0 '+ow+' '+oh+'"><path d="'+d+'" '+paint+'/></svg>';
    return {svg,d,filled,width:ow,height:oh,strokes:paths.length,points,omitted};
  }
  return {trace};
});
