/* Admin: sortable list of files by size, and compression with a before / after preview.
   "Replace on GitHub" commits the smaller file at the same path, so no link changes. */
(function () {
  'use strict';
  const A = window.Admin, S = A.S, h = A.h;
  const F = { sort: 'size', dir: -1, min: 1.5, type: '', q: '', selected: new Set() };
  const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
  const kind = p => /\.jpe?g$/i.test(p) ? 'jpg' : /\.png$/i.test(p) ? 'png' : /\.pdf$/i.test(p) ? 'pdf' : 'other';
  const folder = p => p.slice(0, p.lastIndexOf('/'));
  const name = p => p.slice(p.lastIndexOf('/') + 1);
  const LEVELS = { light: ['Light (best quality)', 2600, 0.88], medium: ['Medium (recommended)', 2000, 0.82], strong: ['Strong (smallest)', 1500, 0.72] };

  function usage() {
    const out = new Map();
    const walk = (v, title) => {
      if (typeof v === 'string') { if (title && !out.has(v)) out.set(v, title); }
      else if (v && typeof v === 'object') Object.values(v).forEach(x => walk(x, v.title || v.degree || v.name || title));
    };
    Object.keys(A.DOCS).forEach(k => walk(S.docs[k].obj, A.pretty(k)));
    return out;
  }

  // ─── compression ───────────────────────────────────────
  const toBytes = b64 => Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0));
  const canvasBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Could not encode the image')), type, q));
  function canvas(w, h2) {
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h2));
    return c;
  }
  async function shrinkImage(blob, type, max, q) {
    const img = await createImageBitmap(blob);
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = canvas(img.width * s, img.height * s), g = c.getContext('2d');
    if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return { blob: await canvasBlob(c, type, q), note: img.width + ' × ' + img.height + ' → ' + c.width + ' × ' + c.height };
  }
  // A minimal PDF made of one JPEG picture per page.
  function buildPdf(pages) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let length = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length; };
    const obj = (n, body, stream) => {
      offsets[n] = length;
      put(n + ' 0 obj\n' + body);
      if (stream) { put('\nstream\n'); put(stream); put('\nendstream'); }
      put('\nendobj\n');
    };
    put('%PDF-1.4\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((p, i) => (3 + i * 3) + ' 0 R').join(' ') + '] >>');
    pages.forEach((p, i) => {
      const n = 3 + i * 3, draw = 'q ' + p.w + ' 0 0 ' + p.h + ' 0 0 cm /Im Do Q';
      obj(n, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + p.w + ' ' + p.h + '] /Resources << /XObject << /Im ' + (n + 2) + ' 0 R >> >> /Contents ' + (n + 1) + ' 0 R >>');
      obj(n + 1, '<< /Length ' + draw.length + ' >>', draw);
      obj(n + 2, '<< /Type /XObject /Subtype /Image /Width ' + p.pw + ' /Height ' + p.ph + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpg.length + ' >>', p.jpg);
    });
    const xref = length, count = 3 + pages.length * 3;
    put('xref\n0 ' + count + '\n0000000000 65535 f \n');
    for (let i = 1; i < count; i++) put(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    put('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  async function renderPdf(bytes, max, onPage) {
    const lib = await window.PdfViewer.load();
    const doc = await lib.getDocument({ data: bytes.slice() }).promise;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: max / Math.max(base.width, base.height) });
      const c = canvas(vp.width, vp.height), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise;
      await onPage(c, base, n, doc.numPages);
    }
    const total = doc.numPages;
    doc.destroy();
    return total;
  }
  async function compressBytes(path, bytes, level) {
    const [, max, q] = LEVELS[level], k = kind(path);
    if (k === 'jpg') return shrinkImage(new Blob([bytes], { type: 'image/jpeg' }), 'image/jpeg', max, q);
    if (k === 'png') return shrinkImage(new Blob([bytes], { type: 'image/png' }), 'image/png', max);
    const pages = [];
    const total = await renderPdf(bytes, max, async (c, base) => {
      pages.push({ w: Math.round(base.width), h: Math.round(base.height), pw: c.width, ph: c.height, jpg: new Uint8Array(await (await canvasBlob(c, 'image/jpeg', q)).arrayBuffer()) });
    });
    return { blob: buildPdf(pages), note: total + ' page(s). The pages become pictures: text can no longer be selected or searched, and links inside the PDF stop working.' };
  }

  // ─── replace one file on GitHub (one commit, nothing else is published) ─
  const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  // one commit for any number of files: items = [{ path, blob, oldSha }]
  async function replaceFiles(items, message) {
    const made = [];
    for (const it of items) made.push((await A.gh('/git/blobs', { method: 'POST', body: { content: await toB64(it.blob), encoding: 'base64' } })).sha);
    for (let attempt = 0; ; attempt++) {
      const ref = await A.gh('/git/ref/heads/' + A.CFG.branch);
      const head = await A.gh('/git/commits/' + ref.object.sha);
      const now = await A.gh('/git/trees/' + head.tree.sha + '?recursive=1');
      for (const it of items) {
        const entry = now.tree.find(x => x.path === it.path);
        if (!entry || entry.sha !== it.oldSha) throw new Error(name(it.path) + ' changed on GitHub since you logged in. Lock, log in again and retry. Nothing was replaced.');
      }
      const tree = await A.gh('/git/trees', { method: 'POST', body: { base_tree: head.tree.sha, tree: items.map((it, i) => ({ path: it.path, mode: '100644', type: 'blob', sha: made[i] })) } });
      const commit = await A.gh('/git/commits', { method: 'POST', body: { message, tree: tree.sha, parents: [ref.object.sha] } });
      try {
        await A.gh('/git/refs/heads/' + A.CFG.branch, { method: 'PATCH', body: { sha: commit.sha } });
        return made;
      } catch (e) { if (e.status !== 422 || attempt >= 2) throw e; }
    }
  }
  const replaceFile = async (path, blob, oldSha) => (await replaceFiles([{ path, blob, oldSha }], 'Compress ' + name(path)))[0];

  // ─── compress window ───────────────────────────────────
  function compressWindow(path) {
    const info = S.files.get(path), urls = [];
    const level = h('select', null, ...Object.entries(LEVELS).map(([k, v]) => h('option', { value: k, selected: k === 'medium' }, v[0])));
    const status = h('p', { class: 'hint' }, 'Downloading the file from GitHub…');
    const panes = h('div', { class: 'compare' });
    const ok = h('button', { class: 'primary', disabled: true }, 'OK, replace on GitHub');
    let bytes = null, result = null, run = 0, closed = false;
    const url = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
    async function pane(title, blob) {
      const full = url(blob), box = h('div', { class: 'pane' }, h('strong', null, title + ' — ' + mb(blob.size)));
      let src = full;
      if (kind(path) === 'pdf') await renderPdf(new Uint8Array(await blob.arrayBuffer()), 1200, async (c, base, n) => { if (n === 1) src = c.toDataURL('image/png'); });
      const img = h('img', { src, alt: title });
      img.addEventListener('click', () => img.parentElement.classList.toggle('zoomed'));
      box.append(h('div', { class: 'shot' }, img), h('a', { href: full, target: '_blank', rel: 'noopener' }, 'Open in a new tab'));
      return box;
    }
    async function make() {
      const mine = ++run;
      ok.disabled = true; result = null;
      status.textContent = 'Compressing…';
      try {
        const r = await compressBytes(path, bytes, level.value);
        const type = { jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' }[kind(path)];
        const before = await pane('Before', new Blob([bytes], { type })), after = await pane('After', r.blob);
        if (mine !== run || closed) return;
        panes.replaceChildren(before, after);
        const saved = 1 - r.blob.size / bytes.length;
        if (saved < 0.05) { status.textContent = 'This setting does not make the file meaningfully smaller. Try another level, or leave it as it is. ' + r.note; return; }
        result = r.blob; ok.disabled = false;
        status.textContent = mb(bytes.length) + ' → ' + mb(r.blob.size) + ' (' + Math.round(saved * 100) + '% smaller). ' + r.note + ' Click a picture to zoom and check that small text is readable.';
      } catch (e) { status.textContent = 'Could not compress: ' + e.message; }
    }
    level.addEventListener('change', make);
    const m = A.modal('Compress ' + name(path), h('div', null, A.labelled('Strength', level), status, panes, h('div', { class: 'toolbar' }, ok)), true);
    m.onClose(() => { closed = true; urls.forEach(u => URL.revokeObjectURL(u)); });
    ok.addEventListener('click', async () => {
      if (!result || !confirm('Replace this file on GitHub now?\n\n' + path + '\n\nThe website will use the smaller file. The old one stays only in the repository history.')) return;
      ok.disabled = true; level.disabled = true; status.textContent = 'Uploading…';
      try {
        const sha = await replaceFile(path, result, info.sha);
        S.files.set(path, { size: result.size, sha });
        m.close();
        A.say('Replaced ' + name(path) + ': ' + mb(bytes.length) + ' → ' + mb(result.size) + '. The live site updates in about a minute.', 'ok');
        A.render();
      } catch (e) { status.textContent = 'Not replaced: ' + e.message; ok.disabled = false; level.disabled = false; }
    });
    A.gh('/git/blobs/' + info.sha).then(b => { bytes = toBytes(b.content); return make(); }).catch(e => { status.textContent = 'Could not download: ' + e.message; });
  }

  // ─── compress many at once ─────────────────────────────
  function bulkWindow(paths) {
    const level = h('select', null, ...Object.entries(LEVELS).map(([k, v]) => h('option', { value: k, selected: k === 'medium' }, v[0])));
    const status = h('p', { class: 'hint' }), table = h('div', { class: 'tablewrap' }), ok = h('button', { class: 'primary', disabled: true }, 'Replace the ticked files on GitHub');
    const urls = [];
    let rows = [], run = 0, closed = false;
    const url = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
    const summary = () => {
      const on = rows.filter(r => r.use && r.blob);
      ok.disabled = !on.length;
      ok.textContent = on.length ? 'Replace ' + on.length + ' file(s): ' + mb(on.reduce((n, r) => n + r.before, 0)) + ' → ' + mb(on.reduce((n, r) => n + r.blob.size, 0)) : 'Nothing ticked';
    };
    const draw = () => {
      table.replaceChildren(h('table', { class: 'bulktable' }, h('thead', null, h('tr', null, ...['', 'File', 'Before', 'After', 'Saved', 'Check'].map(t => h('th', null, t)))),
        h('tbody', null, ...rows.map(r => {
          const c = h('input', { type: 'checkbox', 'aria-label': 'Replace ' + name(r.path), disabled: !r.blob });
          c.checked = r.use && !!r.blob; c.addEventListener('change', () => { r.use = c.checked; summary(); });
          const note = r.error ? 'Failed: ' + r.error : !r.blob ? 'Working…' : r.small ? 'Under 5% smaller: left as it is' : r.note;
          return h('tr', null, h('td', null, c), h('td', { class: 'ttl' }, name(r.path), h('div', { class: 'hint' }, note)), h('td', null, mb(r.before)),
            h('td', null, r.blob ? mb(r.blob.size) : '…'), h('td', null, r.blob ? Math.round((1 - r.blob.size / r.before) * 100) + '%' : ''),
            h('td', null, r.blob ? h('span', { class: 'toolbar' }, h('a', { href: r.beforeUrl, target: '_blank', rel: 'noopener' }, 'Before'), h('a', { href: r.afterUrl, target: '_blank', rel: 'noopener' }, 'After')) : ''));
        }))));
      summary();
    };
    async function go() {
      const mine = ++run;
      rows = paths.map(p => ({ path: p, before: S.files.get(p).size, use: false }));
      draw();
      for (const r of rows) {
        if (closed || mine !== run) return;
        status.textContent = 'Compressing ' + (rows.indexOf(r) + 1) + ' of ' + rows.length + ': ' + name(r.path) + '…';
        try {
          const bytes = toBytes((await A.gh('/git/blobs/' + S.files.get(r.path).sha)).content);
          const res = await compressBytes(r.path, bytes, level.value), type = { jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' }[kind(r.path)];
          r.before = bytes.length; r.blob = res.blob; r.note = res.note; r.small = 1 - res.blob.size / bytes.length < 0.05;
          r.beforeUrl = url(new Blob([bytes], { type })); r.afterUrl = url(res.blob);
          r.use = !r.small && kind(r.path) !== 'pdf';
          if (kind(r.path) === 'pdf') r.note += ' (not ticked by default)';
        } catch (e) { r.error = e.message; }
        draw();
      }
      status.textContent = 'Done. Open "Before" and "After" to check small text, then tick the files you want replaced. PDFs are not ticked by default because their text becomes pictures.';
    }
    level.addEventListener('change', go);
    const m = A.modal('Compress ' + paths.length + ' files', h('div', null, A.labelled('Strength', level), status, table, h('div', { class: 'toolbar' }, ok)), true);
    m.onClose(() => { closed = true; urls.forEach(u => URL.revokeObjectURL(u)); });
    ok.addEventListener('click', async () => {
      const on = rows.filter(r => r.use && r.blob);
      if (!on.length || !confirm('Replace ' + on.length + ' file(s) on GitHub in one commit?\n\nThe website will use the smaller files. The old ones stay only in the repository history.')) return;
      ok.disabled = true; level.disabled = true; status.textContent = 'Uploading ' + on.length + ' file(s)…';
      try {
        const shas = await replaceFiles(on.map(r => ({ path: r.path, blob: r.blob, oldSha: S.files.get(r.path).sha })), 'Compress ' + on.length + ' files');
        on.forEach((r, i) => S.files.set(r.path, { size: r.blob.size, sha: shas[i] }));
        const saved = on.reduce((n, r) => n + r.before - r.blob.size, 0);
        F.selected.clear(); m.close();
        A.say('Replaced ' + on.length + ' files, saving ' + mb(saved) + '. The live site updates in about a minute.', 'ok'); A.render();
      } catch (e) { status.textContent = 'Not replaced: ' + e.message; ok.disabled = false; level.disabled = false; }
    });
    go();
  }

  // ─── list ──────────────────────────────────────────────
  A.views.files = () => {
    const used = usage();
    const all = [...S.files].filter(([p]) => /^(certifications|images|assets)\//.test(p)).map(([p, f]) => ({ path: p, name: name(p), folder: folder(p), type: kind(p), size: f.size, used: used.get(p) || '' }));
    const body = h('div');
    const search = h('input', { type: 'search', placeholder: 'Search file, folder or entry…', value: F.q });
    const sel = (key, label, opts) => {
      const s = h('select', { 'aria-label': label }, ...opts.map(([v, t]) => h('option', { value: v, selected: String(F[key]) === v }, t)));
      s.addEventListener('change', () => { F[key] = key === 'min' ? Number(s.value) : s.value; draw(); });
      return s;
    };
    search.addEventListener('input', () => { F.q = search.value; draw(); });
    function draw() {
      const q = F.q.toLowerCase();
      const list = all.filter(r => r.size > F.min * 1048576 && (!F.type || r.type === F.type) && (r.path + ' ' + r.used).toLowerCase().includes(q))
        .sort((a, b) => F.dir * (F.sort === 'size' ? a.size - b.size : String(a[F.sort]).localeCompare(String(b[F.sort]))));
      const head = (key, label) => h('th', null, h('button', { class: 'linklike', onclick: () => { if (F.sort === key) F.dir = -F.dir; else { F.sort = key; F.dir = key === 'size' ? -1 : 1; } draw(); } }, label + (F.sort === key ? (F.dir > 0 ? ' ▲' : ' ▼') : ' ↕')));
      F.selected = new Set([...F.selected].filter(p => list.some(r => r.path === p)));
      const picks = list.filter(r => r.type !== 'other');
      const allBox = h('input', { type: 'checkbox', 'aria-label': 'Select all shown' });
      allBox.checked = picks.length > 0 && picks.every(r => F.selected.has(r.path));
      allBox.addEventListener('change', () => { picks.forEach(r => allBox.checked ? F.selected.add(r.path) : F.selected.delete(r.path)); draw(); });
      const bulk = h('div', { class: 'bulk' }, F.selected.size ? h('strong', null, F.selected.size + ' selected (' + mb([...F.selected].reduce((n, p) => n + S.files.get(p).size, 0)) + ')') : h('span', { class: 'hint' }, 'Tick files to compress many at once.'),
        F.selected.size ? h('button', { class: 'primary small', onclick: () => bulkWindow([...F.selected]) }, 'Compress selected…') : null,
        F.selected.size ? h('button', { class: 'small', onclick: () => { F.selected.clear(); draw(); } }, 'Clear') : null);
      body.replaceChildren(bulk, h('p', { class: 'hint' }, list.length + ' file(s), ' + mb(list.reduce((n, r) => n + r.size, 0)) + ' in total. Click a column name to sort.'),
        h('div', { class: 'tablewrap' }, h('table', { class: 'filetable' },
          h('thead', null, h('tr', null, h('th', null, allBox), head('name', 'File'), head('folder', 'Folder'), head('type', 'Type'), head('size', 'Size'), head('used', 'Used by'), h('th', null, ''))),
          h('tbody', null, ...list.map(r => h('tr', null, h('td', null, r.type === 'other' ? '' : (() => { const c = h('input', { type: 'checkbox', 'aria-label': 'Select ' + r.name }); c.checked = F.selected.has(r.path); c.addEventListener('change', () => { c.checked ? F.selected.add(r.path) : F.selected.delete(r.path); draw(); }); return c; })()), h('td', { class: 'ttl' }, h('a', { href: encodeURI(r.path).replace(/#/g, '%23'), target: '_blank', rel: 'noopener' }, r.name)),
            h('td', null, r.folder), h('td', null, r.type), h('td', null, mb(r.size)), h('td', { title: r.used }, r.used ? (r.used.length > 70 ? r.used.slice(0, 70) + '…' : r.used) : '—'),
            h('td', null, r.type === 'other' ? '' : h('button', { class: 'small', onclick: () => compressWindow(r.path) }, 'Compress'))))))));
    }
    const root = h('div', null, h('div', { class: 'card filters' }, search,
      sel('min', 'Minimum size', [['0', 'All sizes'], ['0.5', 'Over 0.5 MB'], ['1.5', 'Over 1.5 MB'], ['3', 'Over 3 MB']]),
      sel('type', 'Type', [['', 'All types'], ['jpg', 'JPG'], ['png', 'PNG'], ['pdf', 'PDF'], ['other', 'Other']])), body);
    draw();
    return root;
  };
})();
