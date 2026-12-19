(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const fields=['width','height','drawSpeed','travelSpeed','penUp','penDown','zSpeed','startCode','homeCode','endCode','moveCode'];
  const shutdownDefault='G91\nG1 Z5 F180\nG90\nG28 X0 Y0\nM84';
  const defaults={zSpeed:'3',startCode:'',homeCode:'G28',endCode:shutdownDefault,moveCode:'G1',penUp:'5',penDown:'1'};
  const legacyDefaults={...defaults,endCode:''};
  let profile=Object.assign({},defaults), reviewed=false, geometry=null, result=null;
  let zoom=1, pan={x:0,y:0}, grid=true, view='preview', drag=null, toastTimer, updateTimer;
  let dialogSnapshot=null, dialogSaved=false, fileReadId=0;
  const canvas=$('canvas'), ctx=canvas.getContext('2d');
  const brandLogo=$('brandLogo');
  function updateBrandLogo() {
    const loaded=brandLogo.complete && brandLogo.naturalWidth>0;
    brandLogo.hidden=!loaded;
    brandLogo.parentElement.classList.toggle('has-logo',loaded);
  }
  brandLogo.addEventListener('load',updateBrandLogo);
  brandLogo.addEventListener('error',updateBrandLogo);
  updateBrandLogo();
  try {
    const saved=JSON.parse(localStorage.getItem('k10plotter-profile-v1')||'null');
    if (saved && typeof saved==='object') {
      for (const key of Object.keys(defaults)) if (typeof saved[key]==='string') profile[key]=saved[key];
      reviewed=saved.reviewed===true;
      // Earlier versions saved the untouched defaults on first launch. Migrate
      // only that exact unreviewed profile, leaving customised profiles intact.
      if (!saved.profileVersion && !reviewed &&
          Object.keys(legacyDefaults).every(key=>saved[key]===legacyDefaults[key])) {
        profile.endCode=shutdownDefault;
      }
    }
  } catch (_) {}
  for (const key of Object.keys(defaults)) $(key).value=profile[key];
  function notify(message) {
    $('toast').textContent=message; $('toast').hidden=false;
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,2600);
  }
  function saveProfile() {
    try {
      const data={reviewed,profileVersion:2};
      for (const key of Object.keys(defaults)) data[key]=$(key).value;
      localStorage.setItem('k10plotter-profile-v1',JSON.stringify(data));
    } catch (_) {}
    $('profileStatus').textContent=reviewed?'Commands reviewed':'Profile saved locally';
    document.querySelector('.profile-dot').classList.toggle('ready',reviewed);
  }
  function settings() {
    const data={};
    for (const key of fields) data[key]=$(key).value;
    data.optimize=$('optimize').checked;
    return data;
  }
  function timeString(s) {
    if (s<60) return Math.ceil(s)+' sec';
    const m=Math.ceil(s/60);
    return m<60?m+' min':Math.floor(m/60)+' h '+(m%60)+' min';
  }
  function update() {
    if (!geometry) return;
    try {
      result=PlotterCore.plan(geometry.paths,settings());
      $('error').hidden=true;
      $('sizeMetric').textContent=result.width.toFixed(1)+' × '+result.height.toFixed(1)+' mm';
      $('timeMetric').textContent=timeString(result.seconds);
      $('strokeMetric').textContent=result.strokes.length.toLocaleString();
      $('codeText').textContent=result.code;
      $('downloadBtn').disabled=false; $('copyBtn').disabled=false;
    } catch (e) {
      result=null; $('error').textContent=e.message; $('error').hidden=false;
      for (const id of ['sizeMetric','timeMetric','strokeMetric']) $(id).textContent='—';
      $('codeText').textContent=''; $('downloadBtn').disabled=true; $('copyBtn').disabled=true;
    }
    draw();
  }
  function linked(changed) {
    if (!geometry) return;
    const b=geometry.bounds, source=Number($(changed).value);
    if (!Number.isFinite(source) || source<=0 || source>100) return;
    if (!b.width || !b.height) return;
    const other=changed==='width'?'height':'width';
    const ratio=changed==='width'?b.height/b.width:b.width/b.height;
    let target=source*ratio;
    if (target>100) { target=100; $(changed).value=(100/ratio).toFixed(3); }
    if (target<0.1) { target=0.1; $(changed).value=(0.1/ratio).toFixed(3); }
    $(other).value=Number(target.toFixed(3));
  }
  function load(source,name) {
    const next=PlotterSVG.importSVG(source);
    geometry=next;
    $('fileName').textContent=name;
    $('clearDrawing').disabled=false;
    const b=next.bounds, scale=78/Math.max(b.width,b.height);
    $('width').value=Number(Math.max(.1,b.width*scale).toFixed(3));
    $('height').value=Number(Math.max(.1,b.height*scale).toFixed(3));
    resetView(); update();
  }
  function resetView() { zoom=1; pan={x:0,y:0}; draw(); }
  function draw() {
    if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=window.devicePixelRatio||1;
    if (canvas.width!==Math.round(w*dpr) || canvas.height!==Math.round(h*dpr)) {
      canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle='#12171e'; ctx.fillRect(0,0,w,h);
    // A subtle dot field continues beyond the machine bed.
    ctx.fillStyle='#29323c';
    for (let x=8;x<w;x+=18) for (let y=8;y<h;y+=18) ctx.fillRect(x,y,1,1);
    const side=Math.max(20,Math.min(w-82,h-48))*zoom;
    const left=(w-side)/2+pan.x, top=(h-side)/2+pan.y, unit=side/100;
    ctx.fillStyle='#19232b'; ctx.fillRect(left,top,side,side);
    if (grid) {
      ctx.lineWidth=1;
      for (let i=0;i<=100;i+=5) {
        ctx.strokeStyle=i%10===0?'#303d48':'#222f39';
        ctx.beginPath(); ctx.moveTo(left+i*unit,top); ctx.lineTo(left+i*unit,top+side);
        ctx.moveTo(left,top+i*unit); ctx.lineTo(left+side,top+i*unit); ctx.stroke();
      }
    }
    ctx.strokeStyle='#465661'; ctx.lineWidth=1; ctx.strokeRect(left,top,side,side);
    ctx.font='10px "Segoe UI", sans-serif'; ctx.fillStyle='#8291a0';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    if (side>=160) {
      for (let i=0;i<=100;i+=20) {
        ctx.fillText(String(i),left+i*unit,top+side+13);
        ctx.textAlign='right'; ctx.fillText(String(100-i),left-8,top+i*unit); ctx.textAlign='center';
      }
    }
    ctx.fillStyle='#94a4b4'; ctx.textAlign='left'; ctx.fillText('BED  /  100 × 100 mm',14,15);
    if (result) {
      ctx.save(); ctx.beginPath(); ctx.rect(left,top,side,side); ctx.clip();
      ctx.lineWidth=1.35; ctx.lineJoin='round'; ctx.lineCap='round';
      ctx.strokeStyle='#62e2c3'; ctx.shadowColor='#40c7ac55'; ctx.shadowBlur=4;
      for (const p of result.strokes) {
        ctx.beginPath();
        p.forEach((v,i)=>{ const x=left+v.x*unit,y=top+(100-v.y)*unit; if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y); });
        ctx.stroke();
      }
      ctx.restore();
    }
    $('zoomValue').textContent=Math.round(zoom*100)+'%';
  }
  function zoomTo(next,anchor) {
    next=Math.max(.4,Math.min(5,next));
    if (anchor) {
      const r=next/zoom, cx=canvas.clientWidth/2, cy=canvas.clientHeight/2;
      pan.x=anchor.x-cx-(anchor.x-cx-pan.x)*r;
      pan.y=anchor.y-cy-(anchor.y-cy-pan.y)*r;
    }
    zoom=next; draw();
  }
  function switchView(next) {
    view=next;
    $('previewPane').hidden=next!=='preview'; $('codePane').hidden=next!=='code';
    $('viewTools').hidden=next!=='preview'; $('copyBtn').hidden=next!=='code';
    $('viewHint').textContent=next==='preview'?'Scroll to zoom · Drag to pan':'Absolute coordinates · Millimetres';
    for (const [id,key] of [['previewTab','preview'],['codeTab','code']]) {
      $(id).classList.toggle('active',next===key); $(id).setAttribute('aria-selected',String(next===key));
    }
    if (next==='preview') requestAnimationFrame(draw);
  }
  $('importBtn').onclick=()=>$('fileInput').click();
  $('clearDrawing').onclick=()=>{
    ++fileReadId;
    clearTimeout(updateTimer);
    geometry=null; result=null;
    $('fileName').textContent='No drawing';
    $('clearDrawing').disabled=true;
    $('codeText').textContent='';
    for (const id of ['sizeMetric','timeMetric','strokeMetric']) $(id).textContent='—';
    $('downloadBtn').disabled=true; $('copyBtn').disabled=true; $('error').hidden=true;
    $('width').value='78'; $('height').value='78';
    switchView('preview'); resetView();
  };
  async function readFile(file) {
    if (!file) return;
    const id=++fileReadId;
    if (file.size>2000000) { notify('SVG exceeds the 2 MB limit.'); return; }
    try {
      const source=await file.text();
      if (id!==fileReadId) return;
      load(source,file.name); notify('SVG imported');
    } catch (e) {
      if (id===fileReadId) { $('error').textContent='Import failed: '+e.message; $('error').hidden=false; }
    }
  }
  $('fileInput').onchange=e=>{ readFile(e.target.files[0]); e.target.value=''; };
  const zone=$('dropZone');
  zone.addEventListener('dragover',e=>{ e.preventDefault(); zone.classList.add('dragging'); });
  zone.addEventListener('dragleave',e=>{ if (!zone.contains(e.relatedTarget)) zone.classList.remove('dragging'); });
  zone.addEventListener('drop',e=>{ e.preventDefault(); zone.classList.remove('dragging'); readFile(e.dataTransfer.files[0]); });
  for (const key of ['width','height','drawSpeed','travelSpeed','penUp','penDown','optimize']) {
    $(key).addEventListener('input',()=>{
      if (key==='width'||key==='height') linked(key);
      if (key==='penUp'||key==='penDown') { reviewed=false; saveProfile(); }
      clearTimeout(updateTimer); updateTimer=setTimeout(update,60);
    });
  }
  $('profileBtn').onclick=()=>{
    dialogSnapshot={};
    for (const key of ['startCode','homeCode','moveCode','zSpeed','endCode']) dialogSnapshot[key]=$(key).value;
    dialogSaved=false;
    $('reviewed').checked=reviewed;
    $('profileDialog').showModal();
  };
  $('profileForm').addEventListener('input',e=>{
    if (e.target.id!=='reviewed') $('reviewed').checked=false;
  });
  $('profileDialog').addEventListener('close',()=>{
    if (!dialogSaved && dialogSnapshot) {
      for (const key of Object.keys(dialogSnapshot)) $(key).value=dialogSnapshot[key];
    }
    dialogSnapshot=null;
  });
  $('closeDialog').onclick=$('cancelDialog').onclick=()=>$('profileDialog').close();
  $('profileForm').onsubmit=e=>{
    e.preventDefault();
    if (!$('homeCode').value.trim()) return;
    dialogSaved=true; reviewed=$('reviewed').checked; saveProfile(); $('profileDialog').close(); update(); notify('Printer profile saved');
  };
  $('downloadBtn').onclick=()=>{
    if (!result) return;
    const blob=new Blob([result.code],{type:'text/plain;charset=utf-8'});
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download=($('fileName').textContent.replace(/\.svg$/i,'').replace(/[^a-zA-Z0-9]/g,'').slice(0,30)||'Drawing')+'.gcode';
    document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  $('copyBtn').onclick=async()=>{
    if (!result) return;
    try { await navigator.clipboard.writeText(result.code); notify('G-code copied'); }
    catch (_) {
      const t=document.createElement('textarea'); t.value=result.code; document.body.append(t); t.select();
      const ok=document.execCommand('copy'); t.remove(); notify(ok?'G-code copied':'Copy unavailable. Select the code to copy.');
    }
  };
  $('previewTab').onclick=()=>switchView('preview'); $('codeTab').onclick=()=>switchView('code');
  $('gridBtn').onclick=()=>{
    grid=!grid; $('gridBtn').classList.toggle('selected',grid); $('gridBtn').setAttribute('aria-pressed',String(grid)); draw();
  };
  $('fitBtn').onclick=resetView;
  $('zoomIn').onclick=()=>zoomTo(zoom*1.25); $('zoomOut').onclick=()=>zoomTo(zoom/1.25);
  canvas.addEventListener('wheel',e=>{
    e.preventDefault(); const r=canvas.getBoundingClientRect();
    zoomTo(zoom*Math.exp(-e.deltaY*.0015),{x:e.clientX-r.left,y:e.clientY-r.top});
  },{passive:false});
  canvas.addEventListener('pointerdown',e=>{
    drag={x:e.clientX,y:e.clientY,px:pan.x,py:pan.y}; canvas.setPointerCapture(e.pointerId); canvas.classList.add('panning');
  });
  canvas.addEventListener('pointermove',e=>{
    if (!drag) return;
    pan={x:drag.px+e.clientX-drag.x,y:drag.py+e.clientY-drag.y}; draw();
  });
  function stopDrag() { drag=null; canvas.classList.remove('panning'); }
  canvas.addEventListener('pointerup',stopDrag); canvas.addEventListener('pointercancel',stopDrag);
  canvas.addEventListener('lostpointercapture',stopDrag);
  new ResizeObserver(draw).observe(canvas);
  ImageStudio.init({sendToPlotter:(svg,name)=>{
    ++fileReadId;
    load(svg,name);
    switchView('preview');
    notify('Vector drawing loaded');
  }});
  saveProfile();
  try { load(createPlotterSample(),'Rosette.svg'); }
  catch (e) { $('error').textContent=e.message; $('error').hidden=false; $('downloadBtn').disabled=true; }
})();
