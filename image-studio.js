/* Image workspace. All decoding and tracing stays on the local machine. */
(function (root) {
  'use strict';
  function init({sendToPlotter}) {
    const $=id=>document.getElementById(id);
    const dialog=$('imageDialog'), canvases=[$('originalCanvas'),$('vectorCanvas')];
    const sliders=['threshold','brightness','contrast','detail','smoothing'];
    const defaults={threshold:128,brightness:0,contrast:0,detail:75,smoothing:35};
    const help={
      outline:'Finds tonal edges and traces their centre lines.',
      bw:'Traces the boundaries of dark regions.',
      line:'Closes small gaps before tracing thin lines.',
      center:'Extracts stroke centre lines and removes short spurs.',
      hatch:'Builds angled strokes from darker tones.'
    };
    let image=null, imageName='', pixels=null, result=null, vectorPath=null;
    let worker=null, workerURL=null, timer=null, loadId=0, zoom=1, pan={x:0,y:0}, drag=null;
    const pendingURLs=new Set();
    function isImage(file) {
      return !!file && (/\.(png|jpe?g|webp)$/i.test(file.name)||/^image\/(png|jpeg|webp)$/i.test(file.type));
    }
    function open() {
      if (!dialog.open) dialog.showModal();
      requestAnimationFrame(draw);
      if (pixels && !result && !worker) schedule();
    }
    function stopWorker() {
      clearTimeout(timer); timer=null;
      if (worker) {worker.terminate();worker=null;}
      if (workerURL) {URL.revokeObjectURL(workerURL);workerURL=null;}
    }
    function releaseImage() {
      ++loadId;
      stopWorker();
      for (const url of pendingURLs) URL.revokeObjectURL(url);
      pendingURLs.clear();
      if (image) image.removeAttribute('src');
      image=null; imageName=''; pixels=null; result=null; vectorPath=null; drag=null;
      zoom=1; pan={x:0,y:0};
      $('imageInput').value='';
      $('imageName').textContent='No image selected';
      $('svgDimensions').textContent='';
      updateControls();
      // Clear the canvas backing stores, which may still contain the original image.
      for (const c of canvases) {c.width=0;c.height=0;}
    }
    function status(message) { $('traceStatus').textContent=message; }
    function updateControls() {
      for (const key of sliders) $(key+'Value').textContent=$(key).value;
      $('modeHelp').textContent=help[$('traceMode').value];
      const enabled=!!result;
      $('exportSVG').disabled=!enabled; $('sendSVG').disabled=!enabled;
    }
    function settings() {
      const s={mode:$('traceMode').value,invert:$('invert').checked,removeBackground:$('removeBackground').checked};
      for (const key of sliders) s[key]=Number($(key).value);
      return s;
    }
    function schedule() {
      stopWorker(); result=null; vectorPath=null; updateControls(); draw();
      $('svgDimensions').textContent='';
      if (!pixels || !dialog.open) return;
      status('Preparing preview…');
      timer=setTimeout(run,180);
    }
    function run() {
      try {
        const source=PlotterTrace.workerSource();
        workerURL=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
        worker=new Worker(workerURL);
        worker.onmessage=e=>{
          const m=e.data;
          if (m.type==='progress') status(m.label+'…');
          if (m.type==='error') {stopWorker();status(m.message);}
          if (m.type==='result') {
            result=m.result; vectorPath=new Path2D(result.d);
            stopWorker(); updateControls();
            $('svgDimensions').textContent=result.width+' × '+result.height+' px';
            status(result.strokes.toLocaleString()+' strokes · '+result.points.toLocaleString()+' points'+
              (result.omitted?' · '+result.omitted.toLocaleString()+' short strokes omitted. Reduce detail to retain more.':''));
            draw();
          }
        };
        worker.onerror=()=>{stopWorker();status('Tracing failed. Try a lower detail setting.');};
        const copy=pixels.data.buffer.slice(0);
        worker.postMessage({pixels:copy,width:pixels.width,height:pixels.height,
          originalWidth:image.naturalWidth,originalHeight:image.naturalHeight,settings:settings()},[copy]);
      } catch (e) {stopWorker();status('Tracing failed: '+e.message);}
    }
    async function openFile(file) {
      open();
      if (!isImage(file)) {status('Choose a PNG, JPEG or WEBP image.');return;}
      if (file.size>40*1024*1024) {status('Image exceeds the 40 MB limit.');return;}
      releaseImage();
      const id=++loadId, url=URL.createObjectURL(file);
      pendingURLs.add(url);
      draw(); status('Decoding image…'); $('imageName').textContent=file.name;
      try {
        const img=new Image();
        img.src=url; await img.decode();
        if (id!==loadId) return;
        if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth*img.naturalHeight>100000000)
          throw Error('Image exceeds the 100 megapixel limit.');
        // Bound processing memory independently of the original image size.
        const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight),Math.sqrt(1800000/(img.naturalWidth*img.naturalHeight)));
        const c=document.createElement('canvas');
        c.width=Math.max(1,Math.round(img.naturalWidth*scale)); c.height=Math.max(1,Math.round(img.naturalHeight*scale));
        const ctx=c.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(img,0,0,c.width,c.height);
        pixels=ctx.getImageData(0,0,c.width,c.height);
        image=img; imageName=file.name; $('imageName').textContent=file.name;
        zoom=1; pan={x:0,y:0}; draw(); schedule();
      } catch (e) {
        if (id===loadId) { $('imageName').textContent='No image selected'; status(e.message||'Unable to decode image.'); }
      } finally {URL.revokeObjectURL(url); pendingURLs.delete(url);}
    }
    function draw() {
      if (!dialog.open) return;
      for (let i=0;i<canvases.length;i++) {
        const c=canvases[i], w=c.clientWidth,h=c.clientHeight,dpr=window.devicePixelRatio||1;
        if (!w || !h) continue;
        if (c.width!==Math.round(w*dpr) || c.height!==Math.round(h*dpr)) {
          c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);
        }
        const ctx=c.getContext('2d');
        ctx.setTransform(dpr,0,0,dpr,0,0);
        ctx.fillStyle='#12171e';ctx.fillRect(0,0,w,h);
        if (!image) {
          ctx.fillStyle='#8999aa';ctx.font='12px Segoe UI, sans-serif';ctx.textAlign='center';
          ctx.fillText(i?'Vector preview':'Drop an image here',w/2,h/2);continue;
        }
        const iw=image.naturalWidth,ih=image.naturalHeight;
        const scale=Math.max(.00001,Math.min((w-24)/iw,(h-24)/ih))*zoom;
        const x=(w-iw*scale)/2+pan.x*Math.min(w,h), y=(h-ih*scale)/2+pan.y*Math.min(w,h);
        ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
        ctx.fillStyle='#fff';ctx.fillRect(0,0,iw,ih);
        if (!i) ctx.drawImage(image,0,0);
        else if (vectorPath) {
          ctx.strokeStyle='#172c2a';ctx.lineWidth=1.15/scale;
          ctx.lineJoin='round';ctx.lineCap='round';
          if (result.filled) {ctx.fillStyle='#172c2a';ctx.fill(vectorPath,'evenodd');}
          else ctx.stroke(vectorPath);
        }
        ctx.restore();
      }
      $('imageZoomValue').textContent=Math.round(zoom*100)+'%';
    }
    function zoomTo(next,canvas,point) {
      next=Math.max(.5,Math.min(8,next));
      if (canvas && point) {
        const w=canvas.clientWidth,h=canvas.clientHeight,m=Math.min(w,h),r=next/zoom;
        if (m) {
          const ax=(point.x-w/2)/m, ay=(point.y-h/2)/m;
          pan.x=ax-(ax-pan.x)*r;pan.y=ay-(ay-pan.y)*r;
        }
      }
      zoom=next;draw();
    }
    for (const c of canvases) {
      c.addEventListener('wheel',e=>{
        e.preventDefault(); const r=c.getBoundingClientRect();
        zoomTo(zoom*Math.exp(-e.deltaY*.0015),c,{x:e.clientX-r.left,y:e.clientY-r.top});
      },{passive:false});
      c.addEventListener('pointerdown',e=>{
        drag={x:e.clientX,y:e.clientY,px:pan.x,py:pan.y};c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove',e=>{
        if (!drag) return;
        const m=Math.min(c.clientWidth,c.clientHeight)||1;
        pan={x:drag.px+(e.clientX-drag.x)/m,y:drag.py+(e.clientY-drag.y)/m};draw();
      });
      for (const event of ['pointerup','pointercancel','lostpointercapture']) c.addEventListener(event,()=>drag=null);
    }
    $('imageBtn').onclick=open;
    $('chooseImage').onclick=()=>$('imageInput').click();
    $('imageInput').onchange=e=>{openFile(e.target.files[0]);e.target.value='';};
    $('closeImage').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{
      releaseImage();
      status('Drop an image here or choose a file.');
    });
    for (const key of [...sliders,'traceMode','invert','removeBackground']) $(key).addEventListener('input',()=>{
      updateControls();schedule();
    });
    $('resetTrace').onclick=()=>{
      for (const key of sliders) $(key).value=defaults[key];
      $('traceMode').value='outline';$('invert').checked=false;$('removeBackground').checked=false;
      updateControls();schedule();
    };
    $('imageZoomIn').onclick=()=>zoomTo(zoom*1.25);
    $('imageZoomOut').onclick=()=>zoomTo(zoom/1.25);
    $('imageFit').onclick=()=>{zoom=1;pan={x:0,y:0};draw();};
    $('exportSVG').onclick=()=>{
      if (!result) return;
      const url=URL.createObjectURL(new Blob([result.svg],{type:'image/svg+xml'}));
      const a=document.createElement('a');a.href=url;a.download=imageName.replace(/\.[^.]+$/,'')+'.svg';
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    $('sendSVG').onclick=()=>{
      if (!result) return;
      try {
        sendToPlotter(result.svg,imageName.replace(/\.[^.]+$/,'')+'.svg');
        dialog.close();
      } catch (e) {status('Could not send to plotter: '+e.message);}
    };
    // Capture image drops before the existing SVG drop handler sees them.
    document.addEventListener('dragover',e=>{
      if (Array.from(e.dataTransfer.types||[]).includes('Files')) e.preventDefault();
      if (Array.from(e.dataTransfer.items||[]).some(item=>item.kind==='file' && /^image\/(png|jpeg|webp)$/.test(item.type))) {
        e.preventDefault(); if (dialog.open) $('imageDrop').classList.add('dragging');
      }
    },true);
    document.addEventListener('dragleave',e=>{
      if (!e.relatedTarget || !$('imageDrop').contains(e.relatedTarget)) $('imageDrop').classList.remove('dragging');
    },true);
    document.addEventListener('drop',e=>{
      if (Array.from(e.dataTransfer.types||[]).includes('Files')) e.preventDefault();
      const file=Array.from(e.dataTransfer.files||[]).find(isImage);
      if (!file) return;
      e.preventDefault();e.stopPropagation();$('imageDrop').classList.remove('dragging');openFile(file);
    },true);
    new ResizeObserver(draw).observe($('imageDrop'));
    updateControls();
    return {openFile,open};
  }
  root.ImageStudio={init};
})(globalThis);
