/* SVG import. Only inert geometry is copied into the measurement document. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const shapes = {
    path:['d'], line:['x1','y1','x2','y2'], polyline:['points'], polygon:['points'],
    rect:['x','y','width','height','rx','ry'], circle:['cx','cy','r'], ellipse:['cx','cy','rx','ry']
  };
  const make = tag => document.createElementNS(NS, tag);
  function parsePath(d) {
    let i=0, cmd='', x=0, y=0, sx=0, sy=0, current=null, result=[], cubic=null, quadratic=null;
    const isCmd = c => !!c && /[a-zA-Z]/.test(c);
    const skip = () => { while (i<d.length && /[\s,]/.test(d[i])) i++; };
    function read(flag=false) {
      skip();
      if (flag) {
        if (d[i] !== '0' && d[i] !== '1') throw Error('Invalid SVG arc flag.');
        return Number(d[i++]);
      }
      const m = d.slice(i).match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
      if (!m) throw Error('Invalid SVG path near position ' + i + '.');
      i+=m[0].length;
      const n=Number(m[0]);
      if (!Number.isFinite(n) || Math.abs(n)>1e9) throw Error('SVG coordinate is out of range.');
      return n;
    }
    function segment(type, args, ex, ey) {
      if (!current) throw Error('SVG path must start with a move.');
      const start={x,y}, end={x:ex,y:ey};
      current.push({type,start,end,d:type+' '+args.join(' ')});
      x=ex; y=ey;
    }
    while (true) {
      skip(); if (i>=d.length) break;
      if (isCmd(d[i])) cmd=d[i++];
      else if (!cmd) throw Error('Invalid SVG path command.');
      const upper=cmd.toUpperCase(), rel=cmd!==upper;
      const oldC=cubic, oldQ=quadratic;
      cubic=null; quadratic=null;
      const px = n => rel ? x+n : n, py = n => rel ? y+n : n;
      if (upper==='M') {
        const nx=px(read()), ny=py(read());
        x=sx=nx; y=sy=ny; current=[]; result.push(current);
        cmd=rel?'l':'L';
      } else if (upper==='Z') {
        segment('L',[sx,sy],sx,sy); cmd='';
      } else if (upper==='L' || upper==='T') {
        const nx=px(read()), ny=py(read());
        if (upper==='T') {
          quadratic=oldQ?{x:2*x-oldQ.x,y:2*y-oldQ.y}:{x,y};
          segment('Q',[quadratic.x,quadratic.y,nx,ny],nx,ny);
        } else segment('L',[nx,ny],nx,ny);
      } else if (upper==='H') {
        const nx=px(read()); segment('L',[nx,y],nx,y);
      } else if (upper==='V') {
        const ny=py(read()); segment('L',[x,ny],x,ny);
      } else if (upper==='C' || upper==='S' || upper==='Q') {
        const count=upper==='C'?3:2, a=[];
        for (let j=0;j<count;j++) a.push(px(read()),py(read()));
        if (upper==='S') {
          const first=oldC?{x:2*x-oldC.x,y:2*y-oldC.y}:{x,y};
          a.unshift(first.x,first.y);
        }
        if (upper==='C' || upper==='S') cubic={x:a[2],y:a[3]};
        else quadratic={x:a[0],y:a[1]};
        segment(upper==='S'?'C':upper,a,a[a.length-2],a[a.length-1]);
      } else if (upper==='A') {
        const rx=read(), ry=read(), rot=read(), large=read(true), sweep=read(true);
        const nx=px(read()), ny=py(read());
        segment('A',[Math.abs(rx),Math.abs(ry),rot,large,sweep,nx,ny],nx,ny);
      } else throw Error('Unsupported SVG path command: '+cmd);
      if (result.length>3000) throw Error('Too many SVG subpaths.');
    }
    return result;
  }
  function shapePath(el, tag) {
    const n = (key, fallback=0) => {
      if (!el.hasAttribute(key)) return fallback;
      const s=el.getAttribute(key).trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:px)?$/.test(s))
        throw Error('Use numeric SVG geometry without percentages or physical units.');
      const v=parseFloat(s);
      if (!Number.isFinite(v) || Math.abs(v)>1e9) throw Error('SVG coordinate is out of range.');
      return v;
    };
    if (tag==='path') return el.getAttribute('d') || '';
    if (tag==='line') return 'M '+n('x1')+' '+n('y1')+' L '+n('x2')+' '+n('y2');
    if (tag==='polyline' || tag==='polygon') {
      const s=(el.getAttribute('points')||'').trim();
      return s ? 'M '+s+(tag==='polygon'?' Z':'') : '';
    }
    if (tag==='circle' || tag==='ellipse') {
      const x=n('cx'), y=n('cy'), rx=tag==='circle'?n('r'):n('rx'), ry=tag==='circle'?rx:n('ry');
      if (rx<=0 || ry<=0) return '';
      return 'M '+(x+rx)+' '+y+' A '+rx+' '+ry+' 0 1 0 '+(x-rx)+' '+y+
        ' A '+rx+' '+ry+' 0 1 0 '+(x+rx)+' '+y+' Z';
    }
    const x=n('x'), y=n('y'), w=n('width'), h=n('height');
    if (w<=0 || h<=0) return '';
    let rx=n('rx',n('ry')), ry=n('ry',rx);
    rx=Math.max(0,Math.min(rx,w/2)); ry=Math.max(0,Math.min(ry,h/2));
    if (!rx || !ry) return 'M '+x+' '+y+' h '+w+' v '+h+' h '+(-w)+' Z';
    return 'M '+(x+rx)+' '+y+' H '+(x+w-rx)+' A '+rx+' '+ry+' 0 0 1 '+(x+w)+' '+(y+ry)+
      ' V '+(y+h-ry)+' A '+rx+' '+ry+' 0 0 1 '+(x+w-rx)+' '+(y+h)+
      ' H '+(x+rx)+' A '+rx+' '+ry+' 0 0 1 '+x+' '+(y+h-ry)+
      ' V '+(y+ry)+' A '+rx+' '+ry+' 0 0 1 '+(x+rx)+' '+y+' Z';
  }
  function importSVG(source) {
    if (source.length>2000000) throw Error('SVG exceeds the 2 MB limit.');
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('SVG document types and entities are not supported.');
    const doc=new DOMParser().parseFromString(source,'image/svg+xml');
    const root=doc.documentElement;
    if (root.localName!=='svg' || doc.querySelector('parsererror')) throw Error('Invalid SVG document.');
    const holder=make('svg');
    holder.setAttribute('width','1000'); holder.setAttribute('height','1000');
    holder.style.cssText='position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none';
    document.body.append(holder);
    let paths=[], count=0, samples=0;
    const measure=make('path'); holder.append(measure);
    function visit(el, parent) {
      const tag=el.localName;
      if (['metadata','title','desc','defs','namedview'].includes(tag)) return;
      const style=el.getAttribute('style')||'';
      if (el.getAttribute('display')==='none' || el.getAttribute('visibility')==='hidden' ||
          /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|\s*$))/i.test(style) ||
          el.getAttribute('opacity')==='0') return;
      if (el.hasAttribute('clip-path') || el.hasAttribute('mask') || el.hasAttribute('filter') ||
          /(?:clip-path|mask|filter)\s*:/i.test(style))
        throw Error('Clipping, masks and filters must be converted to paths first.');
      if (tag==='style') throw Error('Convert stylesheet effects to presentation attributes before import.');
      if (tag!=='g' && el!==root && !Object.hasOwn(shapes,tag))
        throw Error('Unsupported SVG element: '+tag+'. Convert it to paths first.');
      const group=make('g');
      if (el.hasAttribute('transform')) group.setAttribute('transform',el.getAttribute('transform'));
      parent.append(group);
      if (Object.hasOwn(shapes,tag)) {
        const d=shapePath(el,tag);
        for (const sub of parsePath(d)) {
          if (!sub.length) continue;
          const path=[];
          const m=group.getCTM();
          if (!m) throw Error('Unable to measure SVG transform.');
          const transform = p => ({x:m.a*p.x+m.c*p.y+m.e,y:m.b*p.x+m.d*p.y+m.f});
          for (const seg of sub) {
            if (++count>20000) throw Error('SVG has too many segments.');
            if (!path.length) path.push(transform(seg.start));
            if (seg.type==='L') { path.push(transform(seg.end)); continue; }
            // Expand smooth commands using their reflected control point in the parser context.
            measure.setAttribute('d','M '+seg.start.x+' '+seg.start.y+' '+seg.d);
            const length=measure.getTotalLength();
            const factor=Math.max(Math.hypot(m.a,m.b),Math.hypot(m.c,m.d));
            const steps=Math.max(32,Math.min(2048,Math.ceil(length*factor/0.4)));
            samples+=steps;
            if (samples>500000) throw Error('SVG curves are too complex. Simplify the drawing first.');
            for (let k=1;k<=steps;k++) {
              const p=measure.getPointAtLength(length*k/steps);
              path.push(transform(p));
            }
          }
          paths.push(path);
        }
      } else for (const child of el.children) visit(child,group);
    }
    try {
      visit(root,holder);
      const b=PlotterCore.bounds(paths);
      if (!b.width && !b.height) throw Error('SVG has no measurable strokes.');
      return {paths,bounds:b};
    } finally { holder.remove(); }
  }
  window.PlotterSVG={importSVG,parsePath};
})();
