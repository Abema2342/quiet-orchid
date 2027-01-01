/* ------------------------------------------------------------------
   Итоги нашего года — ядро приложения
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  var BASE = window.RELATIONSHIP_DATA || { meta: {}, categories: {}, events: [], edges: [] };
  var STORE_KEY = 'quiet-orchid:state:v1';
  var DB_NAME = 'quiet-orchid';
  var DB_STORE = 'kv';
  var FALLBACK_CATS = {
    first: { label: 'Первые разы', color: '#ff8dcd', rgb: '255,141,205', note: '' },
    bright: { label: 'Яркие моменты', color: '#b9a2ff', rgb: '185,162,255', note: '' }
  };
  var BASE_CATS = BASE.categories && BASE.categories.first ? BASE.categories : FALLBACK_CATS;

  var HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5S4 15.4 4 9.6A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8 3c0 5.8-8 10.9-8 10.9Z" fill="currentColor"/></svg>';
  var PHOTO_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="10.5" r="1.6" fill="currentColor"/><path d="m5 17 4.6-4.2 3.2 3 2.5-2.3L19 17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ---------- утилиты ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function uid(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function str(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }
  function setText(sel, text) { var el = $(sel); if (el) el.textContent = text == null ? '' : String(text); }
  function plural(n, forms) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
    return forms[2];
  }
  function shortFromTitle(title) {
    var t = str(title).trim();
    if (t.length <= 22) return t;
    var cut = t.slice(0, 21);
    var sp = cut.lastIndexOf(' ');
    if (sp > 10) cut = cut.slice(0, sp);
    return cut.replace(/[\s,.;:—–-]+$/, '') + '…';
  }
  function debounce(fn, ms) {
    var t = 0;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  /* ---------- нормализация ---------- */
  function normalizePhotos(list) {
    if (!Array.isArray(list)) return [];
    var out = [], seen = {};
    for (var i = 0; i < list.length && out.length < 6; i++) {
      var p = list[i];
      var src = p && typeof p === 'object' ? p.src : (typeof p === 'string' ? p : '');
      if (typeof src !== 'string' || !/^(data:image\/|https?:\/\/|assets\/)/i.test(src)) continue;
      if (seen[src]) continue;
      seen[src] = true;
      out.push({ id: p && typeof p === 'object' && p.id ? String(p.id) : uid('ph'), src: src });
    }
    return out;
  }

  function normalizeState(input) {
    input = input && typeof input === 'object' ? input : {};
    var baseMeta = BASE.meta || {};
    var inMeta = input.meta && typeof input.meta === 'object' ? input.meta : {};
    var inRepo = inMeta.repo && typeof inMeta.repo === 'object' ? inMeta.repo : {};
    var baseRepo = baseMeta.repo || {};
    var year = parseInt(inMeta.year, 10);
    if (!(year > 0)) year = parseInt(baseMeta.year, 10);
    if (!(year > 0)) year = 2026;

    var meta = {
      siteTitle: str(inMeta.siteTitle) || str(baseMeta.siteTitle) || 'Итоги нашего года',
      year: year,
      eyebrow: str(inMeta.eyebrow) || str(baseMeta.eyebrow) || (year + ' · история вдвоём'),
      introSub: str(inMeta.introSub) || str(baseMeta.introSub) || 'История из моментов, собранная в созвездие.',
      heroLead: str(inMeta.heroLead) || str(baseMeta.heroLead) || 'Год, который мы прожили вместе: первые разы, яркие дни и одно большое чувство.',
      finaleLead: str(inMeta.finaleLead) || str(baseMeta.finaleLead) || '',
      finaleHeadline: str(inMeta.finaleHeadline) || str(baseMeta.finaleHeadline) || '',
      finaleSign: str(inMeta.finaleSign) || str(baseMeta.finaleSign) || (year + ' → и дальше, вместе'),
      repo: {
        owner: str(inRepo.owner) || str(baseRepo.owner) || 'Abema2342',
        repo: str(inRepo.repo) || str(baseRepo.repo) || 'quiet-orchid',
        branch: str(inRepo.branch) || str(baseRepo.branch) || 'main',
        path: str(inRepo.path) || str(baseRepo.path) || 'js/data.js'
      }
    };

    var categories = {};
    Object.keys(BASE_CATS).forEach(function (key) {
      var b = BASE_CATS[key] || {};
      var inc = input.categories && input.categories[key] ? input.categories[key] : {};
      categories[key] = {
        label: str(inc.label) || str(b.label) || key,
        color: str(inc.color) || str(b.color) || '#ff8dcd',
        rgb: str(inc.rgb) || str(b.rgb) || '255,141,205',
        note: str(inc.note) || str(b.note) || ''
      };
    });
    var catKeys = Object.keys(categories);

    var rawEvents = Array.isArray(input.events) ? input.events : BASE.events;
    var events = [], seenIds = {};
    (Array.isArray(rawEvents) ? rawEvents : []).forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      var id = str(raw.id).trim() || uid('e');
      while (seenIds[id]) id = uid('e');
      seenIds[id] = true;
      var title = str(raw.title).trim() || 'Событие';
      var category = categories[raw.category] ? raw.category : catKeys[0];
      events.push({
        id: id,
        title: title,
        short: str(raw.short).trim() || shortFromTitle(title),
        category: category,
        heart: !!raw.heart,
        dateLabel: str(raw.dateLabel).trim(),
        description: str(raw.description),
        photos: normalizePhotos(raw.photos)
      });
    });

    var rawEdges = Array.isArray(input.edges) ? input.edges : BASE.edges;
    var edges = [], edgeSeen = {};
    (Array.isArray(rawEdges) ? rawEdges : []).forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      var from = str(raw.from), to = str(raw.to);
      if (!seenIds[from] || !seenIds[to] || from === to) return;
      var key = from < to ? from + '|' + to : to + '|' + from;
      if (edgeSeen[key]) return;
      edgeSeen[key] = true;
      edges.push({
        from: from,
        to: to,
        label: str(raw.label).trim() || 'связь',
        strong: !!raw.strong
      });
    });

    return { meta: meta, categories: categories, events: events, edges: edges };
  }

  /* ---------- хранилище ---------- */
  var dbPromise = null;
  function getDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      if (!('indexedDB' in window)) { resolve(null); return; }
      var settled = false;
      function done(db) { if (settled) return; settled = true; resolve(db); }
      setTimeout(function () { done(null); }, 3500);
      try {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          try { if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE); } catch (e) {}
        };
        req.onsuccess = function () { done(req.result); };
        req.onerror = function () { done(null); };
        req.onblocked = function () { done(null); };
      } catch (e) { done(null); }
    });
    return dbPromise;
  }
  function idbGet(key) {
    return getDB().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(DB_STORE, 'readonly');
          var req = tx.objectStore(DB_STORE).get(key);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  function idbSet(key, value) {
    return getDB().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(DB_STORE, 'readwrite');
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
          tx.objectStore(DB_STORE).put(value, key);
        } catch (e) { resolve(false); }
      });
    }).catch(function () { return false; });
  }
  function loadState() {
    return idbGet('state').then(function (stored) {
      if (stored) return stored;
      try {
        var raw = localStorage.getItem(STORE_KEY);
        if (raw) return JSON.parse(raw);
      } catch (e) {}
      return null;
    }).catch(function () { return null; });
  }
  function persistState(s) {
    return idbSet('state', s).then(function (ok) {
      if (ok) {
        try { localStorage.removeItem(STORE_KEY); } catch (e) {}
        return true;
      }
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(s));
        return true;
      } catch (e) { return false; }
    });
  }

  /* ---------- состояние приложения ---------- */
  var state = normalizeState(BASE);
  var graph = null;
  var audio = null;
  var intro = null;
  var activeFilter = null;
  var selectedId = null;
  var drawerOpen = false;
  var lightboxState = null;
  var lastFocusBeforeDrawer = null;
  var siteRevealed = false;
  var revealObserver = null;
  var toastTimer = 0;

  function getEvent(id) {
    for (var i = 0; i < state.events.length; i++) if (state.events[i].id === id) return state.events[i];
    return null;
  }
  function catOf(ev) {
    return state.categories[ev.category] || state.categories.first || { label: '', color: '#ff8dcd', rgb: '255,141,205', note: '' };
  }
  function visibleEvents() {
    if (!activeFilter) return state.events;
    return state.events.filter(function (e) { return e.category === activeFilter; });
  }
  function edgesFor(id) {
    var out = [];
    state.edges.forEach(function (edge) {
      var otherId = edge.from === id ? edge.to : (edge.to === id ? edge.from : null);
      if (!otherId) return;
      var ev = getEvent(otherId);
      if (ev) out.push({ edge: edge, ev: ev });
    });
    return out;
  }
  function isEditorOpen() {
    var el = $('#editor');
    return !!(el && el.classList.contains('is-open'));
  }

  /* ---------- тост ---------- */
  function toast(msg, isError) {
    var el = $('#toast');
    if (!el) return;
    setText('#toastText', msg);
    el.classList.toggle('is-error', !!isError);
    el.classList.add('is-shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-shown'); }, isError ? 4600 : 2700);
  }

  /* ---------- тексты и цифры ---------- */
  function applyMeta() {
    var m = state.meta;
    $$('[data-year]').forEach(function (el) { el.textContent = m.year; });
    document.title = m.siteTitle || 'Итоги нашего года';
    var desc = $('meta[name="description"]');
    if (desc) desc.setAttribute('content', m.siteTitle + ' — ' + m.introSub);
    setText('#heroLead', m.heroLead);
    setText('.intro__sub', m.introSub);
    setText('#finaleLead', m.finaleLead);
    setText('#finaleHeadline', m.finaleHeadline);
    setText('#finaleSign', m.finaleSign);
    var footerBrand = $('.site-footer__brand');
    if (footerBrand) footerBrand.innerHTML = esc(m.siteTitle) + ' <span>·</span> <i>' + esc(m.year) + '</i>';
  }

  function updateStats() {
    var events = state.events;
    var chapters = Object.keys(state.categories).filter(function (k) {
      return events.some(function (e) { return e.category === k; });
    }).length;
    var hearts = events.filter(function (e) { return e.heart; }).length;
    setText('#statEvents', events.length);
    setText('#statEventsLabel', plural(events.length, ['событие', 'события', 'событий']));
    setText('#statChapters', chapters);
    setText('#statChaptersLabel', plural(chapters, ['глава', 'главы', 'глав']));
    setText('#statHearts', hearts);
    var heartLabel = $('#statHeartBox .stat__label');
    if (heartLabel) heartLabel.textContent = plural(hearts, ['сердце года', 'сердца года', 'сердец года']);
    var hideHeart = hearts === 0;
    var heartBox = $('#statHeartBox'), heartDiv = $('#statHeartDiv');
    if (heartBox) heartBox.hidden = hideHeart;
    if (heartDiv) heartDiv.hidden = hideHeart;
  }

  function paintStaticOrchid() {
    if (!window.Orchid) return;
    var art = window.Orchid.art(1);
    var hero = $('#heroOrchid'), finale = $('#finaleOrchid');
    if (hero) hero.textContent = art;
    if (finale) finale.textContent = art;
  }

  /* ---------- заставка ---------- */
  function setupStars() {
    var wrap = $('#introStars');
    if (!wrap) return;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < 56; i++) {
      var s = document.createElement('i');
      var size = Math.random() < 0.82 ? 2 : 3;
      s.style.left = (Math.random() * 100).toFixed(2) + '%';
      s.style.top = (Math.random() * 100).toFixed(2) + '%';
      s.style.width = size + 'px';
      s.style.height = size + 'px';
      s.style.setProperty('--dur', (2.8 + Math.random() * 4.6).toFixed(2) + 's');
      s.style.setProperty('--delay', (-Math.random() * 6).toFixed(2) + 's');
      s.style.opacity = (0.25 + Math.random() * 0.6).toFixed(2);
      frag.appendChild(s);
    }
    wrap.appendChild(frag);
  }

  function scrollTopInstant() {
    try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }
    catch (e) { window.scrollTo(0, 0); }
  }

  function enterSite() {
    if (intro) intro.close();
    document.body.classList.remove('is-intro-open');
    document.body.classList.add('is-site-ready');
    scrollTopInstant();
    if (!siteRevealed) {
      siteRevealed = true;
      startRevealObserver();
    }
    if (audio && audio.enabled) audio.chime(0);
  }

  function replayIntro() {
    if (!intro) return;
    if (lightboxState) closeLightbox();
    if (isEditorOpen() && window.OrchidEditor) window.OrchidEditor.close();
    if (drawerOpen) closeDrawer();
    scrollTopInstant();
    document.body.classList.add('is-intro-open');
    intro.open({ replay: true });
  }

  function setupIntro() {
    var root = $('#intro');
    if (!root || !window.Orchid) return;
    intro = new window.Orchid.Intro({
      root: root,
      canvas: $('#orchidCanvas'),
      wrap: $('#orchidWrap'),
      enterBtn: $('#introEnter'),
      skipBtn: $('#introSkip'),
      hint: $('#introHint'),
      onEnter: function () { enterSite(); }
    });
    var r1 = $('#replayIntro'), r2 = $('#footerReplay');
    if (r1) r1.addEventListener('click', replayIntro);
    if (r2) r2.addEventListener('click', replayIntro);
    intro.open();
  }

  function startRevealObserver() {
    var items = $$('[data-reveal]');
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!('IntersectionObserver' in window) || reduced) {
      items.forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('is-in');
          revealObserver.unobserve(en.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -6% 0px' });
    items.forEach(function (el) { revealObserver.observe(el); });
  }

  /* ---------- шапка и звук ---------- */
  function setupHeader() {
    var header = $('#siteHeader');
    if (!header) return;
    var links = $$('.nav a');
    var map = {};
    links.forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (href.charAt(0) === '#') map[href.slice(1)] = a;
    });
    var onScroll = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if ('IntersectionObserver' in window) {
      var secObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          links.forEach(function (l) { l.classList.remove('is-active'); });
          var a = map[en.target.id];
          if (a) a.classList.add('is-active');
        });
      }, { threshold: 0.08, rootMargin: '-25% 0px -55% 0px' });
      ['map', 'catalog', 'finale'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) secObs.observe(el);
      });
    }
  }

  function setupAudio() {
    var btn = $('#soundToggle');
    if (!btn) return;
    if (!window.AmbientAudio) { btn.hidden = true; return; }
    audio = new window.AmbientAudio({
      onChange: function (on) {
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.setAttribute('aria-label', on ? 'Выключить тихий эмбиент' : 'Включить тихий эмбиент');
        btn.title = on ? 'Эмбиент включён' : 'Тихий эмбиент';
      }
    });
    if (!audio.isSupported()) { btn.hidden = true; return; }
    btn.addEventListener('click', function () {
      if (audio.enabled) {
        audio.disable();
      } else {
        audio.enable().then(function (ok) {
          if (!ok) toast('Не удалось включить звук в этом браузере', true);
        });
      }
    });
  }

  /* ---------- граф ---------- */
  function initGraph() {
    var canvas = $('#graphCanvas'), wrap = $('#graphWrap');
    if (!canvas || !wrap || !window.RelationshipGraph) return;
    graph = new window.RelationshipGraph(canvas, wrap, {
      onSelect: function (id) { openEvent(id); }
    });
    graph.setData(state, { fresh: true });
    var fit = $('#graphFit'), reset = $('#graphReset');
    if (fit) fit.addEventListener('click', function () { graph.fitView(true); });
    if (reset) reset.addEventListener('click', function () {
      graph.resetLayout();
      toast('Узлы вернулись на свои места');
    });
  }

  function updateGraphEmpty() {
    var el = $('#graphEmpty');
    if (!el) return;
    var visible = activeFilter ? state.events.filter(function (e) { return e.category === activeFilter; }).length : state.events.length;
    if (visible === 0) {
      el.hidden = false;
      setText('#graphEmptyText', state.events.length === 0
        ? 'На карте пока нет событий — добавь первое в редакторе'
        : 'В этой главе пока нет событий');
    } else {
      el.hidden = true;
    }
  }

  /* ---------- фильтры и каталог ---------- */
  function filterDefs() {
    var defs = [{ key: null, label: 'Все события', color: '#f7d6a6', count: state.events.length }];
    Object.keys(state.categories).forEach(function (key) {
      var c = state.categories[key];
      defs.push({
        key: key,
        label: c.label,
        color: c.color,
        count: state.events.filter(function (e) { return e.category === key; }).length
      });
    });
    return defs;
  }

  function renderFilters() {
    var defs = filterDefs();
    ['#graphFilters', '#catalogFilters'].forEach(function (sel) {
      var host = $(sel);
      if (!host) return;
      host.innerHTML = '';
      defs.forEach(function (d) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'filter-chip';
        b.dataset.filter = d.key || '';
        b.style.setProperty('--chip', d.color);
        var on = activeFilter === d.key;
        if (on) b.classList.add('is-active');
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.innerHTML = '<i></i><span>' + esc(d.label) + '</span><b>' + d.count + '</b>';
        b.addEventListener('click', function () { setFilter(d.key); });
        host.appendChild(b);
      });
    });
  }

  function setFilter(key) {
    activeFilter = key || null;
    $$('.filter-chip').forEach(function (b) {
      var on = (b.dataset.filter || null) === activeFilter;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (graph) graph.setFilter(activeFilter);
    updateGraphEmpty();
    applyCatalogFilter();
    if (drawerOpen && selectedId) renderDrawerContent(selectedId);
  }

  function applyCatalogFilter() {
    var cards = $$('#catalogGrid .event-card');
    var shown = 0;
    cards.forEach(function (card) {
      var hide = !!activeFilter && card.dataset.category !== activeFilter;
      card.hidden = hide;
      if (!hide) shown++;
    });
    var empty = $('#catalogEmpty');
    if (!empty) return;
    if (shown === 0) {
      empty.hidden = false;
      var h = empty.querySelector('h3'), p = empty.querySelector('p');
      if (state.events.length === 0) {
        if (h) h.textContent = 'Карта пока пустая';
        if (p) p.textContent = 'Добавь первое событие в редакторе — оно сразу появится здесь и на карте.';
      } else {
        if (h) h.textContent = 'В этой главе пока тихо';
        if (p) p.textContent = 'Здесь появятся события, как только ты добавишь их в редакторе.';
      }
    } else {
      empty.hidden = true;
    }
  }

  function renderCatalog() {
    var grid = $('#catalogGrid');
    if (!grid) return;
    grid.innerHTML = '';
    var frag = document.createDocumentFragment();
    state.events.forEach(function (ev) {
      var cat = catOf(ev);
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'event-card' + (ev.heart ? ' event-card--heart' : '');
      card.dataset.id = ev.id;
      card.dataset.category = ev.category;
      card.style.setProperty('--cat-rgb', cat.rgb || '255,141,205');
      var photoCount = ev.photos.length;
      card.innerHTML =
        '<span class="event-card__top">' +
          '<span class="event-card__tag"><i></i>' + esc(cat.label) + '</span>' +
          (ev.heart ? '<span class="event-card__heart">' + HEART_SVG + 'сердце года</span>' : '') +
        '</span>' +
        '<span class="event-card__title">' + esc(ev.title) + '</span>' +
        '<span class="event-card__desc">' + esc(ev.description || '') + '</span>' +
        '<span class="event-card__foot">' +
          (photoCount
            ? '<span class="event-card__count">' + PHOTO_SVG + photoCount + ' фото</span>'
            : '<span></span>') +
          '<span class="event-card__more">Открыть <span aria-hidden="true">→</span></span>' +
        '</span>';
      card.addEventListener('click', function () { openEvent(ev.id); });
      frag.appendChild(card);
    });
    grid.appendChild(frag);
    applyCatalogFilter();
  }

  /* ---------- применение состояния ---------- */
  function applyState(opts) {
    opts = opts || {};
    applyMeta();
    updateStats();
    renderFilters();
    renderCatalog();
    if (graph) {
      graph.setData(state, { fresh: !!opts.fresh });
      graph.setFilter(activeFilter);
    }
    updateGraphEmpty();
    if (selectedId) {
      if (getEvent(selectedId)) {
        if (drawerOpen) {
          renderDrawerContent(selectedId);
          if (graph) graph.setSelected(selectedId);
        }
      } else {
        closeDrawer();
      }
    }
  }

  function commitState(next, opts) {
    opts = opts || {};
    state = normalizeState(next);
    if (selectedId && !getEvent(selectedId)) selectedId = null;
    applyState({ fresh: false });
    if (audio && audio.enabled && opts.chime) audio.chime(3);
    return persistState(state).then(function (ok) {
      if (!ok) toast('Не удалось сохранить в браузере: возможно, закончилось место. Выгрузи резервную копию!', true);
      return ok;
    });
  }

  /* ---------- карточка события ---------- */
  function renderDrawerContent(id) {
    var ev = getEvent(id);
    if (!ev) return;
    var cat = catOf(ev);
    var host = $('#drawerContent');
    if (!host) return;
    var html = '';
    html += '<header class="event-detail__head">';
    html += '<div class="event-detail__tags">' +
      '<span class="event-card__tag" style="--cat-rgb:' + esc(cat.rgb) + '"><i></i>' + esc(cat.label) + '</span>' +
      (ev.heart ? '<span class="event-card__heart">' + HEART_SVG + 'сердце года</span>' : '') +
      '</div>';
    html += '<h2 class="event-detail__title" id="drawerTitle">' + esc(ev.title) + '</h2>';
    if (ev.dateLabel) html += '<p class="event-detail__date">' + esc(ev.dateLabel) + '</p>';
    html += '</header>';

    var paras = str(ev.description).split(/\n+/).filter(function (s) { return s.trim(); });
    if (paras.length) {
      html += '<div class="event-detail__desc">' + paras.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>';
    }

    if (ev.photos.length) {
      html += '<div class="event-detail__photos"><div class="gallery' + (ev.photos.length === 1 ? ' gallery--single' : '') + '">';
      ev.photos.forEach(function (ph, i) {
        var lead = i === 0 && ev.photos.length > 1 ? ' gallery__item--lead' : '';
        html += '<button type="button" class="gallery__item' + lead + '" data-photo-index="' + i + '" aria-label="Открыть фото ' + (i + 1) + '">' +
          '<img src="' + esc(ph.src) + '" alt="' + esc(ev.title) + ' — фото ' + (i + 1) + '" loading="lazy"></button>';
      });
      html += '</div></div>';
    }

    var links = edgesFor(id);
    if (links.length) {
      html += '<p class="event-detail__block-label">Связи · ' + links.length + '</p><div class="links-list">';
      links.forEach(function (l) {
        var o = l.ev, oc = catOf(o);
        html += '<button type="button" class="link-chip' + (l.edge.strong ? ' link-chip--strong' : '') + '" data-open-event="' + esc(o.id) + '" style="--dot:' + esc(oc.color) + '">' +
          '<span class="link-chip__dot"></span>' +
          '<span class="link-chip__text"><span class="link-chip__title">' + esc(o.title) + '</span>' +
          '<span class="link-chip__label">' + esc(l.edge.label || 'связь') + '</span></span>' +
          '<span class="link-chip__arrow" aria-hidden="true">→</span></button>';
      });
      html += '</div>';
    }

    var vis = visibleEvents();
    var idx = -1;
    for (var i = 0; i < vis.length; i++) if (vis[i].id === id) { idx = i; break; }
    var prev = idx > 0 ? vis[idx - 1] : null;
    var next = idx >= 0 && idx < vis.length - 1 ? vis[idx + 1] : null;
    if (prev || next) {
      html += '<div class="event-detail__nav">';
      if (prev) html += '<button type="button" class="nav-btn" data-open-event="' + esc(prev.id) + '"><span aria-hidden="true">←</span><span>' + esc(prev.short || prev.title) + '</span></button>';
      else html += '<span></span>';
      if (next) html += '<button type="button" class="nav-btn nav-btn--next" data-open-event="' + esc(next.id) + '"><span>' + esc(next.short || next.title) + '</span><span aria-hidden="true">→</span></button>';
      html += '</div>';
    }

    host.innerHTML = html;
    host.scrollTop = 0;
  }

  function openEvent(id, opts) {
    opts = opts || {};
    var ev = getEvent(id);
    if (!ev) return;
    if (lightboxState) closeLightbox();
    var drawer = $('#eventDrawer');
    if (!drawer) return;
    var wasOpen = drawer.classList.contains('is-open');
    if (!wasOpen) lastFocusBeforeDrawer = document.activeElement;
    drawerOpen = true;
    selectedId = id;
    renderDrawerContent(id);
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('is-modal-open');
    if (graph) {
      graph.setSelected(id);
      var mapEl = $('#map');
      if (mapEl && !wasOpen) {
        var r = mapEl.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) graph.centerOn(id);
      }
    }
    if (audio) {
      var idx = state.events.map(function (e) { return e.id; }).indexOf(id);
      audio.chime(Math.max(0, idx));
    }
    if (!wasOpen) {
      setTimeout(function () {
        if (!drawer.classList.contains('is-open')) return;
        var btn = drawer.querySelector('.drawer__close');
        if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); } }
      }, 80);
    }
  }

  function closeDrawer() {
    if (lightboxState) closeLightbox();
    var drawer = $('#eventDrawer');
    if (!drawer || !drawer.classList.contains('is-open')) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    drawerOpen = false;
    selectedId = null;
    if (!isEditorOpen()) document.body.classList.remove('is-modal-open');
    if (graph) graph.setSelected(null);
    if (lastFocusBeforeDrawer && lastFocusBeforeDrawer.focus) {
      try { lastFocusBeforeDrawer.focus({ preventScroll: true }); } catch (e) {}
    }
    lastFocusBeforeDrawer = null;
  }

  function setupDrawer() {
    var content = $('#drawerContent');
    if (content) {
      content.addEventListener('click', function (e) {
        var openBtn = e.target.closest ? e.target.closest('[data-open-event]') : null;
        if (openBtn) {
          e.preventDefault();
          openEvent(openBtn.getAttribute('data-open-event'));
          return;
        }
        var photoBtn = e.target.closest ? e.target.closest('[data-photo-index]') : null;
        if (photoBtn && selectedId) {
          var ev = getEvent(selectedId);
          if (ev) openLightbox(ev.photos, parseInt(photoBtn.getAttribute('data-photo-index'), 10) || 0, ev.title);
        }
      });
    }
    $$('[data-close-drawer]').forEach(function (el) {
      el.addEventListener('click', function () { closeDrawer(); });
    });
  }

  /* ---------- просмотр фото ---------- */
  function renderLightbox() {
    if (!lightboxState) return;
    var st = lightboxState;
    var ph = st.photos[st.index];
    if (!ph) return;
    var total = st.photos.length;
    var img = $('#lightboxImg');
    if (img) {
      img.src = ph.src;
      img.alt = (st.title ? st.title + ' — ' : '') + 'фото ' + (st.index + 1);
    }
    setText('#lightboxCaption', st.title);
    setText('#lightboxCounter', total > 1 ? (st.index + 1) + ' / ' + total : '');
    var prev = $('#lightboxPrev'), next = $('#lightboxNext');
    if (prev) prev.hidden = total < 2;
    if (next) next.hidden = total < 2;
  }

  function openLightbox(photos, index, title) {
    if (!photos || !photos.length) return;
    var n = photos.length;
    var idx = ((index || 0) % n + n) % n;
    lightboxState = { photos: photos, index: idx, title: title || '' };
    var lb = $('#lightbox');
    if (!lb) return;
    lb.classList.add('is-open');
    lb.setAttribute('aria-hidden', 'false');
    document.body.classList.add('is-modal-open');
    renderLightbox();
    setTimeout(function () {
      if (!lightboxState) return;
      var btn = $('#lightboxClose');
      if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); } }
    }, 80);
  }

  function stepLightbox(delta) {
    if (!lightboxState) return;
    var n = lightboxState.photos.length;
    if (n < 2) return;
    lightboxState.index = (lightboxState.index + delta + n) % n;
    renderLightbox();
  }

  function closeLightbox() {
    if (!lightboxState) return;
    lightboxState = null;
    var lb = $('#lightbox');
    if (lb) {
      lb.classList.remove('is-open');
      lb.setAttribute('aria-hidden', 'true');
    }
    if (!drawerOpen && !isEditorOpen()) document.body.classList.remove('is-modal-open');
  }

  function setupLightbox() {
    var close = $('#lightboxClose'), prev = $('#lightboxPrev'), next = $('#lightboxNext');
    if (close) close.addEventListener('click', closeLightbox);
    if (prev) prev.addEventListener('click', function () { stepLightbox(-1); });
    if (next) next.addEventListener('click', function () { stepLightbox(1); });
    $$('[data-close-lightbox]').forEach(function (el) {
      el.addEventListener('click', function () { closeLightbox(); });
    });
    var img = $('#lightboxImg');
    if (img) img.addEventListener('click', function (e) { e.stopPropagation(); });
  }

  /* ---------- редактор ---------- */
  function openEditor() {
    if (!window.OrchidEditor) return;
    if (isEditorOpen()) { window.OrchidEditor.close(); return; }
    if (lightboxState) closeLightbox();
    if (drawerOpen) closeDrawer();
    if (audio && audio.enabled) audio.chime(2);
    window.OrchidEditor.open();
  }

  function setupEditor() {
    if (window.OrchidEditor && typeof window.OrchidEditor.init === 'function') {
      window.OrchidEditor.init({
        getState: function () { return clone(state); },
        commit: commitState,
        normalize: normalizeState,
        toast: toast,
        escapeHtml: esc,
        uid: uid,
        onClosed: function () {
          if (!drawerOpen && !lightboxState) document.body.classList.remove('is-modal-open');
        }
      });
    }
    var trigger = $('#secretTrigger');
    if (trigger) {
      trigger.addEventListener('click', function (e) {
        e.preventDefault();
        openEditor();
      });
    }
  }

  /* ---------- клавиатура ---------- */
  function setupKeys() {
    document.addEventListener('keydown', function (e) {
      var key = e.key;
      var mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && (key === 'E' || key === 'e' || e.code === 'KeyE')) {
        e.preventDefault();
        openEditor();
        return;
      }
      if (key === 'Escape') {
        if (lightboxState) { e.preventDefault(); closeLightbox(); return; }
        if (isEditorOpen()) { e.preventDefault(); if (window.OrchidEditor) window.OrchidEditor.close(); return; }
        if (drawerOpen) { e.preventDefault(); closeDrawer(); return; }
        return;
      }
      if (lightboxState) {
        if (key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
        else if (key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
        return;
      }
      if (drawerOpen && !isEditorOpen() && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        var vis = visibleEvents();
        var idx = -1;
        for (var i = 0; i < vis.length; i++) if (vis[i].id === selectedId) { idx = i; break; }
        if (idx < 0) return;
        var ni = idx + (key === 'ArrowRight' ? 1 : -1);
        if (ni >= 0 && ni < vis.length) { e.preventDefault(); openEvent(vis[ni].id); }
      }
    });
  }

  /* ---------- запуск ---------- */
  function setupContent() {
    applyMeta();
    initGraph();
    updateStats();
    renderFilters();
    renderCatalog();
    updateGraphEmpty();
    if (graph) graph.setFilter(activeFilter);
    setupDrawer();
    setupLightbox();
    setupEditor();
    if (siteRevealed) {
      // контент пришёл уже после входа — повторно применяем состояние и раскрываем блоки
      applyState({ fresh: false });
      $$('[data-reveal]').forEach(function (el) { el.classList.add('is-in'); });
    }
  }

  function boot() {
    setupStars();
    paintStaticOrchid();
    setupHeader();
    setupAudio();
    setupKeys();
    setupIntro();

    loadState().then(function (stored) {
      state = normalizeState(stored || BASE);
    }).catch(function () {
      state = normalizeState(BASE);
    }).then(function () {
      setupContent();
    });
  }

  window.YearApp = {
    getState: function () { return state; },
    commit: commitState,
    toast: toast,
    openEvent: openEvent,
    closeDrawer: closeDrawer,
    openEditor: openEditor
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
