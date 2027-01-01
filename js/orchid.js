/* ------------------------------------------------------------------
   ASCII-орхидея: генератор кадров расцветания + полноэкранная заставка
   ------------------------------------------------------------------ */
(function (global) {
  'use strict';

  var COLS = 69;
  var ROWS = 38;
  var ASPECT = 0.56;
  var CX = 34.2;
  var CY = 12.6;
  var RAMP = ' .:-=+*#%@';
  var FONT_STACK = '"JetBrains Mono", "Cascadia Mono", Consolas, "Courier New", monospace';
  var D2R = Math.PI / 180;

  var PALETTE = {
    leafL: 'rgba(105, 194, 164, 0.70)',
    leafR: 'rgba(131, 218, 188, 0.62)',
    stem: 'rgba(155, 224, 194, 0.74)',
    stemDim: 'rgba(128, 196, 168, 0.34)',
    budBase: '#ea5cb2',
    budTip: '#ffc4e7',
    sepalL_base: '#c84a9e',
    sepalL: '#f77dc2',
    sepalL_tip: '#ffb6df',
    sepalR_base: '#7657cc',
    sepalR: '#a98cf7',
    sepalR_tip: '#d8c7ff',
    petalL_base: '#b1358c',
    petalL: '#f76db9',
    petalL_tip: '#ffbfe3',
    petalR_base: '#674cc4',
    petalR: '#9f82f4',
    petalR_tip: '#dccfff',
    dorsal_base: '#a23fa8',
    dorsal: '#e57fd7',
    dorsal_tip: '#ffc9f1',
    lipSide: '#ffb05c',
    lip: '#ffd08c',
    column: '#ffe8c0',
    columnCore: '#fff6e2'
  };

  var clamp = function (v, a, b) {
    if (a === undefined) a = 0;
    if (b === undefined) b = 1;
    return Math.max(a, Math.min(b, v));
  };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var smooth = function (a, b, x) {
    var t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  var easeOut = function (x) {
    x = clamp(x);
    return 1 - Math.pow(1 - x, 3);
  };
  var easeInOut = function (x) {
    x = clamp(x);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };

  /* Поле лепестка: возвращает характеристики точки внутри формы */
  function shapeField(X, Y, cfg) {
    var dx = X - cfg.ox;
    var dy = Y - cfg.oy;
    var c = Math.cos(cfg.angle);
    var s = Math.sin(cfg.angle);
    var u = dx * c + dy * s;
    var v = -dx * s + dy * c;
    var a = u / cfg.length;
    if (a <= 0 || a >= 1) return null;
    var p = cfg.p === undefined ? 1.1 : cfg.p;
    var q = cfg.q === undefined ? 0.65 : cfg.q;
    var sn = Math.sin(Math.PI * Math.pow(a, p));
    if (sn <= 0) return null;
    var half = cfg.width * Math.pow(sn, q);
    var field = Math.abs(v) / half;
    if (field >= 1) return null;
    return { a: a, v: v, field: field, depth: 1 - field };
  }

  function rampChar(val) {
    return RAMP[Math.round(clamp(val) * (RAMP.length - 1))];
  }

  var PETALS = [
    { open: 145, closed: -108, oL: 8.9, cL: 6.0, oW: 2.55, cW: 1.25, p: 1.0, q: 0.74, s: 0.0, e: 0.62, pal: 'sepalL' },
    { open: 35, closed: -72, oL: 8.9, cL: 6.0, oW: 2.55, cW: 1.25, p: 1.0, q: 0.74, s: 0.0, e: 0.62, pal: 'sepalR' },
    { open: 187, closed: -99, oL: 14.4, cL: 6.1, oW: 4.75, cW: 1.95, p: 1.12, q: 0.66, s: 0.08, e: 0.9, pal: 'petalL' },
    { open: -7, closed: -81, oL: 14.4, cL: 6.1, oW: 4.75, cW: 1.95, p: 1.12, q: 0.66, s: 0.08, e: 0.9, pal: 'petalR' },
    { open: -90, closed: -90, oL: 9.7, cL: 7.0, oW: 2.95, cW: 1.65, p: 1.02, q: 0.74, s: 0.0, e: 0.64, pal: 'dorsal' }
  ];

  var LEAVES = [
    { angle: 196 * D2R, length: 12.0, width: 2.0, p: 0.82, q: 1.0, pal: 'leafL' },
    { angle: -16 * D2R, length: 12.8, width: 2.15, p: 0.85, q: 0.95, pal: 'leafR' },
    { angle: -150 * D2R, length: 8.5, width: 1.55, p: 0.8, q: 1.05, pal: 'leafL' }
  ];

  /* Генерация кадра: t от 0 до 1. Возвращает двумерный массив клеток {ch, key} или null */
  function generate(t) {
    t = clamp(t);
    var grid = [];
    for (var rr = 0; rr < ROWS; rr++) grid.push(new Array(COLS).fill(null));

    function put(r, c, ch, key) {
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
      grid[r][c] = { ch: ch, key: key };
    }

    var gLeaf = smooth(0.08, 0.46, t);
    var bloom = smooth(0.42, 0.88, t);
    var gBud = smooth(0.22, 0.43, t);
    var budVisible = t < 0.43;
    var gLip = smooth(0.72, 0.94, t);
    var centerIn = smooth(0.62, 0.86, t);

    var baseX = -5.2;
    var baseY = (ROWS - 1.9) - CY;
    var r, c, X, Y, f, i;

    /* --- листья --- */
    if (gLeaf > 0) {
      for (r = 0; r < ROWS; r++) {
        for (c = 0; c < COLS; c++) {
          X = (c - CX) * ASPECT;
          Y = r - CY;
          for (i = 0; i < LEAVES.length; i++) {
            var lf = LEAVES[i];
            var len = lf.length * easeOut(gLeaf);
            var wid = lf.width * (0.25 + 0.75 * gLeaf);
            if (len < 0.8) continue;
            f = shapeField(X, Y, { ox: baseX, oy: baseY, angle: lf.angle, length: len, width: wid, p: lf.p, q: lf.q });
            if (!f) continue;
            var val = 0.22 + 0.36 * f.a + 0.30 * f.depth;
            if (Math.abs(f.v) < 0.20 + 0.10 * (1 - f.a)) val -= 0.16;
            put(r, c, rampChar(val), lf.pal);
          }
        }
      }
    }

    /* --- стебель --- */
    var gStem = easeOut(smooth(0.02, 0.32, t));
    var stemTopY = 0.9;
    var stemBotY = baseY;
    var stemSteps = Math.ceil((stemBotY - stemTopY) * 5);
    var stemX = function (s) {
      return 0.4 * Math.sin(s * Math.PI) + 3.2 * Math.sin(s * Math.PI * 1.15) - 5.2 * Math.pow(s, 1.8);
    };
    for (i = 0; i <= Math.floor(stemSteps * gStem); i++) {
      var s = i / stemSteps;
      var y = stemTopY + s * (stemBotY - stemTopY);
      var x = stemX(s);
      r = Math.round(CY + y);
      c = Math.round(CX + x / ASPECT);
      var s2 = Math.min(1, s + 0.02);
      var dxd = (stemX(s2) - x) / (0.02 * (stemBotY - stemTopY));
      var ch = '|';
      if (dxd > 0.35) ch = '\\';
      else if (dxd < -0.35) ch = '/';
      put(r, c, ch, 'stem');
      if (s > 0.55 && i % 3 === 0) put(r, c + 1, '.', 'stemDim');
    }

    /* --- закрытый бутон до начала раскрытия --- */
    if (budVisible && gBud > 0) {
      for (r = 0; r < ROWS; r++) {
        for (c = 0; c < COLS; c++) {
          X = (c - CX) * ASPECT;
          Y = r - CY;
          f = shapeField(X, Y, {
            ox: 0, oy: 0.7, angle: -90 * D2R,
            length: 7.6 * gBud, width: 2.25 * (0.45 + 0.55 * gBud),
            p: 0.9, q: 0.72
          });
          if (!f) continue;
          var bval = 0.26 + 0.40 * f.a + 0.30 * f.depth;
          if (Math.abs(f.v) < 0.22) bval -= 0.15;
          put(r, c, rampChar(bval), f.a > 0.55 ? 'budTip' : 'budBase');
        }
      }
    }

    /* --- раскрывающиеся лепестки --- */
    if (bloom > 0) {
      for (i = 0; i < PETALS.length; i++) {
        var p = PETALS[i];
        var local = clamp((bloom - p.s) / (p.e - p.s));
        var ang = lerp(p.closed, p.open, easeInOut(local)) * D2R;
        var plen = lerp(p.cL, p.oL, easeOut(local));
        var pwid = lerp(p.cW, p.oW, easeOut(local));
        for (r = 0; r < ROWS; r++) {
          for (c = 0; c < COLS; c++) {
            X = (c - CX) * ASPECT;
            Y = r - CY;
            f = shapeField(X, Y, { ox: 0, oy: 0, angle: ang, length: plen, width: pwid, p: p.p, q: p.q });
            if (!f) continue;
            var pval = 0.31 + 0.36 * f.a + 0.24 * f.depth;
            var topLeft = clamp((-X * 0.55 - Y * 0.35) / 14, -1, 1);
            pval += 0.10 * topLeft;
            if (Math.abs(f.v) < 0.24 + 0.10 * (1 - f.a) && f.a > 0.08) pval -= 0.17;
            if (f.field > 0.86) pval -= 0.16;
            if (f.a < 0.2) pval -= 0.08 * (1 - f.a / 0.2);
            var suffix = f.a < 0.35 ? '_base' : (f.a > 0.75 ? '_tip' : '');
            put(r, c, rampChar(pval), p.pal + suffix);
          }
        }
      }
    }

    /* --- губа цветка (золотистая) --- */
    if (gLip > 0) {
      var lipDefs = [
        { angle: 118 * D2R, length: 2.7 * gLip, width: 1.15 * gLip, p: 0.9, q: 0.9, ox: 0, oy: 0.4, pal: 'lipSide' },
        { angle: 62 * D2R, length: 2.7 * gLip, width: 1.15 * gLip, p: 0.9, q: 0.9, ox: 0, oy: 0.4, pal: 'lipSide' },
        { angle: 82 * D2R, length: 3.9 * gLip, width: 1.55 * (0.4 + 0.6 * gLip), p: 0.95, q: 0.85, ox: 0, oy: 0.4, pal: 'lip' }
      ];
      for (i = 0; i < lipDefs.length; i++) {
        var ld = lipDefs[i];
        for (r = 0; r < ROWS; r++) {
          for (c = 0; c < COLS; c++) {
            X = (c - CX) * ASPECT;
            Y = r - CY;
            f = shapeField(X, Y, ld);
            if (!f) continue;
            var lval = 0.52 + 0.30 * f.a + 0.2 * f.depth;
            if (Math.abs(f.v) < 0.14) lval -= 0.15;
            put(r, c, rampChar(lval), ld.pal);
          }
        }
      }
    }

    /* --- колонка в центре --- */
    if (centerIn > 0) {
      var cr = 1.3 * centerIn;
      for (r = 0; r < ROWS; r++) {
        for (c = 0; c < COLS; c++) {
          X = (c - CX) * ASPECT;
          Y = r - CY - 0.1;
          var d = Math.sqrt(X * X + Y * Y) / cr;
          if (d >= 1) continue;
          var cval = 0.62 + 0.30 * (1 - d);
          var cch = rampChar(cval);
          var ckey = 'column';
          if (d < 0.38) { cch = '@'; ckey = 'columnCore'; }
          put(r, c, cch, ckey);
        }
      }
    }

    return grid;
  }

  function gridToRows(grid) {
    var rows = [];
    for (var r = 0; r < grid.length; r++) {
      var line = '';
      for (var c = 0; c < grid[r].length; c++) line += grid[r][c] ? grid[r][c].ch : ' ';
      rows.push(line.replace(/\s+$/, ''));
    }
    return rows;
  }

  function art(t) {
    return gridToRows(generate(t === undefined ? 1 : t)).join('\n');
  }

  /* Детерминированные «искры» вокруг цветка */
  var SPARKLES = (function () {
    var seed = 20261231;
    function rnd() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    var colors = ['rgba(255,170,220,', 'rgba(201,180,255,', 'rgba(255,222,178,', 'rgba(255,236,246,'];
    var chars = ['.', '+', '*', "'", '+', '.', '*'];
    var arr = [];
    for (var i = 0; i < 30; i++) {
      arr.push({
        angle: rnd() * Math.PI * 2,
        radius: 10.5 + rnd() * 15,
        speed: (rnd() < 0.5 ? -1 : 1) * (0.035 + rnd() * 0.06),
        phase: rnd() * Math.PI * 2,
        twinkle: 0.6 + rnd() * 1.3,
        size: 0.7 + rnd() * 0.55,
        color: colors[Math.floor(rnd() * colors.length)],
        char: chars[Math.floor(rnd() * chars.length)],
        bob: 1.2 + rnd() * 2.6
      });
    }
    return arr;
  })();

  /* ------------------------------------------------------------------
     Заставка
     ------------------------------------------------------------------ */
  function Intro(opts) {
    this.root = opts.root;
    this.canvas = opts.canvas;
    this.wrap = opts.wrap;
    this.enterBtn = opts.enterBtn;
    this.skipBtn = opts.skipBtn;
    this.hint = opts.hint;
    this.copy = Array.prototype.slice.call(this.root.querySelectorAll('[data-intro-reveal]'));
    this.onEnter = opts.onEnter || function () {};
    this.duration = 9000;
    this.enterAt = 7500;
    this.ctx = this.canvas.getContext('2d');
    this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.running = false;
    this.raf = 0;
    this.startTime = 0;
    this.ready = false;
    this.entered = false;
    this.replay = false;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.fontSize = 16;
    this.charW = 9;
    this.lineH = 18;
    this.originX = 0;
    this.originY = 0;
    this.lastT = 0;
    this.lastElapsed = 0;
    this.blurTimer = 0;

    var self = this;
    this.enterBtn.addEventListener('click', function () {
      if (self.ready || self.reduced) self._requestEnter('button');
    });
    this.skipBtn.addEventListener('click', function () {
      if (!self.entered) {
        // если анимация уже завершена — просто входим, иначе тоже входим (пропуск)
        self._requestEnter('skip');
      }
    });
    this._tick = this._tick.bind(this);
    this._onResize = function () {
      if (self.root.hidden || self.entered) return;
      self.resize();
      self.draw(self.lastT, self.lastElapsed);
    };
    window.addEventListener('resize', this._onResize);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        if (!self.root.hidden && !self.entered) {
          self.resize();
          self.draw(self.lastT, self.lastElapsed);
        }
      });
    }
  }

  Intro.prototype._requestEnter = function (reason) {
    if (this.entered) return;
    this.entered = true;
    this.onEnter(reason);
  };

  Intro.prototype.open = function (opts) {
    opts = opts || {};
    this.replay = !!opts.replay;
    this.entered = false;
    this.ready = false;
    this.root.hidden = false;
    this.root.classList.remove('is-leaving');
    this.root.setAttribute('aria-hidden', 'false');
    this.copy.forEach(function (el) { el.classList.remove('is-shown'); });
    this.enterBtn.classList.remove('is-ready');
    this.enterBtn.disabled = true;
    this.skipBtn.textContent = this.replay ? 'Вернуться на сайт' : 'Пропустить';
    this.skipBtn.blink = null;
    if (this.hint) {
      this.hint.classList.remove('is-hidden');
      this.hint.textContent = this.replay ? 'Орхидея распускается снова…' : 'Орхидея распускается…';
    }
    this.resize();

    if (this.reduced) {
      this.showFinalState();
      return;
    }
    this.lastT = 0;
    this.lastElapsed = 0;
    this.startTime = performance.now();
    this.running = true;
    cancelAnimationFrame(this.raf);
    this.draw(0, 0);
    this.raf = requestAnimationFrame(this._tick);
  };

  Intro.prototype.showFinalState = function () {
    this.ready = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.enterBtn.disabled = false;
    this.enterBtn.classList.add('is-ready');
    this.copy.forEach(function (el) { el.classList.add('is-shown'); });
    if (this.hint) this.hint.classList.add('is-hidden');
    this.lastT = 1;
    this.resize();
    this.draw(1, 1500);
  };

  Intro.prototype._tick = function (now) {
    if (!this.running) return;
    var elapsed = now - this.startTime;
    var t = Math.min(1, elapsed / this.duration);
    this.lastT = t;
    this.lastElapsed = elapsed;
    this.draw(t, elapsed);

    if (this.hint && elapsed > 820) this.hint.classList.add('is-hidden');

    for (var i = 0; i < this.copy.length; i++) {
      var el = this.copy[i];
      var at = parseFloat(el.getAttribute('data-at') || '0');
      if (elapsed >= at) el.classList.add('is-shown');
    }

    if (!this.ready && elapsed >= this.enterAt) {
      this.ready = true;
      this.enterBtn.disabled = false;
      this.enterBtn.classList.add('is-ready');
      if (this.hint) this.hint.classList.add('is-hidden');
    }
    this.raf = requestAnimationFrame(this._tick);
  };

  Intro.prototype.close = function () {
    var self = this;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.root.classList.add('is-leaving');
    this.root.setAttribute('aria-hidden', 'true');
    clearTimeout(this.blurTimer);
    this.blurTimer = setTimeout(function () {
      self.root.hidden = true;
      self.root.classList.remove('is-leaving');
    }, 950);
  };

  Intro.prototype.resize = function () {
    var wrapW = Math.max(1, this.wrap.clientWidth);
    var wrapH = Math.max(1, this.wrap.clientHeight);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = wrapW;
    this.h = wrapH;
    this.dpr = dpr;
    this.canvas.width = Math.round(wrapW * dpr);
    this.canvas.height = Math.round(wrapH * dpr);
    this.canvas.style.width = wrapW + 'px';
    this.canvas.style.height = wrapH + 'px';

    var ctx = this.ctx;
    ctx.font = '500 100px ' + FONT_STACK;
    var ratio = ctx.measureText('M').width / 100 || 0.6;
    var byWidth = wrapW / (COLS * ratio);
    var byHeight = wrapH / (26 * 1.1);
    this.fontSize = Math.max(4, Math.min(byWidth, byHeight, 34));
    this.charW = this.fontSize * ratio;
    this.lineH = this.fontSize * 1.1;
    this.originX = (wrapW - COLS * this.charW) / 2;
    this.originY = wrapH * 0.43 - CY * this.lineH;
  };

  Intro.prototype.draw = function (t, elapsedMs) {
    if (!this.w) this.resize();
    var ctx = this.ctx;
    var w = this.w, h = this.h;
    var time = (elapsedMs || 0) / 1000;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var cxp = this.originX + (CX + 0.5) * this.charW;
    var cyp = this.originY + (CY + 0.5) * this.lineH;

    /* мягкое свечение позади цветка */
    var glowR = Math.max(w, h) * 0.56;
    var bg = ctx.createRadialGradient(cxp, cyp, 0, cxp, cyp, glowR);
    var breathe = 0.86 + 0.14 * Math.sin(time * 0.7);
    bg.addColorStop(0, 'rgba(255, 104, 194, ' + (0.145 * breathe).toFixed(3) + ')');
    bg.addColorStop(0.42, 'rgba(150, 108, 255, ' + (0.075 * breathe).toFixed(3) + ')');
    bg.addColorStop(1, 'rgba(7, 6, 11, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    /* искры */
    var bloomAmount = smooth(0.44, 0.96, t);
    if (bloomAmount > 0.001) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var i = 0; i < SPARKLES.length; i++) {
        var sp = SPARKLES[i];
        var ang = sp.angle + time * sp.speed;
        var rad = sp.radius * this.fontSize;
        var sx = cxp + Math.cos(ang) * rad * 1.06 + Math.sin(time * 0.33 + sp.phase) * this.fontSize * 0.9;
        var sy = cyp + Math.sin(ang) * rad * 0.72 + Math.cos(time * 0.27 + sp.phase * 1.7) * sp.bob * this.fontSize - bloomAmount * this.fontSize * 1.2;
        var tw = 0.5 + 0.5 * Math.sin(time * sp.twinkle + sp.phase);
        var alpha = bloomAmount * (0.10 + 0.62 * Math.pow(tw, 2.2));
        if (alpha <= 0.015) continue;
        ctx.font = '500 ' + (this.fontSize * sp.size).toFixed(2) + 'px ' + FONT_STACK;
        ctx.fillStyle = sp.color + alpha.toFixed(3) + ')';
        ctx.fillText(sp.char, sx, sy);
      }
    }

    /* сама ASCII-орхидея */
    var grid = generate(t);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '500 ' + this.fontSize.toFixed(2) + 'px ' + FONT_STACK;
    for (var r = 0; r < ROWS; r++) {
      var row = grid[r];
      var py = this.originY + (r + 0.5) * this.lineH;
      for (var c = 0; c < COLS; c++) {
        var cell = row[c];
        if (!cell) continue;
        ctx.fillStyle = PALETTE[cell.key] || '#ffe8f4';
        ctx.fillText(cell.ch, this.originX + (c + 0.5) * this.charW, py);
      }
    }
  };

  global.Orchid = {
    COLS: COLS,
    ROWS: ROWS,
    generate: generate,
    art: art,
    gridToRows: gridToRows,
    palette: PALETTE,
    Intro: Intro
  };
})(window);
