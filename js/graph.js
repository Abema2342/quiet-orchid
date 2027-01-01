/* ------------------------------------------------------------------
   Живой граф событий в духе Obsidian
   ------------------------------------------------------------------ */
(function (global) {
  'use strict';

  var MIN_ZOOM = 0.26;
  var MAX_ZOOM = 2.6;
  var BASE_LABEL_FONT = 12.5;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(x) { x = clamp(x, 0, 1); return 1 - Math.pow(1 - x, 3); }
  function easeInOutCubic(x) {
    x = clamp(x, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
  function hexToRgb(hex) {
    var h = String(hex || '#ff8dcd').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgba(rgb, a) {
    return 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + a + ')';
  }
  function mix(rgb, target, amt) {
    return {
      r: Math.round(lerp(rgb.r, target, amt)),
      g: Math.round(lerp(rgb.g, target, amt)),
      b: Math.round(lerp(rgb.b, target, amt))
    };
  }
  function hashSeed(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var CLUSTER_CENTERS = {
    first: { x: -190, y: 18 },
    bright: { x: 178, y: -8 }
  };
  var FALLBACK_CATEGORY = 'first';
  var COLORS = {
    text: '#f6eef8',
    dim: 'rgba(7,6,11,0.86)'
  };

  function RelationshipGraph(canvas, wrap, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.wrap = wrap;
    this.ctx = canvas.getContext('2d');
    this.onSelect = opts.onSelect || function () {};
    this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.measureCanvas = document.createElement('canvas');
    this.measureCtx = this.measureCanvas.getContext('2d');

    this.data = null;
    this.categories = {};
    this.eventsById = {};
    this.nodes = [];
    this.edges = [];
    this.nodeMap = {};
    this.filter = null;
    this.selectedId = null;
    this.hoverId = null;

    this.view = { x: 0, y: 0, k: 1 };
    this.viewTween = null;
    this.alpha = 0;
    this.revealStart = 0;
    this.hasLayout = false;

    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.active = false;
    this.raf = null;
    this.pointers = new Map();
    this.drag = null;
    this._loop = this._loop.bind(this);
    this._onResize = this._onResize.bind(this);
    this._bindEvents();

    var self = this;
    if ('IntersectionObserver' in window) {
      this.io = new IntersectionObserver(function (entries) {
        var visible = entries[0] && entries[0].isIntersecting;
        self.setActive(!!visible);
      }, { threshold: 0.03 });
      this.io.observe(this.wrap);
    } else {
      this.active = true;
    }
    window.addEventListener('resize', this._onResize);
    if (window.ResizeObserver) {
      this.ro = new ResizeObserver(this._onResize);
      this.ro.observe(this.wrap);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        self._stopLoop();
      } else if (self.active) {
        self._startLoop();
      }
    });
  }

  RelationshipGraph.prototype.setActive = function (active) {
    this.active = active && !document.hidden;
    if (this.active) this._startLoop();
    else this._stopLoop();
  };

  RelationshipGraph.prototype._startLoop = function () {
    if (this.raf) return;
    if (!this.active) return;
    this.raf = requestAnimationFrame(this._loop);
  };

  RelationshipGraph.prototype._stopLoop = function () {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  };

  RelationshipGraph.prototype._kick = function () {
    if (this.active) this._startLoop();
    else if (!this.hasLayout) this.resize();
  };

  RelationshipGraph.prototype._onResize = function () {
    if (!this.wrap) return;
    var nw = this.wrap.clientWidth;
    var nh = this.wrap.clientHeight;
    if (nw < 2 || nh < 2) return;
    var oldW = this.w, oldH = this.h;
    if (oldW === nw && oldH === nh) return;
    this.w = nw;
    this.h = nh;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(nw * this.dpr);
    this.canvas.height = Math.round(nh * this.dpr);
    this.canvas.style.width = nw + 'px';
    this.canvas.style.height = nh + 'px';
    if (oldW && oldH && this.hasLayout) {
      // сохраняем центр обзора при изменении размера
      var worldCx = (oldW / 2 - this.view.x) / this.view.k;
      var worldCy = (oldH / 2 - this.view.y) / this.view.k;
      this.view.x = nw / 2 - worldCx * this.view.k;
      this.view.y = nh / 2 - worldCy * this.view.k;
      this.draw();
    }
  };

  RelationshipGraph.prototype._measureLabel = function (text) {
    this.measureCtx.font = '500 ' + BASE_LABEL_FONT + 'px "Manrope", "Segoe UI", sans-serif';
    return Math.ceil(this.measureCtx.measureText(text).width);
  };

  RelationshipGraph.prototype._shortLabel = function (ev) {
    var raw = (ev.short || '').trim();
    if (raw) return raw;
    var title = (ev.title || 'Событие').trim();
    if (title.length <= 22) return title;
    var cut = title.slice(0, 21);
    var sp = cut.lastIndexOf(' ');
    if (sp > 10) cut = cut.slice(0, sp);
    return cut.replace(/[\s,.;:—-]+$/, '') + '…';
  };

  RelationshipGraph.prototype._categoryOf = function (id) {
    return this.categories[id] ? id : FALLBACK_CATEGORY;
  };

  RelationshipGraph.prototype._seedNode = function (node, k) {
    var rnd = mulberry32(hashSeed(node.id) ^ 0x9e3779b9);
    var cat = node.category;
    if (node.heart) {
      node.x = 18 + (rnd() - 0.5) * 30;
      node.y = -22 + (rnd() - 0.5) * 26;
      return;
    }
    var center = CLUSTER_CENTERS[cat] || CLUSTER_CENTERS[FALLBACK_CATEGORY];
    var angle = k * 2.39996 + (cat === 'first' ? 0.55 : 2.35) + (rnd() - 0.5) * 0.5;
    var radius = 58 + 30 * Math.sqrt(k);
    node.x = center.x + Math.cos(angle) * radius * 1.12;
    node.y = center.y + Math.sin(angle) * radius * 0.86;
  };

  RelationshipGraph.prototype._categoryOrder = function (node) {
    var count = 0;
    for (var i = 0; i < this.nodes.length; i++) {
      if (this.nodes[i] === node) break;
      if (this.nodes[i].category === node.category) count++;
    }
    return count;
  };

  RelationshipGraph.prototype.setData = function (data, opts) {
    opts = opts || {};
    var fresh = !!opts.fresh;
    this.data = data;
    this.categories = data.categories || {};
    var self = this;

    var prevNodes = {};
    this.nodes.forEach(function (n) { prevNodes[n.id] = n; });
    var prevEdgeKeys = {};
    this.edges.forEach(function (e) { prevEdgeKeys[e.key] = true; });
    var prevHeartId = null;
    this.nodes.forEach(function (n) { if (n.heart) prevHeartId = n.id; });
    var prevMeta = {};
    this.nodes.forEach(function (n) {
      prevMeta[n.id] = { category: n.category, heart: n.heart, label: n.label };
    });

    var events = data.events || [];
    this.eventsById = {};
    events.forEach(function (ev) { self.eventsById[ev.id] = ev; });

    var nodes = [];
    var newCategoryCounts = {};
    events.forEach(function (ev) {
      var cat = self._categoryOf(ev.category);
      var k = newCategoryCounts[cat] || 0;
      newCategoryCounts[cat] = k + 1;
      var label = self._shortLabel(ev);
      var old = prevNodes[ev.id];
      var n = old || { id: ev.id, x: 0, y: 0, vx: 0, vy: 0, fixed: false, fixedX: 0, fixedY: 0 };
      n.ev = ev;
      n.title = ev.title || 'Событие';
      n.label = label;
      n.labelW = self._measureLabel(label);
      n.category = cat;
      n.heart = !!ev.heart;
      n.photoCount = ev.photos ? ev.photos.length : 0;
      n.color = self.categories[cat] ? self.categories[cat].color : '#ff8dcd';
      n.rgb = hexToRgb(n.color);
      n.neighbors = [];
      n._isNew = !old;
      if (!old) {
        n._seedIndex = k;
        self._seedNode(n, k);
      }
      nodes.push(n);
    });
    this.nodes = nodes;
    this.nodeMap = {};
    nodes.forEach(function (n) { self.nodeMap[n.id] = n; });

    var edges = [];
    var edgeSeen = {};
    (data.edges || []).forEach(function (e) {
      var a = self.nodeMap[e.from], b = self.nodeMap[e.to];
      if (!a || !b || a === b) return;
      var key = e.from < e.to ? e.from + '|' + e.to : e.to + '|' + e.from;
      if (edgeSeen[key]) return;
      edgeSeen[key] = true;
      var edge = {
        key: key,
        a: a,
        b: b,
        from: e.from,
        to: e.to,
        label: e.label || 'связь',
        strong: !!e.strong
      };
      edge.rest = clamp((a.labelW + b.labelW) * 0.42 + 62, 124, 196) + (a.category !== b.category ? 8 : 0) + (edge.strong ? 4 : 0);
      edges.push(edge);
      a.neighbors.push(b.id);
      b.neighbors.push(a.id);
    });
    this.edges = edges;

    nodes.forEach(function (n) {
      n.deg = n.neighbors.length;
      n.r = 5.4 + Math.min(n.deg, 5) * 1.35 + (n.heart ? 5.2 : 0) + (n.photoCount ? 0.7 : 0);
      n.collisionR = Math.max(n.r + 26, n.labelW / 2 + 12, 46);
    });

    var topologyChanged = nodes.length !== Object.keys(prevNodes).length;
    if (!topologyChanged) {
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i]._isNew) { topologyChanged = true; break; }
      }
    }
    if (!topologyChanged) {
      var newKeys = edges.map(function (e) { return e.key; }).sort().join(',');
      var oldKeys = Object.keys(prevEdgeKeys).sort().join(',');
      if (newKeys !== oldKeys) topologyChanged = true;
    }
    var metricsChanged = topologyChanged || fresh || !this.hasLayout;
    var newHeartId = null;
    nodes.forEach(function (n) { if (n.heart) newHeartId = n.id; });
    if (newHeartId !== prevHeartId) metricsChanged = true;
    for (var j = 0; j < nodes.length; j++) {
      var n = nodes[j];
      var pm = prevMeta[n.id];
      if (!pm || pm.category !== n.category || pm.label !== n.label || pm.heart !== n.heart) metricsChanged = true;
    }

    if (fresh || !this.hasLayout) {
      // полностью пересобираем раскладку
      nodes.forEach(function (n) {
        n.fixed = false;
        n.vx = 0; n.vy = 0;
      });
      this._reseedAndWarm();
      this.hasLayout = true;
      this.revealStart = this.reduced ? 0 : performance.now();
      this.fitView(false);
      this._kick();
    } else if (metricsChanged) {
      if (this.active) {
        this.alpha = Math.max(this.alpha, 0.55);
        this._kick();
      } else {
        this._warm(240);
        this.fitView(false);
      }
    } else {
      this._kick();
    }
    // сбрасываем временные флаги
    nodes.forEach(function (n) { delete n._isNew; delete n._seedIndex; });
  };

  RelationshipGraph.prototype._reseedAndWarm = function () {
    var counts = {};
    var self = this;
    this.nodes.forEach(function (n) {
      var k = counts[n.category] || 0;
      counts[n.category] = k + 1;
      n.fixed = false;
      n.vx = 0; n.vy = 0;
      self._seedNode(n, k);
    });
    this._warm(460);
  };

  RelationshipGraph.prototype._warm = function (steps) {
    this.alpha = 1;
    for (var i = 0; i < steps; i++) this._step();
    this.alpha = 0;
  };

  RelationshipGraph.prototype.resetLayout = function () {
    if (!this.nodes.length) return;
    this.viewTween = null;
    this._reseedAndWarm();
    this.fitView(true);
    this._kick();
  };

  RelationshipGraph.prototype.setFilter = function (cat) {
    this.filter = cat || null;
    this.fitView(true);
    this._kick();
  };

  RelationshipGraph.prototype.setSelected = function (id) {
    this.selectedId = id && this.nodeMap[id] ? id : null;
    this._kick();
  };

  RelationshipGraph.prototype.getVisibleNodes = function () {
    if (!this.filter) return this.nodes;
    var f = this.filter;
    return this.nodes.filter(function (n) { return n.category === f; });
  };

  RelationshipGraph.prototype.visibleCount = function (cat) {
    if (!cat) return this.nodes.length;
    return this.nodes.filter(function (n) { return n.category === cat; }).length;
  };

  RelationshipGraph.prototype.worldToScreen = function (x, y) {
    return { x: x * this.view.k + this.view.x, y: y * this.view.k + this.view.y };
  };
  RelationshipGraph.prototype.screenToWorld = function (x, y) {
    return { x: (x - this.view.x) / this.view.k, y: (y - this.view.y) / this.view.k };
  };

  RelationshipGraph.prototype.neighborsOf = function (id) {
    var n = this.nodeMap[id];
    return n ? n.neighbors.slice() : [];
  };

  RelationshipGraph.prototype._zoomAt = function (sx, sy, newK) {
    newK = clamp(newK, MIN_ZOOM, MAX_ZOOM);
    var world = this.screenToWorld(sx, sy);
    this.view.k = newK;
    this.view.x = sx - world.x * newK;
    this.view.y = sy - world.y * newK;
  };

  RelationshipGraph.prototype.fitView = function (animate) {
    if (!this.w || !this.h) this._onResize();
    if (!this.w || !this.h) return;
    var visible = this.getVisibleNodes();
    if (!visible.length) {
      this.viewTween = null;
      return;
    }
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    visible.forEach(function (n) {
      var halfLabel = n.labelW * (0.5 + 0.15);
      minX = Math.min(minX, n.x - Math.max(n.r + 8, halfLabel));
      maxX = Math.max(maxX, n.x + Math.max(n.r + 8, halfLabel));
      minY = Math.min(minY, n.y - n.r - 42);
      maxY = Math.max(maxY, n.y + n.r + 42);
    });
    var padX = this.w < 640 ? 22 : 54;
    var padY = this.h < 420 ? 20 : 42;
    var bw = Math.max(1, maxX - minX);
    var bh = Math.max(1, maxY - minY);
    var k = clamp(Math.min((this.w - padX * 2) / bw, (this.h - padY * 2) / bh), 0.28, 1.16);
    var target = {
      k: k,
      x: this.w / 2 - ((minX + maxX) / 2) * k,
      y: this.h / 2 - ((minY + maxY) / 2) * k
    };
    if (animate && !this.reduced && this.view.k) {
      this._animateView(target, 520);
    } else {
      this.view = target;
      this.viewTween = null;
    }
    this._kick();
  };

  RelationshipGraph.prototype.centerOn = function (id) {
    var n = this.nodeMap[id];
    if (!n || !this.w) return;
    if (this.filter && n.category !== this.filter) this.filter = null;
    var k = clamp(Math.max(this.view.k, 0.95), 0.9, 1.25);
    if (this.view.k < 0.6) k = 0.95;
    var target = {
      k: k,
      x: this.w / 2 - n.x * k,
      y: this.h * 0.47 - n.y * k
    };
    if (this.reduced) {
      this.view = target;
      this.viewTween = null;
    } else {
      this._animateView(target, 560);
    }
    this._kick();
  };

  RelationshipGraph.prototype._animateView = function (target, dur) {
    this.viewTween = {
      from: { x: this.view.x, y: this.view.y, k: this.view.k },
      to: target,
      start: performance.now(),
      dur: dur || 480
    };
    this._kick();
  };

  RelationshipGraph.prototype._step = function () {
    var alpha = this.alpha;
    if (alpha <= 0.0008) { this.alpha = 0; return; }
    var nodes = this.nodes;
    var edges = this.edges;
    var i, j, n, m, e, dx, dy, d, d2, minD, push, f, rep;

    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      n._fx = 0; n._fy = 0;
    }

    // отталкивание + столкновения (с учётом ширины подписей)
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      for (j = i + 1; j < nodes.length; j++) {
        m = nodes[j];
        dx = m.x - n.x; dy = m.y - n.y;
        d2 = dx * dx + dy * dy;
        if (d2 < 1) { d2 = 1; dx = 0.8; dy = 0.6; }
        d = Math.sqrt(d2);
        rep = (1400 * alpha) / Math.max(d2, 360);
        n._fx -= (dx / d) * rep; n._fy -= (dy / d) * rep;
        m._fx += (dx / d) * rep; m._fy += (dy / d) * rep;

        minD = n.collisionR + m.collisionR;
        if (d < minD) {
          push = (minD - d) * 0.36 * alpha;
          n._fx -= (dx / d) * push; n._fy -= (dy / d) * push;
          m._fx += (dx / d) * push; m._fy += (dy / d) * push;
        }
      }
    }

    // пружины связей
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      n = e.a; m = e.b;
      dx = m.x - n.x; dy = m.y - n.y;
      d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      f = (d - e.rest) * (e.strong ? 0.026 : 0.019) * alpha;
      n._fx += (dx / d) * f; n._fy += (dy / d) * f;
      m._fx -= (dx / d) * f; m._fy -= (dy / d) * f;
    }

    // мягкое притяжение к центрам глав
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      var target;
      if (n.heart) target = { x: 4, y: -8 };
      else target = CLUSTER_CENTERS[n.category] || { x: 0, y: 0 };
      var g = n.heart ? 0.013 : 0.0115;
      n._fx += (target.x - n.x) * g * alpha;
      n._fy += (target.y - n.y) * g * alpha;
      // общее слабое стягивание к центру
      n._fx += (0 - n.x) * 0.0035 * alpha;
      n._fy += (0 - n.y) * 0.0035 * alpha;
      // «сердце» чуть сильнее тянется к середине
      if (n.heart) {
        n._fx += (12 - n.x) * 0.016 * alpha;
        n._fy += (-2 - n.y) * 0.016 * alpha;
      }
    }

    // интегрируем скорость
    var damp = Math.pow(0.8, Math.max(0.35, Math.min(1.5, 1 / (1 / 60 * 60))));
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      if (n.fixed) {
        n.x = n.fixedX; n.y = n.fixedY;
        n.vx = 0; n.vy = 0;
        continue;
      }
      n.vx = (n.vx + n._fx) * 0.78;
      n.vy = (n.vy + n._fy) * 0.78;
      var sp = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
      if (sp > 18) { n.vx = (n.vx / sp) * 18; n.vy = (n.vy / sp) * 18; }
      n.x += n.vx;
      n.y += n.vy;
    }

    this.alpha *= 0.984;
  };

  RelationshipGraph.prototype._loop = function (now) {
    this.raf = null;
    if (!this.active) return;
    if (this.alpha > 0.0008) {
      this._step();
      if (this.alpha <= 0.0008) this.alpha = 0;
    }
    if (this.viewTween) {
      var tw = this.viewTween;
      var tt = clamp((now - tw.start) / tw.dur, 0, 1);
      var ee = easeInOutCubic(tt);
      this.view.x = lerp(tw.from.x, tw.to.x, ee);
      this.view.y = lerp(tw.from.y, tw.to.y, ee);
      this.view.k = lerp(tw.from.k, tw.to.k, ee);
      if (tt >= 1) this.viewTween = null;
    }
    this.draw(now);
    if (this.active) this.raf = requestAnimationFrame(this._loop);
  };

  RelationshipGraph.prototype._drawEdge = function (e, alpha, width) {
    var ctx = this.ctx;
    var a = this.worldToScreen(e.a.x, e.a.y);
    var b = this.worldToScreen(e.b.x, e.b.y);
    var grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    grad.addColorStop(0, rgba(e.a.rgb, alpha));
    grad.addColorStop(1, rgba(e.b.rgb, alpha));
    ctx.strokeStyle = grad;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  RelationshipGraph.prototype.draw = function (now) {
    if (!this.w || !this.h) {
      if (this.wrap && this.wrap.clientWidth) this._onResize();
    }
    if (!this.w || !this.h) return;
    now = now || performance.now();
    var ctx = this.ctx;
    var W = this.w, H = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!this.data) return;

    var k = this.view.k;
    var visible = this.getVisibleNodes();
    var visMap = {};
    visible.forEach(function (n) { visMap[n.id] = n; });

    var focusId = this.hoverId || this.selectedId;
    var focus = focusId && visMap[focusId] ? visMap[focusId] : null;
    var activeSet = null;
    if (focus) {
      activeSet = {};
      activeSet[focus.id] = true;
      focus.neighbors.forEach(function (id) { if (visMap[id]) activeSet[id] = true; });
    }

    var revealGlobal = 1;
    if (this.revealStart && !this.reduced) {
      revealGlobal = clamp((now - this.revealStart) / 560, 0, 1);
    }

    var self = this;

    // ---- рёбра ----
    var visEdges = this.edges.filter(function (e) {
      return visMap[e.from] && visMap[e.to];
    });
    visEdges.sort(function (x, y) {
      var wx = focus && (x.from === focus.id || x.to === focus.id) ? 1 : 0;
      var wy = focus && (y.from === focus.id || y.to === focus.id) ? 1 : 0;
      if (wx !== wy) return wx - wy;
      return (x.strong ? 1 : 0) - (y.strong ? 1 : 0);
    });

    ctx.lineCap = 'round';
    visEdges.forEach(function (e) {
      var connected = focus && (e.from === focus.id || e.to === focus.id);
      var alpha = e.strong ? 0.46 : 0.22;
      var width = (e.strong ? 1.55 : 1.0) * clamp(k, 0.65, 1.15);
      if (focus) {
        alpha = connected ? (e.strong ? 0.9 : 0.58) : 0.055;
        width = connected ? (e.strong ? 2.1 : 1.35) * clamp(k, 0.7, 1.15) : width * 0.9;
      }
      alpha *= easeOutCubic(revealGlobal);
      if (connected && k > 0.45) {
        ctx.save();
        ctx.globalAlpha = 1;
        self._drawEdge(e, alpha * 0.16, width * 4.2);
        ctx.restore();
      }
      self._drawEdge(e, alpha, width);
    });

    // ---- узлы ----
    var ordered = visible.slice().sort(function (a, b) {
      var ax = activeSet ? (activeSet[a.id] ? (a.id === focus.id ? 3 : 2) : 1) : (a.heart ? 2 : 1);
      var bx = activeSet ? (activeSet[b.id] ? (b.id === focus.id ? 3 : 2) : 1) : (b.heart ? 2 : 1);
      return ax - bx;
    });

    visible.forEach(function (n) {
      var idx = self.nodes.indexOf(n);
      var t0 = self.revealStart && !self.reduced ? self.revealStart + idx * 48 : 0;
      var rv = self.revealStart && !self.reduced ? easeOutCubic(clamp((now - t0) / 620, 0, 1)) : 1;
      n._rv = rv;
    });

    ordered.forEach(function (n) {
      var s = self.worldToScreen(n.x, n.y);
      var dim = activeSet && !activeSet[n.id];
      var isFocus = focus && focus.id === n.id;
      var isNeighbor = activeSet && activeSet[n.id] && !isFocus;
      var rv = n._rv;
      if (rv <= 0.001) return;

      var nodeR = n.r * (0.62 + 0.38 * clamp(k, 0.3, 1.3));
      nodeR = Math.max(3.2, nodeR) * rv;
      var alpha = (dim ? 0.17 : 1) * rv;
      var labelScale = self._labelScale(k);
      var labelFont = clamp(11.5 * labelScale + 1, 10.5, 14.2);
      var labelAbove = self._labelAbove(n);
      var labelW = n.labelW * labelScale;
      var labelOffset = nodeR + (n.heart ? 9 : 8);
      n._screen = labelAbove
        ? {
            sx: s.x, sy: s.y, r: nodeR,
            labelW: labelW,
            labelTop: s.y - labelOffset - labelFont * 1.18,
            labelBottom: s.y - labelOffset + 2
          }
        : {
            sx: s.x, sy: s.y, r: nodeR,
            labelW: labelW,
            labelTop: s.y + labelOffset - 2,
            labelBottom: s.y + nodeR + 30
          };
      if (rv < 0.5) { n._screen.hidden = true; return; }
      n._screen.hidden = false;

      ctx.save();
      ctx.globalAlpha = alpha;

      // пульсирующее кольцо «сердца года»
      if (n.heart) {
        var pulse = self.reduced ? 0.35 : (0.5 + 0.5 * Math.sin(now / 680));
        ctx.beginPath();
        ctx.arc(s.x, s.y, nodeR + 6 + pulse * 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,216,168,' + (0.18 + 0.32 * (1 - pulse)).toFixed(3) + ')';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(s.x, s.y, nodeR + 3.2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,240,220,0.42)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // внешнее кольцо выбора / соседства
      if (isFocus) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, nodeR + 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(n.rgb, 0.95);
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(s.x, s.y, nodeR + 10, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(n.rgb, 0.24);
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (isNeighbor) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, nodeR + 4, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(n.rgb, 0.55);
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // свечение и заливка узла
      ctx.shadowColor = rgba(n.rgb, dim ? 0.2 : 0.75);
      ctx.shadowBlur = (n.heart ? 26 : 16) * (0.65 + 0.35 * clamp(k, 0.5, 1.25));
      var g;
      if (n.heart) {
        g = ctx.createRadialGradient(s.x - nodeR * 0.32, s.y - nodeR * 0.38, nodeR * 0.08, s.x, s.y, nodeR);
        g.addColorStop(0, '#fff6e8');
        g.addColorStop(0.34, '#ffd2ea');
        g.addColorStop(0.72, '#ff8dcb');
        g.addColorStop(1, '#b495ff');
      } else {
        var light = mix(n.rgb, 255, 0.6);
        var dark = mix(n.rgb, 10, 0.32);
        g = ctx.createRadialGradient(s.x - nodeR * 0.34, s.y - nodeR * 0.4, nodeR * 0.08, s.x, s.y, nodeR);
        g.addColorStop(0, 'rgb(' + light.r + ',' + light.g + ',' + light.b + ')');
        g.addColorStop(0.45, n.color);
        g.addColorStop(1, 'rgb(' + dark.r + ',' + dark.g + ',' + dark.b + ')');
      }
      ctx.beginPath();
      ctx.arc(s.x, s.y, nodeR, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.lineWidth = n.heart ? 1.3 : 0.85;
      ctx.strokeStyle = n.heart ? 'rgba(255,240,220,0.75)' : 'rgba(255,255,255,0.32)';
      ctx.stroke();

      // блик
      ctx.beginPath();
      ctx.arc(s.x - nodeR * 0.32, s.y - nodeR * 0.38, Math.max(0.8, nodeR * 0.17), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();

      // подпись: у «Первых раз» и сердца — под узлом, у «Ярких моментов» — над узлом,
      // чтобы на узком экране соседние подписи не наслаивались друг на друга
      ctx.font = (n.heart ? '600 ' : '500 ') + labelFont.toFixed(2) + 'px "Manrope", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = COLORS.dim;
      var ly = labelAbove
        ? s.y - labelOffset - labelFont * 1.06
        : s.y + labelOffset;
      ctx.strokeText(n.label, s.x, ly);
      ctx.fillStyle = isFocus ? '#fffafd' : (n.heart ? '#fff0e3' : 'rgba(246,238,248,0.92)');
      ctx.fillText(n.label, s.x, ly);
      ctx.restore();
    });
  };

  RelationshipGraph.prototype._labelAbove = function (n) {
    return !n.heart && n.category !== 'first';
  };

  RelationshipGraph.prototype._labelScale = function (k) {
    return clamp(0.78 + 0.22 * k, 0.84, 1.13);
  };

  RelationshipGraph.prototype._hitNode = function (px, py) {
    var best = null;
    var bestScore = Infinity;
    var visible = this.getVisibleNodes();
    for (var i = visible.length - 1; i >= 0; i--) {
      var n = visible[i];
      var sc = n._screen;
      if (!sc || sc.hidden) continue;
      var dx = px - sc.sx, dy = py - sc.sy;
      var hitR = Math.max(sc.r + 10, 17);
      if (dx * dx + dy * dy <= hitR * hitR) {
        return n;
      }
      if (px >= sc.sx - sc.labelW / 2 - 6 && px <= sc.sx + sc.labelW / 2 + 6 && py >= sc.labelTop - 2 && py <= sc.labelBottom + 2) {
        var score = Math.abs(px - sc.sx) + Math.abs(py - (sc.labelTop + 10));
        if (score < bestScore) { best = n; bestScore = score; }
      }
    }
    return best;
  };

  RelationshipGraph.prototype._pos = function (e) {
    var rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  RelationshipGraph.prototype._bindEvents = function () {
    var self = this;
    var canvas = this.canvas;

    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!self.nodes.length) return;
      var pos = self._pos(e);
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      self.pointers.set(e.pointerId, pos);
      self.viewTween = null;

      if (self.pointers.size === 2 && (!self.drag || self.drag.type !== 'node')) {
        var pts = Array.from(self.pointers.values());
        var dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y;
        self.drag = {
          type: 'pinch',
          startDist: Math.max(1, Math.hypot(dx, dy)),
          startMid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
          startView: { x: self.view.x, y: self.view.y, k: self.view.k }
        };
        canvas.style.cursor = 'grabbing';
        return;
      }

      if (self.pointers.size === 1 && !self.drag) {
        var hit = self._hitNode(pos.x, pos.y);
        if (hit) {
          var world = self.screenToWorld(pos.x, pos.y);
          self.drag = {
            type: 'node',
            id: hit.id,
            pointerId: e.pointerId,
            startPos: pos,
            moved: false,
            offsetX: world.x - hit.x,
            offsetY: world.y - hit.y
          };
          canvas.style.cursor = 'grabbing';
        } else {
          self.drag = {
            type: 'pan',
            pointerId: e.pointerId,
            startPos: pos,
            startView: { x: self.view.x, y: self.view.y },
            moved: false
          };
          canvas.style.cursor = 'grabbing';
        }
      }
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!self.nodes.length) return;
      var pos = self._pos(e);
      if (self.pointers.has(e.pointerId)) self.pointers.set(e.pointerId, pos);
      var drag = self.drag;

      if (drag && drag.type === 'pinch' && self.pointers.size >= 2) {
        var pts = Array.from(self.pointers.values());
        var dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y;
        var dist = Math.max(1, Math.hypot(dx, dy));
        var mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[1].y + pts[0].y) / 2 };
        var newK = clamp(drag.startView.k * (dist / drag.startDist), MIN_ZOOM, MAX_ZOOM);
        var worldMid = {
          x: (drag.startMid.x - drag.startView.x) / drag.startView.k,
          y: (drag.startMid.y - drag.startView.y) / drag.startView.k
        };
        self.view.k = newK;
        self.view.x = mid.x - worldMid.x * newK;
        self.view.y = mid.y - worldMid.y * newK;
        self._kick();
        return;
      }

      if (drag && drag.type === 'node' && drag.pointerId === e.pointerId) {
        if (Math.hypot(pos.x - drag.startPos.x, pos.y - drag.startPos.y) > 4) drag.moved = true;
        var n = self.nodeMap[drag.id];
        if (n) {
          var w = self.screenToWorld(pos.x, pos.y);
          n.fixed = true;
          n.fixedX = w.x - drag.offsetX;
          n.fixedY = w.y - drag.offsetY;
          n.x = n.fixedX; n.y = n.fixedY;
          n.vx = 0; n.vy = 0;
          self.alpha = Math.max(self.alpha, 0.38);
        }
        self._kick();
        return;
      }

      if (drag && drag.type === 'pan' && drag.pointerId === e.pointerId) {
        var ddx = pos.x - drag.startPos.x, ddy = pos.y - drag.startPos.y;
        if (Math.hypot(ddx, ddy) > 3) drag.moved = true;
        self.view.x = drag.startView.x + ddx;
        self.view.y = drag.startView.y + ddy;
        self._kick();
        return;
      }

      // hover
      if (!drag) {
        var hit = self._hitNode(pos.x, pos.y);
        var hid = hit ? hit.id : null;
        if (hid !== self.hoverId) {
          self.hoverId = hid;
          canvas.style.cursor = hid ? 'pointer' : 'grab';
          self._kick();
        }
      }
    });

    function endPointer(e) {
      var pos = self._pos(e);
      self.pointers.delete(e.pointerId);
      var drag = self.drag;
      if (!drag) {
        try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
        return;
      }

      if (drag.type === 'pinch') {
        if (self.pointers.size === 1) {
          // продолжаем как панорамирование оставшимся пальцем
          var rest = Array.from(self.pointers.entries())[0];
          self.drag = {
            type: 'pan',
            pointerId: rest[0],
            startPos: rest[1],
            startView: { x: self.view.x, y: self.view.y },
            moved: true
          };
        } else if (self.pointers.size === 0) {
          self.drag = null;
          canvas.style.cursor = 'grab';
        }
        self._kick();
        return;
      }

      if (e.pointerId !== drag.pointerId) return;
      self.pointers.delete(e.pointerId);
      if (drag.type === 'node' && !drag.moved) {
        // клик по узлу
        self.selectedId = drag.id;
        self.hoverId = null;
        self.onSelect(drag.id);
      }
      self.drag = null;
      if (drag.type === 'node') {
        self.alpha = Math.max(self.alpha, 0.2);
      }
      var hit = self.pointers.size === 0 ? self._hitNode(pos.x, pos.y) : null;
      self.hoverId = hit ? hit.id : null;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      self._kick();
    }

    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('pointerleave', function () {
      if (self.drag) return;
      if (self.hoverId) {
        self.hoverId = null;
        canvas.style.cursor = 'grab';
        self._kick();
      }
    });
    canvas.addEventListener('wheel', function (e) {
      if (!self.nodes.length) return;
      e.preventDefault();
      var pos = self._pos(e);
      var delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      var factor = Math.exp(-delta * 0.0015);
      self.viewTween = null;
      self._zoomAt(pos.x, pos.y, self.view.k * factor);
      self._kick();
    }, { passive: false });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.style.cursor = 'grab';
  };

  RelationshipGraph.prototype.invalidateNodes = function () {
    this.nodes.forEach(function (n) { n._screen = null; });
  };

  RelationshipGraph.prototype.exported = null;

  global.RelationshipGraph = RelationshipGraph;
})(window);
