/*
 * Cantilever Beam Explorer: page logic.
 *
 * Every calculation runs in calculation_worker.js, away from rendering.
 * This interface sends choices to the worker and draws the returned results.
 */
(() => {
  // ---------------------------------------------------------------------------
  // Helpers and formatting
  // ---------------------------------------------------------------------------
  const $ = s => document.querySelector(s);
  const view = $('#view');
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const NOTE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3h8l4 4v14H6Z M14 3v5h4 M9 12h6 M9 16h6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const fmt = x => (Math.abs(x) >= 0.01 || x === 0 ? x.toFixed(3) : x.toPrecision(3));
  const sup = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const sci = x => {
    if (x >= 0.01) return x.toFixed(4);
    const [m, e] = x.toExponential(2).split('e');
    return `${m} × 10${String(+e).split('').map(c => sup[c]).join('')}`;
  };
  const num = v => {
    const a = Math.abs(v);
    if (a === 0) return '0';
    if (a >= 1e7) return v.toExponential(3);
    const fixed = d => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
    if (a >= 100) return fixed(0);
    if (a >= 10) return fixed(1);
    if (a >= 0.1) return fixed(2);
    if (a >= 0.001) return fixed(4);
    return (v < 0 ? '−' : '') + sci(a);
  };
  // Forces and moments switch to kN above 10 000 so the numbers stay readable.
  const units = () => CONFIG.units[state.units];
  const factor = q => units().factors[q];
  const unitLabel = q => units().labels[q];
  const shown = (v, q) => v / factor(q);
  const quantityText = (v, q) => `${num(shown(v, q))} ${unitLabel(q)}`;
  const numL = v => num(shown(v, 'length'));
  const numD = mm => num(shown(mm / 1000, 'deflection'));
  const numS = mpa => num(shown(mpa * 1e6, 'stress'));
  const kN = v => state.units === 'MKS' && Math.abs(v) >= 10000 ? `${num(v / 1000)} kN` : quantityText(v, 'force');
  const kNm = v => state.units === 'MKS' && Math.abs(v) >= 10000 ? `${num(v / 1000)} kN·m` : quantityText(v, 'moment');
  const perM = v => state.units === 'MKS' && Math.abs(v) >= 10000 ? `${num(v / 1000)} kN/m` : quantityText(v, 'dist_load');
  const dirArrow = v => (v < 0 ? '↓' : v > 0 ? '↑' : '');
  const gpa = E => state.units === 'MKS' ? `${+(E / 1e9).toFixed(0)} GPa` : quantityText(E, 'E');

  // State and geometry stay in SI. Only presentation crosses this boundary.
  function convertedExpression(expr, from, to, quantity) {
    if (!expr || from === to) return expr;
    const a = CONFIG.units[from].factors, b = CONFIG.units[to].factors;
    const ratio = b.length / a.length;
    const body = ratio === 1 ? expr : expr.replace(/\b(x|L)\b/g, name => `(${name}*${ratio})`);
    return `(${body})*${a[quantity] / b[quantity]}`;
  }
  function axisUnits(title, format) {
    const match = title && title.match(/\((m|mm|MPa|N|N·m|kN|kN·m)\)/);
    if (!match || state.units === 'MKS') return { title, format };
    const q = {m:'length', mm:'deflection', MPa:'stress', N:'force', 'N·m':'moment', kN:'force', 'kN·m':'moment'}[match[1]];
    const scale = factor(q) * (match[1] === 'mm' ? 1000 : match[1] === 'MPa' ? 1e-6 : 1);
    return {title: title.replace(match[0], `(${unitLabel(q)})`), format: v => format(v / scale)};
  }
  const niceFloor = v => {
    const p = 10 ** Math.floor(Math.log10(v)), m = v / p;
    return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  };
  const niceCeil = v => {
    const p = 10 ** Math.floor(Math.log10(v)), m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  };
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  // Top of an axis with 4 round steps (step = 1, 1.5, 2, 2.5, 3, 4 or 5 × 10^n), just above v.
  const axisTop = v => {
    const raw = v / 4, p = 10 ** Math.floor(Math.log10(raw));
    return 4 * [1, 1.5, 2, 2.5, 3, 4, 5, 10].find(m => m * p >= raw - 1e-12) * p;
  };

  // Colours are part of the drawing, so they stay here; stiffness values come from the worker.
  const MATERIAL_COLORS = {
    steel: '#a3b8c6', aluminium: '#c8d0d6', stainless: '#b6c2c9', titanium: '#a3a7ae',
    copper: '#d6a688', concrete: '#bdbab3', wood: '#dcc095',
  };

  // ---------------------------------------------------------------------------
  // State: what the student has chosen. Results live in `res` (from the worker).
  // ---------------------------------------------------------------------------
  const DEFAULTS = { L: 1, section: 'circle', material: 'steel', P: 300, w: 500, M: 200, F: 20000 };
  // Levels 4-5 keep each load as a fraction of its (beam-dependent) limit.
  const DEFAULT_FRAC = () => ({
    4: { P: 0.5, w: 0.5, M: 0, F: 0 }, 5: { P: 0.4, w: 0.4, M: 0.4, F: -0.5 },
    6: { P: 0.4, w: 0.4, M: 0.3, F: -0.3 }, 7: { P: 0.4, w: 0.4, M: 0.3, F: -0.3 },   // Levels 6-7, large bends
  });
  const DEFAULT_LOADTYPE = () => ({ 3: 'point', 4: 'point', 5: 'point', 6: 'point', 7: 'point' });
  // Type of load menu for each level. Level 5 adds the end moment and the axial force.
  const LOAD_OPTIONS = {
    3: [['point', 'Point load at the free end'], ['udl', 'Uniformly distributed load (UDL)'], ['combined', 'Combined: point load + UDL']],
    5: [['point', 'Point load at the free end'], ['udl', 'Uniformly distributed load (UDL)'],
        ['moment', 'Moment at the free end'], ['axial', 'Axial force at the free end'], ['combined', 'Combined: all four loads']],
  };
  LOAD_OPTIONS[4] = LOAD_OPTIONS[3];
  LOAD_OPTIONS[6] = LOAD_OPTIONS[7] = LOAD_OPTIONS[5];
  const MAX_LEVEL = 7;
  const isRod = lv => lv === 4 || lv === 5;   // Levels 4-5 compare simple theory with the rod model
  // Levels 6-7 with "Large bends": loads are a fraction of Level 5's beam-dependent limits.
  const bigMode = lv => (lv === 6 || lv === 7) && !!state.big;
  const fracLoads = lv => isRod(lv) || bigMode(lv);
  const levelFromHash = () => {
    const m = location.hash.match(/level(\d)/);
    return m && +m[1] <= MAX_LEVEL ? +m[1] : 0;
  };
  let CONFIG = null;   // materials and sections, from the worker configuration
  let res = null;      // latest analysis, from the calculation worker
  let good = null;     // the request that produced `res`
  const state = {
    level: levelFromHash(), L: DEFAULTS.L, section: DEFAULTS.section, dims: {}, material: DEFAULTS.material,
    P: DEFAULTS.P, w: DEFAULTS.w,        // Levels 1-3 and 6-7: newtons and N/m
    M: DEFAULTS.M, F: DEFAULTS.F,        // Levels 6-7: end moment (N·m) and axial force (N)
    ypt: 1, theta: 0,                    // Level 6: the point's height (−1 bottom … +1 top) and element angle
    units: 'MKS', iUnit: 'MKS', wUnit: 'MKS',
    advanced: false, iExpr: '', wExpr: '', manualI: null,
    big: false,                          // Levels 6-7: everyday loads (false) or large bends (true)                       // Levels 6-7: stresses from 'lin' (simple theory), 'rod' or 'both' 
    frac: DEFAULT_FRAC(),                // Levels 4-5: fraction of each load's limit
    loadType: DEFAULT_LOADTYPE(),        // Levels 3-5: chosen type of load
    cut: 0.5, trueScale: false, view: 'iso', zoom: 1, showText: true,
  };
  const defaultDims = () => Object.fromEntries(
    CONFIG.sections.map(s => [s.id, Object.fromEntries(s.dims.map(d => [d.key, d.value]))]));
  const sectionInfo = id => CONFIG.sections.find(s => s.id === id);
  const materialInfo = id => CONFIG.materials.find(m => m.id === id);

  // ---------------------------------------------------------------------------
  // Talking to the calculation worker. Requests are coalesced: while one is running, only
  // the newest change waits, so dragging stays smooth.
  // ---------------------------------------------------------------------------
  function requestBody() {
    return {
      level: state.level, L: state.L, material: state.material, section: state.section,
      dims: state.dims[state.section], load_type: state.loadType[state.level] || 'point',
      P: state.P, w: state.w, M0: state.M, F: state.F, cut: state.cut, ypt: state.ypt, theta: state.theta,
      big: bigMode(state.level),
      advanced: state.advanced, i_expr: state.iExpr, w_expr: state.wExpr,
      i_expr_unit: state.iUnit, w_expr_unit: state.wUnit,
      I_override: state.manualI,
      ...(fracLoads(state.level) ? (f => ({ p_frac: f.P, w_frac: f.w, m_frac: f.M, f_frac: f.F }))(state.frac[state.level]) : {}),
    };
  }
  const net = { busy: false, queued: null };
  function analyze() {
    net.queued = requestBody();
    if (!net.busy) pump();
  }
  async function pump() {
    net.busy = true;
    while (net.queued) {
      const req = net.queued;
      net.queued = null;
      let reply, data;
      try {
        reply = await BeamWorker.request('analyze', req);
        data = reply.ok ? reply.data : { error: reply.error };
      } catch (e) {
        showServerProblem(true);
        break;
      }
      showServerProblem(false);
      if (reply.ok) onResult(data, req);
      else onInputError(data.error || 'Something went wrong.');
    }
    net.busy = false;
  }
  // If the worker fails, explain how to load this static app and keep retrying every 2 s.
  let retryTimer = null;
  function showServerProblem(on) {
    $('#serverMsg').hidden = !on;
    if (on && !retryTimer) {
      retryTimer = setTimeout(() => { retryTimer = null; if (CONFIG) analyze(); else start(); }, 2000);
    }
  }

  // The calculation engine refused an input: say why, and go back to the last values that worked.
  function onInputError(msg) {
    setWarning(msg);
    if (!good) return;
    state.L = good.L;
    state.dims[good.section] = { ...good.dims };
  }

  let builtKey = '';
  function onResult(data, req) {
    if (data.level !== state.level) return;
    const prev = res;
    res = data;
    good = req;
    if (data.level === 6 && data.mohr?.theta === state.theta) {
      const point = mohrOf(primaryModel());
      if (point && Math.abs(point.tau_t) <= point.radius * 0.02 + 1e-6) recordTaskAction('principal');
    }
    syncInertiaInput();
    const b = document.body.classList;
    b.toggle('use-P', data.use_p); b.toggle('use-W', data.use_w);
    b.toggle('use-M', !!data.use_m); b.toggle('use-F', !!data.use_f);
    updatePicker();
    setWarning('');
    document.querySelectorAll('.inbox.invalid').forEach(b => b.classList.remove('invalid'));
    syncLoadControls();
    // Rebuild the 3D model only when its shape changes; otherwise just move it.
    const key = [data.level, data.L, req.section, JSON.stringify(req.dims), req.material, state.advanced, state.units].join('|');
    renderTabs();
    updateSetupSummary();
    if (key !== builtKey) {
      builtKey = key;
      drawSectionPreview();
      updateSlenderness();
      buildScene();
    } else {
      if (prev?.section.I !== data.section.I) drawSectionPreview();
      animateTo(prev, data);
    }
  }

  // Glide from the previous result to the new one (about 0.2 s), so a change of load feels
  // physical: the beam swings and the numbers count. Skipped while dragging and for
  // students who prefer reduced motion.
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let animToken = 0;
  function blendRes(a, b, k) {
    const mix = (x, y) => x + (y - x) * k;
    const arrs = (A, B) => Object.fromEntries(Object.keys(B).map(key => [key, B[key].map((v, i) => mix(A[key][i], v))]));
    const out = { ...b, P: mix(a.P, b.P), w: mix(a.w, b.w), M0: mix(a.M0 || 0, b.M0 || 0), F: mix(a.F || 0, b.F || 0) };
    out.linear = arrs(a.linear, b.linear);
    if (a.rod && b.rod) out.rod = arrs(a.rod, b.rod);
    return out;
  }
  function animateTo(from, to) {
    const same = from && from.linear && from.linear.x.length === to.linear.x.length && !!from.rod === !!to.rod;
    if (reduceMotion || drag || !same) { res = to; updateBend(); return; }
    const token = ++animToken, t0 = performance.now(), dur = 200;
    const step = now => {
      if (token !== animToken) return;
      const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3;
      res = k < 1 ? blendRes(from, to, e) : to;
      updateBend();
      if (k < 1) requestAnimationFrame(step);
    };
    res = from;
    requestAnimationFrame(step);
  }
  const loadSign = () => (res.P + res.w >= 0 ? 1 : -1);

  // ---------------------------------------------------------------------------
  // Reading the results (arrays on evenly spaced points)
  // ---------------------------------------------------------------------------
  function sample(xs, ys, x) {
    const n = xs.length, x0 = xs[0], x1 = xs[n - 1];
    const t = clamp(((x - x0) / (x1 - x0)) * (n - 1), 0, n - 1);
    const i = Math.min(Math.floor(t), n - 2), f = t - i;
    return ys[i] * (1 - f) + ys[i + 1] * f;
  }
  const linAt = (key, x) => sample(res.linear.x, res.linear[key], x);
  const rodAt = (key, s) => sample(res.rod.s, res.rod[key], s);
  const unitAt = (kind, x) => sample(res.linear.x, res.unit[kind], x);
  const loaded = () => res && (res.P !== 0 || (res.spatial ? res.spatial.max_w !== 0 : res.w !== 0) || res.M0 !== 0 || res.F !== 0);
  const bent = () => loaded() && (res.P !== 0 || (res.spatial ? res.spatial.max_w !== 0 : res.w !== 0) || res.M0 !== 0);
  // Real bends in Levels 1-3 are tiny, so draw them magnified by a fixed, labelled factor
  // chosen so the largest load of the level bends the tip by about 30% of L. Level 4 is true scale.
  function drawScale() {
    if (!res || isRod(res.level) || res.big || state.trueScale) return 1;
    const v = (0.3 * res.L) / res.ref.tip;
    return v <= 1 ? 1 : niceFloor(v);
  }

  // ---------------------------------------------------------------------------
  // Three.js scene with a fixed orthographic camera
  // ---------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  view.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
  // Camera views: direction from the scene towards the camera, and which way is "up" on screen.
  const VIEWS = {
    iso:   { label: 'Isometric', dir: new THREE.Vector3(1, 1, 1).normalize(), up: new THREE.Vector3(0, 1, 0) },
    front: { label: 'Front',     dir: new THREE.Vector3(0, 0, 1),              up: new THREE.Vector3(0, 1, 0) },
    top:   { label: 'Top',       dir: new THREE.Vector3(0, 1, 0),              up: new THREE.Vector3(0, 0, -1) },
    side:  { label: 'Side',      dir: new THREE.Vector3(1, 0, 0),              up: new THREE.Vector3(0, 1, 0) },
  };
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7f8a99, 0.85));
  const sun = new THREE.DirectionalLight(0xffffff, 0.75);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const model = new THREE.Group();
  scene.add(model);

  const VIEW_SCALES = [0.5, 1, 2, 5, 10];
  const FRAME_Y = 0.34;  // the view keeps ±0.34 beam lengths of room above and below, on every level
  let frame = null;   // extents used to frame the camera
  let tags = [];      // HTML labels pinned to 3D points
  const overlayComments = [];
  let bend = null;    // the pieces that move when the loads change

  function hatchTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = css('--wall');
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = css('--wall-hatch');
    g.lineWidth = 3;
    for (let i = -64; i < 128; i += 16) {
      g.beginPath(); g.moveTo(i, 64); g.lineTo(i + 64, 0); g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function clearModel() {
    model.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) [].concat(o.material).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
    });
    model.clear();
    tags.forEach(t => t.el.remove());
    tags = [];
    bend = null;
  }

  function addTag(text, pos, cls = '') {
    const el = document.createElement('div');
    el.className = 'tag ' + cls;
    el.textContent = text;
    view.appendChild(el);
    const tag = { el, pos, visible: true };
    tags.push(tag);
    return tag;
  }

  // Force arrow built from a cylinder + cone. Its tip sits at the group origin and it
  // points down (-y); `angle` turns it with the rod, and `down = false` flips it.
  function makeArrow(vs, k = 1, color = css('--force')) {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.5 });
    const headLen = vs * 0.045 * k;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(vs * 0.007 * k, vs * 0.007 * k, 1, 16), mat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(vs * 0.02 * k, headLen, 24), mat);
    head.rotation.x = Math.PI;
    head.position.y = headLen / 2;
    const group = new THREE.Group();
    group.add(shaft, head);
    group.userData.set = (len, down, tip, angle = 0) => {
      shaft.scale.y = Math.max(len - headLen, 1e-6);
      shaft.position.y = headLen + (len - headLen) / 2;
      group.position.copy(tip);
      group.rotation.z = (down ? 0 : Math.PI) + angle;
    };
    return group;
  }

  // Curved arrow for a moment, drawn in the x-y plane. set() rebuilds the arc around
  // `centre`, spanning ±108° about `facing` (radians), with the head turning CCW or CW.
  function makeCurl(vs, color) {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.45 });
    const ring = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(vs * 0.013, vs * 0.032, 20), mat);
    const group = new THREE.Group();
    group.add(ring, head);
    const arc = Math.PI * 1.2;
    group.userData.set = (radius, facing, ccw, centre) => {
      ring.geometry.dispose();
      ring.geometry = new THREE.TorusGeometry(radius, vs * 0.005, 8, 40, arc);
      const a0 = facing - arc / 2, end = ccw ? a0 + arc : a0;
      ring.rotation.z = a0;
      head.position.set(radius * Math.cos(end), radius * Math.sin(end), 0);
      head.rotation.z = ccw ? end : end + Math.PI; // cone points along the direction of turning
      group.position.copy(centre);
    };
    return group;
  }

  const lineMat = color => new THREE.LineBasicMaterial({ color: new THREE.Color(color) });

  // Section outline from the worker, centred on its bounding box.
  function centredSection() {
    const { outer, holes } = res.section;
    const us = outer.map(p => p[0]), vs = outer.map(p => p[1]);
    const cu = (Math.min(...us) + Math.max(...us)) / 2, cv = (Math.min(...vs) + Math.max(...vs)) / 2;
    const shift = pts => pts.map(([u, v]) => [u - cu, v - cv]);
    return {
      outer: shift(outer), holes: holes.map(shift),
      w: Math.max(...us) - Math.min(...us), h: Math.max(...vs) - Math.min(...vs),
    };
  }

  function buildScene() {
    clearModel();
    const sec = centredSection();
    const L = res.L, lv = res.level;
    const vs = VIEW_SCALES.find(s => s >= L - 1e-9) ?? VIEW_SCALES[VIEW_SCALES.length - 1];

    // --- Beam: extrude the section along +x from the wall (x = 0) to the free end (x = L)
    const shape = new THREE.Shape(sec.outer.map(([u, v]) => new THREE.Vector2(u, v)));
    sec.holes.forEach(h => shape.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v)))));
    const beamGeo = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false, curveSegments: 1, steps: 64 });
    beamGeo.rotateY(Math.PI / 2); // extrusion axis z → x
    const straightGeo = beamGeo.clone();
    // Level 7 paints the beam with stress colours (one colour per vertex).
    if (lv === 7) beamGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(beamGeo.attributes.position.count * 3).fill(1), 3));
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshStandardMaterial({
      color: new THREE.Color(lv === 7 ? '#ffffff' : MATERIAL_COLORS[good.material] || '#a3b8c6'),
      metalness: lv === 7 ? 0.05 : 0.3, roughness: lv === 7 ? 0.7 : 0.5, vertexColors: lv === 7,
    }));
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(beamGeo, 25), lineMat(css('--beam-edge')));
    model.add(beam, edges);

    // Dashed outline of the straight (unloaded) beam, shown while it is bent.
    const ghost = new THREE.LineSegments(new THREE.EdgesGeometry(straightGeo, 25), new THREE.LineDashedMaterial({
      color: new THREE.Color(css('--beam-edge')), dashSize: vs * 0.012, gapSize: vs * 0.01, transparent: true, opacity: 0.5,
    }));
    ghost.computeLineDistances();
    ghost.add(new THREE.Mesh(straightGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(css('--beam-edge')), transparent: true, opacity: 0.12, depthWrite: false,
    })));
    ghost.visible = false;
    model.add(ghost);

    // Level 4: see-through beam bent the way simple (linear) theory predicts.
    const linGeo = beamGeo.clone();
    const linBeam = new THREE.Mesh(linGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(css('--lin')), transparent: true, opacity: 0.35, depthWrite: false,
    }));
    const linEdges = new THREE.LineSegments(new THREE.EdgesGeometry(linGeo, 25), new THREE.LineDashedMaterial({
      color: new THREE.Color(css('--lin')), dashSize: vs * 0.015, gapSize: vs * 0.01,
    }));
    linBeam.visible = linEdges.visible = false;
    model.add(linBeam, linEdges);

    // --- Wall (fixed support) behind x = 0, hatched to show "ground / fixed"
    const wallH = Math.max(sec.h * 3, vs * 0.28);
    const wallD = Math.max(sec.w * 3, vs * 0.28);
    const wallT = wallH * 0.12;
    const hatch = hatchTexture();
    hatch.repeat.set(3, 3);
    const plain = new THREE.MeshStandardMaterial({ color: new THREE.Color(css('--wall')), roughness: 0.9 });
    const hatched = new THREE.MeshStandardMaterial({ map: hatch, roughness: 0.9 });
    const wallMats = [plain, hatched];
    const wallGeo = new THREE.BoxGeometry(wallT, wallH, wallD);
    const wall = new THREE.Mesh(wallGeo, [plain, hatched, hatched, hatched, hatched, hatched]);
    wall.position.set(-wallT / 2, 0, 0);
    const wallEdges = new THREE.LineSegments(new THREE.EdgesGeometry(wallGeo), lineMat(css('--wall-hatch')));
    wallEdges.position.copy(wall.position);
    model.add(wall, wallEdges);

    // --- Floor grid for a sense of scale (spacing = vs / 10). Same place on every level.
    const grid = new THREE.GridHelper(vs * 1.2, 12, new THREE.Color(css('--grid')), new THREE.Color(css('--grid')));
    grid.position.set(vs * 0.5, -FRAME_Y * vs, 0);
    model.add(grid);

    // Soft shadow on the floor under the beam, so it reads as an object in space.
    const shadowTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, 'rgba(40, 55, 60, 0.28)');
      gr.addColorStop(1, 'rgba(40, 55, 60, 0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    const floorShadow = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.2, Math.max(sec.w * 5, vs * 0.2)),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    floorShadow.rotation.x = -Math.PI / 2;
    floorShadow.position.set(L * 0.5, -FRAME_Y * vs + vs * 0.002, 0);
    model.add(floorShadow);

    // Ring that marks the free end once the student has found it.
    const tipRing = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(sec.w, sec.h) * 0.75 + vs * 0.012, vs * 0.006, 10, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(css('--accent')) }));
    tipRing.visible = false;
    model.add(tipRing);

    // --- Length dimension line in front of and just below the beam
    const dimZ = sec.w / 2 + vs * 0.1;
    const dimY = -(sec.h / 2 + vs * 0.04);
    const tick = vs * 0.025;
    const dimPts = [
      [0, dimY, dimZ], [L, dimY, dimZ],
      [0, dimY - tick, dimZ], [0, dimY + tick, dimZ],
      [L, dimY - tick, dimZ], [L, dimY + tick, dimZ],
      [L, -sec.h / 2, sec.w / 2], [L, dimY - tick, dimZ + tick],
    ].map(p => new THREE.Vector3(...p));
    const dimLine = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(dimPts), lineMat(css('--dim')));
    model.add(dimLine);

    // "Fixed end" and "Free end" labels appear only once the student has found them (Level 0 task).
    const tagFixed = addTag('Fixed end', new THREE.Vector3(-wallT / 2, wallH / 2, -wallD / 2), 'found');
    const tagL = addTag(`L = ${numL(L)} ${unitLabel('length')}`, new THREE.Vector3(L / 2, dimY - tick, dimZ), 'dim');
    const tagFree = addTag('Free end', new THREE.Vector3(L, sec.h / 2 + vs * 0.02, 0), 'found');

    // --- Tip force: arrow and drag handle
    const forceMat = () => new THREE.MeshStandardMaterial({ color: new THREE.Color(css('--force')), roughness: 0.45 });
    const arrow = makeArrow(vs);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(vs * 0.022, 24, 16), forceMat());
    model.add(arrow, handle);

    // --- Distributed load: a row of arrows joined by a draggable load bar
    const nArrows = Math.max(5, Math.round((12 * L) / vs)) + 1;
    const udl = {
      arrows: Array.from({ length: nArrows }, () => makeArrow(vs, 0.6)),
      bar: new THREE.Mesh(new THREE.BufferGeometry(), forceMat()),
      handle: new THREE.Mesh(new THREE.SphereGeometry(vs * 0.022, 24, 16), forceMat()),
    };
    model.add(...udl.arrows, udl.bar, udl.handle);

    // --- Level 5: end moment (curved arrow) and axial force (arrow along the rod) at the free end
    const endCurl = makeCurl(vs, css('--force'));
    const axialArrow = makeArrow(vs, 0.9);
    model.add(endCurl, axialArrow);

    // --- Level 3: a see-through cut with the internal shear forces (teal) and bending
    // moments (plum) on each side, plus the wall's reaction force and moment (slate)
    const cutSize = Math.max(sec.w, sec.h) * 1.8 + vs * 0.05;
    const cutGroup = new THREE.Group();
    const cutFace = new THREE.Mesh(new THREE.PlaneGeometry(cutSize, cutSize), new THREE.MeshBasicMaterial({
      color: new THREE.Color(css('--shear')), transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false,
    }));
    cutFace.rotation.y = Math.PI / 2;
    const cutEdge = new THREE.LineSegments(new THREE.EdgesGeometry(cutFace.geometry), lineMat(css('--shear')));
    cutEdge.rotation.y = Math.PI / 2;
    cutGroup.add(cutFace, cutEdge);
    const cut = {
      group: cutGroup, size: cutSize,
      handle: new THREE.Mesh(new THREE.SphereGeometry(vs * 0.02, 24, 16),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(css('--shear')), roughness: 0.4 })),
      shearL: makeArrow(vs, 0.75, css('--shear')),
      shearR: makeArrow(vs, 0.75, css('--shear')),
      curlL: makeCurl(vs, css('--moment')),
      curlR: makeCurl(vs, css('--moment')),
      react: makeArrow(vs, 0.75, css('--reaction')),
      curlWall: makeCurl(vs, css('--reaction')),
      point: new THREE.Mesh(new THREE.SphereGeometry(Math.max(sec.w, sec.h) * 0.09 + vs * 0.006, 20, 14),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(css('--ink')), roughness: 0.4 })),
    };
    // Level 6: the stress element at the point (a small square turned by θ), its own axis x′,
    // the beam axis it is measured from (dashed), and an arc marking the angle θ between them.
    const elemSize = Math.max(sec.w, sec.h) * 0.3 + vs * 0.018;
    cut.elemSize = elemSize;
    const onTop = mat => Object.assign(mat, { depthTest: false, transparent: true });
    const sq = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([u, v]) => new THREE.Vector3(u * elemSize, v * elemSize, 0));
    cut.elem = new THREE.Group();
    cut.elem.add(
      new THREE.Mesh(new THREE.PlaneGeometry(2 * elemSize, 2 * elemSize),
        onTop(new THREE.MeshBasicMaterial({ color: new THREE.Color(css('--accent')), opacity: 0.3, side: THREE.DoubleSide }))),
      new THREE.Line(new THREE.BufferGeometry().setFromPoints(sq), onTop(lineMat(css('--accent-strong')))),
      new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-elemSize * 2.1, 0, 0), new THREE.Vector3(elemSize * 2.1, 0, 0)]),
        onTop(lineMat(css('--accent-strong')))));
    const axisLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-elemSize * 2.1, 0, 0), new THREE.Vector3(elemSize * 2.1, 0, 0)]),
      onTop(new THREE.LineDashedMaterial({ color: new THREE.Color(css('--muted')), dashSize: elemSize * 0.25, gapSize: elemSize * 0.18 })));
    axisLine.computeLineDistances();
    cut.elemAxis = axisLine;
    cut.elemArc = new THREE.Line(new THREE.BufferGeometry(), onTop(lineMat(css('--moment'))));
    [cut.elem, cut.elemAxis, cut.elemArc].forEach(o => { o.renderOrder = 10; o.visible = false; });
    model.add(cut.point, cut.elem, cut.elemAxis, cut.elemArc);
    model.add(cutGroup, cut.handle, cut.shearL, cut.shearR, cut.curlL, cut.curlR, cut.react, cut.curlWall);

    bend = {
      geo: beamGeo, linGeo, base: Float32Array.from(beamGeo.attributes.position.array),
      edges, ghost, linBeam, linEdges, arrow, handle, udl, cut, sec, vs, endCurl, axialArrow,
      tip: new THREE.Vector3(L, 0, 0), mid: new THREE.Vector3(L / 2, 0, 0),
      tagFree, tagFixed, tagL, dimLine, tipRing, wallMats, wallEdges,
      wallBox: { min: new THREE.Vector3(-wallT, -wallH / 2, -wallD / 2), max: new THREE.Vector3(0, wallH / 2, wallD / 2) },
      tagP: addTag('', new THREE.Vector3(), 'force'),
      tagW: addTag('', new THREE.Vector3(), 'force'),
      tagV: addTag('', new THREE.Vector3(), 'shear'),
      tagM: addTag('', new THREE.Vector3(), 'moment'),
      tagR: addTag('', new THREE.Vector3(), 'reaction'),
      tagPt: addTag('', new THREE.Vector3(), ''),
      tagTh: addTag('', new THREE.Vector3(), 'moment'),
      tagDelta: addTag('', new THREE.Vector3(), 'force'),
      tagLin: addTag('', new THREE.Vector3(), 'lin'),
      tagM0: addTag('', new THREE.Vector3(), 'force'),
      tagF: addTag('', new THREE.Vector3(), 'force'),
      tagStraight: addTag('Unloaded beam', new THREE.Vector3(), 'lin'),
    };

    // One frame for every level, with room above and below the beam for bends and arrows,
    // so the beam sits in exactly the same place whichever level is open.
    frame = {
      vs,
      min: new THREE.Vector3(-wallT, -FRAME_Y * vs, -Math.max(wallD / 2, sec.w / 2)),
      max: new THREE.Vector3(vs, FRAME_Y * vs, Math.max(wallD / 2, dimZ + tick)),
    };
    fitCamera();
    updateBend();
  }

  // Move every vertex of the straight beam onto a bent centre line. `centre(a)` gives
  // the centre-line point and its rotation at distance a along the beam.
  function deform(geo, base, centre) {
    const pos = geo.attributes.position, L = res.L, cache = new Map();
    for (let i = 0; i < pos.count; i++) {
      const a = clamp(base[3 * i], 0, L), y = base[3 * i + 1], z = base[3 * i + 2];
      let c = cache.get(a);
      if (!c) { c = centre(a); cache.set(a, c); }
      pos.setXYZ(i, c.x - y * Math.sin(c.th), c.y + y * Math.cos(c.th), z);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }

  const devBadge = $('#devBadge');
  // Bend the beam for the latest results and move the load arrows, handles and labels.
  function updateBend() {
    if (!bend || !res) return;
    const { sec, vs } = bend;
    const L = res.L, P = res.P, W = res.w, lv = res.level, s = drawScale();
    const linCentre = k => a => ({ x: a, y: linAt('deflection', a) * k, th: Math.atan(linAt('slope', a) * k) });
    // The rod's own bent centre line at true scale; magnified like simple theory when the bend is drawn larger.
    const rodCentre = k => (k === 1 ? a => ({ x: rodAt('Rx', a), y: rodAt('Ry', a), th: rodAt('phi', a) })
      : a => ({ x: a, y: rodAt('Ry', a) * k, th: Math.atan(Math.tan(rodAt('phi', a)) * k) }));
    // Levels 6-7 show both shapes: the chosen model solid, the other see-through, so the
    // deflection difference between them shows in the 3D view.
    const dual = lv >= 6 && !!res.rod;
    const solidRod = isRod(lv) || (dual && primaryModel() === 'rod');
    const rod = solidRod && s === 1;   // loads stay perpendicular to the bent rod
    const centre = solidRod ? rodCentre(s) : linCentre(s);
    bend.centre = centre;

    deform(bend.geo, bend.base, centre);
    bend.edges.geometry.dispose();
    bend.edges.geometry = new THREE.EdgesGeometry(bend.geo, 25);
    bend.ghost.visible = bent();
    const second = isRod(lv) || dual;
    bend.linBeam.visible = bend.linEdges.visible = second && bent();
    if (second) {
      // The see-through beam: simple theory, or the rod model when simple theory is the solid one.
      const otherRod = dual && !solidRod;
      deform(bend.linGeo, bend.base, otherRod ? rodCentre(s) : linCentre(isRod(lv) ? 1 : s));
      bend.linEdges.geometry.dispose();
      bend.linEdges.geometry = new THREE.EdgesGeometry(bend.linGeo, 25);
      bend.linEdges.computeLineDistances();
      const col = new THREE.Color(css(otherRod ? '--rod' : '--lin'));
      bend.linBeam.material.color = col;
      bend.linEdges.material.color = col;
    }

    // Loads. In Levels 1-3 they point straight down; in the Level 4 rod model they stay
    // perpendicular to the rod as it bends (as in the desktop solver).
    const place = (a, down, extra) => {
      const c = centre(a), n = rod ? { x: -Math.sin(c.th), y: Math.cos(c.th) } : { x: 0, y: 1 };
      const side = down ? 1 : -1, d = side * (sec.h / 2 + extra);
      return { at: new THREE.Vector3(c.x + n.x * d, c.y + n.y * d, 0), angle: rod ? c.th : 0 };
    };
    const tipC = centre(L);
    bend.tip.set(tipC.x, tipC.y, 0);

    // Tip force
    const isP = res.use_p, down = P >= 0;
    const len = vs * (0.07 + 0.16 * Math.abs(P) / res.limits.P);
    const face = place(L, down, 0);
    bend.arrow.visible = isP && P !== 0;
    bend.arrow.userData.set(len, down, face.at, face.angle);
    bend.handle.visible = isP;
    bend.handle.position.copy(place(L, down, P === 0 ? vs * 0.06 : len).at);
    bend.tagP.visible = isP;
    bend.tagP.el.textContent = P === 0 ? 'Drag me ↕' : `P = ${kN(Math.abs(P))} ${down ? '↓' : '↑'}`;
    bend.tagP.pos.copy(bend.handle.position).add(new THREE.Vector3(0, down ? vs * 0.03 : -vs * 0.06, -sec.w / 2));

    // Distributed load: arrows resting on the bent beam, tails joined by the load bar.
    // In Level 3 the bar's handle sits on the side away from the cut so both can be grabbed.
    const isW = res.use_w, wDown = W >= 0;
    const wLen = vs * (0.05 + 0.12 * Math.abs(W) / res.limits.w);
    const udlFrac = lv === 3 || lv === 6 ? (state.cut > 0.5 ? 0.3 : 0.7) : 0.5;
    const n = bend.udl.arrows.length;
    const weightAt = x => res.spatial ? sample(res.spatial.x, res.spatial.w, x) : W;
    const arrowSize = w => vs * 0.17 * Math.min(1, Math.abs(w) / Math.max(res.spatial.max_w, 1));
    bend.udl.arrows.forEach((arr, i) => {
      const x = (i * L) / (n - 1), localW = weightAt(x), down = localW >= 0;
      const p = place(x, down, 0);
      arr.visible = isW && localW !== 0;
      arr.userData.set(res.spatial ? arrowSize(localW) : wLen, down, p.at, p.angle);
    });
    const reachW = W === 0 ? vs * 0.06 : wLen;
    const barPts = Array.from({ length: 33 }, (_, i) => {
      const x = i * L / 32, w = weightAt(x);
      return place(x, res.spatial ? w >= 0 : wDown, res.spatial ? arrowSize(w) : reachW).at;
    });
    bend.udl.bar.geometry.dispose();
    bend.udl.bar.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(barPts), 64, vs * 0.006, 8, false);
    bend.udl.bar.visible = bend.udl.handle.visible = isW;
    if (res.advanced) bend.udl.handle.visible = false;
    const hi = Math.round(udlFrac * 32);
    bend.udl.handle.position.copy(barPts[hi]);
    const midC = centre(udlFrac * L);
    bend.mid.set(midC.x, midC.y, 0);
    bend.tagW.visible = isW;
    bend.tagW.el.textContent = W === 0 ? 'Drag the bar ↕' : `w = ${perM(Math.abs(W))} ${wDown ? '↓' : '↑'}`;
    if (res.advanced) bend.tagW.el.textContent = `w(x) · total ${kN(res.spatial.total_w)}`;
    bend.tagW.pos.copy(barPts[hi]).add(new THREE.Vector3(0, wDown ? vs * 0.03 : -vs * 0.06, -sec.w / 2));

    // Parts the student has found stay highlighted and labelled on every level.
    const seen = progress.seen || {};
    const t = state.tasksOpen ? currentTask() : null;
    const asked = part => !!(t && t.find && t.find.includes(part));   // a find task is asking for this part
    bend.tagFixed.visible = !!seen.fixed || !asked('fixed');
    bend.wallMats.forEach(m => {
      m.emissive = new THREE.Color(seen.fixed ? css('--accent') : '#000000');
      m.emissiveIntensity = seen.fixed ? 0.35 : 0;
    });
    bend.wallEdges.material.color = new THREE.Color(seen.fixed ? css('--accent') : css('--wall-hatch'));
    bend.tipRing.visible = !!seen.free;
    bend.tipRing.position.set(tipC.x, tipC.y, 0);
    bend.tipRing.rotation.set(0, Math.PI / 2, 0);
    bend.tipRing.rotateOnWorldAxis(new THREE.Vector3(0, 0, 1), tipC.th);
    bend.tagFree.visible = !!seen.free || !asked('free');
    bend.tagFree.pos.set(tipC.x, tipC.y + sec.h / 2 + vs * 0.05, -sec.w / 2);

    // End moment: a curved arrow around the free end (+ = counter-clockwise).
    const M0 = res.M0 || 0, F = res.F || 0, zf = sec.w / 2 + vs * 0.02;
    const rCurl = Math.max(sec.w, sec.h) * 0.8 + vs * (0.03 + 0.04 * Math.abs(M0) / (res.limits.M || 1));
    bend.endCurl.visible = !!res.use_m && M0 !== 0;
    bend.endCurl.userData.set(rCurl, tipC.th, M0 > 0, new THREE.Vector3(tipC.x, tipC.y, zf));
    bend.tagM0.visible = !!res.use_m;
    bend.tagM0.el.textContent = M0 === 0 ? 'M₀ = 0' : `M₀ = ${kNm(Math.abs(M0))} ${M0 > 0 ? '↺' : '↻'}`;
    bend.tagM0.pos.set(tipC.x + vs * 0.02, tipC.y + rCurl + vs * 0.06, zf);
    // Axial force: an arrow along the rod at the free end, pulling outwards (+) or pushing in (−).
    const tx = Math.cos(tipC.th), ty = Math.sin(tipC.th);
    const aLen = vs * (0.06 + 0.14 * Math.abs(F) / (res.limits.F || 1)), aGap = vs * 0.02;
    const aHead = F > 0 ? aGap + aLen : aGap;
    bend.axialArrow.visible = !!res.use_f && F !== 0;
    bend.axialArrow.userData.set(aLen, true, new THREE.Vector3(tipC.x + tx * aHead, tipC.y + ty * aHead, 0),
      tipC.th + (F > 0 ? Math.PI / 2 : -Math.PI / 2));
    bend.tagF.visible = !!res.use_f;
    bend.tagF.el.textContent = F === 0 ? 'F = 0' : `F = ${kN(Math.abs(F))} ${F > 0 ? 'pull' : 'push'}`;
    bend.tagF.pos.set(tipC.x + tx * (aGap + aLen + vs * 0.1), tipC.y + ty * (aGap + aLen + vs * 0.1) - vs * 0.09, 0);

    // Tip movement labels
    const tipDown = tipC.y <= 0;
    const rodTip = res.rod ? res.rod.Ry.at(-1) : 0, linTipD = res.linear.deflection.at(-1);
    bend.tagDelta.visible = bent();
    bend.tagDelta.el.textContent = solidRod
      ? `Rod model: δ = ${numD(Math.abs(rodTip) * 1000)} ${unitLabel('deflection')}`
      : `${dual ? 'Simple theory: ' : ''}δ = ${numD(Math.abs(linTipD) * 1000)} ${unitLabel('deflection')}`;
    // Labels sit above their point, so for an upward bend they need a bigger lift.
    const dyRod = rod ? (tipDown ? -vs * 0.2 : -vs * 0.1) : (tipDown ? -vs * 0.05 : vs * 0.05);
    bend.tagDelta.pos.set(tipC.x + (rod ? -vs * 0.3 : vs * 0.05), tipC.y + dyRod, sec.w / 2 + vs * 0.05);
    const linTip = res.linear.deflection.at(-1);
    // Levels 6-7 give both tip deflections in the deviation badge, so the tip labels stay off there.
    bend.tagLin.visible = isRod(lv) && bent();
    if (dual) bend.tagDelta.visible = false;
    if (dual) {
      // The other model's tip, and how far apart the two free ends are.
      const otherTip = (solidRod ? linTipD : rodTip) * s;
      const dev = Math.abs(rodTip - linTipD) * 1000, pct = Math.abs(linTipD) > 1e-12 ? (rodTip - linTipD) / Math.abs(linTipD) * 100 : 0;
      bend.tagLin.el.textContent = `${solidRod ? 'Simple theory' : 'Rod model'}: δ = ${numD(Math.abs(solidRod ? linTipD : rodTip) * 1000)} ${unitLabel('deflection')}`;
      bend.tagLin.el.className = `tag ${solidRod ? 'lin' : 'rodtag'}`;
      // Both tip labels stacked beside the free end, on the side towards the wall, so they stay in view.
      const below = tipC.y <= 0 ? -1 : 1;
      bend.tagDelta.pos.set(tipC.x - vs * 0.3, Math.min(tipC.y, otherTip) + below * vs * 0.02 - (below < 0 ? vs * 0.04 : 0), sec.w / 2 + vs * 0.05);
      bend.tagLin.pos.set(tipC.x - vs * 0.3, Math.min(tipC.y, otherTip) + below * vs * 0.09 - (below < 0 ? vs * 0.04 : 0), sec.w / 2 + vs * 0.05);
      const devTxt = `${numD(dev)} ${unitLabel('deflection')}`;
      const pctTxt = Math.abs(pct) >= 0.01 ? num(Math.abs(pct)) : Math.abs(pct).toPrecision(2);
      devBadge.hidden = !bent();
      devBadge.innerHTML = `Rod vs simple theory: free ends <b>${devTxt}</b> apart (${pct >= 0 ? '+' : '−'}${pctTxt}% of δ)<br>
        <span class="rod">rod model δ = ${numD(Math.abs(rodTip) * 1000)} ${unitLabel('deflection')}</span> · <span class="lin">simple theory δ = ${numD(Math.abs(linTipD) * 1000)} ${unitLabel('deflection')}</span><br>
        <span class="lin">Solid beam: ${solidRod ? 'rod model' : 'simple theory'} · see-through: ${solidRod ? 'simple theory' : 'rod model'}</span>`;
    } else {
      bend.tagLin.el.className = 'tag lin';
      bend.tagLin.el.textContent = `Simple theory: δ = ${numD(Math.abs(linTip) * 1000)} ${unitLabel('deflection')}`;
      bend.tagLin.pos.set(L + vs * 0.14, linTip + (linTip <= 0 ? vs * 0.02 : -vs * 0.08), sec.w / 2 + vs * 0.05);
      devBadge.hidden = true;
    }

    // Level 4: name the dashed straight beam, on the side away from the bend.
    bend.tagStraight.visible = (isRod(lv) || (dual && res.big)) && bent();
    bend.tagStraight.pos.set(L * 0.2, (tipDown ? 1 : -1) * (sec.h / 2 + vs * 0.03) - (tipDown ? 0 : vs * 0.05), 0);

    updateCut();
    // The length dimension means nothing when looking along the beam, and sits under the cut in Level 3.
    bend.tagL.visible = bend.dimLine.visible = state.view !== 'side' && lv < 3;
    if (lv === 7) paintStress();

    const magnified = lv >= 1 && !rod && s > 1;
    const badge = $('#scaleBadge');
    badge.className = 'badge lpos' + (magnified ? ' magnified' : '');
    badge.textContent = magnified ? `Bend drawn ×${s.toLocaleString()} larger than real` : 'True scale: this is the real bend';
    badge.title = magnified ? `The real bend is ${s.toLocaleString()} times smaller. Tick "Draw the bend at true scale" below to see it.` : '';
    $('.note').textContent = `${VIEWS[state.view].label} view · ${state.units} units (${unitLabel('length')}, ${unitLabel('force')}, ${unitLabel('E')}) · Floor grid squares: ${numL(vs / 10)} ${unitLabel('length')}`;
    $('#matOut').textContent = `${materialInfo(good.material).label}, E = ${gpa(res.E)}`;

    updateReadouts();
    render();
  }

  // Level 3: place the cut, its shear arrows and moment curls, and the wall reactions.
  // --- Level 7: colour every vertex of the beam by the chosen stress (banded, like a contour plot)
  const DIVERGING = ['#2166ac', '#4393c3', '#92c5de', '#d1e5f0', '#f7f7f7', '#fddbc7', '#f4a582', '#d6604d', '#b2182b'];
  const SEQUENTIAL = ['#fff5eb', '#fee6ce', '#fdd0a2', '#fdae6b', '#fd8d3c', '#f16913', '#d94801', '#a63603', '#7f2704'];
  const STRESS_KINDS = {
    sigma: { name: 'Normal stress, σ', short: 'σ', signed: true },
    tau: { name: 'Shear stress, τ', short: 'τ', signed: true },
    vm: { name: 'von Mises stress', short: 'σᵥₘ', signed: false },
  };
  const stressKind = () => state.tab[7] || 'sigma';
  function ramp(stops, t) {
    const p = clamp(t, 0, 1) * (stops.length - 1), i = Math.min(Math.floor(p), stops.length - 2), f = p - i;
    const a = new THREE.Color(stops[i]), b = new THREE.Color(stops[i + 1]);
    return a.lerp(b, f);
  }
  // Colour for a stress value: 12 bands, so the picture reads like a contour plot.
  function stressColor(kind, v, max) {
    if (STRESS_KINDS[kind].signed) {
      const q = Math.round(clamp(v / max, -1, 1) * 6) / 6;
      return ramp(DIVERGING, 0.5 + 0.5 * q);
    }
    return ramp(SEQUENTIAL, Math.ceil(clamp(v / max, 0, 1) * 10) / 10);
  }
  // Largest stress in the given fields (by default the ones on screen), so every view shares one scale.
  function fieldMax(kind, fields = shownModels().map(fieldOf).filter(Boolean)) {
    let m = 0;
    fields.forEach(f => f[kind].forEach(r => r.forEach(v => { m = Math.max(m, Math.abs(v)); })));
    // Round up to a tidy number close to the peak, so the colours use the whole scale.
    m = Math.max(m, 1e3);
    const p = 10 ** Math.floor(Math.log10(m));
    return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(k => k * p >= m * 0.999) * p;
  }
  function fieldAt(kind, x, y, f = res.field) {
    const nx = f.xs.length, ny = f.ys.length;
    const tx = clamp((x - f.xs[0]) / (f.xs[nx - 1] - f.xs[0]) * (nx - 1), 0, nx - 1);
    const ty = clamp((y - f.ys[0]) / (f.ys[ny - 1] - f.ys[0]) * (ny - 1), 0, ny - 1);
    const i = Math.min(Math.floor(tx), nx - 2), j = Math.min(Math.floor(ty), ny - 2), fx = tx - i, fy = ty - j;
    const g = f[kind];
    return (g[i][j] * (1 - fx) + g[i + 1][j] * fx) * (1 - fy) + (g[i][j + 1] * (1 - fx) + g[i + 1][j + 1] * fx) * fy;
  }
  function paintStress() {
    if (!res.field || !bend.geo.attributes.color) return;
    // The 3D beam is painted with the chosen model (simple theory when comparing both).
    const mdl = primaryModel(), field = fieldOf(mdl);
    const kind = stressKind(), max = fieldMax(kind), off = res.stress.cy_off;
    const col = bend.geo.attributes.color, base = bend.base;
    for (let i = 0; i < col.count; i++) {
      const c = stressColor(kind, fieldAt(kind, clamp(base[3 * i], 0, res.L), base[3 * i + 1] - off, field), max);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    const k = STRESS_KINDS[kind], mpa = max / 1e6;
    $('#cbarTitle').textContent = `${k.name} (${unitLabel('stress')}) · ${MODEL_NAMES[mdl]}`;
    const stops = k.signed ? DIVERGING : SEQUENTIAL;
    $('#cbarRamp').style.background = `linear-gradient(90deg, ${stops.join(', ')})`;
    $('#cbarLo').textContent = k.signed ? `−${numS(mpa)}` : '0';
    $('#cbarMid').textContent = k.signed ? '0' : numS(mpa / 2);
    $('#cbarHi').textContent = numS(mpa);
  }

  function updateCut() {
    const { cut, sec, vs } = bend;
    const on = res.level === 3, pointMode = res.level === 6, L = res.L;
    const xc = state.cut * L, c = bend.centre(xc);
    const V = linAt('shear', xc), M = linAt('moment', xc);
    const Vmax = res.ref.V || 1, Mmax = res.ref.M || 1;
    const R = res.linear.shear[0], Mwall = res.linear.moment[0];   // what the wall provides
    const zf = sec.w / 2 + vs * 0.02;
    const gap = vs * 0.022;
    const lenFor = v => vs * (0.05 + 0.12 * Math.abs(v) / Vmax);
    const vLen = lenFor(V);
    const r = Math.max(sec.h * 0.75, vs * 0.03) + vs * 0.03 * Math.abs(M) / Mmax;
    const showV = on && Math.abs(V) > 0.002 * Vmax, showM = on && Math.abs(M) > 0.004 * Mmax;

    cut.group.visible = cut.handle.visible = on || pointMode;
    // Level 6: the chosen point on the cut face, where Mohr's circle is drawn for.
    const pm = pointMode && res.mohr ? mohrOf(primaryModel()) : null;
    cut.point.visible = bend.tagPt.visible = !!pm;
    cut.elem.visible = cut.elemAxis.visible = !!pm;
    cut.elemArc.visible = bend.tagTh.visible = !!pm && Math.abs(pm.theta) >= 0.5;
    if (pm) {
      // Same height through the section as the beam's own vertices (from the bounding-box centre).
      const yb = pm.y + res.stress.cy_off;
      const px = c.x - yb * Math.sin(c.th), py = c.y + yb * Math.cos(c.th), pz = sec.w / 2 + vs * 0.01;
      cut.point.position.set(px, py, pz);
      bend.tagPt.el.textContent = `Point · σ₁ = ${numS(pm.sigma1 / 1e6)} ${unitLabel('stress')} (${MODEL_NAMES[primaryModel()].toLowerCase()})`;
      bend.tagPt.pos.set(px, c.y - sec.h / 2 - vs * 0.1, pz);
      // The little stress element at the point, turned by θ from the beam's axis, with the angle marked.
      const th = pm.theta * Math.PI / 180, e = cut.elemSize, zE = pz + vs * 0.002;
      cut.elem.position.set(px, py, zE);
      cut.elem.rotation.z = c.th + th;
      cut.elemAxis.position.set(px, py, zE);
      cut.elemAxis.rotation.z = c.th;
      const rA = e * 1.75, arcPts = Array.from({ length: 25 }, (_, i) => {
        const a = c.th + th * i / 24;
        return new THREE.Vector3(px + rA * Math.cos(a), py + rA * Math.sin(a), zE);
      });
      cut.elemArc.geometry.dispose();
      cut.elemArc.geometry = new THREE.BufferGeometry().setFromPoints(arcPts);
      const am = c.th + th / 2, rT = rA + vs * 0.03;
      bend.tagTh.el.textContent = `θ = ${num(pm.theta)}°`;
      bend.tagTh.pos.set(px + rT * Math.cos(am), py + rT * Math.sin(am) + vs * 0.012, zE);
    }
    cut.group.position.set(c.x, c.y, 0);
    cut.group.rotation.z = c.th;
    cut.handle.position.set(c.x, c.y + cut.size / 2, 0);

    // Shear: the piece towards the wall is pushed one way, the free-end piece the other.
    const up = V >= 0;   // with downward loads the free-end piece is held up at the cut
    const ccw = M <= 0;  // hogging: counter-clockwise on the free-end piece
    cut.shearR.visible = cut.shearL.visible = showV;
    cut.shearR.userData.set(vLen, !up, new THREE.Vector3(c.x + gap, c.y + (up ? 1 : -1) * vLen / 2, zf));
    cut.shearL.userData.set(vLen, up, new THREE.Vector3(c.x - gap, c.y + (up ? -1 : 1) * vLen / 2, zf));
    cut.curlR.visible = cut.curlL.visible = showM;
    cut.curlR.userData.set(r, 0, ccw, new THREE.Vector3(c.x + gap + r * 0.45, c.y, zf));
    cut.curlL.userData.set(r, Math.PI, !ccw, new THREE.Vector3(c.x - gap - r * 0.45, c.y, zf));
    // Wall reactions: the force R = V(0) and moment |M(0)| holding the whole beam.
    const xr = vs * 0.035, rUp = R >= 0;
    const rWall = Math.max(sec.h * 0.75, vs * 0.03) + vs * 0.03 * Math.abs(Mwall) / Mmax;
    cut.react.visible = on && Math.abs(R) > 0.002 * Vmax;
    cut.curlWall.visible = on && Math.abs(Mwall) > 0.004 * Mmax;
    cut.react.userData.set(lenFor(R), !rUp, new THREE.Vector3(xr, bend.centre(xr).y + (rUp ? -1 : 1) * sec.h / 2, zf));
    cut.curlWall.userData.set(rWall * 1.15, 0, Mwall <= 0, new THREE.Vector3(vs * 0.01, 0, zf));

    const { tagV, tagM, tagR } = bend;
    tagV.visible = showV;
    tagV.el.textContent = `V = ${kN(V)}`;
    tagV.pos.set(c.x + gap + vs * 0.06, c.y + vLen / 2 + vs * 0.02, zf);
    tagM.visible = on;
    tagM.el.textContent = `M = ${kNm(M)}`;
    tagM.pos.set(c.x, c.y - r - vs * 0.07, zf);
    tagR.visible = on && loaded();
    tagR.el.textContent = `Wall: R = ${kN(Math.abs(R))} ${rUp ? '↑' : '↓'}, M = ${kNm(Math.abs(Mwall))}`;
    tagR.pos.set(0, -rWall * 1.15 - vs * 0.09, zf);
  }

  function fitCamera() {
    if (!frame) return;
    const w = view.clientWidth, h = view.clientHeight;
    renderer.setSize(w, h);
    const target = frame.min.clone().add(frame.max).multiplyScalar(0.5);
    const v = VIEWS[state.view];
    camera.position.copy(target).addScaledVector(v.dir, frame.vs * 20);
    camera.up.copy(v.up);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    // Project the frame's corners into camera space and fit them into the free area.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [frame.min.x, frame.max.x])
      for (const y of [frame.min.y, frame.max.y])
        for (const z of [frame.min.z, frame.max.z]) {
          const p = new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse);
          x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
          y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
        }
    const inset = freeArea(w, h);
    const k = 1.04 * Math.max((x1 - x0) / (w - inset.l - inset.r), (y1 - y0) / (h - inset.t - inset.b)) / state.zoom;
    const left = (x0 + x1) / 2 - (inset.l + (w - inset.l - inset.r) / 2) * k;
    const top = (y0 + y1) / 2 + (inset.t + (h - inset.t - inset.b) / 2) * k;
    Object.assign(camera, { left, right: left + w * k, top, bottom: top - h * k, near: frame.vs, far: frame.vs * 60 });
    camera.updateProjectionMatrix();
    $('#zoomValue').textContent = `${Math.round(state.zoom * 100)}%`;
    $('#zoomOut').disabled = state.zoom <= 0.1;
    $('#zoomIn').disabled = state.zoom >= 5;
    drawTriad();
  }

  function setZoom(value) {
    if (!frame) return;
    const zoom = clamp(value, 0.1, 5);
    if (zoom === state.zoom) return;
    remember();
    state.zoom = zoom;
    fitCamera();
    render();
  }
  $('#zoomOut').addEventListener('click', () => setZoom(state.zoom / 1.25));
  $('#zoomIn').addEventListener('click', () => setZoom(state.zoom * 1.25));

  // Reserve room for view controls and scene labels. Load controls are below
  // the visualizer, so they no longer need space inside the camera frame.
  function freeArea(w, h) {
    const t = Math.max(116, $('#viewbar').offsetHeight + 70);                               // view bar + scale badge
    const b = 80;                                // zoom controls and bottom scene labels
    const side = w < 700 ? 56 : 24;              // narrow views: room for the labels at the ends
    return { l: side, r: side, t: Math.min(t, h * 0.3), b: Math.min(b, h * 0.35) };
  }

  function render() {
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, camera);
    const w = view.clientWidth, h = view.clientHeight;
    for (const t of tags) {
      t.el.style.display = t.visible ? '' : 'none';
      const p = t.pos.clone().project(camera);
      t.el.style.left = `${((p.x + 1) / 2) * w}px`;
      t.el.style.top = `${((1 - p.y) / 2) * h - 6}px`;
    }
    syncSceneComments();
  }

  // Small axis triad so students can see which way x, y, z point.
  function drawTriad() {
    const svg = $('#triad');
    const axes = [
      ['x', new THREE.Vector3(1, 0, 0), 'along beam', '#c9776b'],
      ['y', new THREE.Vector3(0, 1, 0), 'up', '#6f9f78'],
      ['z', new THREE.Vector3(0, 0, 1), 'sideways', '#6f8fb3'],
    ];
    const c = 55, s = 32;
    svg.setAttribute('viewBox', '0 0 110 110');
    svg.innerHTML = axes.map(([n, v, word, col]) => {
      const d = v.clone().transformDirection(camera.matrixWorldInverse);
      const ex = c + d.x * s, ey = c - d.y * s, lx = c + d.x * (s + 12), ly = c - d.y * (s + 12);
      return `<line x1="${c}" y1="${c}" x2="${ex}" y2="${ey}" stroke="${col}" stroke-width="2.5" stroke-linecap="round"/>
              <text x="${lx}" y="${ly}" fill="${col}" style="font-size:calc(14px * var(--font-scale))" font-weight="700" text-anchor="middle" dominant-baseline="middle">${n}</text>
              <title>${n}: ${word}</title>`;
    }).join('');
  }

  // ---------------------------------------------------------------------------
  // Cross-section card and slenderness note
  // ---------------------------------------------------------------------------
  // Measurement anchors use the same centred coordinates as the section outline.
  function sectionDimensions(kind, d) {
    const marks = [];
    const add = (key, a, b, side) => marks.push({key, a, b, side});
    if (kind === 'circle' || kind === 'tube') {
      const r = kind === 'circle' ? d.r : d.R, q = Math.SQRT1_2;
      add(kind === 'circle' ? 'r' : 'R', [0, 0], [-r*q, r*q], 'left');
      if (kind === 'tube') add('t', [(r-d.t)*q, (r-d.t)*q], [r*q, r*q], 'top');
      return marks;
    }
    const w = kind === 'square' ? d.a : d.b, h = kind === 'square' ? d.a : d.h;
    add(kind === 'square' ? 'a' : 'b', [-w/2, -h/2], [w/2, -h/2], 'bottom');
    if (kind !== 'square') add('h', [w/2, -h/2], [w/2, h/2], 'right');
    if (kind === 'box') add('t', [w/4, h/2-d.t], [w/4, h/2], 'top');
    if (['ibeam', 'tsection', 'channel'].includes(kind)) {
      const x = kind === 'channel' ? -w/2 : -d.tw/2;
      const y = kind === 'tsection' ? -h/4 : 0;
      add('tw', [x, y], [x+d.tw, y], 'left');
      add('tf', [w/3, h/2-d.tf], [w/3, h/2], 'top');
    }
    if (kind === 'angle') add('t', [-w/2, 0], [-w/2+d.t, 0], 'left');
    return marks;
  }

  function sectionDimensionMarkup(sec, kind, dims, fs, off) {
    const col = css('--dim'), halo = css('--surface');
    const line = (a, b, extra='') => `<line x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" stroke="${col}" stroke-width="1" vector-effect="non-scaling-stroke" ${extra}/>`;
    return sectionDimensions(kind, dims).map(({key, a, b, side}) => {
      let p=a, q=b, label, anchor='middle', rotate='';
      let guides='';
      if (side === 'bottom') {
        p=[a[0], -sec.h/2-off]; q=[b[0], p[1]];
        label=[0,p[1]-fs]; guides=line(a,p)+line(b,q);
      } else if (side === 'right') {
        p=[sec.w/2+off,a[1]]; q=[p[0],b[1]];
        label=[p[0]+fs,0]; guides=line(a,p)+line(b,q);
        rotate=`transform="rotate(-90 ${label[0]} ${-label[1]})"`;
      } else {
        const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        label=side==='left'?[-sec.w/2-off,mid[1]]:[0,sec.h/2+off+fs*.4];
        anchor=side==='left'?'end':'middle';
        guides=line(mid,label,'stroke-dasharray="3 2"');
      }
      const dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);
      const tick=[-dy/len*fs*.23,dx/len*fs*.23];
      const ticks=[p,q].map(v=>line([v[0]-tick[0],v[1]-tick[1]],[v[0]+tick[0],v[1]+tick[1]])).join('');
      return `<g data-dimension="${key}">${guides}${line(p,q)}${ticks}
        <text x="${label[0]}" y="${-label[1]}" ${rotate} text-anchor="${anchor}" dominant-baseline="middle"
          style="font-size:calc(${fs}px * var(--font-scale));paint-order:stroke;stroke:${halo};stroke-width:${fs*.3}px;stroke-linejoin:round" fill="${col}">${key} = ${numL(dims[key])} ${unitLabel('length')}</text></g>`;
    }).join('');
  }

  function drawSectionPreview() {
    const sec = centredSection();
    const m = Math.max(sec.w, sec.h), pad = m * 0.85;
    const svg = $('#secSvg');
    svg.setAttribute('viewBox', `${-sec.w / 2 - pad} ${-sec.h / 2 - pad} ${sec.w + 2 * pad} ${sec.h + 2 * pad}`);
    const path = pts => 'M' + pts.map(([u, v]) => `${u},${-v}`).join('L') + 'Z';
    const sw = svg.clientWidth || 300, sh = svg.clientHeight || 200;
    const pxPerM = Math.min(sw / (sec.w + 2 * pad), sh / (sec.h + 2 * pad));
    const fs = 13 / pxPerM, off = m * 0.16;
    svg.innerHTML = `
      <path d="${[sec.outer, ...sec.holes].map(path).join(' ')}" fill-rule="evenodd"
            fill="${MATERIAL_COLORS[good.material]}" stroke="${css('--beam-edge')}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
      ${sectionDimensionMarkup(sec, good.section, good.dims, fs, off)}`;
    $('#secSvg').setAttribute('aria-label', `${sectionInfo(good.section).label}, with labelled section dimensions`);
    $('#sectionDimensionLegend').innerHTML = sectionInfo(good.section).dims.map(d =>
      `<div><dt>${d.key}</dt><dd>${d.label.replace(new RegExp(' ' + d.key + '$'), '')}</dd></div>`).join('');
    $('#secTitle').textContent = sectionInfo(good.section).label;
    $('#areaOut').innerHTML = `${sci(shown(res.section.area, 'area'))} ${unitLabel('area')}`;
    $('#inertiaOut').textContent = `${sci(shown(res.section.I, 'inertia'))} ${unitLabel('inertia')}`;
  }

  function updateSlenderness() {
    const sec = centredSection();
    const ratio = res.L / Math.max(sec.w, sec.h);
    const el = $('#slender');
    el.className = 'pill l0 ' + (ratio >= 10 ? 'ok' : ratio >= 4 ? '' : 'warn');
    el.textContent = ratio >= 10
      ? `The beam is ${Math.round(ratio)}× longer than it is wide or tall: long and slender, like a real beam.`
      : ratio >= 4
        ? `The beam is only ${ratio.toFixed(1)}× longer than its section. That's short and stubby for a beam.`
        : `The beam is only ${ratio.toFixed(1)}× longer than its section. That's more of a block than a beam!`;
  }

  // ---------------------------------------------------------------------------
  // Readouts and plots
  // ---------------------------------------------------------------------------
  // The level's key result, shown large at the top right of the 3D view.
  let srTimer = null;
  function updateResultCard() {
    const lv = res.level, L = res.L;
    const card = $('#resultCard');
    card.classList.toggle('at-rest', lv === 0 || !loaded());
    if (lv === 0) {
      $('#resultLabel').textContent = 'Your beam\'s stiffness';
      $('#resultValue').textContent = state.units === 'MKS' ? `EI = ${num(res.EI / 1000)} kN·m²`
        : `EI = ${num(res.EI / (factor('force') * factor('length') ** 2))} ${unitLabel('force')}·${unitLabel('length')}²`;
      $('#resultSub').textContent = `E = ${gpa(res.E)} (material) × I = ${sci(shown(res.section.I, 'inertia'))} ${unitLabel('inertia')} (shape)`;
      announce();
      return;
    }
    const tipMm = res.linear.deflection.at(-1) * 1000;
    let label, value, sub;
    if (lv === 6 && res.mohr) {
      const mdl = primaryModel(), m = mohrOf(mdl);
      label = `Stress at selected point · ${MODEL_NAMES[mdl]}`;
      value = `σ₁ = ${numS(m.sigma1 / 1e6)} ${unitLabel('stress')}`;
      sub = `σ₂ = ${numS(m.sigma2 / 1e6)} ${unitLabel('stress')} · τmax = ${numS(m.tau_max / 1e6)} ${unitLabel('stress')}`;
      if (res.mohr_rod) sub += ` · Rod model: σ₁ = ${numS(res.mohr_rod.sigma1 / 1e6)} ${unitLabel('stress')}`;
    } else if (lv === 7 && res.field) {
      const mdl = primaryModel(), kind = stressKind(), g = fieldOf(mdl)[kind];
      let best = { v: 0, i: 0, j: 0 };
      // Ties (top and bottom equal): prefer the tension side.
      g.forEach((row, i) => row.forEach((v, j) => {
        if (Math.abs(v) > Math.abs(best.v) * 1.001 || (v > 0 && Math.abs(v) >= Math.abs(best.v) * 0.999)) best = { v, i, j };
      }));
      const y = res.field.ys[best.j], where = y > 0.001 * res.L ? 'top' : y < -0.001 * res.L ? 'bottom' : 'middle';
      label = `Largest ${STRESS_KINDS[kind].name.toLowerCase()} · ${MODEL_NAMES[mdl]}`;
      value = `${numS(Math.abs(best.v) / 1e6)} ${unitLabel('stress')}`;
      sub = `at x = ${numL(res.field.xs[best.i])} ${unitLabel('length')}, ${where} of the section`
        + (kind === 'sigma' ? ` (${best.v > 0 ? 'tension' : 'compression'})` : '');
      if (res.field_rod) {
        const peak = Math.max(...res.field_rod[kind].map(r => Math.max(...r.map(Math.abs))));
        sub += ` · Rod model: ${numS(peak / 1e6)} ${unitLabel('stress')}`;
      }
    } else if (isRod(lv)) {
      const rodMm = res.rod.Ry.at(-1) * 1000;
      label = 'Free end moves (rod model)';
      value = `${numD(Math.abs(rodMm))} ${unitLabel('deflection')} ${dirArrow(rodMm)}`;
      sub = `Simple theory: ${numD(Math.abs(tipMm))} ${unitLabel('deflection')} · moves in ${numD((L - res.rod.Rx.at(-1)) * 1000)} ${unitLabel('deflection')}`;
    } else if (lv === 3) {
      const xc = state.cut * L;
      label = `At the cut, x = ${numL(xc)} ${unitLabel('length')}`;
      value = `M = ${kNm(linAt('moment', xc))}`;
      sub = `V = ${kN(linAt('shear', xc))} · at the wall M = ${kNm(res.linear.moment[0])}`;
    } else {
      label = 'Free end moves';
      value = `${numD(Math.abs(tipMm))} ${unitLabel('deflection')} ${dirArrow(tipMm)}`;
      sub = lv === 1 ? `with P = ${kN(Math.abs(res.P))} ${dirArrow(-res.P)}`
        : `with w = ${perM(Math.abs(res.w))} ${dirArrow(-res.w)} (total ${kN(Math.abs(res.w * L))})`;
    }
    if (!loaded() && lv < 6) {
      value = lv === 3 ? 'M = 0' : `0 ${unitLabel('deflection')}`;
      sub = res.use_m || res.use_f ? 'Use the sliders under the 3D view'
        : res.use_w && !res.use_p ? 'Drag the orange bar to load the beam' : 'Drag the orange handle to push the beam';
    }
    $('#resultLabel').textContent = label;
    $('#resultValue').textContent = value;
    $('#resultSub').textContent = sub;
    announce();
  }
  // Screen readers hear the result once it settles, not on every animation frame.
  function announce() {
    clearTimeout(srTimer);
    srTimer = setTimeout(() => {
      $('#srLive').textContent = `${$('#resultLabel').textContent}: ${$('#resultValue').textContent}. ${$('#resultSub').textContent}`;
    }, 700);
  }

  function updateReadouts() {
    const lv = res.level;
    updateResultCard();
    if (lv === 6) drawMohrPanels(); else if (lv === 7) drawStressMap();
    else if (isRod(lv)) drawRodCompare(); else if (lv === 3) drawDiagrams(); else drawPlot();
    const iOut = $('#Iout'), eOut = $('#Eout');
    if (iOut) iOut.textContent = res.spatial
      ? `${sci(shown(Math.min(...res.spatial.I), 'inertia'))} – ${sci(shown(Math.max(...res.spatial.I), 'inertia'))} ${unitLabel('inertia')}`
      : `${sci(shown(res.section.I, 'inertia'))} ${unitLabel('inertia')}`;
    if (eOut) eOut.textContent = gpa(res.E);
    if (lv < 1) return;
    const L = res.L, P = res.P, W = res.w;
    const tipMm = res.linear.deflection.at(-1) * 1000;
    $('#totalOut').innerHTML = `total <b>${kN(Math.abs(W * L))}</b>`;
    if (!loaded()) {
      $('#headline').innerHTML = 'No load: the beam stays <b>straight</b>.';
    } else if (isRod(lv)) {
      const rodMm = res.rod.Ry.at(-1) * 1000, inMm = (L - res.rod.Rx.at(-1)) * 1000;
      const more = Math.abs(rodMm) > 1e-9 ? Math.round((Math.abs(tipMm) / Math.abs(rodMm) - 1) * 100) : 0;
      $('#headline').innerHTML = `Rod model: the free end moves ${rodMm < 0 ? 'down' : 'up'} <b>${numD(Math.abs(rodMm))} ${unitLabel('deflection')}</b>
        and in <b>${numD(inMm)} ${unitLabel('deflection')}</b>. Simple theory says ${numD(Math.abs(tipMm))} ${unitLabel('deflection')} (${more >= 0 ? '+' : ''}${more}%).`;
    } else {
      $('#headline').innerHTML = `The free end moves ${tipMm < 0 ? 'down' : 'up'} by <b>${numD(Math.abs(tipMm))} ${unitLabel('deflection')}</b>`;
    }
    const ratio = Math.abs(tipMm / 1000) / L;
    $('#bigNote').hidden = !(lv >= 6 && res.big);
    $('#bigBend').textContent = !isRod(lv) && lv < 6 && ratio > 0.1
      ? `⚠ That's a big bend (${Math.round(ratio * 100)}% of the length). The simple formula is only accurate for small bends. Level 4 shows why.`
      : '';
  }

  // Every plot uses the same frame: a light plot area with a border, major grid lines
  // both ways, darker zero axes, tick marks, tick labels and a title on each axis.
  const FRAME = { l: 68, r: 22, t: 14, b: 54 };
  function chartFrame({ w, h, xTicks, yTicks, sx, sy, fx = num, fy = num, xTitle, yTitle, xZero = true }) {
    const ax = axisUnits(xTitle, fx), ay = axisUnits(yTitle, fy);
    xTitle = ax.title; fx = ax.format; yTitle = ay.title; fy = ay.format;
    const { l, r, t, b } = FRAME, x0 = l, x1 = w - r, y0 = t, y1 = h - b;
    const ink = css('--muted'), grid = css('--grid'), axis = css('--axis');
    const inside = (v, a, c) => v >= Math.min(a, c) - 0.5 && v <= Math.max(a, c) + 0.5;
    const yz = sy(0), xz = sx(0);
    return `
      <rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="${css('--plot-bg')}"/>
      ${xTicks.map(x => `<line x1="${sx(x)}" x2="${sx(x)}" y1="${y0}" y2="${y1}" stroke="${grid}" stroke-width="1"/>`).join('')}
      ${yTicks.map(v => `<line x1="${x0}" x2="${x1}" y1="${sy(v)}" y2="${sy(v)}" stroke="${grid}" stroke-width="1"/>`).join('')}
      ${inside(yz, y0, y1) ? `<line x1="${x0}" x2="${x1}" y1="${yz}" y2="${yz}" stroke="${ink}" stroke-width="1.5"/>` : ''}
      ${xZero && inside(xz, x0, x1) ? `<line x1="${xz}" x2="${xz}" y1="${y0}" y2="${y1}" stroke="${ink}" stroke-width="1.5"/>` : ''}
      <rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="none" stroke="${axis}" stroke-width="1.25"/>
      ${xTicks.map(x => `<line x1="${sx(x)}" x2="${sx(x)}" y1="${y1}" y2="${y1 + 5}" stroke="${axis}" stroke-width="1.25"/>
        <text x="${sx(x)}" y="${y1 + 20}" style="font-size:calc(14px * var(--font-scale))" fill="${ink}" text-anchor="middle">${fx(x)}</text>`).join('')}
      ${yTicks.map(v => `<line x1="${x0 - 5}" x2="${x0}" y1="${sy(v)}" y2="${sy(v)}" stroke="${axis}" stroke-width="1.25"/>
        <text x="${x0 - 6}" y="${sy(v)}" style="font-size:calc(14px * var(--font-scale))" fill="${ink}" text-anchor="end" dominant-baseline="middle">${fy(v)}</text>`).join('')}
      <text x="${(x0 + x1) / 2}" y="${h - 6}" style="font-size:calc(15px * var(--font-scale))" font-weight="600" fill="${ink}" text-anchor="middle">${xTitle}</text>
      <text x="12" y="${(y0 + y1) / 2}" style="font-size:calc(15px * var(--font-scale))" font-weight="600" fill="${ink}" text-anchor="middle"
            transform="rotate(-90 12 ${(y0 + y1) / 2})">${yTitle}</text>`;
  }

  // Levels 0-2: deflection along the beam.
  const PLOT = { w: 400, h: 300, l: FRAME.l, r: FRAME.r, t: FRAME.t, b: FRAME.b }; // w, h follow the card's size
  let plotData = null;
  function drawPlot() {
    const svgEl = $('#plotSvg');
    PLOT.w = Math.max(svgEl.clientWidth, 220);
    PLOT.h = Math.max(svgEl.clientHeight, 160);
    svgEl.setAttribute('viewBox', `0 0 ${PLOT.w} ${PLOT.h}`);
    const L = res.L;
    // Fixed scale (the tip deflection at the level's largest load) so the curve visibly grows with the load.
    const step = niceCeil((res.ref.tip * 1000) / 4);
    const [y0, y1] = res.advanced ? [-4 * step, 4 * step]
      : res.P + res.w >= 0 ? [-4 * step, 0] : [0, 4 * step];
    const sx = x => PLOT.l + (x / L) * (PLOT.w - PLOT.l - PLOT.r);
    const sy = v => PLOT.t + ((y1 - v) / (y1 - y0)) * (PLOT.h - PLOT.t - PLOT.b);
    const xs = res.linear.x, ws = res.linear.deflection.map(v => v * 1000);
    plotData = { sx, sy, L };
    const ink = css('--muted'), line = css('--deflect');
    const yTicks = Array.from({ length: 5 }, (_, i) => y0 + (i / 4) * (y1 - y0));
    const xTicks = [0, L / 4, L / 2, (3 * L) / 4, L];
    const tipX = sx(L), tipY = sy(ws.at(-1));
    svgEl.innerHTML = `
      ${chartFrame({ w: PLOT.w, h: PLOT.h, xTicks, yTicks, sx, sy, xTitle: 'Position along the beam, x (m)', yTitle: 'Deflection, δ (mm)' })}
      <path d="${xs.map((x, i) => `${i ? 'L' : 'M'}${sx(x)},${sy(ws[i])}`).join('')}" fill="none"
            stroke="${line}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${tipX}" cy="${tipY}" r="4.5" fill="${line}" stroke="${css('--panel')}" stroke-width="2"/>
      ${loaded() ? `<text x="${tipX - 10}" y="${tipY + (res.P + res.w > 0 ? 22 : -12)}" style="font-size:calc(14px * var(--font-scale))" font-weight="600" fill="${css('--text')}" text-anchor="end">tip ${numD(ws.at(-1))} ${unitLabel('deflection')}</text>` : ''}
      <g id="plotHover" style="display:none">
        <line id="phLine" y1="${PLOT.t}" y2="${PLOT.h - PLOT.b}" stroke="${ink}" stroke-width="1" stroke-dasharray="3 3"/>
        <circle id="phDot" r="4.5" fill="${line}" stroke="${css('--panel')}" stroke-width="2"/>
      </g>
      <rect x="${PLOT.l}" y="${PLOT.t}" width="${PLOT.w - PLOT.l - PLOT.r}" height="${PLOT.h - PLOT.t - PLOT.b}" fill="transparent" id="phHit"/>`;
  }
  $('#plotSvg').addEventListener('pointermove', e => {
    if (!plotData || e.target.id !== 'phHit') return hidePlotHover();
    const svg = $('#plotSvg'), r = svg.getBoundingClientRect(), k = PLOT.w / r.width;
    const { sx, sy, L } = plotData;
    const x = clamp((((e.clientX - r.left) * k - PLOT.l) / (PLOT.w - PLOT.l - PLOT.r)) * L, 0, L);
    const v = linAt('deflection', x) * 1000;
    $('#plotHover').style.display = '';
    $('#phLine').setAttribute('x1', sx(x)); $('#phLine').setAttribute('x2', sx(x));
    $('#phDot').setAttribute('cx', sx(x)); $('#phDot').setAttribute('cy', sy(v));
    const tip = $('#plotTip'), card = $('#plotCard').getBoundingClientRect();
    tip.innerHTML = `x = ${numL(x)} ${unitLabel('length')}<br>deflection = <b>${numD(v)} ${unitLabel('deflection')}</b>`;
    tip.style.display = 'block';
    tip.style.left = `${Math.min(r.left - card.left + sx(x) / k + 10, card.width - tip.offsetWidth - 6)}px`;
    tip.style.top = `${r.top - card.top + sy(v) / k - tip.offsetHeight - 10}px`;
  });
  function hidePlotHover() {
    const g = $('#plotHover');
    if (g) g.style.display = 'none';
    $('#plotTip').style.display = 'none';
  }
  $('#plotSvg').addEventListener('pointerleave', hidePlotHover);

  // Level 3: shear force, bending moment and deflection, linked to the cut.
  const DIAG = FRAME;
  const diagState = { hover: null };
  function drawDiagrams() {
    const L = res.L, xc = state.cut * L, lin = res.linear;
    const at = key => x => linAt(key, x);
    const defMm = x => linAt('deflection', x) * 1000;
    $('#cutOut').innerHTML = `At the cut, x = <b>${numL(xc)} ${unitLabel('length')}</b>: V = <b>${kN(linAt('shear', xc))}</b>,
      M = <b>${kNm(linAt('moment', xc))}</b>, δ = <b>${numD(defMm(xc))} ${unitLabel('deflection')}</b>.
      At the wall, M = <b>${kNm(lin.moment[0])}</b>.`;
    $('#cutX').textContent = `x = ${numL(xc)} ${unitLabel('length')}`;
    // Shear steps up at the wall, runs straight (sloping under a UDL) and steps down at the tip.
    const vPts = [[0, 0], ...lin.x.map((x, i) => [x, lin.shear[i]]), [L, 0]];
    const mPts = [[0, 0], ...lin.x.map((x, i) => [x, lin.moment[i]])];
    const dPts = lin.x.map((x, i) => [x, lin.deflection[i] * 1000]);
    drawDiagram($('#sfdSvg'), { pts: vPts, at: at('shear'), max: res.ref.V, sign: sideOf(vPts, 1),
      color: css('--shear'), unit: 'N', yTitle: 'Shear force, V (N)' });
    drawDiagram($('#bmdSvg'), { pts: mPts, at: at('moment'), max: res.ref.M, sign: sideOf(mPts, -1),
      color: css('--moment'), unit: 'N·m', yTitle: 'Moment, M (N·m)' });
    drawDiagram($('#defSvg'), { pts: dPts, at: defMm, max: res.ref.tip * 1000, sign: sideOf(dPts, -1),
      color: css('--deflect'), unit: 'mm', yTitle: 'Deflection, δ (mm)', open: true });
  }
  // Which side of zero a diagram falls on: 1, −1, or 0 when it crosses zero (use both sides).
  function sideOf(pts, fallback) {
    const vals = pts.map(p => p[1]), eps = 1e-9;
    const hasPos = vals.some(v => v > eps), hasNeg = vals.some(v => v < -eps);
    return hasPos && hasNeg ? 0 : hasPos ? 1 : hasNeg ? -1 : fallback;
  }
  function drawDiagram(svgEl, { pts, at, max, sign, color, unit, yTitle, open }) {
    const w = Math.max(svgEl.clientWidth, 220), h = Math.max(svgEl.clientHeight, 90);
    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const L = res.L, top = niceCeil(max || 1);   // fixed scale, so the diagram grows with the load
    const b = DIAG.b;
    const sx = x => DIAG.l + (x / L) * (w - DIAG.l - DIAG.r);
    const hiV = sign > 0 ? top : sign < 0 ? top * 0.12 : top, loV = sign > 0 ? -top * 0.12 : -top;
    const sy = v => DIAG.t + ((hiV - v) / (hiV - loV)) * (h - DIAG.t - b);
    const display = axisUnits(`(${unit})`, num);
    const shownUnit = display.title.slice(1, -1);
    svgEl._map = { sx, sy, at, w, unit: shownUnit, format: display.format };
    const ink = css('--muted'), grid = css('--grid');
    const ticks = sign > 0 ? [0, top / 4, top / 2, (3 * top) / 4, top]
      : sign < 0 ? [-top, (-3 * top) / 4, -top / 2, -top / 4, 0] : [-top, -top / 2, 0, top / 2, top];
    const xs = [0, L / 4, L / 2, (3 * L) / 4, L];
    const xc = state.cut * L, vc = at(xc);
    const line = pts.map(([x, v], i) => `${i ? 'L' : 'M'}${sx(x)},${sy(v)}`).join('');
    svgEl.innerHTML = `
      ${chartFrame({ w, h, xTicks: xs, yTicks: ticks, sx, sy, xTitle: 'Position along the beam, x (m)', yTitle })}
      ${open ? '' : `<path d="${line}Z" fill="${color}" fill-opacity="0.14" stroke="none"/>`}
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>
      <line x1="${sx(xc)}" x2="${sx(xc)}" y1="${DIAG.t}" y2="${h - b}" stroke="${css('--shear')}" stroke-width="1.5" stroke-dasharray="4 3"/>
      <circle cx="${sx(xc)}" cy="${sy(vc)}" r="5" fill="${color}" stroke="${css('--panel')}" stroke-width="2"/>
      <text x="${sx(xc) + (xc > L * 0.7 ? -8 : 8)}" y="${sy(vc) + (vc >= 0 ? -10 : 19)}" style="font-size:calc(14px * var(--font-scale))" font-weight="600"
            fill="${css('--text')}" text-anchor="${xc > L * 0.7 ? 'end' : 'start'}">${display.format(vc)} ${shownUnit}</text>
      <g class="hover" style="display:none">
        <line y1="${DIAG.t}" y2="${h - b}" stroke="${ink}" stroke-width="1" stroke-dasharray="2 3"/>
        <circle r="4" fill="${color}" stroke="${css('--panel')}" stroke-width="2"/>
      </g>`;
    if (diagState.hover !== null) showDiagHover(diagState.hover);
  }
  function diagX(e, svgEl) {
    const r = svgEl.getBoundingClientRect(), { sx, w } = svgEl._map, L = res.L;
    const px = (e.clientX - r.left) * (w / r.width);
    return clamp(((px - sx(0)) / (sx(L) - sx(0))) * L, 0, L);
  }
  // Hover crosshair on all three diagrams at once; pressing and dragging moves the cut.
  function showDiagHover(x) {
    const card = $('#diagCard').getBoundingClientRect(), tip = $('#diagTip');
    const names = { '#sfdSvg': 'V', '#bmdSvg': 'M', '#defSvg': 'δ' }, vals = [];
    Object.keys(names).forEach(sel => {
      const svgEl = $(sel), m = svgEl._map, g = svgEl.querySelector('.hover');
      if (!m || !g) return;
      const v = m.at(x);
      g.style.display = '';
      g.querySelector('line').setAttribute('x1', m.sx(x));
      g.querySelector('line').setAttribute('x2', m.sx(x));
      g.querySelector('circle').setAttribute('cx', m.sx(x));
      g.querySelector('circle').setAttribute('cy', m.sy(v));
      vals.push(`${names[sel]} = <b>${m.format(v)} ${m.unit}</b>`);
    });
    const shown = ['#sfdSvg', '#bmdSvg', '#defSvg'].map(sel => $(sel)).find(el => el.offsetParent && el._map);
    if (!shown) return;
    const r = shown.getBoundingClientRect(), m = shown._map;
    tip.innerHTML = `x = ${numL(x)} ${unitLabel('length')}<br>${vals.join('<br>')}`;
    tip.style.display = 'block';
    tip.style.left = `${Math.min(r.left - card.left + m.sx(x) * (r.width / m.w) + 12, card.width - tip.offsetWidth - 6)}px`;
    tip.style.top = `${r.top - card.top + 8}px`;
  }
  function hideDiagHover() {
    diagState.hover = null;
    document.querySelectorAll('#diagCard .hover').forEach(g => { g.style.display = 'none'; });
    $('#diagTip').style.display = 'none';
  }
  let diagDrag = false;
  ['#sfdSvg', '#bmdSvg', '#defSvg'].forEach(sel => {
    const svgEl = $(sel);
    svgEl.addEventListener('pointerdown', e => {
      if (!svgEl._map) return;
      diagDrag = true;
      svgEl.setPointerCapture(e.pointerId);
      setCut(diagX(e, svgEl) / res.L);
    });
    svgEl.addEventListener('pointermove', e => {
      if (!svgEl._map) return;
      const x = diagX(e, svgEl);
      if (diagDrag) setCut(x / res.L);
      diagState.hover = x;
      showDiagHover(x);
    });
    svgEl.addEventListener('pointerup', () => { diagDrag = false; });
    svgEl.addEventListener('pointerleave', () => { if (!diagDrag) hideDiagHover(); });
  });

  // Level 4: rod model (solid line) against simple theory (dashed line) on three plots.
  const cmpState = { hover: null };
  function updateRodPeaks() {
    const key = state.tab[state.level] || 'shape';
    const symbol = {shape: 'δ', M: 'M', V: 'V', N: 'N'}[key];
    const format = key === 'shape' ? value => quantityText(value, 'deflection') : key === 'M' ? kNm : kN;
    $('#rodOut').innerHTML = [['rod', 'Rod model', 's'], ['linear', 'Simple theory', 'x']].map(([model, name, coordinate]) => {
      const peak = res.peaks[model][key];
      return `<span><b>${name}:</b> max |${symbol}| = ${format(peak.magnitude)} at ${coordinate} = ${quantityText(peak.position, 'length')}</span>`;
    }).join('');
  }
  function drawRodCompare() {
    const L = res.L, lin = res.linear, rod = res.rod, rodC = css('--rod'), linC = css('--lin');
    const pair = (xs, ys, k = 1) => xs.map((x, i) => [x, ys[i] * k]);
    updateRodPeaks();
    // Both directions on every axis, so the plots don't jump when the load changes direction.
    const sign = 0;
    const xMin = Math.min(0, ...rod.Rx);
    drawCompare($('#rdefSvg'), {
      series: [{ pts: pair(lin.x, lin.deflection), color: linC, dash: true }, { pts: pair(rod.Rx, rod.Ry), color: rodC }],
      max: res.L, sign, unit: 'm', xMin, xLabel: 'Horizontal position (m)', yTitle: 'Height (m)',
      at: p => [{ x: p, y: linAt('deflection', p) }, { x: rodAt('Rx', p), y: rodAt('Ry', p) }],
      text: p => [`simple: ${numL(linAt('deflection', p))} ${unitLabel('length')}`, `rod: ${numL(rodAt('Ry', p))} ${unitLabel('length')} (at x = ${numL(rodAt('Rx', p))} ${unitLabel('length')})`],
    });
    drawCompare($('#rbmdSvg'), {
      series: [{ pts: pair(lin.x, lin.moment), color: linC, dash: true }, { pts: pair(rod.s, rod.moment), color: rodC }],
      max: res.ref.M, sign, unit: 'N·m',
      at: p => [{ x: p, y: linAt('moment', p) }, { x: p, y: rodAt('moment', p) }],
      text: p => [`simple: ${kNm(linAt('moment', p))}`, `rod: ${kNm(rodAt('moment', p))}`], unitEl: '#rbmdUnit', sym: 'M',
    });
    drawCompare($('#rsfdSvg'), {
      series: [{ pts: pair(lin.x, lin.shear), color: linC, dash: true }, { pts: pair(rod.s, rod.shear), color: rodC }],
      max: res.ref.V, sign, unit: 'N',
      // Arrows for the direction of the shear force: vertical in simple theory, across the bent rod in the rod model.
      arrows: state.shearDir ? { lin: { xs: lin.x, v: lin.shear }, rod: { xs: rod.s, v: rod.shear, phi: rod.phi } } : null,
      at: p => [{ x: p, y: linAt('shear', p) }, { x: p, y: rodAt('shear', p) }],
      text: p => [`simple: ${kN(linAt('shear', p))}`, `rod: ${kN(rodAt('shear', p))}`], unitEl: '#rsfdUnit', sym: 'V',
    });
    if (res.use_f) {
      drawCompare($('#raxSvg'), {
        series: [{ pts: pair(lin.x, lin.axial), color: linC, dash: true }, { pts: pair(rod.s, rod.axial), color: rodC }],
        max: res.ref.N, sign, unit: 'N',
        at: p => [{ x: p, y: linAt('axial', p) }, { x: p, y: rodAt('axial', p) }],
        text: p => [`simple: ${kN(linAt('axial', p))}`, `rod: ${kN(rodAt('axial', p))}`], unitEl: '#raxUnit', sym: 'N',
      });
    }
  }
  function drawCompare(svgEl, { series, max, sign, unit, xMin = 0, xLabel, yTitle, arrows, at, text, unitEl, sym }) {
    const w = Math.max(svgEl.clientWidth, 220), h = Math.max(svgEl.clientHeight, 90);
    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const L = res.L, top = axisTop(max || 1), x0 = xMin, x1 = L;
    // Show big forces and moments in kN / kN·m so the axis numbers stay short.
    const k = state.units === 'MKS' && (unit === 'N' || unit === 'N·m') && top >= 10000 ? 1000 : 1;
    const shownUnit = `${k === 1000 ? 'k' : ''}${unit}`;
    if (unitEl) $(unitEl).textContent = `${sym}, in ${state.units === 'MKS' ? shownUnit : unitLabel(unit === 'N·m' ? 'moment' : 'force')}`;
    const b = DIAG.b;
    const sx = x => DIAG.l + ((x - x0) / (x1 - x0)) * (w - DIAG.l - DIAG.r);
    const hiV = sign < 0 ? top * 0.12 : top, loV = sign > 0 ? -top * 0.12 : -top;
    const sy = v => DIAG.t + ((clamp(v, loV * 1.5, hiV * 1.5) - hiV) / (loV - hiV)) * (h - DIAG.t - b);
    svgEl._map = { sx, sy, w, at, text, x0, x1 };
    const ink = css('--muted');
    const ticks = sign > 0 ? [0, top / 4, top / 2, (3 * top) / 4, top]
      : sign < 0 ? [-top, (-3 * top) / 4, -top / 2, -top / 4, 0] : [-top, -top / 2, 0, top / 2, top];
    const xs = Array.from({ length: 5 }, (_, i) => x0 + (i / 4) * (x1 - x0));
    const path = pts => pts.map(([x, v], i) => `${i ? 'L' : 'M'}${sx(x)},${sy(v)}`).join('');
    const title = yTitle || `${{ M: 'Moment', V: 'Shear force', N: 'Axial force' }[sym] || sym}, ${sym} (${shownUnit})`;
    svgEl.innerHTML = `
      <defs>
        <clipPath id="clip-${svgEl.id}"><rect x="${DIAG.l}" y="${DIAG.t}" width="${w - DIAG.l - DIAG.r}" height="${h - DIAG.t - b}"/></clipPath>
        ${series.map((s, i) => `<marker id="ah-${svgEl.id}-${i}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="${s.color}"/></marker>`).join('')}
      </defs>
      ${chartFrame({ w, h, xTicks: xs, yTicks: ticks, sx, sy, fy: v => num(v / k),
        xTitle: xLabel || 'Position along the beam, s (m)', yTitle: title })}
      <g clip-path="url(#clip-${svgEl.id})">
        ${arrows ? shearArrows(svgEl.id, arrows, sx, sy, series) : ''}
        ${series.map(s => `<path d="${path(s.pts)}" fill="none" stroke="${s.color}" stroke-width="2.5"
            stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="7 5"' : ''}/>`).join('')}
      </g>
      <g class="hover" style="display:none">
        <line y1="${DIAG.t}" y2="${h - b}" stroke="${ink}" stroke-width="1" stroke-dasharray="2 3"/>
        ${series.map(s => `<circle r="4.5" fill="${s.color}" stroke="${css('--panel')}" stroke-width="2"/>`).join('')}
      </g>`;
    if (cmpState.hover !== null) showCompareHover(cmpState.hover);
  }
  // ---------------------------------------------------------------------------
  // Levels 6-7 always show stresses from both simple theory and the rod model.
  // ---------------------------------------------------------------------------
  const MPA = 1e6;
  const MODEL_NAMES = { lin: 'Simple theory', rod: 'Rod model' };
  // Stress plots always compare both theories; the solid 3D beam follows simple theory.
  const shownModels = () => ['lin', 'rod'];
  const primaryModel = () => 'lin';
  const mohrOf = mdl => (mdl === 'rod' ? res.mohr_rod : res.mohr);
  const fieldOf = mdl => (mdl === 'rod' ? res.field_rod : res.field);
  const viewSvg = (prefix, mdl) => $(`#${prefix}${mdl === 'rod' ? 'Rod' : ''}Svg`);
  // Show both model views; return the ones with data and explain missing rod results.
  function showViews(panelSel, prefix, has) {
    const models = shownModels();
    $(`${panelSel} .pair`).classList.toggle('compare', models.length > 1);
    const ready = [];
    document.querySelectorAll(`${panelSel} .mview`).forEach(v => {
      const mdl = v.dataset.model, on = models.includes(mdl);
      v.hidden = !on;
      if (!on) return;
      const ok = has(mdl), msg = v.querySelector('.vmsg');
      viewSvg(prefix, mdl).style.display = ok ? '' : 'none';
      v.querySelectorAll('.mout').forEach(el => { el.hidden = !ok; });
      if (msg) {
        msg.hidden = ok;
        msg.textContent = res.rod_error || 'The rod model has no result for these loads.';
      }
      if (ok) ready.push(mdl);
    });
    return ready;
  }
  // Round tick marks between lo and hi (about n of them).
  function niceTicks(lo, hi, n = 5) {
    const step = niceCeil((hi - lo) / n || 1), out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return out;
  }
  function drawMohrControls() {
    $('#ySlider').value = state.ypt;
    $('#thSlider').value = state.theta;
    $('#thSlider').setAttribute('aria-valuetext', `${state.theta} degrees`);
    if (!res || !res.stress) return;
    const y = state.ypt * (state.ypt >= 0 ? res.stress.c_top : res.stress.c_bot);
    $('#ySlider').setAttribute('aria-valuetext', quantityText(y, 'deflection'));
    $('#cutX').textContent = `x = ${quantityText(state.cut * res.L, 'length')}`;
    cutSlider.setAttribute('aria-valuetext', quantityText(state.cut * res.L, 'length'));
  }

  function drawMohrPanels() {
    if (!res.mohr) return;
    drawMohrControls();
    const shown = state.tab[6] || 'mohr';
    const panel = { mohr: '#pMohr', elem: '#pElem', depth: '#pDepth' }[shown];
    const models = showViews(panel, shown, mdl => !!mohrOf(mdl));
    const states = models.map(mohrOf);
    if (shown === 'mohr') {
      const range = mohrRange(states);
      models.forEach((mdl, i) => drawMohr(states[i], viewSvg('mohr', mdl), range, $(`#mout${mdl === 'rod' ? 'Rod' : 'Lin'}`)));
    }
    if (shown === 'elem') models.forEach((mdl, i) => drawElement(states[i], viewSvg('elem', mdl)));
    if (shown === 'depth') {
      // One stress axis for both views, so the two models can be compared by eye.
      const all = states.flatMap(s => [...s.depth.sigma, ...s.depth.tau]).map(v => v / MPA);
      const lo = Math.min(0, ...all), hi = Math.max(0, ...all), pad = Math.max((hi - lo) * 0.1, 0.05);
      models.forEach((mdl, i) => drawDepth(states[i], viewSvg('depth', mdl), [lo - pad, hi + pad]));
    }
  }
  // Stress limits (MPa) that hold every circle, so compared circles share one scale.
  function mohrRange(states) {
    let s0 = 0, s1 = 0, t1 = 0.05;
    states.forEach(m => {
      const C = m.centre / MPA, R = m.radius / MPA;
      s0 = Math.min(s0, C - R); s1 = Math.max(s1, C + R); t1 = Math.max(t1, R * 1.15);
    });
    const pad = Math.max((s1 - s0) * 0.08, 0.05);
    return { s0: s0 - pad, s1: s1 + pad, t1 };
  }
  // Mohr's circle drawn the way the desktop app draws it: the circle, the (σx, τxy) and
  // (σy, −τxy) points, the principal stresses σ1 and σ2, the turned (θ) state, the radius
  // R from the centre to the θ state and the 2θ arc from the x face to the θ state.
  // Below it, the same outputs as the desktop: σ1, σ2, σθ, τθ and τmax.
  const MOHR_COL = { x: '#d32f2f', y: '#2e9d4a', s1: '#c2185b', s2: '#00acc1', th: '#111111', arc: '#7a3db8', r: '#6a6a6a' };
  function drawMohr(m, svg, range, outEl) {
    const w = Math.max(svg.clientWidth, 260), h = Math.max(svg.clientHeight, 150);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const C = m.centre / MPA, R = Math.max(m.radius / MPA, 1e-9);
    // Equal scales on both axes, so the circle is a circle.
    let { s0, s1, t1 } = range;
    const W = w - FRAME.l - FRAME.r, H = h - FRAME.t - FRAME.b;
    const k = Math.min(W / (s1 - s0), H / (2 * t1));
    const sMid = (s0 + s1) / 2; s0 = sMid - W / k / 2; s1 = sMid + W / k / 2; t1 = H / k / 2;
    const sx = v => FRAME.l + (v - s0) * k, sy = v => FRAME.t + (t1 - v) * k;
    const X = [m.sigma_x / MPA, m.tau_xy / MPA], Y = [0, -m.tau_xy / MPA], T = [m.sigma_t / MPA, m.tau_t / MPA];
    const s1v = m.sigma1 / MPA, s2v = m.sigma2 / MPA;
    // 2θ arc around the centre, from the x face (X) to the θ state. On this plot (τ up)
    // a positive θ turns the point clockwise, so the arc runs from aX down by 2θ.
    const aX = Math.atan2(X[1], X[0] - C), sweep = -2 * m.theta * Math.PI / 180;
    const rArc = Math.max(0.3 * R * k, 16), nArc = 32;
    const arcPts = Array.from({ length: nArc + 1 }, (_, i) => {
      const a = aX + sweep * i / nArc;
      return `${i ? 'L' : 'M'}${sx(C) + rArc * Math.cos(a)},${sy(0) - rArc * Math.sin(a)}`;
    }).join('');
    const aMid = aX + sweep / 2, showArc = Math.abs(m.theta) >= 0.5 && R * k > 4, roomy = R * k > 38;
    const ink = css('--text');
    const label = (x, y, text, col, anchor = 'start') =>
      `<text x="${x}" y="${y}" style="font-size:calc(13px * var(--font-scale))" font-weight="700" fill="${col}" text-anchor="${anchor}"
             paint-order="stroke" stroke="${css('--plot-bg')}" stroke-width="3">${text}</text>`;
    const sq = (v, col) => `<rect x="${sx(v) - 5}" y="${sy(0) - 5}" width="10" height="10" fill="${col}"/>`;
    const dot = (P, col) => `<circle cx="${sx(P[0])}" cy="${sy(P[1])}" r="5.5" fill="${col}" stroke="#fff" stroke-width="1.5"/>`;
    const tx = sx(T[0]), ty = sy(T[1]);
    // R is labelled at the middle of the radius line, on the side away from the 2θ arc.
    const aT = aX + sweep, side = sweep < 0 ? -1 : 1, aOff = aT + side * Math.PI / 2;
    const rMid = [sx(C) + 0.6 * R * k * Math.cos(aT) + 10 * Math.cos(aOff), sy(0) - 0.6 * R * k * Math.sin(aT) - 10 * Math.sin(aOff) + 4];
    const rAnchor = Math.cos(aOff) > 0.3 ? 'start' : Math.cos(aOff) < -0.3 ? 'end' : 'middle';
    svg.innerHTML = `
      ${chartFrame({ w, h, xTicks: niceTicks(s0, s1), yTicks: niceTicks(-t1, t1, 4), sx, sy,
        xTitle: 'Normal stress, σ (MPa)', yTitle: h < 230 ? 'τ (MPa)' : 'Shear stress, τ (MPa)' })}
      <circle cx="${sx(C)}" cy="${sy(0)}" r="${R * k}" fill="${css('--rod')}" fill-opacity=".06" stroke="${css('--rod')}" stroke-width="2.5"/>
      <line x1="${sx(C)}" y1="${sy(0)}" x2="${sx(X[0])}" y2="${sy(X[1])}" stroke="${MOHR_COL.r}" stroke-width="1.3" stroke-dasharray="6 4"/>
      <line x1="${sx(C)}" y1="${sy(0)}" x2="${tx}" y2="${ty}" stroke="${MOHR_COL.th}" stroke-width="1.5" stroke-dasharray="6 4"/>
      ${showArc ? `<path d="${arcPts}" fill="none" stroke="${MOHR_COL.arc}" stroke-width="2"/>
        ${!roomy ? '' : label(sx(C) + 1.6 * rArc * Math.cos(aMid), sy(0) - 1.6 * rArc * Math.sin(aMid) + 4, `2θ = ${num(2 * m.theta)}°`, MOHR_COL.arc, 'middle')}` : ''}
      ${R * k > 60 ? label(rMid[0], rMid[1], `R = ${numS(R)} ${unitLabel('stress')}`, ink, rAnchor) : ''}
      ${dot(X, MOHR_COL.x)}${dot(Y, MOHR_COL.y)}
      ${sq(s1v, MOHR_COL.s1)}${sq(s2v, MOHR_COL.s2)}
      ${label(sx(s1v) + 7, sy(0) + 18, 'σ1', MOHR_COL.s1)}${label(sx(s2v) - 7, sy(0) + 18, 'σ2', MOHR_COL.s2, 'end')}
      <path d="M${tx - 6},${ty - 6}L${tx + 6},${ty + 6}M${tx + 6},${ty - 6}L${tx - 6},${ty + 6}" stroke="${MOHR_COL.th}" stroke-width="2.5"/>`;
    const cell = (k2, v) => `<div><dt>${k2}</dt><dd>${numS(v / MPA)} ${unitLabel('stress')}</dd></div>`;
    outEl.innerHTML = cell('Principal σ1', m.sigma1) + cell('Principal σ2', m.sigma2)
      + cell('σθ', m.sigma_t) + cell('τθ', m.tau_t) + cell('Max shear τmax', m.tau_max);
    outEl.setAttribute('aria-label', 'Mohr circle results');
  }
  // A small square of material at the point, turned by θ, with the stresses on its faces.
  // The angle θ is marked between the beam axis x and the element's own axis x′.
  function drawElement(m, svg) {
    const w = Math.max(svg.clientWidth, 260), h = Math.max(svg.clientHeight, 150);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const cx = w / 2, cy = (h - 44) / 2 + 4, a = Math.max(Math.min(w * 0.13, (h - 44) * 0.2), 12);
    const sxp = m.sigma_t / MPA, syp = m.sigma_t2 / MPA, txy = m.tau_t / MPA;
    const big = Math.max(Math.abs(sxp), Math.abs(syp), Math.abs(txy), 1e-9), Lmax = a * 0.9;
    const len = v => 10 + (Math.abs(v) / big) * (Lmax - 10);
    const rot = css('--moment'), sh = css('--shear'), ink = css('--muted'), acc = css('--accent-strong');
    const id = svg.id;
    const arrow = (x1, y1, x2, y2, c) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="3" marker-end="url(#ah-${id}-${c === rot ? 'n' : 's'})"/>`;
    // Normal stresses: out of the face = tension, into the face = compression.
    const normal = (v, dir) => {
      if (Math.abs(v) < big * 0.01) return '';
      const L = len(v), [ux, uy] = dir, out = v > 0;
      const x0 = ux * (a + (out ? 4 : 4 + L)), y0 = uy * (a + (out ? 4 : 4 + L));
      const x1 = ux * (a + (out ? 4 + L : 4)), y1 = uy * (a + (out ? 4 + L : 4));
      return arrow(x0, y0, x1, y1, rot);
    };
    // Shear stresses along the faces (positive: up on the right face, right on the top face).
    const shear = (v, face) => {
      if (Math.abs(v) < big * 0.01) return '';
      const L = len(v), s = Math.sign(v), o = a + 12;
      if (face === 'r') return arrow(o, s * L / 2, o, -s * L / 2, sh);
      if (face === 'l') return arrow(-o, -s * L / 2, -o, s * L / 2, sh);
      if (face === 't') return arrow(-s * L / 2, -o, s * L / 2, -o, sh);
      return arrow(s * L / 2, o, -s * L / 2, o, sh);
    };
    // The angle: an arc from the beam axis (0°) to x′ (θ, counter-clockwise positive).
    const th = m.theta * Math.PI / 180, rA = a * 2.15, ext = a * 2.5;
    const arc = Array.from({ length: 25 }, (_, i) => {
      const t = th * i / 24;
      return `${i ? 'L' : 'M'}${rA * Math.cos(t)},${-rA * Math.sin(t)}`;
    }).join('');
    const showTh = Math.abs(m.theta) >= 0.5;
    svg.innerHTML = `
      <defs>
        <marker id="ah-${id}-n" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${rot}"/></marker>
        <marker id="ah-${id}-s" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${sh}"/></marker>
      </defs>
      <rect x="0" y="0" width="${w}" height="${h}" fill="${css('--plot-bg')}" stroke="${css('--axis')}" rx="10"/>
      <g transform="translate(${cx} ${cy})">
        <line x1="${-ext}" y1="0" x2="${ext}" y2="0" stroke="${ink}" stroke-width="1.2" stroke-dasharray="5 4"/>
        <text x="${ext + 4}" y="4" style="font-size:calc(12px * var(--font-scale))" font-weight="700" fill="${ink}">x (beam)</text>
        <line x1="0" y1="${-a * 1.9}" x2="0" y2="${a * 1.9}" stroke="${css('--grid')}"/>
        <rect x="${-a}" y="${-a}" width="${2 * a}" height="${2 * a}" fill="none" stroke="${css('--lin')}" stroke-dasharray="5 4"/>
        <g transform="rotate(${-m.theta})">
          <rect x="${-a}" y="${-a}" width="${2 * a}" height="${2 * a}" fill="${css('--accent-soft')}" stroke="${css('--accent')}" stroke-width="2.5" rx="3"/>
          ${showTh ? `<line x1="${-ext}" y1="0" x2="${ext}" y2="0" stroke="${acc}" stroke-width="1.6"/>
            <text x="${ext + 4}" y="4" style="font-size:calc(12px * var(--font-scale))" font-weight="800" fill="${acc}">x′</text>` : ''}
          ${normal(sxp, [1, 0])}${normal(sxp, [-1, 0])}${normal(syp, [0, -1])}${normal(syp, [0, 1])}
          ${shear(txy, 'r')}${shear(txy, 'l')}${shear(txy, 't')}${shear(txy, 'b')}
        </g>
        ${showTh ? `<path d="${arc}" fill="none" stroke="${rot}" stroke-width="2.5"/>
          <text x="${(rA + 14) * Math.cos(th / 2)}" y="${-(rA + 14) * Math.sin(th / 2) + 5}" style="font-size:calc(14px * var(--font-scale))" font-weight="800" fill="${rot}"
                text-anchor="${Math.cos(th / 2) > 0.3 ? 'start' : 'middle'}" paint-order="stroke" stroke="${css('--plot-bg')}" stroke-width="3">θ = ${num(m.theta)}°</text>` : ''}
      </g>
      <text x="12" y="${h - 28}" style="font-size:calc(13px * var(--font-scale))" fill="${ink}"><tspan fill="${rot}" font-weight="700">σx′ = ${numS(sxp)} ${unitLabel('stress')}</tspan> · σy′ = ${numS(syp)} ${unitLabel('stress')}</text>
      <text x="12" y="${h - 10}" style="font-size:calc(13px * var(--font-scale))" fill="${ink}"><tspan fill="${sh}" font-weight="700">τx′y′ = ${numS(txy)} ${unitLabel('stress')}</tspan>${Math.abs(txy) < big * 0.02 ? ' · no shear: principal directions' : ''}</text>`;
  }
  function drawDepth(m, svg, [x0, x1]) {
    const w = Math.max(svg.clientWidth, 260), h = Math.max(svg.clientHeight, 150);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const d = m.depth, ys = d.y.map(v => v * 1000), sig = d.sigma.map(v => v / MPA), tau = d.tau.map(v => v / MPA);
    const y0 = ys[0], y1 = ys[ys.length - 1];
    const sx = v => FRAME.l + (v - x0) / (x1 - x0) * (w - FRAME.l - FRAME.r);
    const sy = v => FRAME.t + (y1 - v) / (y1 - y0) * (h - FRAME.t - FRAME.b);
    const path = vals => vals.map((v, i) => `${i ? 'L' : 'M'}${sx(v)},${sy(ys[i])}`).join('');
    const yp = m.y * 1000;
    svg.innerHTML = `
      ${chartFrame({ w, h, xTicks: niceTicks(x0, x1), yTicks: niceTicks(y0, y1, 4), sx, sy,
        xTitle: 'Stress (MPa)', yTitle: 'Height in section, y (mm)' })}
      <path d="${path(sig)}" fill="none" stroke="${css('--moment')}" stroke-width="2.5"/>
      <path d="${path(tau)}" fill="none" stroke="${css('--shear')}" stroke-width="2.5"/>
      <line x1="${FRAME.l}" x2="${w - FRAME.r}" y1="${sy(yp)}" y2="${sy(yp)}" stroke="${css('--ink')}" stroke-width="1.5" stroke-dasharray="5 4"/>
      <circle cx="${sx(m.sigma_x / MPA)}" cy="${sy(yp)}" r="5" fill="${css('--moment')}" stroke="#fff" stroke-width="2"/>
      <circle cx="${sx(m.tau_xy / MPA)}" cy="${sy(yp)}" r="5" fill="${css('--shear')}" stroke="#fff" stroke-width="2"/>
      <g style="font-size:calc(14px * var(--font-scale))" font-weight="700">
        <rect x="${w - FRAME.r - 150}" y="${FRAME.t + 8}" width="142" height="48" rx="8" fill="${css('--surface')}" fill-opacity=".9"/>
        <line x1="${w - FRAME.r - 140}" x2="${w - FRAME.r - 116}" y1="${FRAME.t + 24}" y2="${FRAME.t + 24}" stroke="${css('--moment')}" stroke-width="3"/>
        <text x="${w - FRAME.r - 110}" y="${FRAME.t + 29}" fill="${css('--text')}">normal σ</text>
        <line x1="${w - FRAME.r - 140}" x2="${w - FRAME.r - 116}" y1="${FRAME.t + 44}" y2="${FRAME.t + 44}" stroke="${css('--shear')}" stroke-width="3"/>
        <text x="${w - FRAME.r - 110}" y="${FRAME.t + 49}" fill="${css('--text')}">shear τ</text>
      </g>`;
  }
  // Click or drag on either depth plot to move the point up and down.
  ['#depthSvg', '#depthRodSvg'].forEach(sel => {
    const svg = $(sel);
    let down = false;
    const pick = e => {
      if (!res || !res.mohr) return;
      const r = svg.getBoundingClientRect(), hh = svg.viewBox.baseVal.height || r.height;
      const py = (e.clientY - r.top) * (hh / r.height);
      const d = res.mohr.depth.y, y0 = d[0], y1 = d[d.length - 1];
      const y = y1 - ((py - FRAME.t) / (hh - FRAME.t - FRAME.b)) * (y1 - y0);
      const f = y >= 0 ? y / res.stress.c_top : y / res.stress.c_bot;
      setPoint(clamp(Math.round(f * 50) / 50, -1, 1), null);
    };
    svg.addEventListener('pointerdown', e => { down = true; svg.setPointerCapture(e.pointerId); pick(e); });
    svg.addEventListener('pointermove', e => { if (down) pick(e); });
    svg.addEventListener('pointerup', () => { down = false; });
  });

  // ---------------------------------------------------------------------------
  // Level 7: stress contour map (x along the beam, y through the depth)
  // ---------------------------------------------------------------------------
  function drawStressMap() {
    if (!res.field) return;
    const kind = stressKind(), models = showViews('#pMap', 'map', mdl => !!fieldOf(mdl));
    // One colour scale for both maps, so the same colour means the same stress.
    const max = fieldMax(kind, models.map(fieldOf));
    models.forEach(mdl => drawOneMap(fieldOf(mdl), viewSvg('map', mdl), kind, max));
    const info = STRESS_KINDS[kind];
    $('#mapNote').innerHTML = info.signed
      ? `${info.name}: <b style="color:#b2182b">red = tension</b>, <b style="color:#2166ac">blue = compression</b>, white ≈ 0. The dashed line is the neutral axis.`
      : 'von Mises combines σ and τ into one number: √(σ² + 3τ²). Engineers compare it with the material\'s strength.';
  }
  function drawOneMap(f, svg, kind, max) {
    const info = STRESS_KINDS[kind], mpa = max / MPA;
    const w = Math.max(svg.clientWidth, 280), h = Math.max(svg.clientHeight, 150);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const CB = 78, W = w - CB, L = res.L;
    const ys = f.ys.map(v => v * 1000), y0 = ys[0], y1 = ys[ys.length - 1];
    const sx = x => FRAME.l + (x / L) * (W - FRAME.l - FRAME.r);
    const sy = v => FRAME.t + (y1 - v) / (y1 - y0) * (h - FRAME.t - FRAME.b);
    let cells = '';
    for (let i = 0; i < f.xs.length - 1; i++) {
      for (let j = 0; j < ys.length - 1; j++) {
        const g = f[kind], v = (g[i][j] + g[i + 1][j] + g[i][j + 1] + g[i + 1][j + 1]) / 4;
        const x = sx(f.xs[i]), yTop = sy(ys[j + 1]);
        cells += `<rect x="${x}" y="${yTop}" width="${sx(f.xs[i + 1]) - x + 0.6}" height="${sy(ys[j]) - yTop + 0.6}" fill="#${stressColor(kind, v, max).getHexString()}"/>`;
      }
    }
    // Colour scale on the right, in the same bands as the map.
    const cbX = W + 18, cbT = FRAME.t, cbB = h - FRAME.b, n = 24;
    let bar = '';
    for (let q = 0; q < n; q++) {
      const t = (q + 0.5) / n, v = info.signed ? (1 - 2 * t) * max : (1 - t) * max;
      bar += `<rect x="${cbX}" y="${cbT + (q / n) * (cbB - cbT)}" width="16" height="${(cbB - cbT) / n + 0.6}" fill="#${stressColor(kind, v, max).getHexString()}"/>`;
    }
    const ink = css('--muted');
    const cbLabels = (info.signed ? [mpa, 0, -mpa] : [mpa, mpa / 2, 0]).map((v, q) =>
      `<text x="${cbX + 22}" y="${cbT + (q / 2) * (cbB - cbT)}" style="font-size:calc(13px * var(--font-scale))" fill="${ink}" dominant-baseline="middle">${numS(v)}</text>`).join('');
    svg.innerHTML = `
      ${chartFrame({ w: W, h, xTicks: [0, L / 4, L / 2, (3 * L) / 4, L], yTicks: niceTicks(y0, y1, 4), sx, sy,
        xTitle: 'Position along the beam, x (m)', yTitle: 'Height in section, y (mm)' })}
      <g>${cells}</g>
      <rect x="${FRAME.l}" y="${FRAME.t}" width="${W - FRAME.l - FRAME.r}" height="${h - FRAME.t - FRAME.b}" fill="none" stroke="${css('--axis')}" stroke-width="1.25"/>
      <line x1="${FRAME.l}" x2="${W - FRAME.r}" y1="${sy(0)}" y2="${sy(0)}" stroke="${css('--ink')}" stroke-width="1" stroke-dasharray="4 4" opacity=".6"/>
      ${bar}<rect x="${cbX}" y="${cbT}" width="16" height="${cbB - cbT}" fill="none" stroke="${css('--axis')}"/>${cbLabels}
      <text x="${w - 6}" y="${(cbT + cbB) / 2}" style="font-size:calc(14px * var(--font-scale))" font-weight="600" fill="${ink}" text-anchor="middle"
            transform="rotate(-90 ${w - 6} ${(cbT + cbB) / 2})">${info.short} (${unitLabel('stress')})</text>`;
    svg._map = { sx, sy, W, w, h, L, y0, y1, kind, field: f };
  }
  ['#mapSvg', '#mapRodSvg'].forEach(sel => {
    const svg = $(sel);
    svg.addEventListener('pointermove', e => {
      const m = svg._map, tip = $('#mapTip');
      if (!m || !res.field) return;
      const r = svg.getBoundingClientRect(), k = m.w / r.width;
      const px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
      const x = ((px - FRAME.l) / (m.W - FRAME.l - FRAME.r)) * m.L;
      const ymm = m.y1 - ((py - FRAME.t) / (m.h - FRAME.t - FRAME.b)) * (m.y1 - m.y0);
      if (x < 0 || x > m.L || ymm < m.y0 || ymm > m.y1) { tip.style.display = 'none'; return; }
      const v = fieldAt(m.kind, x, ymm / 1000, m.field) / MPA, card = $('#mapCard').getBoundingClientRect();
      const who = m.field === res.field_rod ? 'Rod model' : 'Simple theory';
      tip.innerHTML = `${who}<br>x = ${numL(x)} ${unitLabel('length')}, y = ${numD(ymm)} ${unitLabel('deflection')}<br>${STRESS_KINDS[m.kind].short} = <b>${numS(v)} ${unitLabel('stress')}</b>`;
      tip.style.display = 'block';
      tip.style.left = `${Math.min(e.clientX - card.left + 14, card.width - tip.offsetWidth - 6)}px`;
      tip.style.top = `${e.clientY - card.top - tip.offsetHeight - 12}px`;
    });
    svg.addEventListener('pointerleave', () => { $('#mapTip').style.display = 'none'; });
  });

  // Shear force direction along the beam: from the zero line to the curve at a few points.
  // Simple theory's arrows are vertical; the rod model's act across the bent rod, so they tilt with it.
  function shearArrows(id, arrows, sx, sy, series) {
    const n = 9, out = [], L = res.L;
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5) / n) * L;
      const vl = sample(arrows.lin.xs, arrows.lin.v, s);
      const vr = sample(arrows.rod.xs, arrows.rod.v, s), phi = sample(arrows.rod.xs, arrows.rod.phi, s);
      const x = sx(s), y0 = sy(0);
      const lenL = Math.abs(sy(vl) - y0), lenR = Math.abs(sy(vr) - y0);
      if (lenL > 10) {   // simple theory: straight up or down
        out.push(`<line x1="${x}" y1="${y0}" x2="${x}" y2="${sy(vl)}" stroke="${series[0].color}" stroke-width="2"
          stroke-opacity=".85" marker-end="url(#ah-${id}-0)"/>`);
      }
      if (lenR > 10) {   // rod model: across the rod (screen y points down, so flip the vertical part)
        const dir = Math.sign(vr), dx = -Math.sin(phi) * dir * lenR, dy = -Math.cos(phi) * dir * lenR;
        out.push(`<line x1="${x}" y1="${y0}" x2="${x + dx}" y2="${y0 + dy}" stroke="${series[1].color}" stroke-width="2.5"
          marker-end="url(#ah-${id}-1)"/>`);
      }
    }
    return out.join('');
  }
  function showCompareHover(p) {
    const card = $('#rodCard').getBoundingClientRect(), tip = $('#rodTip'), lines = [];
    ['#rdefSvg', '#rbmdSvg', '#rsfdSvg', '#raxSvg'].forEach(sel => {
      const svgEl = $(sel), m = svgEl._map, g = svgEl.querySelector('.hover');
      if (!m || !g || svgEl.offsetParent === null) return;
      const pts = m.at(p);
      g.style.display = '';
      g.querySelector('line').setAttribute('x1', m.sx(p));
      g.querySelector('line').setAttribute('x2', m.sx(p));
      g.querySelectorAll('circle').forEach((c, i) => { c.setAttribute('cx', m.sx(pts[i].x)); c.setAttribute('cy', m.sy(pts[i].y)); });
      lines.push(m.text(p).join(' · '));
    });
    const shown = ['#rdefSvg', '#rbmdSvg', '#rsfdSvg', '#raxSvg'].map(sel => $(sel)).find(el => el.offsetParent && el._map);
    if (!shown) return;
    const r = shown.getBoundingClientRect(), m = shown._map;
    tip.innerHTML = `${numL(p)} ${unitLabel('length')} along the beam<br>${lines.join('<br>')}`;
    tip.style.display = 'block';
    tip.style.left = `${Math.max(6, Math.min(r.left - card.left + m.sx(p) * (r.width / m.w) + 12, card.width - tip.offsetWidth - 6))}px`;
    tip.style.top = `${r.top - card.top + 8}px`;
  }
  ['#rdefSvg', '#rbmdSvg', '#rsfdSvg', '#raxSvg'].forEach(sel => {
    const svgEl = $(sel);
    svgEl.addEventListener('pointermove', e => {
      const m = svgEl._map;
      if (!m) return;
      const r = svgEl.getBoundingClientRect(), px = (e.clientX - r.left) * (m.w / r.width);
      const x = m.x0 + ((px - m.sx(m.x0)) / (m.sx(m.x1) - m.sx(m.x0))) * (m.x1 - m.x0);
      cmpState.hover = clamp(x, 0, res.L);
      showCompareHover(cmpState.hover);
    });
    svgEl.addEventListener('pointerleave', () => {
      cmpState.hover = null;
      document.querySelectorAll('#rodCard .hover').forEach(g => { g.style.display = 'none'; });
      $('#rodTip').style.display = 'none';
    });
  });

  // ---------------------------------------------------------------------------
  // Learning text for each level
  // ---------------------------------------------------------------------------
  const LEARN = {
    0: `<h2>Level 0 · Meet the beam</h2>
      <div class="body">
        <p>A <b>cantilever</b> is <b>fixed firmly at one end</b> (the wall) and <b>free at the other</b>,
           like a diving board, a balcony or a shelf bracket. You'll push the free end in Level 1.</p>
        <p>Two choices decide how stiff a beam is:</p>
        <ul>
          <li><b>Material</b> gives its stiffness <b>E</b>. Steel (210 GPa) is 3× stiffer than aluminium (70 GPa).</li>
          <li><b>Cross-section shape</b> gives its <b>I</b> (see the card on the right). Tall, deep shapes have a big I.</li>
        </ul>
        <b>Try this:</b>
        <ul>
          <li>Pick a <b>Rectangle</b> and swap b and h. Same area, but I changes <b>4×</b>!</li>
          <li>Compare the I of an <b>I-beam</b> with a solid <b>Square</b> of similar area.</li>
          <li>Use the <b>View</b> buttons: <b>Side</b> looks straight at the cross-section.</li>
        </ul>
        <div class="nav"><button data-go="1">Next: 1 · Push the tip →</button></div>
      </div>`,
    1: `<h2>Level 1 · Push the tip</h2>
      <div class="body">
        <p>Drag the <b style="color: var(--force)">orange handle</b> up or down. The force <b>P</b> bends the beam:
           the free end moves the most and the wall end doesn't move at all. The dashed lines show where the beam started.</p>
        <b>Try this:</b>
        <ul>
          <li>Double the force. Does the tip move twice as far?</li>
          <li>Double the length. The tip moves about <b>8×</b> as far!</li>
          <li>Switch steel → <b>aluminium</b>. It bends about 3× more.</li>
          <li>Use the <b>Front</b> view to see the bend side-on.</li>
        </ul>
        <details><summary>Show the formula</summary>
          <p class="formula">δ = P L³ / (3 E I)</p>
          <p><b>E</b> comes from the material (yours: <span id="Eout"></span>). <b>I</b> comes from the
             cross-section shape (yours: <span id="Iout"></span>).</p>
        </details>
        <div class="nav"><button data-go="0">← 0 · Meet the beam</button><button data-go="2">Next: 2 · Spread the load →</button></div>
      </div>`,
    2: `<h2>Level 2 · Spread the load</h2>
      <div class="body">
        <p>Real loads are often spread out: the beam's own weight, snow on a balcony, books along a shelf.
           A <b>uniformly distributed load</b> (UDL) <b>w</b> pushes equally on every metre of the beam, so it is
           measured in <b>newtons per metre (N/m)</b>. Each small arrow is one share of it.</p>
        <p>Drag the <b style="color: var(--force)">orange bar</b> above the beam, or use the slider.</p>
        <b>Try this:</b>
        <ul>
          <li>Set <b>w = 300 N/m</b> on a 1 m beam. That's a total of 300 N, the same as Level 1's tip force.
              The tip moves only <b>3/8</b> as far, because much of the load sits close to the wall.</li>
          <li>Double the length and keep w the same. The tip moves <b>16×</b> as far: the beam is longer
              <i>and</i> carries twice the total load.</li>
          <li>Compare the shape of the plot with Level 1's.</li>
        </ul>
        <details><summary>Show the formula</summary>
          <p class="formula">δ = w L⁴ / (8 E I)</p>
          <p>Total load W = w × L, so this is also δ = W L³ / (8 E I). A tip force gives W L³ / (3 E I),
             and 3/8 is where the "3/8 as far" comes from. Yours: E = <span id="Eout"></span>, I = <span id="Iout"></span>.</p>
        </details>
        <div class="nav"><button data-go="1">← 1 · Push the tip</button><button data-go="3">Next: 3 · Look inside →</button></div>
      </div>`,
    3: `<h2>Level 3 · Look inside: shear force and bending moment</h2>
      <div class="body">
        <p>Imagine slicing the beam at the <b style="color: var(--shear)">teal cut</b>. The free-end piece is still
           loaded, so the rest of the beam must hold it at the cut with two things:</p>
        <ul>
          <li>a <b>shear force V</b> (<b style="color: var(--shear)">teal arrows</b>): stops the piece <i>sliding</i> down.
              The two pieces push on each other equally and oppositely.</li>
          <li>a <b>bending moment M</b> (<b style="color: var(--moment)">plum curls</b>): stops the piece <i>turning</i>.</li>
        </ul>
        <p>Plot V and M at every point and you get the <b>shear force diagram (SFD)</b> and the
           <b>bending moment diagram (BMD)</b> on the right. The wall holds the whole beam with a force R and a moment.</p>
        <p>Use <b>Type of load</b> in the top bar to compare loads.</p>
        <b>Try this:</b>
        <ul>
          <li><b>Point load:</b> drag the cut from the free end to the wall. <b>V stays the same</b>, and
              <b>M grows in a straight line</b>.</li>
          <li><b>UDL:</b> now <b>V grows</b> towards the wall (a sloping line) and <b>M curves</b> (a parabola),
              because every extra metre adds more load to hold.</li>
          <li><b>Combined:</b> each diagram is the point-load one and the UDL one <b>added together</b>.</li>
          <li>Where is M biggest? <b>At the wall</b>, every time: that's where a real cantilever cracks first.</li>
          <li>Look at all three plots together: the beam bends most sharply where M is biggest (near the wall),
              yet the <b>deflection</b> is biggest at the free end.</li>
        </ul>
        <details><summary>Show the formulas</summary>
          <p class="formula">V(x) = P + w (L − x) &nbsp;&nbsp; M(x) = −P (L − x) − w (L − x)² / 2</p>
          <p>For a point load only, set w = 0; for a UDL only, set P = 0. At the wall:
             |M|<sub>max</sub> = P L + w L² / 2.</p>
          <p>Sign convention: M is negative here because the beam bends like a frown (<b>hogging</b>): its top is
             stretched and its bottom squashed. A smiling (<b>sagging</b>) bend would be positive.</p>
        </details>
        <div class="nav"><button data-go="2">← 2 · Spread the load</button><button data-go="4">Next: 4 · Big bends →</button></div>
      </div>`,
    4: `<h2>Level 4 · Big bends: simple theory vs the rod model</h2>
      <div class="body">
        <p>Levels 1–3 used <b>simple (linear) theory</b>. It assumes the bend is small: every point only moves
           straight down, and loads act on the <i>original</i> straight beam. For big bends that breaks down.</p>
        <p>The <b>rod model</b> (the desktop app's solver) follows the real bent shape. The rod keeps its length, so its
           free end swings <b>in towards the wall</b> and the lever arm of each load gets shorter.</p>
        <p><b>Solid beam, solid line</b> = rod model. <b style="color: var(--lin)">See-through beam, dashed line</b> = simple theory.
           The <b>dashed straight outline</b> is the unloaded beam. Drag the load through zero to the other side and
           watch the beam swing smoothly around the fixed end.
           The loads here are huge on purpose: at the end of the slider, simple theory says the tip drops three-quarters of the beam length.</p>
        <b>Try this:</b>
        <ul>
          <li>Start near <b>zero</b>: the two agree almost perfectly. That's why simple theory is used for everyday beams.</li>
          <li>Slide up past <b>half way</b>: they split. At the end of the slider, simple theory's beam even gets <i>longer</i>,
              which a real rod can't do.</li>
          <li>Compare the <b>moment at the wall</b>: the rod's is smaller, because its load has swung closer to the wall.</li>
          <li>Try <b>Wood</b> or a thin <b>tube</b>: much smaller forces give the same big bend.</li>
        </ul>
        <details><summary>How the rod model works</summary>
          <p>It solves the rod's balance of forces and moments along its curved length (EI dφ/ds = M), starting at the
             free end, with scipy's ODE solver in <code>core/beam_solver.py</code>. As in the desktop app, the loads are
             applied in the rod's own frame, so they stay <b>perpendicular to the rod</b> as it bends, like wind pressure.</p>
          <p>Its shear force V is the force <i>across</i> the rod. Where the rod is tilted, part of the load pulls
             <i>along</i> the rod instead, which is why its V can differ from simple theory's.</p>
        </details>
        <div class="nav"><button data-go="3">← 3 · Look inside</button></div>
      </div>`,
    6: `<h2>Level 6 · Mohr's circle</h2><div class="body"><p>The stress state at a point, for every direction.</p></div>`,
    7: `<h2>Level 7 · Stress contours</h2><div class="body"><p>Stress everywhere in the beam, in colour.</p></div>`,
    5: `<h2>Level 5 · More loads</h2>
      <div class="body"><p>An end moment and an axial force at the free end, with simple theory and the rod model.</p></div>`,
  };

  // ---------------------------------------------------------------------------
  // Lesson strip: each level's goal and a few tasks, one at a time. "Predict"
  // tasks ask first and explain after the student picks an answer.
  // ---------------------------------------------------------------------------
  const LEVELS = [
    {
      name: 'Meet the beam',
      goal: 'Get comfortable with the views, cross-section and length controls.',
      tasks: [
        { text: 'Click <b>Front</b> to view the beam from the front.', actions: ['view:front'] },
        { text: 'Click <b>Top</b> to view the beam from above.', actions: ['view:top'] },
        { text: 'Click <b>Side</b> to look directly at the cross-section.', actions: ['view:side'] },
        { text: 'Return to the <b>Isometric</b> view.', actions: ['view:iso'] },
        { text: 'Choose <b>Square</b> in the Cross-section menu.', actions: ['section:square'] },
        { text: 'Choose a <b>Rectangle</b> cross-section.', actions: ['section:rectangle'] },
        { text: 'Choose <b>Hollow circle</b> in the Cross-section menu.', actions: ['section:tube'] },
        { text: 'Return to <b>Circle</b> and increase its <b>Radius</b> using the size input.', actions: ['section:circle', 'radius:increase'], captureRadius: true },
        { text: 'Use the <b>length slider</b> to make the beam longer.', actions: ['length:increase'] },
        { text: () => `Use the <b>length number box</b> to return the beam to <b>${Number(shown(1, 'length').toFixed(4))} ${unitLabel('length')}</b>.`, actions: ['length:return'] },
      ],
    },
    {
      name: 'Push the tip',
      goal: 'See how a force at the free end bends the beam, and what the bend depends on.',
      tasks: [
        { text: 'Before you push: click the point on the beam that you think will <b>move the most</b>.', find: ['free'],
          why: 'The free end moves the most: it is the furthest from the wall that holds the beam.' },
        { text: 'Now drag the <b style="color: var(--force)">orange handle</b> down. Watch the big number at the top right of the 3D view.' },
        { text: 'Double the force (300 N → 600 N). The tip will move…',
          options: ['the same', '2× as far', '4× as far'], answer: 1,
          why: 'Deflection grows in step with the force: δ = PL³/3EI. Try it with the slider.' },
        { text: 'Keep the force, double the length (1 m → 2 m). The tip will move…',
          options: ['2× as far', '4× as far', '8× as far'], answer: 2,
          why: 'δ grows with L³, and 2³ = 8. Length matters most! Try it.' },
        { text: 'Switch the material from steel to aluminium. The tip will move…',
          options: ['⅓ as far', 'the same', '3× as far'], answer: 2,
          why: 'Aluminium\'s E is 3× smaller, so it bends 3× more. Try it in the Material menu.' },
      ],
    },
    {
      name: 'Spread the load',
      goal: 'Compare a load spread along the beam with one at the tip.',
      tasks: [
        { text: 'Drag the <b style="color: var(--force)">orange bar</b>. w is the load on <i>each metre</i> of the beam (N/m).' },
        { text: 'Click the point on the beam that <b>doesn\'t move at all</b>, however big the load.', find: ['fixed'],
          why: 'The fixed end: the wall holds it in place, so it neither moves nor turns.' },
        { text: 'Set w = 300 N/m on a 1 m beam: 300 N in total, like Level 1\'s tip force. The tip moves…',
          options: ['more', 'the same', 'less'], answer: 2,
          why: 'Only 3/8 as far: much of the load sits close to the wall, where it can\'t bend the beam much.' },
        { text: 'Keep w the same and double the length. The tip moves…',
          options: ['4× as far', '8× as far', '16× as far'], answer: 2,
          why: 'δ = wL⁴/8EI and 2⁴ = 16: the beam is longer <i>and</i> carries twice the total load.' },
      ],
    },
    {
      name: 'Look inside',
      goal: 'Find the forces inside the beam: shear force V and bending moment M.',
      tasks: [
        { text: 'Drag the <b style="color: var(--shear)">teal cut</b> along the beam. Tip: the <b>Front</b> view shows the arrows at the cut best.' },
        { text: 'Point load: as the cut moves from the tip towards the wall, the shear force V…',
          options: ['grows', 'stays the same', 'shrinks'], answer: 1,
          why: 'Every cut holds up the same load P, so V is the same everywhere: a flat SFD.' },
        { text: 'Where is the bending moment M biggest? <b>Click that point</b> on the beam.', find: ['fixed'],
          why: 'At the wall the load has the longest lever arm. That\'s where real cantilevers crack.' },
        { text: 'Now pick <b>UDL</b> in Type of load, under the 3D view. The bending moment diagram becomes…',
          options: ['a straight line', 'a curve', 'flat'], answer: 1,
          why: 'A parabola: M = −w(L − x)²/2, because each extra metre adds load <i>and</i> lever arm.' },
      ],
    },
    {
      name: 'Big bends',
      goal: 'Find out when the simple formulas stop working.',
      tasks: [
        { text: 'Slide the force close to zero. The solid beam (rod model) and the see-through beam (simple theory) match.' },
        { text: 'At full load, simple theory says a 1 m beam\'s tip drops 75 cm. The rod model says…',
          options: ['also 75 cm', 'less, and the tip moves in', 'more than 75 cm'], answer: 1,
          why: 'A real rod keeps its length, so its tip swings in towards the wall instead of dropping a full metre.' },
        { text: 'Compare the moment at the wall. The rod model\'s is…',
          options: ['bigger', 'smaller', 'the same'], answer: 1,
          why: 'The load has swung closer to the wall, so its lever arm is shorter.' },
        { text: 'Drag the load through zero to the other side and watch the beam swing around the fixed end.' },
      ],
    },
    {
      name: 'More loads',
      goal: 'Meet two new loads at the free end: a twist (moment) and a pull or push (axial force).',
      tasks: [
        { text: 'Pick <b>Moment at the free end</b> in Type of load and drag its slider. Watch the curved orange arrow.' },
        { text: 'With an end moment only, the bending moment M along the beam…',
          options: ['grows towards the wall', 'is the same everywhere', 'shrinks towards the wall'], answer: 1,
          why: 'M = M₀ everywhere and there is no shear, so the beam bends into a perfect circular arc (look at the rod model).' },
        { text: 'Pick <b>Axial force at the free end</b>. Pulling or pushing along a straight beam makes it…',
          options: ['bend down', 'stay straight', 'bend up'], answer: 1,
          why: 'A force along a straight beam only stretches or squeezes it; there is nothing to start a bend.' },
        { text: 'Pick <b>Combined</b> and change the axial force from a pull (+) to a push (−). The rod model\'s bend gets…',
          options: ['smaller', 'bigger', 'the same'], answer: 1,
          why: 'A push adds to the bending and a pull straightens the rod a little. Simple theory ignores the axial force, so its beam doesn\'t change.' },
      ],
    },
    {
      name: 'Mohr\'s circle',
      goal: 'Pick any point in the beam and see its whole stress state as one circle.',
      tasks: [
        { text: 'Move the <b>y slider</b> below the visualizer from the top of the section to the middle. Watch the circle change size and move.' },
        { text: 'At the top or bottom surface of the beam, the shear stress τ is…',
          options: ['at its largest', 'zero', 'the same as in the middle'], answer: 1,
          why: 'Nothing is above the top surface, so Q = 0 and τ = 0. The circle touches τ = 0 at σ₁ = the bending stress.' },
        { text: 'At the middle height (the neutral axis), the bending stress σ is…',
          options: ['at its largest', 'zero', 'negative'], answer: 1,
          why: 'Only shear is left (pure shear): the circle is centred on 0, and σ₁ = −σ₂ = τ act at 45°.' },
        { text: 'Turn the element with <b>θ</b>. The point x′ goes round the circle twice as fast (2θ). Find the angle where τ = 0: that is a principal direction.' },
      ],
    },
    {
      name: 'Stress contours',
      goal: 'See the stress everywhere in the beam at once, in colour.',
      tasks: [
        { text: 'The 3D beam is painted by <b>normal stress σ</b>: red is tension (stretched), blue is compression (squashed).' },
        { text: 'With a downward load, the top surface near the wall is in…',
          options: ['tension (red)', 'compression (blue)', 'no stress'], answer: 0,
          why: 'The cantilever bends like a frown: the top stretches and the bottom squashes, most of all at the wall.' },
        { text: 'Pick the <b>Shear τ</b> tab. Across the depth, τ is biggest…',
          options: ['at the top and bottom', 'in the middle (neutral axis)'], answer: 1,
          why: 'Shear stress is zero at the surfaces and peaks at the neutral axis, the opposite of bending stress.' },
        { text: 'Pick <b>von Mises</b>. It combines σ and τ into one number that engineers compare with the material\'s strength.' },
      ],
    },
  ];

  const PROGRESS_KEY = 'purelyBrowserBeamExplorer.progress';
  const ACTION_REQUIREMENTS = {
    1: {1: ['drag:P']}, 2: {0: ['drag:w']},
    3: {0: ['cut']}, 4: {0: ['load:zero'], 3: ['load:positive', 'load:negative']},
    5: {0: ['load:moment', 'M']}, 6: {0: ['y:middle'], 3: ['theta', 'principal']},
    7: {3: ['tab:vm']},
  };
  for (const [level, tasks] of Object.entries(ACTION_REQUIREMENTS)) {
    for (const [index, actions] of Object.entries(tasks)) LEVELS[level].tasks[index].actions = actions;
  }
  const TASKS_VERSION = 2;
  let progress = {};
  try { progress = JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {}; } catch (e) { progress = {}; }
  if (typeof progress !== 'object' || Array.isArray(progress)) progress = {};
  progress.challenge = progress.challenge || { done: {}, levels: {} };
  progress.challenge.done = progress.challenge.done || {};
  progress.challenge.levels = progress.challenge.levels || {};
  const inChallenge = () => progress.mode === 'challenge';
  const completedLevels = () => inChallenge() ? progress.challenge.done : (progress.done ||= {});
  const canVisitLevel = level => BeamLearning.canVisit(progress.mode, completedLevels(), level, MAX_LEVEL);
  const saveProgress = () => { try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch (e) { /* optional */ } };
  if (progress.tasksVersion !== TASKS_VERSION) {
    delete progress[0];
    if (progress.done) delete progress.done[0];
    progress.challenge = {done: {}, levels: {}};
    progress.tasksVersion = TASKS_VERSION;
    saveProgress();
  }
  const levelProgress = lv => {
    const store = inChallenge() ? progress.challenge.levels : progress;
    return (store[lv] ||= { i: 0, answers: {}, actions: {} });
  };
  const taskComplete = (lv, index) => BeamLearning.taskComplete(LEVELS[lv].tasks[index], levelProgress(lv), index);
  function advanceCompletedTask(lv, index) {
    if (!state.tasksOpen || state.level !== lv) return;
    const p = levelProgress(lv);
    if (p.i !== index || !taskComplete(lv, index)) return;
    const next = BeamLearning.nextIncompleteTask(LEVELS[lv].tasks, p, index);
    if (next === null) { finishLevel(lv, true); return; }
    p.i = next;
    lessonMiss = null;
    saveProgress();
    renderLesson();
  }
  function recordTaskAction(action) {
    if (!state.tasksOpen) return;
    const p = levelProgress(state.level), task = LEVELS[state.level]?.tasks[p.i];
    if (!task || (task.actions ? !task.actions.includes(action) : task.options || task.find || action !== 'acknowledged')) return;
    const actions = ((p.actions ||= {})[p.i] ||= {});
    if (actions[action]) return;
    actions[action] = true;
    saveProgress();
    renderLesson();
  }
  progress.seen = progress.seen || {};   // parts found so far: they stay labelled on every level
  const PART_NAMES = { fixed: 'Fixed end', free: 'Free end' };
  let lessonMiss = null;                 // last wrong click, shown until the next right one
  const currentTask = () => {
    const info = LEVELS[state.level];
    return info ? info.tasks[levelProgress(state.level).i] : null;
  };

  // What each level taught, shown on the recap card when the student finishes it.
  const RECAP = {
    0: ['Use Isometric, Front, Top and Side to inspect the beam.',
        'Choose a cross-section and edit its dimensions.',
        'Use the slider or number box to change the beam length.'],
    1: ['A force at the free end bends the beam; the free end moves the most.',
        'δ = PL³/3EI: double the force → 2× the bend, double the length → 8×.',
        'A stiffer material (bigger E) bends less.'],
    2: ['A uniformly distributed load w spreads the load over every metre (N/m).',
        'The same total load bends a cantilever less when it is spread out: 3/8 as much.',
        'δ = wL⁴/8EI: length matters even more (2× longer → 16× the bend).'],
    3: ['Inside the beam, a shear force V stops sliding and a bending moment M stops turning.',
        'Point load: V is constant and M is a straight line. UDL: V slopes and M curves.',
        'M is biggest at the wall: that is where cantilevers fail.'],
    4: ['Simple (linear) theory is excellent for small bends.',
        'For big bends the rod keeps its length, so its tip swings in towards the wall.',
        'Simple theory then over-predicts the drop and the moment at the wall.'],
    6: ['Every point in a beam has a normal stress σ and a shear stress τ.',
        'Mohr\'s circle shows them for every direction at once: σ₁, σ₂ and τmax.',
        'Surfaces: pure bending stress (τ = 0). Neutral axis: pure shear (σ = 0).'],
    7: ['Bending stress grows with distance from the neutral axis: tension on one side, compression on the other.',
        'Shear stress is the opposite: largest at the neutral axis, zero at the surfaces.',
        'The biggest stresses are at the wall, where the bending moment is largest.'],
    5: ['An end moment gives the same M everywhere: the rod bends into a circular arc.',
        'An axial force alone doesn\'t bend a straight beam.',
        'A push adds to the bending, a pull reduces it; simple theory ignores both.'],
  };
  // The control each task is about. It glows once the student has made their prediction.
  const FOCUS = {
    0: {0: '#viewbar', 1: '#viewbar', 2: '#viewbar', 3: '#viewbar',
        4: '#secGroup', 5: '#secGroup', 6: '#secGroup', 7: '#secGroup', 8: '#lenGroup', 9: '#lenGroup'},
    1: { 2: '#gP', 3: '#lenGroup', 4: '#matGroup' },
    2: { 0: '#gW', 2: '#gW', 3: '#lenGroup' },
    3: { 0: '#cutGroup', 3: '#loadGroup' },
    4: { 0: '#gP', 1: '#gP', 3: '#gP' },
    5: { 0: '#loadGroup', 2: '#loadGroup', 3: '#loadGroup' },
    6: { 0: '#yGroup', 1: '#yGroup', 2: '#yGroup', 3: '#thGroup' },
    7: { 2: '#plotTabs', 3: '#plotTabs' },
  };

  function renderLesson() {
    const lv = state.level, info = LEVELS[lv], p = levelProgress(lv);
    p.i = clamp(p.i, 0, info.tasks.length - 1);
    const t = info.tasks[p.i], chosen = p.answers[p.i];
    if (t.captureRadius) {
      p.baselines ||= {};
      if (p.baselines[p.i] === undefined) {
        p.baselines[p.i] = state.dims.circle.r;
        saveProgress();
      }
    }
    $('#lessonLevel').textContent = `${inChallenge() ? 'Challenge · ' : ''}Level ${lv} of ${MAX_LEVEL}`;
    $('#lessonTitle').textContent = info.name;
    $('#lessonGoal').textContent = info.goal;
    $('#lessonStep').textContent = `Task ${p.i + 1} of ${info.tasks.length}`;
    $('#lessonText').innerHTML = typeof t.text === 'function' ? t.text() : t.text;
    const got = t.find ? (chosen || []) : [];
    $('#lessonOpts').innerHTML = t.find
      ? t.find.map(id => `<div class="target ${got.includes(id) ? 'got' : ''}">${got.includes(id) ? '✓' : '?'} ${PART_NAMES[id]}</div>`).join('')
      : (t.options || []).map((o, k) => {
        const cls = chosen === undefined ? '' : k === t.answer ? 'right' : k === chosen ? 'wrong' : '';
        return `<button data-opt="${k}" class="${cls}">${o}</button>`;
      }).join('');
    if (!t.options && !t.find && !t.actions && !taskComplete(lv, p.i)) {
      $('#lessonOpts').innerHTML = '<button data-ack="true">I’ve reviewed this</button>';
    }
    const answered = t.options ? chosen !== undefined : t.find ? got.length === t.find.length : false;
    const fb = $('#lessonFeedback');
    if (t.find && answered) {
      fb.className = 'feedback right';
      fb.innerHTML = `✓ Well spotted! ${t.why}`;
    } else if (t.find && lessonMiss) {
      fb.className = 'feedback wrong';
      fb.innerHTML = lessonMiss;
    } else if (t.options && answered) {
      const ok = chosen === t.answer;
      fb.className = 'feedback ' + (ok ? 'right' : 'wrong');
      fb.innerHTML = `${ok ? '✓ Right!' : 'Not quite.'} ${t.why}`;
    } else if (taskComplete(lv, p.i)) {
      fb.className = 'feedback right';
      fb.textContent = '✓ Task complete. Continue when you are ready.';
    } else {
      fb.className = 'feedback';
      fb.innerHTML = '';
    }
    // Predict → Try → Explain: light up the step the student is on.
    const phase = t.options ? (answered ? 'explain' : 'predict') : t.find && answered ? 'explain' : 'try';
    document.querySelectorAll('#lessonPhases span').forEach(sp => sp.classList.toggle('on', sp.dataset.ph === phase));
    $('#lessonDots').innerHTML = info.tasks.map((_, k) =>
      `<i class="${k === p.i ? 'now' : k < p.i ? 'done' : ''}"></i>`).join('');
    const last = p.i === info.tasks.length - 1;
    $('#taskPrev').disabled = p.i === 0;
    $('#taskNext').textContent = completedLevels()[lv] && last ? 'Level complete ✓' : last ? 'Finish level ✓' : 'Next ›';
    $('#taskNext').disabled = !taskComplete(lv, p.i) || (!!completedLevels()[lv] && last);
    $('#taskNext').title = $('#taskNext').disabled ? 'Complete this task to continue.' : '';
    $('#lessonText').setAttribute('tabindex', '-1');
    // Point at the control this task is about (after a prediction, or straight away for "try" tasks).
    document.querySelectorAll('.pulse-hint').forEach(el => el.classList.remove('pulse-hint'));
    const focusSel = (FOCUS[lv] || {})[p.i];
    if (state.tasksOpen && focusSel && (!t.options || answered)) {
      const el = $(focusSel);
      if (el) {
        if (el.closest('#setup') && !state.setupOpen) setSetupOpen(true);
        void el.offsetWidth;   // restart the animation
        el.classList.add('pulse-hint');
      }
    }
  }
  $('#lessonOpts').addEventListener('click', e => {
    if (e.target.closest('[data-ack]')) { recordTaskAction('acknowledged'); return; }
    const b = e.target.closest('[data-opt]');
    if (!b) return;
    const p = levelProgress(state.level);
    p.answers[p.i] = +b.dataset.opt;
    saveProgress();
    renderLesson();
  });
  $('#taskPrev').addEventListener('click', () => { lessonMiss = null; levelProgress(state.level).i -= 1; saveProgress(); renderLesson(); });
  $('#taskNext').addEventListener('click', () => {
    const lv = state.level, p = levelProgress(lv);
    if (!taskComplete(lv, p.i)) return;
    advanceCompletedTask(lv, p.i);
  });

  // --- Level finished: a short recap, then on to the next level
  function finishLevel(lv, openNext = false) {
    if (!BeamLearning.levelComplete(LEVELS[lv].tasks, levelProgress(lv))) return;
    completedLevels()[lv] = true;
    saveProgress();
    updateRail();
    if (openNext) {
      $('#recap').hidden = true;
      if (lv < MAX_LEVEL) setLevel(lv + 1);
      else {
        renderLesson();
        $('#lessonFeedback').className = 'feedback right';
        $('#lessonFeedback').textContent = '✓ All levels complete! You can revisit any level.';
      }
      return;
    }
    $('#recapTitle').textContent = `Level ${lv} complete: ${LEVELS[lv].name}`;
    $('#recapList').innerHTML = RECAP[lv].map(item => `<li>${item}</li>`).join('');
    $('#recapNext').textContent = lv < MAX_LEVEL ? `Next: ${LEVELS[lv + 1].name} →` : 'Back to the start';
    $('#recapNext').onclick = () => { $('#recap').hidden = true; setLevel(lv < MAX_LEVEL ? lv + 1 : 0); };
    $('#recap').hidden = false;
    $('#recapNext').focus();
  }
  $('#recapStay').addEventListener('click', () => { $('#recap').hidden = true; });

  // --- Progress rail: ✓ for finished levels, the current one named
  function updateRail() {
    const done = completedLevels();
    document.querySelectorAll('.rail button.chip').forEach(c => {
      const n = +c.dataset.level, active = n === state.level;
      const locked = !canVisitLevel(n);
      c.disabled = locked;
      c.setAttribute('aria-disabled', String(locked));
      c.setAttribute('aria-label', `Level ${n}: ${LEVELS[n].name}${locked ? ', locked' : ''}`);
      c.title = locked ? `Complete Level ${n - 1} to unlock Level ${n}.` : `Level ${n} · ${LEVELS[n].name}`;
      c.classList.toggle('locked', locked);
      c.classList.toggle('active', active);
      c.classList.toggle('done', !!done[n]);
      c.querySelector('b').textContent = locked ? '🔒' : done[n] && !active ? '✓' : n;
      if (active) c.setAttribute('aria-current', 'step'); else c.removeAttribute('aria-current');
    });
  }

  // --- One plot at a time, chosen with tabs
  const TABSETS = {
    0: [['section', 'Cross-section', '#secCard']],
    basic: [['plot', 'Deflection', '#plotCard'], ['section', 'Cross-section', '#secCard']],
    3: [['V', 'Shear force', '#pSfd'], ['M', 'Bending moment', '#pBmd'], ['d', 'Deflection', '#pDef']],
    rod: [['shape', 'Bent shape', '#pShape'], ['M', 'Moment', '#pRbmd'], ['V', 'Shear', '#pRsfd'], ['N', 'Axial', '#pRax']],
    6: [['mohr', 'Mohr\'s circle', '#pMohr'], ['elem', 'Stress element', '#pElem'], ['depth', 'Through the depth', '#pDepth']],
    7: [['sigma', 'Normal σ', '#pMap'], ['tau', 'Shear τ', '#pMap'], ['vm', 'von Mises', '#pMap']],
  };
  const PANELS = ['#secCard', '#plotCard', '#pSfd', '#pBmd', '#pDef', '#pShape', '#pRbmd', '#pRsfd', '#pRax', '#pMohr', '#pElem', '#pDepth', '#pMap'];
  state.tab = {};
  function tabsFor(lv) {
    if (lv === 0) return TABSETS[0];
    if (lv <= 2) return TABSETS.basic;
    if (lv === 3) return TABSETS[3];
    if (lv === 6 || lv === 7) return TABSETS[lv];
    return TABSETS.rod.filter(t => t[0] !== 'N' || (res && res.use_f));
  }
  function renderTabs() {
    const lv = state.level, tabs = tabsFor(lv);
    if (!tabs.some(t => t[0] === state.tab[lv])) state.tab[lv] = tabs[0][0];
    const cur = state.tab[lv];
    $('#plotTabs').innerHTML = tabs.map(([id, label]) =>
      `<button role="tab" data-tab="${id}" aria-selected="${id === cur}" tabindex="${id === cur ? 0 : -1}" class="${id === cur ? 'active' : ''}">${label}</button>`).join('');
    const shown = tabs.find(t => t[0] === cur)[2];
    PANELS.forEach(sel => $(sel).classList.toggle('tab-hidden', tabs.some(t => t[2] === sel) && sel !== shown));
  }
  function pickTab(id) {
    state.tab[state.level] = id;
    recordTaskAction(`tab:${id}`);
    renderTabs();
    if (res && good) { if (state.level === 7) updateBend(); else updateReadouts(); drawSectionPreview(); }
  }
  $('#plotTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (b) pickTab(b.dataset.tab);
  });
  $('#plotTabs').addEventListener('keydown', e => {   // arrow keys move between tabs
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = tabsFor(state.level), i = tabs.findIndex(t => t[0] === state.tab[state.level]);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0];
    pickTab(next);
    $(`#plotTabs [data-tab="${next}"]`).focus();
  });

  // --- "Your beam": open in Level 0, a one-line summary afterwards
  function setSetupOpen(open) {
    state.setupOpen = open;
    $('#setup').classList.toggle('open', open);
    $('#setupToggle').textContent = open ? 'Done' : 'Edit';
    $('#setupToggle').setAttribute('aria-expanded', String(open));
  }
  function updateSetupSummary() {
    const d = state.dims[state.section] || {};
    const sizes = sectionInfo(state.section).dims.map(x => `${x.key} ${numD((d[x.key] || 0) * 1000)} ${unitLabel('deflection')}`).join(', ');
    const shape = sectionInfo(state.section).label.replace(/\s*\(.*\)/, '');
    $('#setupSummary').textContent = `${materialInfo(state.material).label} · ${shape} (${sizes}) · ${numL(state.L)} ${unitLabel('length')}`;
  }
  $('#setupToggle').addEventListener('click', () => setSetupOpen(!state.setupOpen));

  // --- New controls glow with a "NEW" badge the first time their level opens
  function markNew(lv) {
    progress.newSeen = progress.newSeen || {};
    if (progress.newSeen[lv]) return;
    progress.newSeen[lv] = true;
    saveProgress();
    document.querySelectorAll(`[data-new="${lv}"]`).forEach(el => {
      el.classList.add('is-new');
      const clear = () => el.classList.remove('is-new');
      el.addEventListener('input', clear, { once: true });
      el.addEventListener('change', clear, { once: true });
      setTimeout(clear, 9000);
    });
  }

  // Explore mode (default): the level's goal and the full beam set-up. Tasks mode: the
  // lesson card with guided tasks. The student switches with the Tasks button.
  function applyMode() {
    const open = !!state.tasksOpen;
    document.body.classList.toggle('tasks-mode', open);
    $('#tasksBtn').setAttribute('aria-pressed', String(open));
    setSetupOpen(!open || state.level === 0);
    if (!open) document.querySelectorAll('.pulse-hint').forEach(el => el.classList.remove('pulse-hint'));
    lessonMiss = null;
    renderLesson();
    if (bend && res) updateBend();
  }
  function setTasksOpen(open) {
    state.tasksOpen = open;
    progress.tasksOpen = open;
    saveProgress();
    applyMode();
    if (open) ($('#taskNext').disabled ? $('#lessonText') : $('#taskNext')).focus();
  }
  $('#tasksBtn').addEventListener('click', () => setTasksOpen(!state.tasksOpen));
  $('#promoBtn').addEventListener('click', () => setTasksOpen(true));
  $('#tasksClose').addEventListener('click', () => setTasksOpen(false));

  function setLevel(n) {
    if (!canVisitLevel(n)) return false;
    state.level = n;
    if (inChallenge()) {
      state.tasksOpen = progress.tasksOpen = true;
      saveProgress();
    }
    document.body.dataset.level = n;
    if (isRod(n)) document.body.dataset.rod = '1'; else delete document.body.dataset.rod;
    fillLoadOptions(n);
    try { history.replaceState(null, '', `#level${n}`); } catch (e) { /* not important */ }
    updateRail();
    $('#learnContent').innerHTML = LEARN[n];
    $('#introLevel').textContent = `Level ${n} of ${MAX_LEVEL}`;
    $('#introTitle').textContent = LEVELS[n].name;
    $('#introGoal').textContent = LEVELS[n].goal;
    $('#promoBtn').textContent = `Try ${LEVELS[n].tasks.length} short tasks →`;
    applyMode();
    renderTabs();
    markNew(n);
    analyze();
  }

  // --- Welcome screen and a three-step tour of the page
  const TOUR = [
    { sel: '.rail', title: 'Levels',
      text: 'The tool opens up in six levels, from a first look at a beam to big bends. Click a number to jump to that level.' },
    { sel: '#levelIntro', title: 'What this level is about',
      text: 'A one-line goal for the level you are in. It changes when you move to another level.' },
    { sel: '#setup', title: 'Your beam',
      text: 'Change the beam\'s length, material and cross-section. Everything updates straight away. Click a note icon for a short explanation.' },
    { sel: '#view', title: 'The 3D view',
      text: 'Your cantilever. The wall is the fixed end; the other end is free. From Level 1 you can grab the orange handles and push it.' },
    { sel: '#viewbar', title: 'View buttons',
      text: 'Look from a corner (Isometric), from the front, from the top, or along the beam (Side).' },
    { sel: '#scaleBadge', title: 'How big is the bend?',
      text: 'Real bends are tiny, so they are drawn magnified. This badge says by how much. Tick "Real size" to see the true bend.' },
    { sel: '#loadbar', title: 'Load controls',
      text: 'Sliders and number boxes for this level\'s loads. Level 0 has none yet: the force slider appears in Level 1.' },
    { sel: '#resultCard', title: 'The key number',
      text: 'The most important result for this level, in big type. It changes as soon as you change the beam or the loads.' },
    { sel: '#plotsCard', title: 'Plots',
      text: 'Switch plots with the tabs. Hover over a plot to read values, and use ⤢ to make it big.' },
    { sel: '.actions', title: 'Undo, reset and help',
      text: 'Undo your last change (Ctrl+Z), go back to the starting beam, or replay this tour with ?.' },
    { sel: '#tasksBtn', title: 'Tasks, when you are ready',
      text: 'Once you know your way around, open Tasks for short predict-and-try challenges on each level.' },
    { sel: '.rail button[data-level="6"]', title: 'Stresses inside the beam',
      text: 'Levels 6 and 7 look inside the material: Mohr\'s circle for one point, and colour maps of stress for the whole beam.' },
  ];
  let tourStep = -1, tourSteps = [];
  function showWelcome() {
    $('#welcome').hidden = false;
    $('#startBtn').focus();
  }
  function closeWelcome(withTour) {
    $('#welcome').hidden = true;
    progress.welcomed = true;
    saveProgress();
    if (withTour) startTour();
  }
  function startTour() {
    // Only the parts that are on screen at this level (e.g. no scale badge in Level 0).
    tourSteps = TOUR.filter(step => { const el = $(step.sel); return el && el.offsetParent !== null; });
    showTour(0);
  }
  function endTour() {
    tourStep = -1;
    $('#coachCard').hidden = $('#coachHole').hidden = $('#coachBlock').hidden = true;
  }
  function placeTour() {
    const step = tourSteps[tourStep], el = step && $(step.sel);
    if (!el) return;
    const r = el.getBoundingClientRect(), pad = 6, hole = $('#coachHole');
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
    const card = $('#coachCard'), cw = card.offsetWidth, ch = card.offsetHeight, m = 16;
    // Prefer below the part, then above, then beside it; always keep the card on screen.
    let x = r.left, y = r.bottom + m;
    if (y + ch > innerHeight - m) y = r.top - ch - m;
    if (y < m) {
      y = clamp(r.top, m, innerHeight - ch - m);
      x = r.right + m + cw < innerWidth ? r.right + m : r.left - cw - m;
    }
    card.style.left = `${clamp(x, m, innerWidth - cw - m)}px`;
    card.style.top = `${clamp(y, m, innerHeight - ch - m)}px`;
  }
  function showTour(i) {
    if (i < 0 || i >= tourSteps.length) return endTour();
    tourStep = i;
    const step = tourSteps[i], el = $(step.sel);
    el.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    $('#coachTitle').textContent = step.title;
    $('#coachText').textContent = step.text;
    $('#coachCount').textContent = `${i + 1} of ${tourSteps.length}`;
    $('#coachNext').textContent = i === tourSteps.length - 1 ? 'Start exploring' : 'Next';
    $('#coachCard').hidden = $('#coachHole').hidden = $('#coachBlock').hidden = false;
    placeTour();
    setTimeout(placeTour, 350);   // after any scrolling
    $('#coachNext').focus();
  }
  window.addEventListener('resize', () => { if (tourStep >= 0) placeTour(); });
  window.addEventListener('scroll', () => { if (tourStep >= 0) placeTour(); }, true);
  $('#startBtn').addEventListener('click', () => closeWelcome(true));
  $('#skipTour').addEventListener('click', () => {
    closeWelcome(false);
    endTour();
    progress.mode = 'explore';
    saveProgress();
    updateRail();
    setTasksOpen(false);
  });
  $('#challengeBtn').addEventListener('click', () => {
    closeWelcome(false);
    endTour();
    $('#recap').hidden = true;
    progress.mode = 'challenge';
    progress.challenge = {done: {}, levels: {}};
    state.tasksOpen = progress.tasksOpen = true;
    saveProgress();
    restoreExample(false);
    setView('iso', false);
    setLevel(0);
    $('#lessonText').focus();
  });
  $('#helpBtn').addEventListener('click', showWelcome);
  $('#openDocumentation').addEventListener('click', () => {
    closeWelcome(false);
    endTour();
    closePopover();
    setPlotExpanded(false);
    $('#documentationPanel').hidden = false;
    $('#right').classList.add('documentation-open');
    $('#closeDocumentation').focus({ preventScroll: true });
    $('#documentationPanel').scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  });
  $('#closeDocumentation').addEventListener('click', () => {
    $('#documentationPanel').hidden = true;
    $('#right').classList.remove('documentation-open');
    $('#helpBtn').focus({ preventScroll: true });
  });
  $('#coachNext').addEventListener('click', () => showTour(tourStep + 1));
  $('#coachSkip').addEventListener('click', endTour);

  // --- Enlarge the plot to fill most of the screen
  function setPlotExpanded(on) {
    $('#plotsCard').classList.toggle('expanded', on);
    $('#plotShade').hidden = !on;
    $('#plotExpand').textContent = on ? '✕' : '⤢';
    $('#plotExpand').setAttribute('aria-pressed', String(on));
    $('#plotExpand').setAttribute('aria-label', on ? 'Close the large plot' : 'Enlarge the plot');
    $('#plotExpand').title = on ? 'Close the large plot' : 'Enlarge the plot';
  }
  $('#plotExpand').addEventListener('click', () => setPlotExpanded(!$('#plotsCard').classList.contains('expanded')));
  $('#plotShade').addEventListener('click', () => setPlotExpanded(false));

  // --- Note icons open help on click or tap.
  function makeCommentIcon() {
    const icon = document.createElement('button');
    icon.type = 'button';
    icon.dataset.autoClose = 'true';
    icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7 9h10M7 13h7" stroke="currentColor" stroke-width="1.8"/></svg>';
    icon.setAttribute('aria-expanded', 'false');
    icon.setAttribute('aria-controls', 'popover');
    return icon;
  }
  function syncComment(source, icon, visible) {
    const text = source.textContent.trim();
    icon.className = `${source.className} hint scene-comment`;
    icon.style.display = visible && text ? '' : 'none';
    icon.dataset.tip = text;
    icon.setAttribute('aria-label', `Show comment: ${text}`);
    if (popFor === icon) {
      if (!visible || !text) closePopover();
      else $('#popover').textContent = text;
    }
  }
  function syncSceneComments() {
    if (!overlayComments.length) {
      for (const selector of ['#devBadge', '#slender', '#bigBend', '#warn']) {
        const source = $(selector), icon = makeCommentIcon();
        source.after(icon);
        overlayComments.push({ source, icon });
      }
    }
    for (const { source, icon } of overlayComments) {
      source.style.display = 'none';
      syncComment(source, icon, !source.hidden);
    }
  }
  function convertHints(root = document) {
    root.querySelectorAll('.hint:not(.scene-comment)').forEach(h => {
      if (h.hasAttribute('title')) {
        h.dataset.tip = h.getAttribute('title');
        h.removeAttribute('title');
      }
      h.innerHTML = NOTE_ICON;
      h.setAttribute('role', 'button');
      h.setAttribute('tabindex', '0');
      if (!h.hasAttribute('aria-label')) h.setAttribute('aria-label', 'Show explanatory note');
      h.setAttribute('aria-controls', 'popover');
      if (!h.hasAttribute('aria-expanded')) h.setAttribute('aria-expanded', 'false');
    });
  }
  let popFor = null;
  let popTimer = null;
  function closePopover() {
    clearTimeout(popTimer);
    if (popFor) popFor.setAttribute('aria-expanded', 'false');
    $('#popover').hidden = true;
    popFor = null;
  }
  function togglePopover(h) {
    if (popFor === h) return closePopover();
    closePopover();
    const pop = $('#popover');
    pop.textContent = h.dataset.help
      ? `${$(h.dataset.help).textContent} ${$('#advancedNotation').textContent}`
      : h.dataset.tip;
    pop.hidden = false;
    popFor = h;
    h.setAttribute('aria-expanded', 'true');
    if (h.dataset.autoClose) popTimer = setTimeout(closePopover, 5000);
    const r = h.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    let y = r.bottom + 8;
    if (y + ph > innerHeight - 8) y = r.top - ph - 8;
    pop.style.left = `${clamp(r.left + r.width / 2 - pw / 2, 8, innerWidth - pw - 8)}px`;
    pop.style.top = `${y}px`;
  }
  document.addEventListener('click', e => {
    const h = e.target.closest('.hint');
    if (h) { e.preventDefault(); togglePopover(h); return; }
    if (!e.target.closest('#popover')) closePopover();
  });

  // --- Undo: snapshots of the student's choices (one per burst of changes)
  const undoStack = [];
  let lastRemember = 0;
  function snapshotState() {
    const { L, section, material, dims, P, w, M, F, ypt, theta, frac, loadType, cut, trueScale, big, advanced, iExpr, wExpr, units, iUnit, wUnit, zoom, showText, manualI } = state;
    return JSON.stringify({ L, section, material, dims, P, w, M, F, ypt, theta, frac, loadType, cut, trueScale, big, advanced, iExpr, wExpr, units, iUnit, wUnit, zoom, showText, manualI });
  }
  function remember(force = false) {
    const now = performance.now();
    if (force || now - lastRemember > 800) {
      const snap = snapshotState();
      if (undoStack[undoStack.length - 1] !== snap) undoStack.push(snap);
      if (undoStack.length > 60) undoStack.shift();
      $('#undoBtn').disabled = false;
    }
    lastRemember = now;
  }
  function undo() {
    const snap = undoStack.pop();
    $('#undoBtn').disabled = !undoStack.length;
    if (!snap) return;
    Object.assign(state, JSON.parse(snap));
    setBig(!!state.big);
    syncInputs();
    analyze();
  }
  $('#undoBtn').addEventListener('click', undo);

  // --- Keyboard: Esc closes things, Ctrl/Cmd+Z undoes, Enter/Space opens a hint
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closePopover();
      if (!$('#coachCard').hidden) endTour();
      if ($('#plotsCard').classList.contains('expanded')) setPlotExpanded(false);
      if (!$('#recap').hidden) $('#recap').hidden = true;
      if (!$('#welcome').hidden) closeWelcome(false);
      return;
    }
    const a = document.activeElement;
    if ((e.key === 'Enter' || e.key === ' ') && a && a.classList.contains('hint')) { e.preventDefault(); togglePopover(a); return; }
    const typing = a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.type !== 'range';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); }
  });

  // ---------------------------------------------------------------------------
  // Controls
  // ---------------------------------------------------------------------------
  const THEME_KEY = 'purelyBrowserBeamExplorer.theme';
  let selectedTheme = BeamThemes.defaultTheme;
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (Object.hasOwn(BeamThemes.presets, saved)) selectedTheme = saved;
  } catch (error) { /* Theme storage is optional. */ }
  function applyTheme(redraw = true) {
    closePopover();
    for (const [key, value] of Object.entries(BeamThemes.palette(selectedTheme))) {
      document.documentElement.style.setProperty(`--${key}`, value);
    }
    // Advanced mode darkens only the controls beneath the visualizer.
    for (const [key, value] of Object.entries(BeamThemes.palette(selectedTheme, state.advanced))) {
      $('#loadbar').style.setProperty(`--${key}`, value);
    }
    document.documentElement.dataset.theme = selectedTheme;
    $('#themeSelect').value = selectedTheme;
    MOHR_COL.th = css('--ink');
    MOHR_COL.r = css('--muted');
    builtKey = '';
    if (redraw && res && good) {
      buildScene();
      drawSectionPreview();
      updateSlenderness();
    }
  }
  $('#themeSelect').addEventListener('change', () => {
    const name = $('#themeSelect').value;
    if (!Object.hasOwn(BeamThemes.presets, name)) return;
    selectedTheme = name;
    try { localStorage.setItem(THEME_KEY, selectedTheme); } catch (error) { /* optional */ }
    applyTheme();
  });
  function syncInertiaInput() {
    const input = $('#inertiaInput');
    input.disabled = !res;
    $('#calculatedInertiaBtn').disabled = !res || (!state.advanced && state.manualI === null);
    input.setAttribute('aria-label', `Second moment of area in ${unitLabel('inertia')}`);
    const value = state.advanced ? res?.section.I : state.manualI ?? res?.section.calculated_I;
    if (document.activeElement !== input) input.value = value == null ? '' : Number(shown(value, 'inertia').toPrecision(12));
  }
  function syncAdvanced() {
    closePopover();
    document.documentElement.dataset.advanced = String(state.advanced);
    applyTheme(false);
    $('#advancedBtn').setAttribute('aria-pressed', String(state.advanced));
    $('#advancedBtn').textContent = state.advanced ? 'Advanced · On' : 'Advanced';
    $('#advancedPanel').hidden = !state.advanced;
    $('#inertiaExpr').value = convertedExpression(state.iExpr, state.iUnit, state.units, 'inertia');
    $('#weightExpr').value = convertedExpression(state.wExpr, state.wUnit, state.units, 'dist_load');
    MOHR_COL.th = css('--ink');
    MOHR_COL.r = css('--muted');
    builtKey = '';
    syncInertiaInput();
  }
  $('#advancedBtn').addEventListener('click', () => {
    if (!res) return;
    remember(true);
    if (!state.iExpr) { state.iExpr = String(res.section.I); state.iUnit = 'MKS'; }
    if (!state.wExpr) { state.wExpr = String(res.use_w ? res.w : state.w); state.wUnit = 'MKS'; }
    state.advanced = !state.advanced;
    syncAdvanced();
    analyze();
  });
  let spatialTimer;
  for (const [id, key] of [['#inertiaExpr', 'iExpr'], ['#weightExpr', 'wExpr']]) {
    $(id).addEventListener('input', () => {
      remember();
      state[key] = $(id).value;
      state[key === 'iExpr' ? 'iUnit' : 'wUnit'] = state.units;
      clearTimeout(spatialTimer);
      spatialTimer = setTimeout(analyze, 350);
    });
  }
  const lenSlider = $('#lenSlider'), lenInput = $('#lenInput'), secSelect = $('#secSelect'), matSelect = $('#matSelect');
  const forceSlider = $('#forceSlider'), forceInput = $('#forceInput');
  const udlSlider = $('#udlSlider'), udlInput = $('#udlInput');
  const momSlider = $('#momSlider'), momInput = $('#momInput');
  const axSlider = $('#axSlider'), axInput = $('#axInput');
  const LOAD_INPUTS = { P: [forceSlider, forceInput], w: [udlSlider, udlInput], M: [momSlider, momInput], F: [axSlider, axInput] };
  const loadQuantity = key => ({P:'force', w:'dist_load', M:'moment', F:'force'})[key];
  function syncMaterial() {
    matSelect.innerHTML = CONFIG.materials.map(m => `<option value="${m.id}">${m.label}</option>`).join('');
    matSelect.value = state.material;
    const material = materialInfo(state.material);
    matSelect.title = material.label;
    const text = gpa(material.E), split = text.lastIndexOf(' ');
    $('#materialEValue').textContent = text.slice(0, split);
    $('#materialEUnit').textContent = text.slice(split + 1);
  }
  function syncUnitControls() {
    $('#unitSelect').value = state.units;
    for (const el of [lenSlider, lenInput]) {
      el.min = shown(0.1, 'length'); el.max = shown(10, 'length'); el.step = shown(0.05, 'length');
      el.value = shown(state.L, 'length');
    }
    document.querySelectorAll('[data-unit]').forEach(el => { el.textContent = unitLabel(el.dataset.unit); });
    for (const [sel, sym, q] of [['#pSfd .unit', 'V', 'force'], ['#pBmd .unit', 'M', 'moment'], ['#pDef .unit', 'δ', 'deflection']]) {
      $(sel).textContent = `${sym}, in ${unitLabel(q)}`;
    }
    lenInput.setAttribute('aria-label', `Beam length in ${unitLabel('length')}`);
    Object.entries(LOAD_INPUTS).forEach(([key, [slider, input]]) => {
      const q = loadQuantity(key);
      input.setAttribute('aria-label', `${key} in ${unitLabel(q)}`);
      slider.setAttribute('aria-label', `${key} in ${unitLabel(q)}`);
      if (!res) {
        for (const el of [slider, input]) { el.value = shown(state[key], q); }
      }
    });
    const labels = Object.values(CONFIG.units).flatMap(system => Object.values(system.labels));
    $('#setup').style.setProperty('--beam-unit-width', `${Math.max(...labels.map(text => text.length))}ch`);
    syncMaterial();
    $('#inertiaHint').textContent = `Moment of inertia I(x), in ${unitLabel('inertia')}: example ${convertedExpression('3e-7*(1-0.5*x/L)', 'MKS', state.units, 'inertia')}. Must stay positive. Controls bending stiffness and stress; the section drawing and area keep the chosen shape.`;
    $('#weightHint').textContent = `Weight / distributed load w(x), in ${unitLabel('dist_load')}: example ${convertedExpression('500*(1-x/L)', 'MKS', state.units, 'dist_load')}. Positive acts downward. Applies when a distributed load is selected.`;
    $('#advancedNotation').textContent = `x = 0 at the wall, x = L at the free end, in ${unitLabel('length')}. Use x, L, pi, sin, cos, exp, sqrt, or where(x<L/2, 500, 0). Powers: ^ or **.`;
    $('#bigNote').textContent = `⚠ Large bends: stresses far above what real materials take (steel yields ≈ ${quantityText(250e6, 'stress')}).`;
    if (res) syncLoadControls();
  }
  $('#unitSelect').addEventListener('change', () => {
    if (!CONFIG) return;
    remember(true);
    state.units = $('#unitSelect').value;
    syncInputs();
    analyze();
  });
  $('#inertiaInput').addEventListener('input', event => {
    const input = event.target;
    const value = Number(input.value) * factor('inertia');
    if (input.value.trim() && (!Number.isFinite(value) || value <= 0)) {
      input.parentElement.classList.add('invalid');
      setWarning(`Second moment of area I must be positive, in ${unitLabel('inertia')}.`);
      return;
    }
    remember();
    state.manualI = input.value.trim() ? value : null;
    if (state.advanced) {
      clearTimeout(spatialTimer);
      state.iExpr = String(state.manualI ?? res.section.calculated_I);
      state.iUnit = 'MKS';
      $('#inertiaExpr').value = convertedExpression(state.iExpr, state.iUnit, state.units, 'inertia');
    }
    input.parentElement.classList.remove('invalid');
    $('#calculatedInertiaBtn').disabled = !res || (!state.advanced && state.manualI === null);
    analyze();
  });
  $('#inertiaInput').addEventListener('blur', syncInertiaInput);
  $('#calculatedInertiaBtn').addEventListener('click', () => {
    if (!res) return;
    remember(true);
    state.manualI = null;
    if (state.advanced) {
      clearTimeout(spatialTimer);
      state.iExpr = String(res.section.calculated_I);
      state.iUnit = 'MKS';
      $('#inertiaExpr').value = convertedExpression(state.iExpr, state.iUnit, state.units, 'inertia');
    }
    syncInertiaInput();
    $('#inertiaInput').value = Number(shown(res.section.calculated_I, 'inertia').toPrecision(12));
    analyze();
  });
  const loadSelect = $('#loadSelect'), cutSlider = $('#cutSlider');

  function setWarning(msg) {
    $('#warn').textContent = msg ? '⚠ ' + msg : '';
    syncSceneComments();
  }

  function setView(v, redraw = true) {
    state.view = v;
    document.querySelectorAll('.viewbar button[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    if (!redraw) return;
    recordTaskAction(`view:${v}`);
    setWarning('');
    fitCamera();
    updateBend();
  }

  function renderDimInputs() {
    const box = $('#dims');
    box.innerHTML = '';
    for (const d of sectionInfo(state.section).dims) {
      const f = document.createElement('label');
      f.className = 'field';
      f.innerHTML = `<span class="flabel"><span title="${d.label}">${d.key}</span> <abbr class="hint" title="${d.hint}">${NOTE_ICON}</abbr></span>
        <span class="inbox"><input type="number" min="0.001" max="2" step="0.001"
          value="${shown(state.dims[state.section][d.key], 'length')}" data-key="${d.key}"><em>${unitLabel('length')}</em></span>`;
      const input = f.querySelector('input');
      input.setAttribute('aria-label', `${d.label} in ${unitLabel('length')}`);
      input.min = shown(0.001, 'length'); input.max = shown(2, 'length'); input.step = shown(0.001, 'length');
      box.appendChild(f);
    }
    convertHints(box);
  }

  // Slider ranges come from the worker: fixed for Levels 1-3, beam-dependent for Level 4.
  function syncLoadControls() {
    const lv = res.level;
    Object.entries(LOAD_INPUTS).forEach(([key, [slider, input]]) => {
      const lim = res.limits[key];
      if (!lim) return;
      const step = fracLoads(lv) ? lim / 200 : 10;
      const q = loadQuantity(key);
      for (const el of [slider, input]) { el.min = -shown(lim, q); el.max = shown(lim, q); el.step = shown(step, q); }
      const v = shown(fracLoads(lv) ? state.frac[lv][key] * lim : state[key], q);
      slider.value = v;
      if (document.activeElement !== input) input.value = v;
    });
  }

  // Loads: Levels 1-3 keep newtons; Level 4 keeps a fraction of its limits.
  function setLoad(kind, value, from) {
    const q = loadQuantity(kind);
    if (from) value *= factor(q);
    if (from) remember();
    const lim = res ? res.limits[kind] : CONFIG.limits[kind];
    const [slider, input] = LOAD_INPUTS[kind];
    if (!Number.isFinite(value) || Math.abs(value) > lim) {
      const unit = unitLabel(q);
      const what = { P: 'force', w: 'load', M: 'moment', F: 'axial force' }[kind];
      setWarning(`The ${what} must be between −${num(shown(lim, q))} ${unit} and ${num(shown(lim, q))} ${unit}.`);
      input.parentElement.classList.add('invalid');
      return;
    }
    input.parentElement.classList.remove('invalid');
    if (fracLoads(state.level)) state.frac[state.level][kind] = value / lim;
    else state[kind] = value;
    if (from !== slider) slider.value = shown(value, q);
    if (from !== input) input.value = shown(value, q);
    recordTaskAction(kind);
    recordTaskAction(`load:${state.loadType[state.level]}`);
    if (!from) recordTaskAction(`drag:${kind}`);
    if (Math.abs(value) <= lim * 0.05) recordTaskAction('load:zero');
    if (value > 0) recordTaskAction('load:positive');
    if (value < 0) recordTaskAction('load:negative');
    analyze();
  }
  forceSlider.addEventListener('input', () => setLoad('P', parseFloat(forceSlider.value), forceSlider));
  forceInput.addEventListener('input', () => setLoad('P', parseFloat(forceInput.value), forceInput));
  udlSlider.addEventListener('input', () => setLoad('w', parseFloat(udlSlider.value), udlSlider));
  udlInput.addEventListener('input', () => setLoad('w', parseFloat(udlInput.value), udlInput));
  momSlider.addEventListener('input', () => setLoad('M', parseFloat(momSlider.value), momSlider));
  momInput.addEventListener('input', () => setLoad('M', parseFloat(momInput.value), momInput));
  axSlider.addEventListener('input', () => setLoad('F', parseFloat(axSlider.value), axSlider));
  axInput.addEventListener('input', () => setLoad('F', parseFloat(axInput.value), axInput));

  loadSelect.addEventListener('change', () => {
    remember();
    state.loadType[state.level] = loadSelect.value;
    recordTaskAction(`load:${loadSelect.value}`);
    document.body.dataset.load = loadSelect.value;
    analyze();
  });
  // With three or more loads (Level 5 "combined"), the load bar shows one slider at a time,
  // chosen with a small switcher, so the bar stays one row and the 3D view keeps its size.
  const PICK_NAMES = { P: 'P', w: 'w', M: 'M₀', F: 'F' };
  const PICK_GROUPS = { P: '#gP', w: '#gW', M: '#gM', F: '#gF' };
  function updatePicker() {
    const active = [['P', res.use_p], ['w', res.use_w && !state.advanced], ['M', res.use_m], ['F', res.use_f]].filter(a => a[1]).map(a => a[0]);
    const many = active.length >= 3;
    if (many && !active.includes(state.pick)) state.pick = active[0];
    $('#loadPick').hidden = !many;
    $('#loadPickBtns').innerHTML = many
      ? active.map(k => `<button data-pick="${k}" class="${k === state.pick ? 'active' : ''}">${PICK_NAMES[k]}</button>`).join('') : '';
    Object.entries(PICK_GROUPS).forEach(([k, sel]) => $(sel).classList.toggle('pickhide', many && k !== state.pick));
  }
  $('#loadPickBtns').addEventListener('click', e => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    state.pick = b.dataset.pick;
    updatePicker();
  });

  // The Type of load menu offers the loads of the current level.
  function fillLoadOptions(lv) {
    const opts = LOAD_OPTIONS[lv];
    if (!opts) return;
    loadSelect.innerHTML = opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    if (!opts.some(([v]) => v === state.loadType[lv])) state.loadType[lv] = 'point';
    loadSelect.value = document.body.dataset.load = state.loadType[lv];
  }
  function setCut(frac) {
    if (state.level === 6) remember();
    state.cut = clamp(frac, 0, 1);
    cutSlider.value = state.cut;
    recordTaskAction('cut');
    if (state.level === 6) drawMohrControls();
    if (state.level === 6) analyze(); else updateBend();   // Level 6: the stresses come from the worker
  }
  function setPoint(ypt, theta) {
    remember();
    if (ypt !== null) state.ypt = clamp(ypt, -1, 1);
    if (theta !== null) state.theta = clamp(Math.round(theta), -90, 90);
    if (ypt !== null && Math.abs(state.ypt) <= 0.05) recordTaskAction('y:middle');
    if (theta !== null) recordTaskAction('theta');
    drawMohrControls();
    analyze();
  }
  // Levels 6-7: everyday loads or large bends.
  function setBig(on) {
    state.big = on;
    document.querySelectorAll('#bigPick [data-big]').forEach(b => {
      b.classList.toggle('active', (b.dataset.big === '1') === on);
      b.setAttribute('aria-pressed', String((b.dataset.big === '1') === on));
    });
    if (CONFIG && (state.level === 6 || state.level === 7)) analyze();
  }
  $('#bigPick').addEventListener('click', e => {
    const b = e.target.closest('[data-big]');
    if (b) { remember(); setBig(b.dataset.big === '1'); }
  });
  setBig(state.big);
  $('#ySlider').addEventListener('input', event => setPoint(parseFloat(event.target.value), null));
  $('#thSlider').addEventListener('input', event => setPoint(null, parseFloat(event.target.value)));
  cutSlider.addEventListener('input', () => setCut(parseFloat(cutSlider.value)));
  $('#trueScale').addEventListener('change', e => { state.trueScale = e.target.checked; updateBend(); });
  state.shearDir = true;
  $('#shearDirToggle').addEventListener('change', e => {
    state.shearDir = e.target.checked;
    $('#shearDirNote').hidden = !state.shearDir;
    if (res && isRod(res.level)) drawRodCompare();
  });

  lenSlider.addEventListener('input', () => {
    remember();
    const previous = state.L;
    state.L = parseFloat(lenSlider.value) * factor('length');
    lenInput.value = shown(state.L, 'length');
    if (state.L > previous && state.L >= 0.1 && state.L <= 10) recordTaskAction('length:increase');
    analyze();
  });
  lenInput.addEventListener('input', () => {
    const v = parseFloat(lenInput.value) * factor('length');
    if (!Number.isFinite(v)) return setWarning(`Beam length must be a number in ${unitLabel('length')}.`);
    remember();
    state.L = v;
    if (Math.abs(v - 1) <= 0.0001) recordTaskAction('length:return');
    if (v >= 0.1 && v <= 10) lenSlider.value = shown(v, 'length');
    analyze();
  });
  matSelect.addEventListener('change', () => { remember(); state.material = matSelect.value; syncMaterial(); analyze(); });
  secSelect.addEventListener('change', () => {
    remember();
    state.section = secSelect.value;
    recordTaskAction('section');
    recordTaskAction(`section:${state.section}`);
    state.manualI = null;
    renderDimInputs();
    analyze();
  });
  $('#dims').addEventListener('input', e => {
    const input = e.target;
    if (!input.dataset.key) return;
    remember();
    state.manualI = null;
    state.dims[state.section] = { ...state.dims[state.section], [input.dataset.key]: parseFloat(input.value) * factor('length') };
    if (state.section === 'circle' && input.dataset.key === 'r' && state.tasksOpen) {
      const p = levelProgress(state.level), value = state.dims.circle.r;
      const baseline = p.baselines?.[p.i];
      if (Number.isFinite(value) && value > 0 && value <= 2 && value > baseline) recordTaskAction('radius:increase');
    }
    input.parentElement.classList.add('invalid'); // cleared when the calculation worker accepts it
    analyze();
  });

  // --- Dragging in the 3D view: the tip (P), the load bar (w) and, in Level 3, the cut.
  const canvas = renderer.domElement;
  const toScreen = v => {
    const p = v.clone().project(camera);
    return { x: ((p.x + 1) / 2) * view.clientWidth, y: ((1 - p.y) / 2) * view.clientHeight };
  };
  function grabTarget(e) {
    if (!bend || !res || res.level === 0) return null;
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const near = v => { const p = toScreen(v); return Math.hypot(p.x - mx, p.y - my) < 40; };
    if ((res.level === 3 || res.level === 6) && near(bend.cut.handle.position)) return 'cut';
    if (res.use_p && (near(bend.handle.position) || near(bend.tip))) return 'P';
    if (!state.advanced && res.use_w && (near(bend.udl.handle.position) || near(bend.mid))) return 'w';
    return null;
  }
  // Position along the beam whose centre line is drawn closest to the pointer.
  function beamXAt(e) {
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = 0, bestD = Infinity;
    for (let i = 0; i <= 100; i++) {
      const a = (i / 100) * res.L, c = bend.centre(a), p = toScreen(new THREE.Vector3(c.x, c.y, 0));
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bestD) { bestD = d; best = a; }
    }
    return best;
  }
  // Which part of the beam the pointer is on: the wall end, the free end, or elsewhere on the beam.
  function pickPart(e) {
    if (!bend || !res) return null;
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const { min, max } = bend.wallBox;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const p = toScreen(new THREE.Vector3(x, y, z));
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    const root = toScreen(new THREE.Vector3(0, 0, 0));
    if ((mx >= x0 - 8 && mx <= x1 + 8 && my >= y0 - 8 && my <= y1 + 8) || Math.hypot(mx - root.x, my - root.y) < 40) return 'fixed';
    const tip = toScreen(bend.tip);
    if (Math.hypot(mx - tip.x, my - tip.y) < 45) return 'free';
    for (let i = 0; i <= 40; i++) {
      const c = bend.centre((i / 40) * res.L), p = toScreen(new THREE.Vector3(c.x, c.y, 0));
      if (Math.hypot(mx - p.x, my - p.y) < 30) return 'beam';
    }
    return null;
  }
  // A "find" task is open: a click on a part either counts, or gets a gentle hint.
  function tryFind(e) {
    if (!state.tasksOpen) return false;
    const t = currentTask();
    if (!t || !t.find) return false;
    const hit = pickPart(e);
    if (!hit) return false;
    const p = levelProgress(state.level), got = p.answers[p.i] || [];
    if (t.find.includes(hit)) {
      if (got.includes(hit)) return false;   // already found: let the click drag as usual
      p.answers[p.i] = [...got, hit];
      progress.seen[hit] = true;
      lessonMiss = null;
      saveProgress();
      renderLesson();
      updateBend();
      return true;
    }
    lessonMiss = hit === 'beam'
      ? 'Not quite: that\'s the middle of the beam. Look at its two ends.'
      : `Not quite: that's the ${PART_NAMES[hit].toLowerCase()}. Try again.`;
    renderLesson();
    return true;
  }

  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    if (tryFind(e)) { e.preventDefault(); return; }
    const kind = grabTarget(e);
    if (!kind) return;
    if (kind === 'cut') {
      const a = toScreen(new THREE.Vector3(0, 0, 0)), b = toScreen(new THREE.Vector3(res.L, 0, 0));
      if (Math.hypot(a.x - b.x, a.y - b.y) < 30) {
        setWarning('From the side you are looking along the beam. Switch to Isometric, Front or Top view to move the cut.');
        return;
      }
      drag = { kind };
    } else {
      const x = kind === 'P' ? res.L : (res.level === 3 || res.level === 6 ? (state.cut > 0.5 ? 0.3 : 0.7) : 0.5) * res.L;
      // Screen pixels per metre of vertical movement at the grabbed point.
      const ppm = toScreen(new THREE.Vector3(x, -1, 0)).y - toScreen(new THREE.Vector3(x, 0, 0)).y;
      if (ppm < 1) {
        setWarning('From the top you can\'t see up/down movement. Switch to Front, Side or Isometric view to drag the beam.');
        return;
      }
      drag = { kind, x, y: e.clientY, start: kind === 'P' ? res.P : res.w, ppm, scale: drawScale() };
    }
    canvas.setPointerCapture(e.pointerId);
    view.style.cursor = 'grabbing';
    if (!progress.dragged) { progress.dragged = true; saveProgress(); }
    if (drag.kind !== 'cut') remember();
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) {
      const t = state.tasksOpen ? currentTask() : null;
      view.style.cursor = t && t.find && pickPart(e) ? 'pointer' : grabTarget(e) ? 'grab' : '';
      return;
    }
    if (drag.kind === 'cut') { setCut(beamXAt(e) / res.L); return; }
    // The grabbed point follows the pointer: turn its drawn movement into a real deflection,
    // then into a load using the deflection one unit of load causes there (from the worker).
    const dTrue = (e.clientY - drag.y) / drag.ppm / drag.scale;
    const perUnit = -unitAt(drag.kind, drag.x);
    const lim = res.limits[drag.kind];
    const step = fracLoads(res.level) ? lim / 200 : 10;
    const load = clamp(Math.round((drag.start + dTrue / perUnit) / step) * step, -lim, lim);
    setLoad(drag.kind, load, null);
  });
  const endDrag = () => { drag = null; view.style.cursor = ''; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  function restoreExample(run = true) {
    Object.assign(state, {
      L: DEFAULTS.L, section: DEFAULTS.section, material: DEFAULTS.material, dims: defaultDims(),
      P: DEFAULTS.P, w: DEFAULTS.w, M: DEFAULTS.M, F: DEFAULTS.F, ypt: 1, theta: 0,
      frac: DEFAULT_FRAC(), loadType: DEFAULT_LOADTYPE(), cut: 0.5, trueScale: false, zoom: 1, showText: true,
      advanced: false, iExpr: '', wExpr: '', iUnit: 'MKS', wUnit: 'MKS', manualI: null,
    });
    setBig(false);
    syncInputs();
    setWarning('');
    if (run) analyze();
  }
  $('#resetBtn').addEventListener('click', () => { remember(true); restoreExample(); });
  $('#learnToggle').addEventListener('click', () => {
    const card = $('#learn');
    card.classList.toggle('closed');
    $('#learnToggle').textContent = card.classList.contains('closed') ? 'show' : 'hide';
  });
  document.querySelectorAll('button.chip').forEach(c => c.addEventListener('click', () => setLevel(+c.dataset.level)));
  $('#learn').addEventListener('click', e => {
    const go = e.target.closest('[data-go]');
    if (go) setLevel(+go.dataset.go);
  });
  document.querySelectorAll('.viewbar button[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

  function syncVisualizerText() {
    view.dataset.textVisible = String(state.showText);
    $('#textToggle').textContent = state.showText ? 'Hide text' : 'Show text';
    $('#textToggle').setAttribute('aria-pressed', String(state.showText));
    if (!state.showText && popFor && view.contains(popFor)) closePopover();
  }
  $('#textToggle').addEventListener('click', () => {
    remember(true);
    state.showText = !state.showText;
    syncVisualizerText();
  });

  function syncInputs() {
    syncVisualizerText();
    syncAdvanced();
    syncUnitControls();
    secSelect.value = state.section;
    matSelect.value = state.material;
    cutSlider.value = state.cut;
    drawMohrControls();
    fillLoadOptions(state.level);
    $('#trueScale').checked = state.trueScale;
    document.querySelectorAll('.inbox.invalid').forEach(b => b.classList.remove('invalid'));
    renderDimInputs();
    if (frame) { fitCamera(); render(); }
  }

  new ResizeObserver(() => {
    view.style.setProperty('--viewbar-h', `${$('#viewbar').offsetHeight}px`);
    fitCamera(); render();
  }).observe(view);
  new ResizeObserver(() => {
    view.style.setProperty('--viewbar-h', `${$('#viewbar').offsetHeight}px`);
    fitCamera(); render();
  }).observe($('#viewbar'));
  new ResizeObserver(() => { if (res && good) { updateReadouts(); drawSectionPreview(); } }).observe($('#plotsBody'));

  // ---------------------------------------------------------------------------
  // Start: load the menus from the worker, then analyse the default beam.
  // ---------------------------------------------------------------------------
  const skipWelcome = /notour/.test(location.hash);   // e.g. a teacher's direct link: #level3&notour
  async function start() {
    try {
      const reply = await BeamWorker.request('config');
      if (!reply.ok) throw new Error(reply.error);
      CONFIG = reply.data;
    } catch (e) {
      showServerProblem(true);
      return;
    }
    syncMaterial();
    secSelect.innerHTML = CONFIG.sections.map(s => `<option value="${s.id}">${s.label}</option>`).join('');
    state.dims = defaultDims();
    syncInputs();
    setView(state.view, false);
    state.tasksOpen = !!progress.tasksOpen;
    const first = inChallenge() ? Math.min(state.level, BeamLearning.highestUnlocked(completedLevels(), MAX_LEVEL)) : state.level;
    state.level = -1;
    setLevel(first);
    convertHints(document);
    if (!progress.welcomed && !skipWelcome) showWelcome();
  }

  // The orange drag handles breathe gently until the student has dragged one for the first time.
  (function pulse(now) {
    if (bend && res && !reduceMotion) {
      const want = res.level >= 1 && !progress.dragged;
      const k = want ? 1 + 0.22 * Math.sin(now / 220) : 1;
      if (want || bend.handle.scale.x !== 1) {
        bend.handle.scale.setScalar(k);
        bend.udl.handle.scale.setScalar(k);
        render();
      }
    }
    requestAnimationFrame(pulse);
  })(0);

  applyTheme(false);
  start();
})();
