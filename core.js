/* Geometry planning and G-code generation. Shared by the browser and tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PlotterCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function bounds(paths) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const path of paths) for (const p of path) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw Error('Invalid geometry.');
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
    }
    if (!Number.isFinite(minX)) throw Error('The SVG contains no drawable geometry.');
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }
  function simplify(points, tolerance) {
    if (points.length < 3) return points.slice();
    const keep = new Uint8Array(points.length);
    keep[0] = keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]], tol2 = tolerance * tolerance;
    while (stack.length) {
      const [a, b] = stack.pop(), p = points[a], q = points[b];
      const dx = q.x - p.x, dy = q.y - p.y, len = dx * dx + dy * dy;
      let best = tol2, index = -1;
      for (let i = a + 1; i < b; i++) {
        const v = points[i], t = len ? Math.max(0, Math.min(1, ((v.x-p.x)*dx+(v.y-p.y)*dy)/len)) : 0;
        const d = (v.x-p.x-t*dx)**2 + (v.y-p.y-t*dy)**2;
        if (d > best) { best = d; index = i; }
      }
      if (index !== -1) { keep[index] = 1; stack.push([a,index],[index,b]); }
    }
    return points.filter((_, i) => keep[i]);
  }
  function number(value, name, min, max) {
    const n = Number(value);
    if (value === '' || value === null || !Number.isFinite(n) || n < min || n > max)
      throw Error(name + ' must be between ' + min + ' and ' + max + '.');
    return n;
  }
  function plan(paths, settings) {
    const b = bounds(paths);
    const width = number(settings.width, 'Width', 0.1, 100);
    const height = number(settings.height, 'Height', 0.1, 100);
    const draw = number(settings.drawSpeed, 'Drawing speed', 0.1, 100);
    const travel = number(settings.travelSpeed, 'Travel speed', 0.1, 100);
    const zSpeed = number(settings.zSpeed, 'Z speed', 0.1, 20);
    const up = number(settings.penUp, 'Pen-up height', 0, 100);
    const down = number(settings.penDown, 'Pen-down height', 0, 100);
    if (up <= down) throw Error('Pen-up height must be greater than pen-down height.');
    const scale = Math.min(b.width ? width / b.width : Infinity, b.height ? height / b.height : Infinity);
    if (!Number.isFinite(scale)) throw Error('Drawing must have a nonzero extent.');
    const w = b.width * scale, h = b.height * scale;
    const ox = (100 - w) / 2, oy = (100 - h) / 2;
    let strokes = paths.map(path => path.map(p => ({
      x: ox + (p.x - b.minX) * scale, y: oy + (b.maxY - p.y) * scale
    }))).map(p => simplify(p, 0.025)).filter(p => p.length > 1 && p.some(q => distance(q,p[0]) > 0.0001));
    if (!strokes.length) throw Error('Drawing has no measurable strokes.');
    if (strokes.length > 3000) throw Error('Too many strokes. Simplify the SVG first.');
    if (settings.optimize) {
      const pending = strokes.slice(), ordered = [];
      let at = {x:0,y:0};
      while (pending.length) {
        let best = Infinity, index = 0, reverse = false;
        pending.forEach((p,i) => {
          const a = distance(at,p[0]), z = distance(at,p[p.length-1]);
          if (a < best) { best=a; index=i; reverse=false; }
          if (z < best) { best=z; index=i; reverse=true; }
        });
        const p = pending.splice(index,1)[0];
        if (reverse) p.reverse();
        ordered.push(p); at = p[p.length-1];
      }
      strokes = ordered;
    }
    const fmt = n => Number(n.toFixed(3)).toString();
    const lines = ['; K10 Plotter - pen drawing', '; Verify the printer profile and pen heights before running.'];
    function block(label, value) {
      if (String(value || '').trim()) {
        lines.push('; ' + label, ...String(value).trim().split(/\r?\n/));
      }
    }
    block('User startup', settings.startCode);
    block('Homing', settings.homeCode);
    if (!String(settings.homeCode || '').trim()) throw Error('A verified homing command is required.');
    lines.push('G21', 'G90');
    const move = settings.moveCode === 'G0' ? 'G0' : 'G1';
    let lastFeed = null, seconds = 0, drawLength = 0, travelLength = 0;
    function motion(coords, speed) {
      const feed = Math.round(speed * 60);
      let line = move + ' ' + coords;
      if (feed !== lastFeed) { line += ' F' + feed; lastFeed = feed; }
      lines.push(line);
    }
    motion('Z' + fmt(up), zSpeed);
    // Homing and startup duration, and the initial Z position, are printer dependent.
    let at = {x:0,y:0};
    for (const p of strokes) {
      const d = distance(at,p[0]); travelLength += d; seconds += d / travel;
      motion('X' + fmt(p[0].x) + ' Y' + fmt(p[0].y), travel);
      motion('Z' + fmt(down), zSpeed); seconds += (up-down)/zSpeed;
      for (let i=1;i<p.length;i++) {
        const d = distance(p[i-1],p[i]); drawLength += d; seconds += d/draw;
        motion('X' + fmt(p[i].x) + ' Y' + fmt(p[i].y), draw);
      }
      motion('Z' + fmt(up), zSpeed); seconds += (up-down)/zSpeed;
      at = p[p.length-1];
    }
    block('User shutdown', settings.endCode);
    return { strokes, width:w, height:h, seconds, drawLength, travelLength, code:lines.join('\n')+'\n', bounds:b };
  }
  return { bounds, simplify, plan, distance };
});
