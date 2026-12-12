// A small WebGL viewer for the plate: bed grid, the objects on it, orbit camera, and picking
// and dragging objects with the pointer (the rules for that are in lib/plate.js).
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const M = {
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    },
    lookAt(eye, c, up) {
      let zx = eye[0] - c[0], zy = eye[1] - c[1], zz = eye[2] - c[2];
      let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
      l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
        -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
    },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
      }
      return o;
    },
  };

  const VS = `attribute vec3 p; attribute vec3 n; uniform mat4 mvp; uniform mat4 model; uniform mat3 nrm; varying vec3 vn; void main(){ vn=nrm*n; gl_Position=mvp*model*vec4(p,1.0); }`;
  const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const IDENTITY3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const FS = `precision mediump float; varying vec3 vn; uniform vec3 color; uniform float lit;
    void main(){ vec3 L=normalize(vec3(0.4,-0.6,0.9)); float d=max(dot(normalize(vn),L),0.0);
    vec3 c = mix(color, color*(0.35+0.65*d)+vec3(0.08)*pow(d,8.0), lit); gl_FragColor=vec4(c,1.0); }`;

  function compile(gl, type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  class PlateViewer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
      if (!gl) throw new Error('This computer did not give the window WebGL.');
      this.gl = gl;
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      this.prog = prog;
      this.loc = {
        p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'),
        mvp: gl.getUniformLocation(prog, 'mvp'), model: gl.getUniformLocation(prog, 'model'), nrm: gl.getUniformLocation(prog, 'nrm'), color: gl.getUniformLocation(prog, 'color'), lit: gl.getUniformLocation(prog, 'lit'),
      };
      this.bed = 256;
      this.objects = [];
      this.meshes = new WeakMap();
      this.modelColor = [0.0, 0.68, 0.26];
      // hooks: { down(ray, e), move(ray, e), up(ray, e), click(ray, e) } set by the plate script.
      this.hooks = null;
      this.buildBed();
      this.resetView();
      this.bindInput();
      new ResizeObserver(() => this.draw()).observe(canvas);
    }

    resetView() { this.yaw = -0.6; this.pitch = 0.95; this.dist = this.bed * 1.6; this.target = [this.bed / 2, this.bed / 2, 0]; this.draw && this.draw(); }
    topView() { this.yaw = 0; this.pitch = 0.0001; this.draw(); }

    setBed(size) { this.bed = size; this.buildBed(); this.resetView(); }

    buildBed() {
      const gl = this.gl, s = this.bed, lines = [];
      for (let v = 0; v <= s + 1e-6; v += 10) { lines.push(v, 0, 0, v, s, 0, 0, v, 0, s, v, 0); }
      const n = new Float32Array(lines.length).fill(0);
      for (let i = 2; i < n.length; i += 3) n[i] = 1;
      this.bedLines = this.upload(new Float32Array(lines), n, lines.length / 3);
      const plate = new Float32Array([0, 0, -0.05, s, 0, -0.05, s, s, -0.05, 0, 0, -0.05, s, s, -0.05, 0, s, -0.05]);
      const pn = new Float32Array(18); for (let i = 2; i < 18; i += 3) pn[i] = 1;
      this.plate = this.upload(plate, pn, 6);
    }

    upload(pos, nor, count) {
      const gl = this.gl;
      const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
      const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, nor, gl.STATIC_DRAW);
      return { pb, nb, count };
    }

    // Unshared triangles with a flat normal each, so the faces read clearly.
    flat(positions, indices) {
      const tri = indices.length / 3;
      const pos = new Float32Array(tri * 9), nor = new Float32Array(tri * 9);
      for (let t = 0; t < tri; t++) {
        const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
        const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
        const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        [a, b, c].forEach((v, k) => {
          pos.set([positions[v], positions[v + 1], positions[v + 2]], t * 9 + k * 3);
          nor.set([nx, ny, nz], t * 9 + k * 3);
        });
      }
      return this.upload(pos, nor, tri * 3);
    }

    // The objects to draw: [{ positions, indices, matrix, normal, color, box, layers }]. A mesh is
    // sent to the graphics card once and kept while the same positions list is drawn. box (min and
    // max) draws an outline round an object, for the one that is picked. layers ([{ indices, color }],
    // some of the object's triangles) are drawn over it in another colour, for painting.
    setObjects(list) {
      const gone = (b) => { this.gl.deleteBuffer(b.pb); this.gl.deleteBuffer(b.nb); };
      for (const o of this.objects) { if (o.box) gone(o.box); for (const l of o.layers || []) gone(l.gpu); }
      this.objects = (list || []).map((o) => {
        let gpu = this.meshes.get(o.positions);
        if (!gpu) { gpu = this.flat(o.positions, o.indices); this.meshes.set(o.positions, gpu); }
        const layers = (o.layers || []).filter((l) => l.indices && l.indices.length).map((l) => ({ gpu: this.flat(o.positions, l.indices), color: l.color }));
        return { gpu, layers, matrix: o.matrix || IDENTITY, normal: o.normal || IDENTITY3, color: o.color || this.modelColor, box: o.box ? this.boxLines(o.box) : null };
      });
      this.draw();
    }

    // Lines drawn over everything, such as the two points of a measurement: [[from, to], ...].
    setMarks(segments) {
      if (this.marks) { this.gl.deleteBuffer(this.marks.pb); this.gl.deleteBuffer(this.marks.nb); this.marks = null; }
      const list = (segments || []).filter((s) => s && s[0] && s[1]);
      if (list.length) {
        const pos = new Float32Array(list.length * 6);
        list.forEach(([a, b], i) => { pos.set(a, i * 6); pos.set(b, i * 6 + 3); });
        const nor = new Float32Array(pos.length);
        for (let i = 2; i < nor.length; i += 3) nor[i] = 1;
        this.marks = this.upload(pos, nor, list.length * 2);
      }
      this.draw();
    }

    // positions: flat x,y,z list; indices: flat triangle list (from the engine)
    setMesh(positions, indices) { this.setObjects([{ positions, indices }]); }
    clearMesh() { this.setObjects([]); }

    boxLines({ min, max }) {
      const [a, b, c] = min, [d, e, f] = max;
      const v = [[a, b, c], [d, b, c], [d, e, c], [a, e, c], [a, b, f], [d, b, f], [d, e, f], [a, e, f]];
      const edges = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
      const pos = new Float32Array(edges.length * 3);
      edges.forEach((k, i) => pos.set(v[k], i * 3));
      const nor = new Float32Array(edges.length * 3);
      for (let i = 2; i < nor.length; i += 3) nor[i] = 1;
      return this.upload(pos, nor, edges.length);
    }

    // The ray from the camera through a point of the window, for picking and dragging.
    rayAt(clientX, clientY) {
      if (!this.viewProj || !window.BsgPlate) return null;
      const r = this.canvas.getBoundingClientRect();
      const nx = ((clientX - r.left) / r.width) * 2 - 1, ny = 1 - ((clientY - r.top) / r.height) * 2;
      const inv = window.BsgPlate.invert(this.viewProj);
      return inv ? window.BsgPlate.ray(inv, nx, ny) : null;
    }

    bindInput() {
      const c = this.canvas;
      let drag = null;
      c.addEventListener('pointerdown', (e) => {
        const pan = e.button === 1 || e.button === 2 || e.shiftKey;
        // A press on an object the plate script lets move drags the object, not the camera.
        const object = !pan && e.button === 0 && this.hooks && this.hooks.down ? !!this.hooks.down(this.rayAt(e.clientX, e.clientY), e) : false;
        drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan, object };
        c.setPointerCapture(e.pointerId);
        c.classList.toggle('is-moving', object);
      });
      c.addEventListener('pointermove', (e) => {
        if (!drag) return;
        if (drag.object) { this.hooks.move(this.rayAt(e.clientX, e.clientY), e); return; }
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
        if (drag.pan) {
          const k = this.dist / 700;
          // Right is (cos yaw, sin yaw); forward on the bed is (-sin yaw, cos yaw).
          this.target[0] += (-Math.cos(this.yaw) * dx - Math.sin(this.yaw) * dy) * k;
          this.target[1] += (-Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dy) * k;
        } else {
          this.yaw -= dx * 0.008;
          this.pitch = Math.min(1.55, Math.max(0.0001, this.pitch - dy * 0.008));
        }
        this.draw();
      });
      c.addEventListener('pointerup', (e) => {
        if (!drag) return;
        const still = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4;
        if (drag.object && this.hooks.up) this.hooks.up(this.rayAt(e.clientX, e.clientY), e, still);
        else if (still && !drag.pan && this.hooks && this.hooks.click) this.hooks.click(this.rayAt(e.clientX, e.clientY), e);
        c.classList.remove('is-moving');
        drag = null;
      });
      c.addEventListener('pointercancel', () => { drag = null; c.classList.remove('is-moving'); });
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = Math.min(this.bed * 6, Math.max(10, this.dist * Math.exp(e.deltaY * 0.001 * (this.zoomSign || 1)))); this.draw(); }, { passive: false });
    }

    draw() {
      if (!this.plate) return;
      const gl = this.gl, c = this.canvas, dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      const eye = [
        this.target[0] + this.dist * Math.sin(this.pitch) * Math.sin(this.yaw),
        this.target[1] - this.dist * Math.sin(this.pitch) * Math.cos(this.yaw),
        this.target[2] + this.dist * Math.cos(this.pitch),
      ];
      const up = this.pitch < 0.01 ? [Math.sin(this.yaw), Math.cos(this.yaw), 0] : [0, 0, 1];
      const mvp = M.mul(M.perspective(0.7, w / h, 1, this.bed * 20), M.lookAt(eye, this.target, up));
      this.viewProj = mvp;
      gl.useProgram(this.prog);
      gl.uniformMatrix4fv(this.loc.mvp, false, mvp);
      gl.uniformMatrix4fv(this.loc.model, false, IDENTITY);
      gl.uniformMatrix3fv(this.loc.nrm, false, IDENTITY3);
      const dark = document.body.dataset.theme === 'dark';
      this.drawItem(this.plate, gl.TRIANGLES, dark ? [0.105, 0.118, 0.161] : [0.875, 0.89, 0.925], 0);
      this.drawItem(this.bedLines, gl.LINES, dark ? [0.25, 0.28, 0.37] : [0.72, 0.745, 0.8], 0);
      for (const o of this.objects) {
        gl.uniformMatrix4fv(this.loc.model, false, o.matrix);
        gl.uniformMatrix3fv(this.loc.nrm, false, o.normal);
        this.drawItem(o.gpu, gl.TRIANGLES, o.color, 1);
        if (o.layers.length) {
          // Painted triangles sit exactly on the object's own, so they are pulled a little forward.
          gl.enable(gl.POLYGON_OFFSET_FILL);
          gl.polygonOffset(-1, -2);
          for (const l of o.layers) this.drawItem(l.gpu, gl.TRIANGLES, l.color, 1);
          gl.disable(gl.POLYGON_OFFSET_FILL);
        }
      }
      gl.uniformMatrix4fv(this.loc.model, false, IDENTITY);
      gl.uniformMatrix3fv(this.loc.nrm, false, IDENTITY3);
      for (const o of this.objects) if (o.box) this.drawItem(o.box, gl.LINES, dark ? [0.62, 0.95, 0.78] : [0.0, 0.45, 0.22], 0);
      if (this.marks) {
        gl.disable(gl.DEPTH_TEST);
        this.drawItem(this.marks, gl.LINES, dark ? [1.0, 0.78, 0.3] : [0.75, 0.42, 0.0], 0);
        gl.enable(gl.DEPTH_TEST);
      }
    }

    drawItem(item, mode, color, lit) {
      const gl = this.gl;
      gl.uniform3fv(this.loc.color, color);
      gl.uniform1f(this.loc.lit, lit);
      gl.bindBuffer(gl.ARRAY_BUFFER, item.pb); gl.enableVertexAttribArray(this.loc.p); gl.vertexAttribPointer(this.loc.p, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, item.nb); gl.enableVertexAttribArray(this.loc.n); gl.vertexAttribPointer(this.loc.n, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(mode, 0, item.count);
    }
  }

  window.PlateViewer = PlateViewer;
})();
