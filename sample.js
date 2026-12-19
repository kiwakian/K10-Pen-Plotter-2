(function (root) {
  'use strict';
  function create() {
    const paths=[];
    for (let j=0;j<11;j++) {
      const scale=0.2+j*0.08, twist=(10-j)*0.105;
      const points=[];
      for (let i=0;i<240;i++) {
        const t=i*Math.PI*2/240, a=t+twist;
        const r=scale*(30+8*Math.cos(6*t));
        points.push((50+r*Math.cos(a)).toFixed(3)+' '+(50+r*Math.sin(a)).toFixed(3));
      }
      paths.push('<path d="M '+points.join(' L ')+' Z"/>');
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="none" stroke="black">'+paths.join('')+'</g></svg>';
  }
  if (typeof module==='object' && module.exports) module.exports=create;
  else root.createPlotterSample=create;
})(typeof globalThis!=='undefined'?globalThis:this);
