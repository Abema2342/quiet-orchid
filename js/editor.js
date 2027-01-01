/* ------------------------------------------------------------------
   Скрытый редактор: события, фото, связи, экспорт и публикация
   ------------------------------------------------------------------ */
(function (global) {
  'use strict';

  var TOKEN_KEY = 'quiet-orchid:token';
  var PUBLISH_KEY = 'quiet-orchid:publish:v1';
  var EYE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.8" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

  var api = null;
  var root = null, statusEl = null, statusTextEl = null, listEl = null, mainEl = null;
  var addBtn = null, settingsTab = null, publishTop = null, publishTopText = null;
  var state = null;
  var view = { mode: 'empty', id: null };
  var draft = null;
  var dirty = false;
  var photoBusy = false;
  var publishing = false;

  function $(sel, scope) { return (scope || document).querySelector(sel); }
  function $$(sel, scope) { return Array.prototype.slice.call((scope || document).querySelectorAll(sel)); }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function esc(v) { return api && api.escapeHtml ? api.escapeHtml(v) : String(v == null ? '' : v); }
  function uid(prefix) { return api && api.uid ? api.uid(prefix) : prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6); }
  function val(sel) { var el = $(sel); return el ? String(el.value || '') : ''; }
  function plural(n, forms) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
    return forms[2];
  }
  function shortFromTitle(title) {
    var t = String(title || '').trim();
    if (t.length <= 22) return t;
    var cut = t.slice(0, 21);
    var sp = cut.lastIndexOf(' ');
    if (sp > 10) cut = cut.slice(0, sp);
    return cut.replace(/[\s,.;:—–-]+$/, '') + '…';
  }

  /* ---------- localStorage: токен и инфо о публикации ---------- */
  function loadToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function saveToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function loadPublishInfo() { try { return JSON.parse(localStorage.getItem(PUBLISH_KEY) || 'null'); } catch (e) { return null; } }
  function savePublishInfo(info) { try { localStorage.setItem(PUBLISH_KEY, JSON.stringify(info)); } catch (e) {} }

  /* ---------- статус ---------- */
  function setStatus(kind, text) {
    if (!statusEl) return;
    statusEl.classList.remove('is-dirty', 'is-busy');
    if (kind === 'dirty') statusEl.classList.add('is-dirty');
    if (kind === 'busy') statusEl.classList.add('is-busy');
    if (statusTextEl) statusTextEl.textContent = text;
  }
  function markDirty() {
    if (dirty) return;
    dirty = true;
    setStatus('dirty', 'Есть изменения');
    var note = $('#formDirtyNote');
    if (note) note.classList.add('is-shown');
  }
  function syncFromApi() {
    if (!api) return;
    state = api.getState();
  }

  /* ---------- сжатие фото ---------- */
  function compressImage(file, maxDim, quality) {
    maxDim = maxDim || 1280;
    quality = quality || 0.78;
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('type')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('empty');
          var scale = Math.min(1, maxDim / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          var c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#0c0913';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          var data = c.toDataURL('image/jpeg', quality);
          URL.revokeObjectURL(url);
          resolve(data);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  /* ---------- представление события ---------- */
  function draftFromEvent(ev) {
    var links = [];
    state.edges.forEach(function (edge) {
      var other = edge.from === ev.id ? edge.to : (edge.to === ev.id ? edge.from : null);
      if (!other) return;
      if (state.events.some(function (e) { return e.id === other; })) {
        links.push({ to: other, label: edge.label || '', strong: !!edge.strong });
      }
    });
    return {
      id: ev.id,
      title: ev.title || '',
      short: ev.short || '',
      category: ev.category,
      heart: !!ev.heart,
      dateLabel: ev.dateLabel || '',
      description: ev.description || '',
      photos: (ev.photos || []).map(function (p) { return { id: p.id, src: p.src }; }),
      links: links
    };
  }

  function newDraft() {
    var cats = Object.keys(state.categories);
    return {
      id: uid('e'), title: '', short: '', category: cats[0], heart: false,
      dateLabel: '', description: '', photos: [], links: []
    };
  }

  function syncBasicsFromForm() {
    if (!draft) return;
    var t = $('#fTitle'), s = $('#fShort'), c = $('#fCategory'), d = $('#fDescription'), dl = $('#fDateLabel'), h = $('#fHeart');
    if (t) draft.title = t.value;
    if (s) draft.short = s.value;
    if (c) draft.category = c.value;
    if (d) draft.description = d.value;
    if (dl) draft.dateLabel = dl.value;
    if (h) draft.heart = h.checked;
  }

  function buildStateFromDraft() {
    var title = String(draft.title || '').trim();
    if (!title) return { error: 'Дай событию название', field: '#fTitle' };
    var next = clone(state);
    var cats = Object.keys(next.categories);
    var ev = {
      id: draft.id,
      title: title,
      short: String(draft.short || '').trim() || shortFromTitle(title),
      category: next.categories[draft.category] ? draft.category : cats[0],
      heart: !!draft.heart,
      dateLabel: String(draft.dateLabel || '').trim(),
      description: String(draft.description || '').trim(),
      photos: draft.photos.map(function (p) { return { id: p.id, src: p.src }; })
    };
    if (ev.heart) {
      next.events.forEach(function (e) { if (e.id !== ev.id) e.heart = false; });
    }
    var idx = -1;
    for (var i = 0; i < next.events.length; i++) if (next.events[i].id === ev.id) { idx = i; break; }
    if (idx >= 0) next.events[idx] = ev; else next.events.push(ev);

    var ids = {};
    next.events.forEach(function (e) { ids[e.id] = true; });
    next.edges = next.edges.filter(function (e) { return e.from !== ev.id && e.to !== ev.id; });
    var seen = {};
    draft.links.forEach(function (l) {
      if (!l || l.to === ev.id || !ids[l.to] || seen[l.to]) return;
      seen[l.to] = true;
      next.edges.push({ from: ev.id, to: l.to, label: String(l.label || '').trim() || 'связь', strong: !!l.strong });
    });
    return { state: next, event: ev };
  }

  function focusField(sel) {
    var el = typeof sel === 'string' ? $(sel) : sel;
    if (!el) return;
    try { el.focus({ preventScroll: false }); } catch (e) { el.focus(); }
    if (el.setAttribute) el.setAttribute('aria-invalid', 'true');
  }

  /* ---------- вкладка события ---------- */
  function renderEventForm(focusTitle) {
    syncFromApi();
    var cats = Object.keys(state.categories);
    var options = cats.map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === draft.category ? ' selected' : '') + '>' + esc(state.categories[k].label) + '</option>';
    }).join('');
    var isNew = !state.events.some(function (e) { return e.id === draft.id; });

    mainEl.innerHTML =
      '<form class="editor-form" id="eventForm" novalidate autocomplete="off">' +
        '<div class="editor-form__head">' +
          '<h3 id="eventFormTitle">' + (isNew ? 'Новое событие' : 'Событие') + '</h3>' +
          '<p>' + (isNew ? 'Заполни карточку — после сохранения она появится на карте и в каталоге.' : 'Меняй текст, фото и связи — изменения появятся на сайте после сохранения.') + '</p>' +
        '</div>' +
        '<label class="field">' +
          '<span>Название <em>видно в карточке</em></span>' +
          '<input type="text" id="fTitle" maxlength="90" placeholder="Например, «Первая поездка вместе»" value="' + esc(draft.title) + '">' +
        '</label>' +
        '<div class="field-row">' +
          '<label class="field">' +
            '<span>Короткая подпись на карте <em>до 22 символов</em></span>' +
            '<input type="text" id="fShort" maxlength="28" placeholder="Если пусто — сократим сами" value="' + esc(draft.short) + '">' +
          '</label>' +
          '<label class="field">' +
            '<span>Глава</span>' +
            '<select id="fCategory">' + options + '</select>' +
          '</label>' +
        '</div>' +
        '<label class="field">' +
          '<span>Описание <em>2–3 тёплых предложения</em></span>' +
          '<textarea id="fDescription" maxlength="1200" placeholder="Что произошло и почему этот момент важен?">' + esc(draft.description) + '</textarea>' +
        '</label>' +
        '<label class="field">' +
          '<span>Подпись к событию <em>необязательно</em></span>' +
          '<input type="text" id="fDateLabel" maxlength="40" placeholder="Например: «весна» или «наш первый месяц»" value="' + esc(draft.dateLabel) + '">' +
        '</label>' +
        '<label class="check">' +
          '<input type="checkbox" id="fHeart"' + (draft.heart ? ' checked' : '') + '>' +
          '<span>Сделать сердцем года<small>На карте оно засияет золотым кольцом. Сердце может быть одно — если отметить новое, прежнее перестанет быть сердцем.</small></span>' +
        '</label>' +
        '<div class="field">' +
          '<span class="field__label">Фотографии <em id="photoCountLabel">' + draft.photos.length + ' из 6</em></span>' +
          '<div class="photo-grid" id="photoGrid"></div>' +
          '<input type="file" id="photoInput" accept="image/*" multiple hidden>' +
          '<p class="field__hint">JPG, PNG или WebP. Фото сжимаются прямо в браузере (до 1280 px) и сохраняются вместе с историей. Первое фото станет обложкой.</p>' +
        '</div>' +
        '<div class="field">' +
          '<span class="field__label">Связи с другими событиями <em>что с чем перекликается</em></span>' +
          '<div class="link-rows" id="linkRows"></div>' +
          '<button type="button" class="mini-btn" id="addLinkBtn"><span aria-hidden="true">+</span> Связать с событием</button>' +
        '</div>' +
        '<div class="editor-form__actions">' +
          '<button type="submit" class="btn btn--primary btn--small" id="saveEventBtn">Сохранить событие</button>' +
          '<button type="button" class="btn btn--danger btn--small" id="deleteEventBtn">' + (isNew ? 'Убрать' : 'Удалить событие') + '</button>' +
          '<span class="dirty-note' + (dirty ? ' is-shown' : '') + '" id="formDirtyNote">Есть несохранённые изменения</span>' +
        '</div>' +
      '</form>';

    renderPhotoGrid();
    renderLinkRows();
    bindEventForm();
    if (focusTitle) setTimeout(function () { var t = $('#fTitle'); if (t) t.focus(); }, 40);
  }

  function bindEventForm() {
    var form = $('#eventForm');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      saveDraft();
    });
    form.addEventListener('input', function (e) {
      if (e.target.closest && e.target.closest('.link-row')) return;
      if (e.target.id === 'fTitle') e.target.removeAttribute('aria-invalid');
      markDirty();
    });
    form.addEventListener('change', function (e) {
      if (e.target.closest && e.target.closest('.link-row')) return;
      markDirty();
    });
    var del = $('#deleteEventBtn');
    if (del) del.addEventListener('click', deleteDraft);
    var addLinkBtn = $('#addLinkBtn');
    if (addLinkBtn) addLinkBtn.addEventListener('click', function () { addLink(); });
    var photoInput = $('#photoInput');
    if (photoInput) photoInput.addEventListener('change', function () { handleFiles(photoInput.files); });

    var grid = $('#photoGrid');
    if (grid) {
      grid.addEventListener('click', function (e) {
        var rm = e.target.closest ? e.target.closest('[data-remove-photo]') : null;
        if (rm) {
          syncBasicsFromForm();
          var i = parseInt(rm.getAttribute('data-remove-photo'), 10);
          if (!isNaN(i) && draft.photos[i]) {
            draft.photos.splice(i, 1);
            markDirty();
            renderPhotoGrid();
          }
          return;
        }
        if (e.target.closest && e.target.closest('#addPhotoTile')) {
          var pi = $('#photoInput');
          if (pi) pi.click();
        }
      });
    }

    var linkHost = $('#linkRows');
    if (linkHost) {
      linkHost.addEventListener('change', function (e) {
        var row = e.target.closest('.link-row');
        if (!row) return;
        var i = parseInt(row.getAttribute('data-link-index'), 10);
        if (isNaN(i) || !draft.links[i]) return;
        if (e.target.classList.contains('link-to')) {
          var used = {};
          draft.links.forEach(function (l, j) { if (j !== i) used[l.to] = true; });
          if (used[e.target.value] || e.target.value === draft.id) { e.target.value = draft.links[i].to; return; }
          draft.links[i].to = e.target.value;
          markDirty();
          renderLinkRows();
        } else if (e.target.classList.contains('link-strong')) {
          draft.links[i].strong = e.target.checked;
          markDirty();
        }
      });
      linkHost.addEventListener('input', function (e) {
        if (!e.target.classList.contains('link-label')) return;
        var row = e.target.closest('.link-row');
        if (!row) return;
        var i = parseInt(row.getAttribute('data-link-index'), 10);
        if (isNaN(i) || !draft.links[i]) return;
        draft.links[i].label = e.target.value;
        markDirty();
      });
      linkHost.addEventListener('click', function (e) {
        var rm = e.target.closest ? e.target.closest('[data-remove-link]') : null;
        if (!rm) return;
        syncBasicsFromForm();
        var i = parseInt(rm.getAttribute('data-remove-link'), 10);
        if (isNaN(i)) return;
        draft.links.splice(i, 1);
        markDirty();
        renderLinkRows();
      });
    }
  }

  function renderPhotoGrid() {
    var grid = $('#photoGrid');
    if (!grid || !draft) return;
    var html = draft.photos.map(function (p, i) {
      return '<div class="photo-tile">' +
        '<img src="' + esc(p.src) + '" alt="Фото ' + (i + 1) + '">' +
        '<button type="button" class="photo-tile__remove" data-remove-photo="' + i + '" aria-label="Удалить фото ' + (i + 1) + '">×</button>' +
        '</div>';
    }).join('');
    if (draft.photos.length < 6) {
      html += '<button type="button" class="photo-tile photo-tile--add' + (photoBusy ? ' photo-tile--busy' : '') + '" id="addPhotoTile"' + (photoBusy ? ' disabled' : '') + '>' +
        '<b>' + (photoBusy ? '…' : '+') + '</b><span>' + (photoBusy ? 'Обрабатываю' : 'Добавить фото') + '</span></button>';
    }
    grid.innerHTML = html;
    var lbl = $('#photoCountLabel');
    if (lbl) lbl.textContent = draft.photos.length + ' из 6';
  }

  function handleFiles(fileList) {
    if (photoBusy || !draft) return;
    syncBasicsFromForm();
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var room = 6 - draft.photos.length;
    if (room <= 0) { api.toast('На одно событие можно добавить не больше 6 фото', true); return; }
    if (files.length > room) {
      api.toast('Добавлю только ' + room + ' фото: максимум 6 на событие');
      files = files.slice(0, room);
    }
    photoBusy = true;
    renderPhotoGrid();
    var added = 0, failed = 0, idx = 0;
    function next() {
      if (idx >= files.length) {
        photoBusy = false;
        renderPhotoGrid();
        if (added) api.toast(added === 1 ? 'Фото добавлено' : 'Фото добавлены: ' + added);
        if (failed) api.toast('Не удалось обработать ' + failed + ' ' + plural(failed, ['файл', 'файла', 'файлов']) + ' — подойдут JPG, PNG или WebP', true);
        var pi = $('#photoInput');
        if (pi) pi.value = '';
        return;
      }
      var file = files[idx++];
      compressImage(file).then(function (src) {
        if (draft.photos.length < 6) {
          draft.photos.push({ id: uid('ph'), src: src });
          added++;
          markDirty();
        }
        renderPhotoGrid();
        next();
      }).catch(function () {
        failed++;
        next();
      });
    }
    next();
  }

  function renderLinkRows() {
    var host = $('#linkRows');
    if (!host || !draft) return;
    var others = state.events.filter(function (e) { return e.id !== draft.id; });
    if (!others.length) {
      host.innerHTML = '<p class="link-empty">Пока нет других событий, с которыми можно создать связь.</p>';
      return;
    }
    if (!draft.links.length) {
      host.innerHTML = '<p class="link-empty">Связей пока нет. Добавь те, что перекликаются по смыслу.</p>';
      return;
    }
    var html = draft.links.map(function (l, i) {
      if (!others.some(function (o) { return o.id === l.to; })) l.to = others[0].id;
      var used = {};
      draft.links.forEach(function (x, j) { if (j !== i) used[x.to] = true; });
      var opts = others.map(function (o) {
        var disabled = used[o.id] && o.id !== l.to;
        return '<option value="' + esc(o.id) + '"' + (o.id === l.to ? ' selected' : '') + (disabled ? ' disabled' : '') + '>' + esc(o.title || o.short || 'Событие') + '</option>';
      }).join('');
      return '<div class="link-row" data-link-index="' + i + '">' +
        '<select class="link-to" aria-label="Событие для связи">' + opts + '</select>' +
        '<input type="text" class="link-label" maxlength="48" placeholder="Подпись связи" value="' + esc(l.label) + '">' +
        '<label class="check"><input type="checkbox" class="link-strong"' + (l.strong ? ' checked' : '') + '><span>главная</span></label>' +
        '<button type="button" class="link-row__remove" data-remove-link="' + i + '" aria-label="Убрать связь">×</button>' +
        '</div>';
    }).join('');
    host.innerHTML = html;
  }

  function addLink() {
    if (!draft) return;
    syncBasicsFromForm();
    var others = state.events.filter(function (e) { return e.id !== draft.id; });
    var used = {};
    draft.links.forEach(function (l) { used[l.to] = true; });
    var candidate = null;
    for (var i = 0; i < others.length; i++) if (!used[others[i].id]) { candidate = others[i]; break; }
    if (!candidate) {
      api.toast(others.length ? 'Все события уже связаны с этим' : 'Пока нет других событий для связи', true);
      return;
    }
    draft.links.push({ to: candidate.id, label: '', strong: false });
    markDirty();
    renderLinkRows();
  }

  /* ---------- сохранение / удаление ---------- */
  async function saveDraft(opts) {
    opts = opts || {};
    if (view.mode !== 'event' || !draft) return true;
    syncBasicsFromForm();
    var built = buildStateFromDraft();
    if (built.error) {
      api.toast(built.error, true);
      focusField(built.field);
      return false;
    }
    var titleEl = $('#fTitle');
    if (titleEl) titleEl.removeAttribute('aria-invalid');
    setStatus('busy', 'Сохраняю…');
    var ok = await api.commit(built.state);
    syncFromApi();
    var saved = null;
    for (var i = 0; i < state.events.length; i++) if (state.events[i].id === draft.id) { saved = state.events[i]; break; }
    if (saved) draft = draftFromEvent(saved);
    dirty = false;
    setStatus(ok ? 'saved' : 'dirty', ok ? 'Сохранено' : 'Не сохранено');
    var note = $('#formDirtyNote');
    if (note) note.classList.remove('is-shown');
    var shortEl = $('#fShort');
    if (shortEl && draft) shortEl.value = draft.short;
    var formTitle = $('#eventFormTitle');
    if (formTitle) formTitle.textContent = 'Событие';
    var delBtn = $('#deleteEventBtn');
    if (delBtn) delBtn.textContent = 'Удалить событие';
    var formSub = $('#eventForm .editor-form__head p');
    if (formSub) formSub.textContent = 'Меняй текст, фото и связи — изменения появятся на сайте после сохранения.';
    renderList();
    if (!opts.silent) api.toast(ok ? 'Событие сохранено' : 'Сохранено только до перезагрузки страницы', !ok);
    return ok;
  }

  async function deleteDraft() {
    if (!draft) return;
    syncBasicsFromForm();
    var isNew = !state.events.some(function (e) { return e.id === draft.id; });
    var name = String(draft.title || '').trim() || 'это событие';
    var q = isNew ? 'Убрать новое событие без сохранения?' : 'Удалить «' + name + '»? Его связи тоже исчезнут.';
    if (!window.confirm(q)) return;
    if (isNew) {
      dirty = false;
      openFirstOrEmpty();
      return;
    }
    var next = clone(state);
    next.events = next.events.filter(function (e) { return e.id !== draft.id; });
    next.edges = next.edges.filter(function (e) { return e.from !== draft.id && e.to !== draft.id; });
    setStatus('busy', 'Удаляю…');
    var ok = await api.commit(next);
    syncFromApi();
    dirty = false;
    setStatus('saved', 'Сохранено');
    api.toast(ok ? 'Событие удалено' : 'Удалено, но не сохранилось в браузере', !ok);
    openFirstOrEmpty();
  }

  /* ---------- список и переключение ---------- */
  function renderList() {
    if (!listEl) return;
    listEl.innerHTML = '';
    state.events.forEach(function (ev) {
      var active = view.mode === 'event' && view.id === ev.id;
      var cat = state.categories[ev.category] || {};
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'editor-item' + (active ? ' is-active' : '');
      b.dataset.id = ev.id;
      b.style.setProperty('--dot', cat.color || '#ff8dcd');
      b.innerHTML = '<span class="editor-item__dot"></span>' +
        '<span class="editor-item__text">' + esc(ev.title || 'Без названия') + '</span>' +
        (ev.heart ? '<span class="editor-item__mark" title="Сердце года">♥</span>' : '');
      b.addEventListener('click', function () {
        if (view.mode === 'event' && view.id === ev.id) return;
        if (!guardDirty()) return;
        dirty = false;
        openExisting(ev.id);
      });
      listEl.appendChild(b);
    });
    if (!state.events.length) {
      var p = document.createElement('p');
      p.className = 'link-empty';
      p.style.padding = '8px 6px';
      p.textContent = 'Событий пока нет';
      listEl.appendChild(p);
    }
  }

  function guardDirty() {
    if (!dirty) return true;
    return window.confirm('В событии есть несохранённые изменения. Продолжить без сохранения?');
  }

  function openExisting(id) {
    syncFromApi();
    var ev = null;
    for (var i = 0; i < state.events.length; i++) if (state.events[i].id === id) { ev = state.events[i]; break; }
    if (!ev) { openFirstOrEmpty(); return; }
    view = { mode: 'event', id: id };
    draft = draftFromEvent(ev);
    dirty = false;
    renderAll();
    setStatus('saved', 'Сохранено');
  }

  function startNewEvent() {
    syncFromApi();
    do {
      draft = newDraft();
    } while (state.events.some(function (e) { return e.id === draft.id; }));
    view = { mode: 'event', id: draft.id };
    dirty = false;
    renderAll();
    setStatus('saved', 'Новое событие');
  }

  function openFirstOrEmpty() {
    syncFromApi();
    if (state.events.length) {
      view = { mode: 'event', id: state.events[0].id };
      draft = draftFromEvent(state.events[0]);
    } else {
      view = { mode: 'empty' };
      draft = null;
    }
    dirty = false;
    renderAll();
    setStatus('saved', 'Сохранено');
  }

  function renderEmpty() {
    mainEl.innerHTML = '<div class="editor-empty"><b>Пока ни одного события</b><p>Нажми «Новое событие» слева, чтобы добавить первый момент.</p></div>';
  }

  function renderAll() {
    renderList();
    if (addBtn) addBtn.style.borderStyle = '';
    if (settingsTab) settingsTab.classList.toggle('is-active', view.mode === 'settings');
    if (view.mode === 'settings') {
      renderSettings();
      return;
    }
    if (view.mode === 'event' && draft) {
      var isNew = !state.events.some(function (e) { return e.id === draft.id; });
      renderEventForm(isNew);
    } else {
      renderEmpty();
    }
  }

  /* ---------- настройки, публикация, резервные копии ---------- */
  function formatDate(iso) {
    try {
      var d = new Date(iso);
      return d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return String(iso); }
  }

  function updatePublishInfoDom() {
    var host = document.getElementById('publishInfo');
    if (!host || !state) return;
    var repo = state.meta.repo;
    var info = loadPublishInfo();
    var last = info && info.at
      ? 'Последняя публикация из этого браузера: ' + formatDate(info.at)
      : 'Из этого браузера ещё не публиковали.';
    host.innerHTML = '<strong>Куда публикуем</strong>' +
      '<span>Репозиторий: <code>' + esc(repo.owner + '/' + repo.repo) + '</code> · ветка <code>' + esc(repo.branch) + '</code></span>' +
      '<span>Файл: <code>' + esc(repo.path) + '</code></span>' +
      '<span>' + esc(last) + '</span>';
  }

  function renderSettings() {
    syncFromApi();
    var repo = state.meta.repo;
    var token = loadToken();
    mainEl.innerHTML =
      '<div class="editor-settings">' +
        '<section class="settings-block">' +
          '<h3>Публикация на GitHub</h3>' +
          '<p>Кнопка ниже запишет текущие события, фото и тексты в файл <code>' + esc(repo.path) + '</code> репозитория <code>' + esc(repo.owner + '/' + repo.repo) + '</code>. Через минуту-другую сайт на GitHub Pages обновится сам.</p>' +
          '<div class="publish-card" id="publishInfo"></div>' +
          '<div class="field">' +
            '<span>Токен GitHub <em>хранится только в этом браузере</em></span>' +
            '<div class="field-token">' +
              '<input type="password" id="ghToken" placeholder="github_pat_… или ghp_…" autocomplete="off" spellcheck="false" value="' + esc(token) + '">' +
              '<button type="button" class="field-token__eye" id="ghTokenEye" aria-label="Показать токен" title="Показать токен">' + EYE_SVG + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="settings-actions">' +
            '<button type="button" class="btn btn--primary" id="publishBtn"><span>Опубликовать на сайте</span></button>' +
            '<span class="field__hint">Токен не попадает в скачиваемые данные.</span>' +
          '</div>' +
          '<details class="settings-help">' +
            '<summary>Как получить токен (один раз)</summary>' +
            '<ol>' +
              '<li>Открой <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a> и создай Fine-grained token.</li>' +
              '<li>Repository access → Only select repositories → <code>' + esc(repo.repo) + '</code>.</li>' +
              '<li>Permissions → Repository permissions → <code>Contents</code> → <b>Read and write</b>.</li>' +
              '<li>Сгенерируй токен и вставь его в поле выше. Он хранится только в localStorage этого браузера и отправляется только на api.github.com.</li>' +
            '</ol>' +
          '</details>' +
        '</section>' +
        '<section class="settings-block">' +
          '<h3>Резервная копия</h3>' +
          '<p>Скачай файл <code>data.js</code> со всеми событиями, фото и связями — он подходит для переноса на другое устройство или ручной публикации в репозиторий.</p>' +
          '<div class="settings-actions">' +
            '<button type="button" class="btn btn--ghost" id="exportBtn">Скачать data.js</button>' +
            '<button type="button" class="btn btn--ghost" id="importBtn">Загрузить из файла</button>' +
            '<input type="file" id="importInput" accept=".js,.json,application/json,text/javascript" hidden>' +
          '</div>' +
        '</section>' +
        '<section class="settings-block">' +
          '<h3>Тексты сайта</h3>' +
          '<p>Тёплые строки, которые видны на первом экране, в финале и в подписи под заголовком.</p>' +
          '<label class="field"><span>Подзаголовок заставки</span><input type="text" id="metaIntroSub" maxlength="140" value="' + esc(state.meta.introSub) + '"></label>' +
          '<label class="field"><span>Текст под заголовком</span><textarea id="metaHeroLead" rows="2" maxlength="280">' + esc(state.meta.heroLead) + '</textarea></label>' +
          '<label class="field"><span>Вступление финала</span><textarea id="metaFinaleLead" rows="3" maxlength="480">' + esc(state.meta.finaleLead) + '</textarea></label>' +
          '<label class="field"><span>Главная строка финала</span><input type="text" id="metaFinaleHeadline" maxlength="160" value="' + esc(state.meta.finaleHeadline) + '"></label>' +
          '<label class="field"><span>Подпись в конце</span><input type="text" id="metaFinaleSign" maxlength="90" value="' + esc(state.meta.finaleSign) + '"></label>' +
          '<div class="settings-actions"><button type="button" class="btn btn--primary" id="saveMetaBtn">Сохранить тексты</button></div>' +
        '</section>' +
        '<section class="settings-block">' +
          '<h3>Осторожно</h3>' +
          '<p>Сброс вернёт исходные события и тексты. Твои правки и загруженные фото в этом браузере будут заменены — при необходимости сначала скачай резервную копию.</p>' +
          '<div class="settings-actions"><button type="button" class="btn btn--danger" id="resetBtn">Сбросить к исходным</button></div>' +
        '</section>' +
      '</div>';
    bindSettings();
    updatePublishInfoDom();
  }

  function bindSettings() {
    var tokenEl = $('#ghToken'), eye = $('#ghTokenEye');
    if (tokenEl) tokenEl.addEventListener('input', function () { saveToken(tokenEl.value.trim()); });
    if (eye && tokenEl) {
      eye.addEventListener('click', function () {
        var show = tokenEl.type === 'password';
        tokenEl.type = show ? 'text' : 'password';
        eye.setAttribute('aria-label', show ? 'Скрыть токен' : 'Показать токен');
        eye.title = show ? 'Скрыть токен' : 'Показать токен';
      });
    }
    var pub = $('#publishBtn');
    if (pub) pub.addEventListener('click', publish);
    var exp = $('#exportBtn');
    if (exp) exp.addEventListener('click', exportData);
    var impBtn = $('#importBtn'), impInput = $('#importInput');
    if (impBtn && impInput) {
      impBtn.addEventListener('click', function () { impInput.click(); });
      impInput.addEventListener('change', function () {
        var f = impInput.files && impInput.files[0];
        if (f) handleImportFile(f);
      });
    }
    var metaBtn = $('#saveMetaBtn');
    if (metaBtn) metaBtn.addEventListener('click', saveMeta);
    var reset = $('#resetBtn');
    if (reset) reset.addEventListener('click', resetAll);
  }

  async function saveMeta() {
    syncFromApi();
    var next = clone(state);
    next.meta.introSub = val('#metaIntroSub').trim();
    next.meta.heroLead = val('#metaHeroLead').trim();
    next.meta.finaleLead = val('#metaFinaleLead').trim();
    next.meta.finaleHeadline = val('#metaFinaleHeadline').trim();
    next.meta.finaleSign = val('#metaFinaleSign').trim();
    setStatus('busy', 'Сохраняю…');
    var ok = await api.commit(next);
    syncFromApi();
    setStatus(ok ? 'saved' : 'dirty', ok ? 'Сохранено' : 'Не сохранено');
    api.toast(ok ? 'Тексты сохранены' : 'Тексты обновлены, но не сохранились в браузере', !ok);
  }

  /* ---------- GitHub ---------- */
  function toBase64(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function ghFetch(method, url, token, payload) {
    var headers = {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (payload) headers['Content-Type'] = 'application/json';
    var res;
    try {
      res = await fetch(url, {
        method: method,
        headers: headers,
        body: payload ? JSON.stringify(payload) : undefined,
        cache: 'no-store'
      });
    } catch (e) {
      throw new Error('Нет связи с GitHub. Проверь интернет и попробуй ещё раз.');
    }
    var text = await res.text();
    var json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) {}
    return { ok: res.ok, status: res.status, json: json, text: text };
  }

  function ghErrorMessage(res) {
    if (res.status === 401) return 'GitHub не принял токен (401). Проверь, что скопировал его целиком.';
    if (res.status === 403) return 'У токена нет прав на запись (403). Нужно право Contents: Read and write.';
    if (res.status === 404) return 'Репозиторий или файл не найдены, либо у токена нет доступа к репозиторию (404).';
    if (res.status === 409) return 'Файл на GitHub только что изменился. Попробуй опубликовать ещё раз.';
    if (res.status === 422) return 'GitHub отклонил запрос (422). Проверь ветку и права токена.';
    var msg = res.json && res.json.message ? res.json.message : ('HTTP ' + res.status);
    return 'GitHub ответил ошибкой: ' + msg;
  }

  async function ghPutFile(repo, token, content, message) {
    var apiBase = 'https://api.github.com/repos/' + encodeURIComponent(repo.owner) + '/' + encodeURIComponent(repo.repo) +
      '/contents/' + String(repo.path).split('/').map(encodeURIComponent).join('/');
    var contentB64 = toBase64(content);
    for (var attempt = 0; attempt < 2; attempt++) {
      var get = await ghFetch('GET', apiBase + '?ref=' + encodeURIComponent(repo.branch), token);
      var sha = null;
      if (get.ok) {
        sha = get.json && get.json.sha;
      } else if (get.status !== 404) {
        throw new Error(ghErrorMessage(get));
      }
      var body = { message: message, content: contentB64, branch: repo.branch };
      if (sha) body.sha = sha;
      var put = await ghFetch('PUT', apiBase, token, body);
      if (put.ok) return put.json;
      if (put.status === 409 && attempt === 0) continue;
      throw new Error(ghErrorMessage(put));
    }
    throw new Error('Не удалось опубликовать файл');
  }

  async function publish() {
    if (publishing || !api) return;
    if (view.mode === 'event' && dirty) {
      var saved = await saveDraft({ silent: true });
      if (!saved) return;
    }
    syncFromApi();
    var tokenEl = document.getElementById('ghToken');
    var token = tokenEl ? String(tokenEl.value || '').trim() : loadToken();
    if (!token) {
      if (view.mode !== 'settings') switchToSettings(false);
      api.toast('Вставь токен GitHub в настройках публикации', true);
      var t = document.getElementById('ghToken');
      if (t) { try { t.focus(); } catch (e) {} }
      return;
    }
    if (/\s/.test(token)) token = token.replace(/\s+/g, '');
    saveToken(token);
    publishing = true;
    setStatus('busy', 'Публикую…');
    if (publishTopText) publishTopText.textContent = 'Публикую…';
    if (publishTop) publishTop.disabled = true;
    try {
      var repo = state.meta.repo;
      var content = 'window.RELATIONSHIP_DATA = ' + JSON.stringify(state, null, 2) + ';\n';
      var res = await ghPutFile(repo, token, content, 'Обновить итоги года из редактора');
      savePublishInfo({ at: new Date().toISOString(), url: (res && res.commit && res.commit.html_url) || '' });
      updatePublishInfoDom();
      api.toast('Опубликовано! GitHub Pages обновит сайт в течение пары минут');
    } catch (err) {
      api.toast(err && err.message ? err.message : 'Не удалось опубликовать', true);
    } finally {
      publishing = false;
      if (publishTopText) publishTopText.textContent = 'Опубликовать';
      if (publishTop) publishTop.disabled = false;
      setStatus(dirty ? 'dirty' : 'saved', dirty ? 'Есть изменения' : 'Сохранено');
    }
  }

  /* ---------- экспорт / импорт / сброс ---------- */
  function downloadFile(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/javascript;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function stamp() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  async function exportData() {
    if (view.mode === 'event' && dirty) {
      var ok = await saveDraft({ silent: true });
      if (!ok) return;
    }
    syncFromApi();
    var text = 'window.RELATIONSHIP_DATA = ' + JSON.stringify(state, null, 2) + ';\n';
    downloadFile('quiet-orchid-data-' + stamp() + '.js', text, 'text/javascript;charset=utf-8');
    api.toast('Файл data.js скачан');
  }

  function parseDataFile(text) {
    var t = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!t) throw new Error('empty');
    var m = /^window\.RELATIONSHIP_DATA\s*=\s*/.exec(t);
    if (m) {
      t = t.slice(m[0].length);
      t = t.replace(/;\s*$/, '');
    }
    var obj = JSON.parse(t);
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.events)) throw new Error('format');
    return obj;
  }

  function handleImportFile(file) {
    var reader = new FileReader();
    reader.onload = async function () {
      var impInput = $('#importInput');
      try {
        var raw = parseDataFile(reader.result);
        var next = api.normalize(raw);
        var n = next.events.length;
        if (!window.confirm('Заменить текущие события данными из файла? В файле ' + n + ' ' + plural(n, ['событие', 'события', 'событий']) + '.')) {
          if (impInput) impInput.value = '';
          return;
        }
        setStatus('busy', 'Загружаю…');
        var ok = await api.commit(next);
        syncFromApi();
        dirty = false;
        if (state.events.length) {
          view = { mode: 'event', id: state.events[0].id };
          draft = draftFromEvent(state.events[0]);
        } else {
          view = { mode: 'empty' };
          draft = null;
        }
        renderAll();
        setStatus(ok ? 'saved' : 'dirty', ok ? 'Сохранено' : 'Не сохранено');
        api.toast(ok ? 'Данные загружены' : 'Данные загружены, но не сохранились в браузере', !ok);
      } catch (err) {
        api.toast('Не получилось прочитать файл. Нужен data.js из этого редактора или JSON с events.', true);
      } finally {
        if (impInput) impInput.value = '';
      }
    };
    reader.onerror = function () { api.toast('Не удалось открыть файл', true); };
    reader.readAsText(file);
  }

  async function resetAll() {
    if (!window.confirm('Вернуть исходные события и тексты? Твои изменения в этом браузере будут заменены.')) return;
    var base = JSON.parse(JSON.stringify(global.RELATIONSHIP_DATA || {}));
    var next = api.normalize(base);
    setStatus('busy', 'Сбрасываю…');
    var ok = await api.commit(next);
    syncFromApi();
    dirty = false;
    api.toast(ok ? 'Всё вернулось к исходному' : 'Сброшено, но не сохранилось в браузере', !ok);
    openFirstOrEmpty();
  }

  /* ---------- открытие / закрытие ---------- */
  function switchToSettings(guard) {
    if (guard && !guardDirty()) return false;
    dirty = false;
    syncFromApi();
    view = { mode: 'settings' };
    draft = null;
    renderAll();
    setStatus('saved', 'Сохранено');
    return true;
  }

  function open() {
    if (!api || !root) return;
    syncFromApi();
    root.classList.add('is-open');
    root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('is-modal-open');
    dirty = false;
    publishing = false;
    if (view.mode === 'event') {
      var ev = null;
      for (var i = 0; i < state.events.length; i++) if (state.events[i].id === view.id) { ev = state.events[i]; break; }
      if (ev) {
        draft = draftFromEvent(ev);
      } else if (state.events.length) {
        view = { mode: 'event', id: state.events[0].id };
        draft = draftFromEvent(state.events[0]);
      } else {
        view = { mode: 'empty' };
        draft = null;
      }
    } else if (view.mode === 'empty' && state.events.length) {
      view = { mode: 'event', id: state.events[0].id };
      draft = draftFromEvent(state.events[0]);
    }
    renderAll();
    setStatus('saved', 'Сохранено');
    setTimeout(function () {
      if (!root.classList.contains('is-open')) return;
      var target = $('#fTitle') || $('#editorClose');
      if (target && view.mode === 'event') {
        try { target.focus({ preventScroll: true }); } catch (e) {}
      }
    }, 120);
  }

  function close() {
    if (!root || !root.classList.contains('is-open')) return;
    if (dirty && !window.confirm('Закрыть редактор? Несохранённые изменения события пропадут.')) return;
    root.classList.remove('is-open');
    root.setAttribute('aria-hidden', 'true');
    dirty = false;
    if (api && api.onClosed) api.onClosed();
  }

  function init(appApi) {
    api = appApi;
    root = document.getElementById('editor');
    statusEl = document.getElementById('editorStatus');
    statusTextEl = document.getElementById('editorStatusText');
    listEl = document.getElementById('editorList');
    mainEl = document.getElementById('editorMain');
    addBtn = document.getElementById('editorAdd');
    settingsTab = document.getElementById('editorSettingsTab');
    publishTop = document.getElementById('editorPublishTop');
    publishTopText = document.getElementById('editorPublishTopText');
    if (!root) return;

    if (addBtn) addBtn.addEventListener('click', function () {
      if (!guardDirty()) return;
      dirty = false;
      startNewEvent();
    });
    if (settingsTab) settingsTab.addEventListener('click', function () {
      if (view.mode === 'settings') return;
      switchToSettings(true);
    });
    if (publishTop) publishTop.addEventListener('click', publish);
    var closeBtn = document.getElementById('editorClose');
    if (closeBtn) closeBtn.addEventListener('click', close);
    $$('[data-close-editor]').forEach(function (el) { el.addEventListener('click', close); });
  }

  global.OrchidEditor = { init: init, open: open, close: close, publish: publish };
})(window);
