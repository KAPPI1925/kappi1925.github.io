/* Admin: certificate library (list / grid, thumbnails, preview, search, filters, sort,
   drag and drop, bulk actions) and faster adding (bulk upload, camera, crop, rotate,
   compression, titles from PDF text, personal-data warning). */
(function () {
  'use strict';
  const A = window.Admin, S = A.S, h = A.h;
  const L = A.lib = { view: 'list', q: '', section: '', year: '', medal: '', type: '', sort: 'site', selected: new Set(), compress: true };
  try { Object.assign(L, JSON.parse(localStorage.getItem('adminLibPrefs') || '{}')); } catch (e) { /* ignore */ }
  const savePrefs = () => { try { localStorage.setItem('adminLibPrefs', JSON.stringify({ view: L.view, sort: L.sort, compress: L.compress })); } catch (e) { /* ignore */ } };

  // ─── model ─────────────────────────────────────────────
  const sectionName = k => (A.SECTIONS.find(s => s[0] === k) || [k, A.pretty(k)])[1];
  function rows() {
    const obj = S.docs.activities.obj, out = [];
    for (const key of Object.keys(obj)) {
      const v = obj[key];
      const push = (arr, provider) => arr.forEach((item, idx) => out.push({
        arr, idx, item, section: key, provider, order: out.length,
        label: sectionName(key) + (provider ? ' › ' + provider : '')
      }));
      if (Array.isArray(v)) push(v, ''); else if (v && typeof v === 'object') Object.keys(v).forEach(p => push(v[p], p));
    }
    return out;
  }
  const targets = () => {
    const obj = S.docs.activities.obj, out = [];
    A.SECTIONS.forEach(([k]) => {
      if (k === 'webCourses') Object.keys(obj.webCourses || {}).forEach(p => out.push({ value: k + '|' + p, label: 'Web course › ' + p }));
      else out.push({ value: k, label: sectionName(k) });
    });
    return out;
  };
  function targetArray(value) {
    const [k, p] = value.split('|'), obj = S.docs.activities.obj;
    if (p) { obj[k] = obj[k] || {}; return (obj[k][p] = obj[k][p] || []); }
    return (obj[k] = obj[k] || []);
  }
  const filesOf = item => [].concat(item.certificatePath || []).filter(Boolean);
  const typeOf = p => /\.pdf($|#|\?)/i.test(p) ? 'pdf' : 'image';
  const staged = p => S.uploads.find(u => u.path === p);
  const srcOf = p => { const u = staged(p); return u ? u.url : encodeURI(p).replace(/#/g, '%23'); };

  // ─── PDF text / thumbnails ─────────────────────────────
  const thumbCache = new Map();
  const openPdf = async url => { const lib = await window.PdfViewer.load(); return lib.getDocument({ url }).promise; };
  async function pdfThumb(url) {
    if (!thumbCache.has(url)) thumbCache.set(url, (async () => {
      const doc = await openPdf(url), page = await doc.getPage(1);
      const vp = page.getViewport({ scale: 320 / page.getViewport({ scale: 1 }).width });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      doc.destroy();
      return c.toDataURL('image/jpeg', 0.8);
    })());
    return thumbCache.get(url);
  }
  let queue = Promise.resolve();
  const lazy = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    lazy.unobserve(e.target);
    queue = queue.then(() => pdfThumb(e.target.dataset.pdf)).then(d => { e.target.replaceChildren(h('img', { src: d, alt: '' })); }).catch(() => { e.target.textContent = 'PDF'; });
  }), { rootMargin: '300px' });
  function thumb(item, cls) {
    const files = filesOf(item);
    const box = h('button', { type: 'button', class: 'thumb ' + (cls || ''), title: files.length ? 'Preview' : 'No file attached', 'aria-label': 'Preview certificate' });
    if (!files.length) { box.classList.add('none'); box.textContent = 'no file'; return box; }
    const p = files[0];
    if (typeOf(p) === 'pdf') { const inner = h('span', { 'data-pdf': srcOf(p) }, 'PDF'); box.append(inner); lazy.observe(inner); }
    else box.append(h('img', { src: srcOf(p), alt: '', loading: 'lazy', onerror: function () { box.classList.add('none'); box.textContent = 'missing'; } }));
    if (files.length > 1) box.append(h('em', null, String(files.length)));
    box.addEventListener('click', e => { e.stopPropagation(); preview(files, item.title); });
    return box;
  }

  // ─── modal and preview ─────────────────────────────────
  function modal(title, body, wide) {
    let destroy = null;
    const close = () => { if (destroy) destroy(); wrap.remove(); document.removeEventListener('keydown', key); };
    const key = e => { if (e.key === 'Escape') close(); };
    const wrap = h('div', { class: 'modal-back' }, h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('strong', null, title), h('button', { class: 'small', onclick: () => close() }, '✕ Close')), body));
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
    document.addEventListener('keydown', key);
    document.body.append(wrap);
    return { close, onClose: fn => { destroy = fn; } };
  }
  A.modal = modal;
  function preview(files, title) {
    let i = 0, zoom = 1, destroy = null;
    const stage = h('div', { class: 'stage' }), count = h('span', { class: 'hint' });
    const m = modal(title || 'Preview', h('div', null,
      h('div', { class: 'toolbar' },
        h('button', { class: 'small', onclick: () => go(-1) }, '‹ Previous'), count, h('button', { class: 'small', onclick: () => go(1) }, 'Next ›'),
        h('button', { class: 'small', onclick: () => setZoom(zoom - 0.25) }, '− Zoom'), h('button', { class: 'small', onclick: () => setZoom(zoom + 0.25) }, '+ Zoom')),
      stage), true);
    function setZoom(z) { zoom = Math.min(4, Math.max(0.5, z)); const im = stage.querySelector(':scope > img'); if (im) { im.style.width = (zoom * 100) + '%'; im.style.maxHeight = zoom === 1 ? '70vh' : 'none'; } }
    function go(d) { i = (i + d + files.length) % files.length; show(); }
    function show() {
      if (destroy) { destroy(); destroy = null; }
      stage.className = 'stage'; stage.replaceChildren(); zoom = 1;
      count.textContent = (i + 1) + ' / ' + files.length;
      const p = files[i];
      if (typeOf(p) === 'pdf') { const w = h('div', { class: 'lightbox-image-wrapper' }); stage.append(w); destroy = window.PdfViewer.mount(w, srcOf(p)); }
      else stage.append(h('img', { src: srcOf(p), alt: title || '' }));
    }
    m.onClose(() => { if (destroy) destroy(); });
    show();
  }
  A.preview = preview;

  // how the entry will look on the website
  function sitePreview(item) {
    return h('div', { class: 'site-preview' }, h('span', { class: 'sp-title' }, item.medal ? h('b', { class: 'medal ' + item.medal }, '● ') : null, item.title || '(title)'),
      h('span', { class: 'sp-year' }, item.year || ''), Object.keys(item).filter(k => SECTION_FIELDS.keys().includes(k) && item[k]).map(k => h('span', { class: 'chip' }, item[k])),
      filesOf(item).length ? h('span', { class: 'sp-view' }, item.medal ? item.medal[0].toUpperCase() + item.medal.slice(1) : 'View') : null);
  }
  A.sitePreview = sitePreview;

  // ─── edit one entry ────────────────────────────────────
  function trash(r) { if (A.onTrash) A.onTrash(r.item, ['activities', r.section].concat(r.provider ? [r.provider] : [])); }
  function remove(r) { const i = r.arr.indexOf(r.item); if (i >= 0) r.arr.splice(i, 1); }
  function edit(r) {
    const it = r.item;
    const prev = h('div', null, sitePreview(it));
    const upd = () => { prev.replaceChildren(sitePreview(it)); A.touch(); };
    const input = (k, el) => { el.value = it[k] || ''; el.addEventListener('input', () => { if (el.value) it[k] = el.value; else delete it[k]; if (k === 'title') it.title = el.value; upd(); }); return el; };
    const move = h('select', null, ...targets().map(t => h('option', { value: t.value, selected: t.value === r.section + (r.provider ? '|' + r.provider : '') }, t.label)));
    move.addEventListener('change', () => { remove(r); r.arr = targetArray(move.value); r.arr.unshift(it); [r.section, r.provider = ''] = move.value.split('|'); drawExtra(); A.touch(); });
    const extraBox = h('div', { class: 'row' }), medalWrap = h('div');
    const drawExtra = () => {
      const sp = SECTION_FIELDS.spec(r.section);
      extraBox.replaceChildren(...A.extraInputs(r.section, it, upd));
      medalWrap.replaceChildren(sp.medal || it.medal ? A.labelled('Medal', input('medal', h('select', null, ...['', 'gold', 'silver', 'bronze'].map(o => h('option', { value: o }, o || '(none)'))))) : '');
    };
    const filesBox = h('div');
    const drawFiles = () => {
      filesBox.replaceChildren(...filesOf(it).map((p, i) => h('div', { class: 'strrow' }, h('code', { class: 'path' }, p),
        h('button', { class: 'small', onclick: () => preview(filesOf(it).slice(i), it.title) }, 'View'),
        h('button', { class: 'small danger', title: 'Remove from entry (file stays on GitHub)', onclick: () => { const a = filesOf(it); a.splice(i, 1); setFiles(a); } }, '✕'))));
    };
    const setFiles = a => { if (!a.length) delete it.certificatePath; else it.certificatePath = a.length === 1 ? a[0] : a; drawFiles(); upd(); };
    const pick = h('input', { type: 'file', multiple: true, accept: 'image/*,application/pdf', style: 'display:none' });
    pick.addEventListener('change', async () => { const a = filesOf(it); for (const f of pick.files) a.push(await A.stageFile(f, A.folderFor(['activities', r.section, r.provider]))); setFiles(a); });
    drawFiles(); drawExtra();
    const m = modal('Edit entry', h('div', null,
      h('label', null, 'On your website it will look like this'), prev,
      A.labelled('Title', input('title', h('textarea'))),
      h('div', { class: 'row' }, A.labelled('Year', input('year', h('input', { type: 'text' }))), medalWrap, A.labelled('Section', move)), extraBox,
      A.labelled('Link (optional)', input('url', h('input', { type: 'url' }))),
      h('label', null, 'Files'), filesBox, pick,
      h('div', { class: 'toolbar' }, h('button', { class: 'small', onclick: () => pick.click() }, '+ Add file'),
        h('button', { class: 'small danger', onclick: () => { if (!confirm('Delete this entry?')) return; trash(r); A.askDeleteFiles(it); remove(r); A.touch(); m.close(); A.refresh(); } }, 'Delete entry'),
        h('button', { class: 'primary', onclick: () => { m.close(); A.refresh(); } }, 'Done'))), false);
  }

  // ─── library view ──────────────────────────────────────
  function filtered() {
    const q = L.q.toLowerCase().split(/\s+/).filter(Boolean);
    let list = rows().filter(r => {
      const files = filesOf(r.item);
      const text = (r.item.title + ' ' + r.item.year + ' ' + r.label + ' ' + files.join(' ')).toLowerCase();
      if (!q.every(w => text.includes(w))) return false;
      if (L.section && r.section !== L.section) return false;
      if (L.year && String(r.item.year) !== L.year) return false;
      if (L.medal && (L.medal === 'any' ? !r.item.medal : r.item.medal !== L.medal)) return false;
      if (L.type === 'none') return !files.length;
      if (L.type && !files.some(p => typeOf(p) === L.type)) return false;
      return true;
    });
    const by = { newest: (a, b) => String(b.item.year).localeCompare(String(a.item.year)), oldest: (a, b) => String(a.item.year).localeCompare(String(b.item.year)),
      title: (a, b) => String(a.item.title).localeCompare(String(b.item.title)), section: (a, b) => a.label.localeCompare(b.label) }[L.sort];
    if (by) list = list.slice().sort((a, b) => by(a, b) || a.order - b.order);
    return list;
  }
  function library() {
    const all = rows(), results = h('div'), bulk = h('div', { class: 'bulk' });
    L.selected = new Set([...L.selected].filter(it => all.some(r => r.item === it)));
    const sel = (key, label, opts) => {
      const s = h('select', { 'aria-label': label }, ...opts.map(([v, t]) => h('option', { value: v, selected: L[key] === v }, t)));
      s.addEventListener('change', () => { L[key] = s.value; savePrefs(); draw(); });
      return s;
    };
    const search = h('input', { type: 'search', placeholder: 'Search title, year, section, file…', value: L.q });
    search.addEventListener('input', () => { L.q = search.value; draw(); });
    const years = [...new Set(all.map(r => String(r.item.year || '')))].filter(Boolean).sort().reverse();
    const secs = [...new Set(all.map(r => r.section))];
    const viewBtn = (v, t) => h('button', { class: L.view === v ? 'on' : '', onclick: () => { L.view = v; savePrefs(); A.refresh(); } }, t);

    const check = r => { const c = h('input', { type: 'checkbox', class: 'sel', 'aria-label': 'Select' }); c.checked = L.selected.has(r.item); c.addEventListener('click', e => e.stopPropagation()); c.addEventListener('change', () => { c.checked ? L.selected.add(r.item) : L.selected.delete(r.item); drawBulk(); }); return c; };
    let drag = null;
    function draggable(el, r) {
      if (!(L.sort === 'site' && !L.q)) return;
      el.draggable = true;
      el.addEventListener('dragstart', e => { drag = r; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
      el.addEventListener('dragover', e => { if (drag && drag.arr === r.arr) { e.preventDefault(); el.classList.add('drop'); } });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', e => {
        e.preventDefault();
        if (!drag || drag.arr !== r.arr || drag.item === r.item) return;
        const from = r.arr.indexOf(drag.item), to = r.arr.indexOf(r.item);
        r.arr.splice(from, 1); r.arr.splice(to, 0, drag.item); drag = null; A.touch(); draw();
      });
    }
    function draw() {
      const list = filtered();
      const count = h('p', { class: 'hint' }, list.length + ' of ' + rows().length + ' entries' + (L.sort === 'site' && !L.q ? ' · drag to reorder inside a section' : ''));
      let body;
      if (L.view === 'grid') {
        body = h('div', { class: 'grid' }, ...list.map(r => {
          const card = h('div', { class: 'gcard', tabindex: '0', onclick: () => edit(r), onkeydown: e => { if (e.key === 'Enter') edit(r); } },
            check(r), thumb(r.item, 'big'), h('div', { class: 'gtitle' }, r.item.title || '(untitled)'), h('div', { class: 'hint' }, (r.item.year || '') + ' · ' + r.label), r.item.medal ? h('span', { class: 'chip medal ' + r.item.medal }, r.item.medal) : null);
          draggable(card, r); return card;
        }));
      } else {
        const trs = list.map(r => {
          const files = filesOf(r.item);
          const tr = h('tr', null, h('td', null, check(r)), h('td', null, thumb(r.item)), h('td', { class: 'ttl' }, h('button', { class: 'linklike', onclick: () => edit(r) }, r.item.title || '(untitled)')),
            h('td', null, r.label), h('td', null, r.item.year || ''), h('td', null, r.item.medal ? h('span', { class: 'chip medal ' + r.item.medal }, r.item.medal) : ''),
            h('td', null, files.length ? [...new Set(files.map(typeOf))].join(' + ') : '—'), h('td', null, h('button', { class: 'small', onclick: () => edit(r) }, 'Edit')));
          draggable(tr, r); return tr;
        });
        const all2 = h('input', { type: 'checkbox', 'aria-label': 'Select all shown' });
        all2.checked = list.length > 0 && list.every(r => L.selected.has(r.item));
        all2.addEventListener('change', () => { list.forEach(r => all2.checked ? L.selected.add(r.item) : L.selected.delete(r.item)); draw(); });
        body = h('div', { class: 'tablewrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, all2), ...['', 'Title', 'Section', 'Year', 'Medal', 'File', ''].map(t => h('th', null, t)))), h('tbody', null, ...trs)));
      }
      results.replaceChildren(count, body);
      drawBulk();
    }
    function drawBulk() {
      bulk.replaceChildren();
      if (!L.selected.size) return;
      const chosen = () => rows().filter(r => L.selected.has(r.item));
      const to = h('select', null, h('option', { value: '' }, 'Move to…'), ...targets().map(t => h('option', { value: t.value }, t.label)));
      to.addEventListener('change', () => {
        if (!to.value) return;
        const list = chosen(); list.forEach(remove); targetArray(to.value).unshift(...list.map(r => r.item)); L.selected.clear(); A.touch(); A.refresh();
      });
      bulk.append(h('strong', null, L.selected.size + ' selected'), to,
        h('button', { class: 'small', onclick: () => { const y = prompt('New year for the selected entries'); if (y) { chosen().forEach(r => { r.item.year = y.trim(); }); A.touch(); A.refresh(); } } }, 'Change year'),
        h('button', { class: 'small danger', onclick: () => {
          const list = chosen();
          if (!confirm('Delete ' + list.length + ' entries? Their files stay on GitHub, and the entries can be recovered from Trash.')) return;
          list.forEach(r => { trash(r); remove(r); }); L.selected.clear(); A.touch(); A.refresh();
        } }, 'Delete'),
        h('button', { class: 'small', onclick: () => { L.selected.clear(); draw(); } }, 'Clear'));
    }
    const root = h('div', null,
      h('div', { class: 'card filters' }, search,
        sel('section', 'Section', [['', 'All sections'], ...secs.map(k => [k, sectionName(k)])]),
        sel('year', 'Year', [['', 'All years'], ...years.map(y => [y, y])]),
        sel('medal', 'Medal', [['', 'Any / no medal'], ['any', 'Has a medal'], ['gold', 'Gold'], ['silver', 'Silver'], ['bronze', 'Bronze']]),
        sel('type', 'File type', [['', 'All files'], ['pdf', 'PDF'], ['image', 'Image'], ['none', 'No certificate attached']]),
        sel('sort', 'Sort', [['site', 'Website order'], ['newest', 'Newest year'], ['oldest', 'Oldest year'], ['title', 'Title A–Z'], ['section', 'Section']]),
        h('div', { class: 'seg' }, viewBtn('list', 'List'), viewBtn('grid', 'Grid'))),
      bulk, results);
    draw();
    return root;
  }
  A.views.library = library;

  // ─── images: compress, crop, rotate ────────────────────
  const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
  async function compress(file) {
    if (!/^image\/(jpeg|png)$/.test(file.type)) return file;
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 600 * 1024) return file;
    const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await toBlob(c, 'image/jpeg', 0.85);
    if (blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  }
  function cropEditor(file) {
    return new Promise(async resolve => {
      let img = await createImageBitmap(file), box = null, start = null, done = false;
      const c = h('canvas', { class: 'cropper' }), g = c.getContext('2d');
      const draw = () => {
        g.drawImage(img, 0, 0);
        if (box) { g.save(); g.strokeStyle = '#00b4d8'; g.lineWidth = Math.max(2, c.width / 250); g.strokeRect(box.x, box.y, box.w, box.h); g.restore(); }
      };
      const size = () => { c.width = img.width; c.height = img.height; box = null; draw(); };
      const pos = e => { const r = c.getBoundingClientRect(); return { x: Math.max(0, Math.min(c.width, (e.clientX - r.left) * c.width / r.width)), y: Math.max(0, Math.min(c.height, (e.clientY - r.top) * c.height / r.height)) }; };
      c.addEventListener('pointerdown', e => { start = pos(e); c.setPointerCapture(e.pointerId); });
      c.addEventListener('pointermove', e => { if (!start) return; const p = pos(e); box = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; draw(); });
      c.addEventListener('pointerup', () => { start = null; });
      const rotate = async () => {
        const t = document.createElement('canvas'); t.width = img.height; t.height = img.width;
        const x = t.getContext('2d'); x.translate(t.width / 2, t.height / 2); x.rotate(Math.PI / 2); x.drawImage(img, -img.width / 2, -img.height / 2);
        img = await createImageBitmap(t); size();
      };
      const finish = async apply => {
        done = true;
        let out = file;
        if (apply) {
          const b = box && box.w > 10 && box.h > 10 ? box : { x: 0, y: 0, w: img.width, h: img.height };
          const t = document.createElement('canvas'); t.width = b.w; t.height = b.h;
          t.getContext('2d').drawImage(img, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
          out = new File([await toBlob(t, 'image/jpeg', 0.9)], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
        }
        m.close(); resolve(out);
      };
      const m = modal('Crop and rotate', h('div', null, h('p', { class: 'hint' }, 'Drag on the picture to choose the part to keep.'), c,
        h('div', { class: 'toolbar' }, h('button', { onclick: rotate }, '⟳ Rotate'), h('button', { class: 'primary', onclick: () => finish(true) }, 'Use this'), h('button', { onclick: () => finish(false) }, 'Keep original'))), true);
      m.onClose(() => { if (!done) { done = true; resolve(file); } });
      size();
    });
  }

  // ─── PDF reading: suggested title / year, personal data ─
  async function pdfInfo(file) {
    const url = URL.createObjectURL(file);
    try {
      const doc = await openPdf(url);
      let text = '', big = [];
      for (let n = 1; n <= Math.min(doc.numPages, 4); n++) {
        const items = (await (await doc.getPage(n)).getTextContent()).items;
        text += items.map(i => i.str).join(' ') + ' ';
        if (n === 1) big = items.filter(i => i.str.trim().length > 3).map(i => ({ s: i.str.trim(), size: Math.abs(i.transform[3]) })).sort((a, b) => b.size - a.size);
      }
      doc.destroy();
      const useful = big.find(i => !/certificate|participation|appreciation|completion|university|institute|department|government/i.test(i.s) && i.s.length > 8) || big[0];
      const now = new Date().getFullYear();
      const year = String(Math.max(0, ...(text.match(/\b20[0-4]\d\b/g) || []).map(Number).filter(y => y <= now)) || '');
      return { text, title: useful ? useful.s.replace(/\s+/g, ' ') : '', year };
    } finally { URL.revokeObjectURL(url); }
  }
  const PII = [
    [/date of birth|\bd\.?o\.?b\.?\b/i, 'date of birth'], [/\baadh?aar\b|\b\d{4}\s\d{4}\s\d{4}\b/i, 'Aadhaar-like number'],
    [/driving licen[cs]e|passport no|\bpan\b\s*(no|number|card)/i, 'ID document number'], [/\baddress\s*:/i, 'home address'],
    [/(\+91[\s-]?)?\b[6-9]\d{9}\b/, 'phone number']
  ];
  const piiIn = text => PII.filter(([re]) => re.test(text)).map(x => x[1]);
  Object.assign(A.lib, { rows, filesOf, typeOf, srcOf, thumb, edit, pdfInfo, piiIn, compress, targets, targetArray });

  A.processFile = async (file, folder) => {
    if (file.type === 'application/pdf') {
      try {
        const found = piiIn((await pdfInfo(file)).text);
        if (found.length && !confirm('Warning: "' + file.name + '" seems to contain personal data (' + found.join(', ') + '). Everything uploaded becomes PUBLIC.\n\nUpload it anyway?')) throw new Error('upload cancelled');
      } catch (e) { if (e.message === 'upload cancelled') { A.say('Upload cancelled: ' + file.name, 'err'); throw e; } }
      return file;
    }
    if (!L.compress || folder.includes('badges') || folder.includes('coauthors')) return file;
    try { return await compress(file); } catch (e) { return file; }
  };

  // ─── upload many / camera ──────────────────────────────
  const titleFromName = n => n.replace(/\.[^.]+$/, '').replace(/_page_\d+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  function bulkUpload() {
    const items = [];
    const list = h('div');
    const where = h('select', null, ...targets().map(t => h('option', { value: t.value }, t.label)));
    const comp = h('input', { type: 'checkbox', style: 'width:auto;margin-right:6px', onchange: () => { L.compress = comp.checked; savePrefs(); } });
    comp.checked = L.compress;
    const draw = () => {
      list.replaceChildren(...items.map((it, i) => {
        const t = h('input', { type: 'text', value: it.title, 'aria-label': 'Title', oninput: () => { it.title = t.value; } });
        const y = h('input', { type: 'text', value: it.year, 'aria-label': 'Year', style: 'max-width:90px', oninput: () => { it.year = y.value; } });
        const isImg = it.file.type.startsWith('image/');
        return h('div', { class: 'bulkrow' }, isImg ? h('img', { src: URL.createObjectURL(it.file), alt: '' }) : h('span', { class: 'chip' }, 'PDF'), t, y,
          isImg ? h('button', { class: 'small', onclick: async () => { it.file = await cropEditor(it.file); draw(); } }, 'Crop') : null,
          h('button', { class: 'small danger', onclick: () => { items.splice(i, 1); draw(); } }, '✕'));
      }));
      go.disabled = !items.length;
      go.textContent = 'Add ' + items.length + ' entr' + (items.length === 1 ? 'y' : 'ies');
    };
    const add = async files => {
      for (const f of files) {
        const it = { file: f, title: titleFromName(f.name), year: (f.name.match(/20[0-4]\d/) || [String(new Date().getFullYear())])[0] };
        items.push(it); draw();
        if (f.type === 'application/pdf') pdfInfo(f).then(i => { if (i.title) it.title = i.title; if (i.year) it.year = i.year; draw(); }).catch(() => {});
      }
    };
    const input = extra => { const p = h('input', Object.assign({ type: 'file', style: 'display:none' }, extra)); p.addEventListener('change', () => add(p.files)); return p; };
    const pick = input({ multiple: true, accept: 'image/*,application/pdf' }), cam = input({ accept: 'image/*', capture: 'environment' });
    const dz = h('div', { class: 'dz', onclick: () => pick.click() }, 'Click or drop many certificates here. Each file becomes one entry.');
    dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); add(e.dataTransfer.files); };
    const go = h('button', { class: 'primary', onclick: async () => {
      go.disabled = true;
      const arr = targetArray(where.value), [sec, prov] = where.value.split('|');
      let n = 0;
      for (const it of items) {
        try {
          const path = await A.stageFile(it.file, A.folderFor(['activities', sec, prov || '']));
          arr.splice(n++, 0, { title: it.title.trim() || titleFromName(it.file.name), year: it.year.trim(), certificatePath: path });
        } catch (e) { /* cancelled for this file */ }
      }
      A.say(n + ' entries staged. Check them in the Library, then Update website.', 'ok'); A.render();
    } }, 'Add');
    const root = h('div', { class: 'card' }, h('h2', null, 'Upload many'),
      h('p', { class: 'hint' }, 'Titles and years are guessed from file names, or from the text of a PDF. Check them before adding.'),
      A.labelled('Section for all of them', where), dz, pick, cam,
      h('div', { class: 'toolbar' }, h('button', { onclick: () => cam.click() }, '📷 Take a photo'), h('label', { style: 'display:flex;align-items:center;margin:0' }, comp, 'Shrink large images')),
      list, h('div', { class: 'toolbar' }, go));
    draw();
    return root;
  }
  A.views.bulk = bulkUpload;
})();
