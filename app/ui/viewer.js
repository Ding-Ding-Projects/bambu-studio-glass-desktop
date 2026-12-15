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
  const FS = `precision mediump float; varying vec3 vn; uniform vec3 color; uniform float lit; uniform float alpha;
    void main(){ vec3 L=normalize(vec3(0.4,-0.6,0.9)); float d=max(dot(normalize(vn),L),0.0);
    vec3 c = mix(color, color*(0.35+0.65*d)+vec3(0.08)*pow(d,8.0), lit); gl_FragColor=vec4(c,alpha); }`;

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
        mvp: gl.getUniformLocation(prog, 'mvp'), model: gl.getUniformLocation(prog, 'model'), nrm: gl.getUniformLocation(prog, 'nrm'), color: gl.getUniformLocation(prog, 'color'), lit: gl.getUniformLocation(prog, 'lit'), alpha: gl.getUniformLocation(prog, 'alpha'),
      };
      this.bed = window.BsgPlate.bedGeometry(256);
      this.plates = [{ id: 1, origin: [0, 0], active: true }];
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

    resetView() { this.yaw = 0; this.pitch = this.plates.length > 1 ? 0.0001 : 0.45; this.fit(); }
    topView() { this.yaw = 0; this.pitch = 0.0001; this.fit(this.focused); }

    camera() {
      return { yaw: this.yaw, pitch: this.pitch, dist: this.dist, target: [...this.target], focused: this.focused, fitting: this.fitting };
    }
    restoreCamera(saved) {
      if (!saved) return this.resetView();
      Object.assign(this, saved, { target: [...saved.target] });
      this.draw();
    }
    setBed(size) {
      const next = window.BsgPlate.bedGeometry(size);
      if (JSON.stringify(next) === JSON.stringify(this.bed)) return;
      this.bed = next;
      this.buildBed();
      this.fitting = true;
    }
    setPlates(plates) {
      if (plates.length !== this.plates.length) {
        this.focused = null;
        this.fitting = true;
        this.yaw = 0;
        this.pitch = 0.0001;
      } else if (this.focused && !plates.some((p) => p.id === this.focused)) this.focused = null;
      this.plates = plates;
    }
    fit(id = null) {
      this.focused = id;
      this.fitting = true;
      this.draw();
    }
    // Fit all projected corners to the unobstructed rectangle, including the top of tall parts.
    fitDistance() {
      const { width, depth } = this.bed, c = this.canvas;
      const plates = this.plates.filter((p) => !this.focused || p.id === this.focused);
      if (!plates.length) return;
      const x = plates.map((p) => p.origin[0]), y = plates.map((p) => p.origin[1]);
      const left = Math.min(...x), right = Math.max(...x) + width;
      const bottom = Math.min(...y), top = Math.max(...y) + depth;
      const height = Math.max(0, ...plates.map((p) => p.height || 0));
      this.target = [(left + right) / 2, (bottom + top) / 2, height / 2];
      const narrow = c.dataset?.stageLayout === 'narrow';
      const horizontal = narrow ? 30 : 146;
      const vertical = narrow ? 354 : 238;
      const sx = Math.max(0.3 * c.clientWidth, c.clientWidth - horizontal) / Math.max(1, c.clientHeight) * Math.tan(0.35);
      const sy = Math.max(0.2, 1 - vertical / Math.max(1, c.clientHeight)) * Math.tan(0.35);
      const a = Math.cos(this.yaw), b = Math.sin(this.yaw), u = Math.sin(this.pitch), v = Math.cos(this.pitch);
      let distance = 1;
      for (const X of [left, right]) for (const Y of [bottom, top]) for (const Z of [0, height]) {
        const dx = X - this.target[0], dy = Y - this.target[1], dz = Z - this.target[2];
        const front = -b * dx + a * dy;
        distance = Math.max(distance, -u * front + v * dz + Math.max(Math.abs(a * dx + b * dy) / sx, Math.abs(v * front + u * dz) / sy));
      }
      this.dist = Math.max(10, distance);
    }
    project(x, y, z = 0) {
      const m = this.viewProj;
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w <= 0) return null;
      return [(1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * this.canvas.clientWidth / 2,
        (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * this.canvas.clientHeight / 2];
    }

    buildBed() {
      const { width: w, depth: d, exclusions, toolAreas } = this.bed;
      const store = (key, points) => {
        if (this[key]) { this.gl.deleteBuffer(this[key].pb); this.gl.deleteBuffer(this[key].nb); }
        const n = new Float32Array(points.length);
        for (let i = 2; i < n.length; i += 3) n[i] = 1;
        this[key] = this.upload(new Float32Array(points), n, points.length / 3);
      };
      const rect = (x, y, right, top) => [x,y,0, right,y,0, right,top,0, x,y,0, right,top,0, x,top,0];
      const lines = [];
      for (let x = 0; x <= w; x += 10) lines.push(x, 0, 0, x, d, 0);
      for (let y = 0; y <= d; y += 10) lines.push(0, y, 0, w, y, 0);
      store('bedLines', lines);
      store('plate', rect(0, 0, w, d));
      store('frame', [...rect(-2, -2, w + 2, d + 2), ...rect(0, d, w * .12, d + 5),
        ...rect(w * .88, d, w, d + 5), ...rect(1, -9, w * .32, 0), ...rect(w * .68, -9, w - 1, 0)]);
      store('edges', [...rect(-1, -1, w + 1, 0), ...rect(-1, d, w + 1, d + 1),
        ...rect(-1, 0, 0, d), ...rect(w, 0, w + 1, d)]);
      store('reserved', exclusions.flatMap((r) => rect(r.x, r.y, r.x + r.width, r.y + r.height)));
      const bands = [];
      if (toolAreas.length === 2) {
        const [l, r] = toolAreas;
        if (r.x > 0) bands.push(...rect(0, 0, r.x, d));
        if (l.x + l.width < w) bands.push(...rect(l.x + l.width, 0, w, d));
      }
      store('toolBands', bands);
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
    // some of the object's triangles) are drawn over it in another colour, for painting. ghosts
    // ([{ positions, indices, color, on }], in the object's frame) are its extra parts: modifiers,
    // negative parts and support blockers, drawn see-through over everything, as Bambu Studio does.
    setObjects(list) {
      const gone = (b) => { this.gl.deleteBuffer(b.pb); this.gl.deleteBuffer(b.nb); };
      for (const o of this.objects) { if (o.box) gone(o.box); for (const l of o.layers || []) gone(l.gpu); }
      this.objects = (list || []).map((o) => {
        let gpu = this.meshes.get(o.positions);
        if (!gpu) { gpu = this.flat(o.positions, o.indices); this.meshes.set(o.positions, gpu); }
        const layers = (o.layers || []).filter((l) => l.indices && l.indices.length).map((l) => ({ gpu: this.flat(o.positions, l.indices), color: l.color }));
        const ghosts = (o.ghosts || []).filter((g) => g.indices && g.indices.length).map((g) => {
          let gg = this.meshes.get(g.positions);
          if (!gg) { gg = this.flat(g.positions, g.indices); this.meshes.set(g.positions, gg); }
          return { gpu: gg, color: g.color, on: !!g.on };
        });
        return { gpu, layers, ghosts, matrix: o.matrix || IDENTITY, normal: o.normal || IDENTITY3, color: o.color || this.modelColor, box: o.box ? this.boxLines(o.box) : null };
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
      const pointers = new Map();
      let drag = null;
      const zoom = (factor) => {
        this.fitting = false;
        this.dist = Math.min(Math.max(this.dist, this.bed.width * 80), Math.max(10, this.dist * factor));
      };
      const panBy = (dx, dy) => {
        this.fitting = false;
        const k = 2 * this.dist * Math.tan(0.35) / Math.max(1, c.clientHeight);
        this.target[0] += (-Math.cos(this.yaw) * dx - Math.sin(this.yaw) * dy) * k;
        this.target[1] += (-Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dy) * k;
      };
      c.tabIndex = 0;
      c.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'Home') this.resetView();
        else if (e.key === 'End') this.fit(this.plates.find((p) => p.active).id);
        else if (['+', '=', '-'].includes(e.key)) zoom(e.key === '-' ? 1.2 : 1 / 1.2);
        else if (e.key.startsWith('Arrow') && !this.hooks?.moving?.()) {
          const dx = (e.key === 'ArrowRight') - (e.key === 'ArrowLeft');
          const dy = (e.key === 'ArrowDown') - (e.key === 'ArrowUp');
          if (e.shiftKey) panBy(dx * 24, dy * 24);
          else { this.yaw += dx * .1; this.pitch = Math.max(.0001, Math.min(1.55, this.pitch + dy * .1)); }
        } else return;
        e.preventDefault();
        this.draw();
      });
      c.addEventListener('pointerdown', (e) => {
        pointers.set(e.pointerId, e);
        c.setPointerCapture(e.pointerId);
        if (pointers.size > 1) {
          if (drag?.object) this.hooks.cancel();
          drag = null;
          c.classList.remove('is-moving');
          return;
        }
        const pan = e.button === 1 || e.button === 2 || (e.shiftKey && !this.hooks?.painting?.());
        const object = !pan && e.button === 0 && !!this.hooks?.down?.(this.rayAt(e.clientX, e.clientY), e);
        drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan, object };
        c.classList.toggle('is-moving', object);
      });
      c.addEventListener('pointermove', (e) => {
        const old = pointers.get(e.pointerId);
        if (!old) return;
        pointers.set(e.pointerId, e);
        if (pointers.size === 2) {
          const peer = [...pointers.values()].find((v) => v.pointerId !== e.pointerId);
          const distance = (p) => Math.max(1, Math.hypot(p.clientX - peer.clientX, p.clientY - peer.clientY));
          zoom(distance(old) / distance(e));
          panBy((e.clientX - old.clientX) / 2, (e.clientY - old.clientY) / 2);
          this.draw();
          return;
        }
        if (!drag || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3 && !drag.moved) return;
        drag.moved = true;
        if (drag.object) { this.hooks.move(this.rayAt(e.clientX, e.clientY), e); return; }
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
        if (drag.pan) panBy(dx, dy);
        else {
          this.fitting = false;
          this.yaw -= dx * 0.008;
          this.pitch = Math.min(1.55, Math.max(0.0001, this.pitch - dy * 0.008));
        }
        this.draw();
      });
      const finish = (e) => {
        if (!pointers.delete(e.pointerId) || !drag) return;
        if (e.type !== 'pointerup') { if (drag.object) this.hooks.cancel(); }
        else if (drag.object) this.hooks.up(this.rayAt(e.clientX, e.clientY), e, !drag.moved);
        else if (!drag.moved && !drag.pan) this.hooks?.click?.(this.rayAt(e.clientX, e.clientY), e);
        c.classList.remove('is-moving');
        drag = null;
      };
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) c.addEventListener(event, finish);
      c.addEventListener('dblclick', () => this.fit(this.plates.find((p) => p.active).id));
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * .001 * (this.zoomSign || 1))); this.draw(); }, { passive: false });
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
      if (this.fitting) this.fitDistance();
      const eye = [
        this.target[0] + this.dist * Math.sin(this.pitch) * Math.sin(this.yaw),
        this.target[1] - this.dist * Math.sin(this.pitch) * Math.cos(this.yaw),
        this.target[2] + this.dist * Math.cos(this.pitch),
      ];
      const up = [0, 0, 1];
      const mvp = M.mul(M.perspective(0.7, w / h, Math.max(0.1, this.dist / 500), this.dist + this.bed.width * 32), M.lookAt(eye, this.target, up));
      this.viewProj = mvp;
      gl.useProgram(this.prog);
      gl.uniform1f(this.loc.alpha, 1);
      gl.uniformMatrix4fv(this.loc.mvp, false, mvp);
      gl.uniformMatrix4fv(this.loc.model, false, IDENTITY);
      gl.uniformMatrix3fv(this.loc.nrm, false, IDENTITY3);
      const dark = document.body.dataset.theme === 'dark';
      // Coplanar bed geometry is drawn in painter order. Restore depth testing for the models.
      gl.disable(gl.DEPTH_TEST);
      const translation = IDENTITY.slice();
      for (const p of this.plates) {
        translation[12] = p.origin[0]; translation[13] = p.origin[1];
        gl.uniformMatrix4fv(this.loc.model, false, translation);
        const inactive = dark ? [.22, .24, .29] : [.83, .84, .85];
        this.drawItem(this.frame, gl.TRIANGLES, p.active ? [.19, .21, .21] : inactive, 0);
        this.drawItem(this.plate, gl.TRIANGLES, p.active ? [.26, .28, .28] : inactive, 0);
        this.drawItem(this.toolBands, gl.TRIANGLES, p.active ? [.43, .45, .45] : inactive, 0);
        this.drawItem(this.reserved, gl.TRIANGLES, p.active ? [.72, .32, .26] : [.59, .44, .42], 0);
        this.drawItem(this.bedLines, gl.LINES, p.active ? [.49, .52, .52] : dark ? [.30, .33, .37] : [.92, .93, .94], 0);
        if (p.active) this.drawItem(this.edges, gl.TRIANGLES, [.06, .77, .45], 0);
      }
      gl.enable(gl.DEPTH_TEST);
      this.overlay?.(this);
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
      if (this.objects.some((o) => o.ghosts.length)) {
        // See-through parts: blended over the objects, without hiding one another, and shown even
        // where they sit inside their object, as a modifier or a hole usually does.
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.disable(gl.DEPTH_TEST);
        for (const o of this.objects) {
          if (!o.ghosts.length) continue;
          gl.uniformMatrix4fv(this.loc.model, false, o.matrix);
          gl.uniformMatrix3fv(this.loc.nrm, false, o.normal);
          for (const g of o.ghosts) { gl.uniform1f(this.loc.alpha, g.on ? 0.66 : 0.4); this.drawItem(g.gpu, gl.TRIANGLES, g.color, 1); }
        }
        gl.uniform1f(this.loc.alpha, 1);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
      gl.uniformMatrix4fv(this.loc.model, false, IDENTITY);
      gl.uniformMatrix3fv(this.loc.nrm, false, IDENTITY3);
      for (const o of this.objects) if (o.box) this.drawItem(o.box, gl.LINES, dark ? [0.62, 0.95, 0.78] : [0.0, 0.45, 0.22], 0);
      if (this.marks) {
        gl.disable(gl.DEPTH_TEST);
        const active = this.plates.find((p) => p.active);
        translation[12] = active.origin[0]; translation[13] = active.origin[1];
        gl.uniformMatrix4fv(this.loc.model, false, translation);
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
