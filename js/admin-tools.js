/* Admin: sidebar layout, theme, dashboard, global search, quick forms (with DOI), About editor,
   undo/redo, drafts, trash, history, before/after, health checks, site settings,
   site preview, workflows and export. */
(function () {
  'use strict';
  const A = window.Admin, S = A.S, h = A.h, L = A.lib;
  const doc = k => S.docs[k].obj;

  // ─── small browser database for drafts and trash ───────
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('siteAdmin', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function kv(mode, key, value) {
    const db = await idb();
    return new Promise((res, rej) => {
      const store = db.transaction('kv', mode === 'get' ? 'readonly' : 'readwrite').objectStore('kv');
      const q = mode === 'get' ? store.get(key) : mode === 'set' ? store.put(value, key) : store.delete(key);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
  }

  // ─── undo / redo and drafts ────────────────────────────
  const snap = () => JSON.stringify({ docs: Object.fromEntries(Object.keys(A.DOCS).map(k => [k, doc(k)])), deletes: [...S.deletes], uploads: S.uploads.map(u => u.path) });
  const uploadStore = new Map();
  let past = [], future = [], current = null, timer = null;
  function resetHistory() { past = []; future = []; current = snap(); }
  function record() {
    S.uploads.forEach(u => uploadStore.set(u.path, u));
    const now = snap();
    if (current === null || now === current) { current = now; return; }
    past.push(current); if (past.length > 60) past.shift();
    current = now; future = [];
    saveDraft(); buttons();
  }
  function restoreSnap(s) {
    const o = JSON.parse(s);
    Object.keys(A.DOCS).forEach(k => { S.docs[k].obj = o.docs[k]; });
    S.deletes = new Set(o.deletes);
    S.uploads = o.uploads.map(p => uploadStore.get(p)).filter(Boolean);
    current = s; saveDraft(); A.refresh();
  }
  function flush() { clearTimeout(timer); record(); }
  const undo = () => { flush(); if (past.length) { future.push(current); restoreSnap(past.pop()); } };
  const redo = () => { flush(); if (future.length) { past.push(current); restoreSnap(future.pop()); } };
  function buttons() {
    const u = document.getElementById('undo'), r = document.getElementById('redo');
    if (u) u.disabled = !past.length; if (r) r.disabled = !future.length;
  }
  A.onTouch = () => { clearTimeout(timer); timer = setTimeout(record, 500); };
  function saveDraft() {
    const task = A.pendingN()
      ? kv('set', 'draft', { at: Date.now(), base: Object.fromEntries(Object.keys(A.DOCS).map(k => [k, S.docs[k].orig])), snap: current,
        uploads: S.uploads.map(u => ({ path: u.path, b64: u.b64, name: u.name, size: u.size })) })
      : kv('del', 'draft');
    task.catch(() => {});
  }
  A.onLoaded = async () => {
    try {
      const d = await kv('get', 'draft');
      if (d) {
        const changed = Object.keys(A.DOCS).some(k => d.base[k] !== S.docs[k].orig);
        if (confirm('You have an unsaved draft from ' + new Date(d.at).toLocaleString() + '.' + (changed ? '\n\nNOTE: the website changed since then. Restoring will replace those newer changes with the draft when you publish.' : '') + '\n\nRestore it?')) {
          d.uploads.forEach(u => {
            const type = /\.pdf$/i.test(u.path) ? 'application/pdf' : 'image/*';
            const bytes = Uint8Array.from(atob(u.b64), c => c.charCodeAt(0));
            uploadStore.set(u.path, Object.assign({ url: URL.createObjectURL(new Blob([bytes], { type })) }, u));
          });
          restoreSnap(d.snap); resetHistory(); return;
        }
        await kv('del', 'draft');
      }
    } catch (e) { /* no browser storage: carry on */ }
    resetHistory();
  };

  // ─── trash ─────────────────────────────────────────────
  A.onTrash = (item, path) => {
    const entry = { at: Date.now(), item: A.clone(item), path: path.slice() };
    trashQueue = trashQueue.then(() => kv('get', 'trash')).then(t => kv('set', 'trash', [entry].concat(t || []).slice(0, 100))).catch(() => {});
  };
  let trashQueue = Promise.resolve();
  function trashView() {
    const box = h('div', { class: 'card' }, h('h2', null, 'Trash'), h('p', { class: 'hint' }, 'Deleted entries, kept in this browser only. Restoring stages the entry again.'));
    kv('get', 'trash').then(list => {
      if (!list || !list.length) return box.append(h('p', null, 'Nothing here.'));
      list.forEach((t, i) => box.append(h('div', { class: 'strrow' }, h('span', { style: 'flex:1' }, A.summaryOf(t.item) + ' — ' + t.path.join(' › ') + ' · ' + new Date(t.at).toLocaleDateString()),
        h('button', { class: 'small', onclick: async () => {
          let node = S.docs[t.path[0]] && doc(t.path[0]);
          const keys = t.path.slice(1).filter(k => typeof k === 'string');
          keys.forEach((k, j) => { if (node[k] === undefined) node[k] = j === keys.length - 1 ? [] : {}; node = node[k]; });
          if (!Array.isArray(node)) return alert('The original list no longer exists.');
          node.unshift(t.item); A.certsIn(t.item).forEach(p => S.deletes.delete(p)); list.splice(i, 1); await kv('set', 'trash', list); A.touch(); A.say('Restored (staged).', 'ok'); A.render();
        } }, 'Restore'))));
      box.append(h('button', { class: 'small danger', onclick: async () => { if (confirm('Empty the trash for good?')) { await kv('del', 'trash'); A.refresh(); } } }, 'Empty trash'));
    }).catch(() => box.append(h('p', null, 'Browser storage is not available.')));
    return box;
  }

  // ─── history and restore ───────────────────────────────
  function historyView() {
    const box = h('div', { class: 'card' }, h('h2', null, 'Past updates'), h('p', { class: 'hint' }, '"Restore" loads the content as it was after that update. Nothing changes on the website until you click Update. Files deleted since then are not brought back.'));
    A.gh('/commits?path=data&per_page=30&sha=' + A.CFG.branch).then(list => list.forEach(c => box.append(h('div', { class: 'strrow' },
      h('span', { style: 'flex:1' }, new Date(c.commit.author.date).toLocaleString() + ' — ' + c.commit.message.split('\n')[0]),
      h('a', { href: c.html_url, target: '_blank', rel: 'noopener' }, 'View'),
      h('button', { class: 'small', onclick: async () => {
        if (!confirm('Replace the current (unpublished) content with the version from this update?')) return;
        let n = 0;
        for (const k of Object.keys(A.DOCS)) {
          try {
            const f = await A.gh('/contents/' + A.DOCS[k].path + '?ref=' + c.sha);
            S.docs[k].obj = A.parseDoc(A.decodeB64Utf8(f.content), A.DOCS[k].name).obj; n++;
          } catch (e) { /* file did not exist then */ }
        }
        A.touch(); A.say(n + ' data files loaded from that version. Check "Update website" before publishing.', 'ok'); S.tab = 'publish'; A.render();
      } }, 'Restore'))))).catch(e => box.append(h('p', { class: 'msg err' }, e.message)));
    return box;
  }

  // ─── before / after ────────────────────────────────────
  function flatten(v, path, out) {
    if (Array.isArray(v)) v.forEach(x => {
      if (x && typeof x === 'object') out.set(path + ' › ' + A.summaryOf(x), JSON.stringify(x));
      else out.set(path + ' › ' + x, String(x));
    });
    else if (v && typeof v === 'object') Object.keys(v).forEach(k => flatten(v[k], path ? path + ' › ' + A.pretty(k) : A.pretty(k), out));
    else out.set(path, String(v));
    return out;
  }
  function diffCard() {
    const box = h('div', { class: 'card' }, h('h2', null, 'Before and after'));
    A.dirtyKeys().forEach(k => {
      const a = flatten(JSON.parse(S.docs[k].orig), '', new Map()), b = flatten(doc(k), '', new Map());
      const rows = [];
      new Set([...a.keys(), ...b.keys()]).forEach(key => {
        if (a.get(key) === b.get(key)) return;
        const kind = !a.has(key) ? 'added' : !b.has(key) ? 'removed' : 'changed';
        rows.push(h('details', { class: 'diff ' + kind }, h('summary', null, kind.toUpperCase() + ': ' + key),
          a.has(key) ? h('pre', { class: 'old' }, a.get(key)) : null, b.has(key) ? h('pre', { class: 'new' }, b.get(key)) : null));
      });
      box.append(h('h3', null, A.DOCS[k].path), ...(rows.length ? rows : [h('p', { class: 'hint' }, 'Only the order changed.')]));
    });
    return box;
  }
  const publishBase = A.views.publish;
  A.views.publish = () => h('div', null, publishBase(), A.dirtyKeys().length ? diffCard() : null);

  // ─── health checks ─────────────────────────────────────
  const allCertPaths = () => {
    const out = new Set();
    Object.keys(A.DOCS).forEach(k => {
      const walk = v => {
        if (typeof v === 'string') { if (/^(certifications|images|assets)\//.test(v)) out.add(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk);
      };
      walk(doc(k));
    });
    return out;
  };
  function allLinks() {
    const out = new Set();
    const walk = v => { if (typeof v === 'string') { if (/^https?:\/\//i.test(v)) out.add(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    Object.keys(A.DOCS).forEach(k => walk(doc(k)));
    return [...out];
  }
  const list = (title, items, empty, render) => h('div', { class: 'card' }, h('h3', null, title + ' (' + items.length + ')'),
    items.length ? h('ul', { class: 'sum' }, ...items.map(i => h('li', null, render ? render(i) : i))) : h('p', { class: 'hint' }, empty));
  function healthView() {
    const used = allCertPaths(), uploads = new Set(S.uploads.map(u => u.path));
    const missing = [...used].filter(p => !S.tree.has(p) && !uploads.has(p));
    const unused = [...S.tree].filter(p => /^(certifications|images)\//.test(p) && !used.has(p) && !/\/badges\/|placeholder|\/covers\//.test(p)).sort();
    const bySha = {};
    S.files.forEach((f, p) => { if (/^(certifications|images)\//.test(p)) (bySha[f.sha] = bySha[f.sha] || []).push(p); });
    const dupFiles = Object.values(bySha).filter(a => a.length > 1);
    const titles = {};
    L.rows().forEach(r => { const k = String(r.item.title).trim().toLowerCase() + '|' + r.item.year; (titles[k] = titles[k] || []).push(r); });
    const dupTitles = Object.values(titles).filter(a => a.length > 1);
    const big = [...S.files].filter(([, f]) => f.size > 1.5 * 1024 * 1024).sort((a, b) => b[1].size - a[1].size);
    const empty = L.rows().filter(r => !L.filesOf(r.item).length && !r.item.url);

    const linkBox = h('div');
    const checkLinks = h('button', { onclick: async () => {
      checkLinks.disabled = true;
      const links = allLinks(), bad = [];
      let done = 0;
      for (const u of links) {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
        try { await fetch(u, { mode: 'no-cors', signal: ctl.signal, referrerPolicy: 'no-referrer' }); } catch (e) { bad.push(u); }
        clearTimeout(t);
        checkLinks.textContent = 'Checked ' + (++done) + ' / ' + links.length;
      }
      linkBox.replaceChildren(list('Links whose site did not answer', bad, 'Every site answered.', u => h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u)));
    } }, 'Check external links');
    const piiBox = h('div');
    const scan = h('button', { onclick: async () => {
      scan.disabled = true;
      const pdfs = [...S.tree].filter(p => /\.pdf$/i.test(p)), hits = [];
      let n = 0, unread = 0;
      for (const p of pdfs) {
        try {
          const blob = await (await fetch(encodeURI(p))).blob();
          const info = await L.pdfInfo(blob);
          if (!info.text.trim()) unread++;
          const f = L.piiIn(info.text); if (f.length) hits.push(p + ' — ' + f.join(', '));
        } catch (e) { unread++; }
        scan.textContent = 'Scanned ' + (++n) + ' / ' + pdfs.length;
      }
      piiBox.replaceChildren(list('PDFs that may contain personal data', hits, 'None found in readable text.'),
        h('p', { class: 'hint' }, unread + ' PDF(s) had no readable text. Images are not scanned: look at those yourself.'));
    } }, 'Scan PDFs for personal data');

    return h('div', null,
      h('div', { class: 'card' }, h('h2', null, 'Health checks'), h('p', { class: 'hint' }, 'These only report. Link checks can only tell whether a site answers, not whether the page exists.'), h('div', { class: 'toolbar' }, checkLinks, scan)),
      linkBox, piiBox,
      list('Missing files', missing, 'No entry points to a missing file.'),
      list('Entries with no certificate or link', empty, 'None.', r => r.item.title + ' (' + r.label + ')'),
      list('Files no entry uses', unused, 'None.', p => h('span', null, p + ' ',
        S.deletes.has(p) ? h('span', { class: 'chip' }, 'will be deleted') : h('button', { class: 'small danger', onclick: () => { if (confirm('Delete this file from GitHub when you click Update?\n\n' + p + '\n\nIt may be used by the page itself, so check first.')) { S.deletes.add(p); A.touch(); A.refresh(); } } }, 'Delete'))),
      list('Identical files', dupFiles, 'None.', a => a.join('  =  ')),
      list('Duplicate titles in the same year', dupTitles, 'None.', a => a[0].item.title + ' — ' + a.map(r => r.label).join(', ')),
      h('div', { class: 'card' }, h('h3', null, 'Files over 1.5 MB (' + big.length + ')'), h('button', { class: 'small', onclick: () => go('files') }, 'Sort and compress them')));
  }

  // ─── dashboard and search ──────────────────────────────
  const bars = obj => {
    const max = Math.max(1, ...Object.values(obj));
    return h('div', null, ...Object.entries(obj).map(([k, v]) => h('div', { class: 'bar' }, h('span', null, k), h('i', { style: 'width:' + (v / max * 55) + '%' }), h('b', null, String(v)))));
  };
  const go = tab => { S.tab = tab; A.say(null); A.render(); };
  function dashboard() {
    const rows = L.rows(), bySec = {}, byYear = {};
    rows.forEach(r => { const s = r.label.split(' › ')[0]; bySec[s] = (bySec[s] || 0) + 1; byYear[r.item.year] = (byYear[r.item.year] || 0) + 1; });
    const pubs = Object.entries(doc('publications')).filter(([k]) => k !== 'reviewerRoles').reduce((n, [, v]) => n + v.length, 0);
    const size = [...S.files.values()].reduce((n, f) => n + f.size, 0);
    const last = h('b', null, '…');
    A.gh('/commits?per_page=1&sha=' + A.CFG.branch).then(c => { last.textContent = new Date(c[0].commit.author.date).toLocaleDateString(); }).catch(() => { last.textContent = '—'; });
    const tile = (label, value, tab) => h('button', { class: 'tile', onclick: () => go(tab) }, typeof value === 'object' ? value : h('b', null, String(value)), h('span', null, label));
    const recent = rows.slice().sort((a, b) => String(b.item.year).localeCompare(String(a.item.year))).slice(0, 8);
    return h('div', null,
      h('div', { class: 'tiles' }, tile('Certificates & activities', rows.length, 'library'), tile('Publications', pubs, 'publications'), tile('Co-authors', doc('coauthors').people.length, 'coauthors'),
        tile('Repository size', (size / 1048576).toFixed(0) + ' MB', 'health'), tile('Last update', last, 'history'), tile('Unsaved changes', A.pendingN(), 'publish')),
      h('div', { class: 'cols' },
        h('div', { class: 'card' }, h('h3', null, 'By section'), bars(bySec)),
        h('div', { class: 'card' }, h('h3', null, 'By year'), bars(Object.fromEntries(Object.entries(byYear).sort((a, b) => b[0].localeCompare(a[0])))))),
      h('div', { class: 'card' }, h('h3', null, 'Latest entries'), h('div', { class: 'grid' }, ...recent.map(r => h('div', { class: 'gcard', onclick: () => L.edit(r) }, L.thumb(r.item, 'big'), h('div', { class: 'gtitle' }, r.item.title), h('div', { class: 'hint' }, r.item.year + ' · ' + r.label))))));
  }
  let query = '';
  function searchView() {
    const q = query.toLowerCase(), hits = [];
    Object.keys(A.DOCS).forEach(k => flatten(doc(k), A.pretty(k), new Map()).forEach((val, path) => { if ((path + ' ' + val).toLowerCase().includes(q)) hits.push([k, path]); }));
    const tabs = { activities: 'library', publications: 'publications', profile: 'profile', coauthors: 'coauthors', site: 'site' };
    return h('div', { class: 'card' }, h('h2', null, hits.length + ' result(s) for "' + query + '"'),
      ...hits.slice(0, 100).map(([k, path]) => h('div', { class: 'strrow' }, h('span', { style: 'flex:1' }, path),
        h('button', { class: 'small', onclick: () => { if (k === 'activities') L.q = query; go(tabs[k]); } }, 'Open'))));
  }

  // ─── quick forms: publication (DOI), education, skills, interests, About ─
  function form(title, fields, button, onAdd, extra) {
    const els = {};
    const box = h('div', { class: 'card' }, h('h3', null, title), extra ? extra(els) : null,
      h('div', { class: 'row' }, ...fields.map(([k, label, long]) => { els[k] = h(long ? 'textarea' : 'input', long ? {} : { type: 'text' }); return A.labelled(label, els[k]); })),
      h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => {
        const v = Object.fromEntries(Object.entries(els).map(([k, e]) => [k, e.value.trim()]));
        if (!v[fields[0][0]]) return alert(fields[0][1] + ' is needed.');
        onAdd(v); A.touch(); A.say('Added (staged).', 'ok'); A.render();
      } }, button)));
    return box;
  }
  const PUB_KINDS = [['researchArticles', 'Research article'], ['reviewArticles', 'Review article'], ['popularArticles', 'Popular article'], ['books', 'Book'], ['bookChapters', 'Book chapter'], ['conferencePapers', 'Conference paper'], ['patents', 'Patent / design']];
  const stripTags = s => String(s || '').replace(/<[^>]*>/g, '');
  function formsView() {
    const kind = h('select', null, ...PUB_KINDS.map(([v, t]) => h('option', { value: v }, t)));
    const pub = form('Add a publication', [['title', 'Title', true], ['authors', 'Authors', true], ['year', 'Year'], ['journal', 'Journal / publisher'], ['doi', 'DOI link'], ['url', 'Page link'], ['abstract', 'Abstract', true], ['tags', 'Tags, comma separated']], 'Add publication', v => {
      const mine = v.authors.replace(/Kamalesh Kanna Shanmuganathan/g, '<b>Kamalesh Kanna Shanmuganathan</b>');
      const arr = doc('publications')[kind.value] = doc('publications')[kind.value] || [];
      arr.unshift({ title: v.title, authors: mine, year: v.year, journal: v.journal, doi: v.doi, url: v.url || v.doi, abstract: v.abstract, tags: v.tags ? v.tags.split(',').map(t => t.trim()).filter(Boolean) : [], coverImage: '' });
    }, els => {
      const doi = h('input', { type: 'text', placeholder: '10.xxxx/…' });
      const btn = h('button', { onclick: async () => {
        const id = doi.value.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
        if (!id) return;
        btn.disabled = true; btn.textContent = 'Looking up…';
        try {
          const r = await fetch('https://api.crossref.org/works/' + encodeURIComponent(id), { referrerPolicy: 'no-referrer' });
          if (!r.ok) throw new Error('not found');
          const m = (await r.json()).message;
          els.title.value = stripTags((m.title || [''])[0]);
          els.authors.value = (m.author || []).map(a => [a.given, a.family].filter(Boolean).join(' ')).join(', ');
          els.year.value = (((m.issued || {})['date-parts'] || [[]])[0] || [])[0] || '';
          els.journal.value = stripTags((m['container-title'] || [''])[0] || m.publisher || '') + (m.volume ? ', ' + m.volume + (m.issue ? '(' + m.issue + ')' : '') : '') + (m.page ? ': ' + m.page : '');
          els.doi.value = 'https://doi.org/' + id;
          els.abstract.value = stripTags(m.abstract).trim();
        } catch (e) { alert('No record found for that DOI at Crossref. Fill the fields by hand.'); }
        btn.disabled = false; btn.textContent = 'Fill from DOI';
      } }, 'Fill from DOI');
      return h('div', null, h('div', { class: 'row' }, A.labelled('Type', kind), A.labelled('DOI', doi)), h('div', { class: 'toolbar' }, btn, h('span', { class: 'hint' }, 'Check the author names after filling.')));
    });
    const P = doc('profile');
    const edu = form('Add education', [['degree', 'Degree'], ['field', 'Field'], ['institution', 'Institution'], ['year', 'Years'], ['marks', 'Marks'], ['details', 'Details', true]], 'Add education', v => P.education.unshift(v));
    const cat = h('select', null, ...P.skillCategories.map((c, i) => h('option', { value: String(i) }, c.name)), h('option', { value: 'new' }, 'New category…'));
    const skill = form('Add a skill', [['name', 'Skill'], ['newcat', 'New category name (only if chosen)']], 'Add skill', v => {
      let c = P.skillCategories[Number(cat.value)];
      if (cat.value === 'new') { c = { name: v.newcat || 'Other', icon: 'fa-star', skills: [] }; P.skillCategories.push(c); }
      c.skills.push({ name: v.name });
    }, () => A.labelled('Category', cat));
    const icons = ['fa-satellite', 'fa-map-marked-alt', 'fa-brain', 'fa-seedling', 'fa-mountain', 'fa-helicopter', 'fa-layer-group', 'fa-eye', 'fa-water', 'fa-star'];
    const icon = h('select', null, ...icons.map(i => h('option', { value: i }, i.replace('fa-', ''))));
    const interest = form('Add a research interest', [['label', 'Research interest']], 'Add interest', v => P.researchInterests.push({ icon: icon.value, label: v.label }), () => A.labelled('Icon', icon));
    return h('div', null, pub, edu, skill, interest);
  }
  function clean(html) {
    const t = document.createElement('template'); t.innerHTML = html;
    const walk = node => [...node.childNodes].map(n => {
      if (n.nodeType === 3) return n.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (n.nodeType !== 1) return '';
      const tag = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', A: 'a', BR: 'br' }[n.tagName], inner = walk(n);
      if (tag === 'br') return '<br>';
      if (tag === 'a') { const u = n.getAttribute('href') || ''; return /^https?:\/\//i.test(u) ? '<a href="' + u.replace(/"/g, '%22') + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>' : inner; }
      return tag ? '<' + tag + '>' + inner + '</' + tag + '>' : inner;
    }).join('');
    return walk(t.content).replace(/ /g, ' ').trim();
  }
  function aboutView() {
    const bio = doc('profile').bio;
    const wrap = h('div', null, h('div', { class: 'card' }, h('h2', null, 'About me'), h('p', { class: 'hint' }, 'Each box is one paragraph and looks as it will on the website. Select words, then use B, I or Link.')));
    const cmd = (c, v) => e => { e.preventDefault(); document.execCommand(c, false, v); };
    bio.forEach((p, i) => {
      const ed = h('div', { class: 'rich', contenteditable: 'true', role: 'textbox', 'aria-label': 'Paragraph ' + (i + 1) });
      ed.innerHTML = clean(p);
      ed.addEventListener('input', () => { bio[i] = clean(ed.innerHTML); A.touch(); });
      ed.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
      const move = d => () => { const j = i + d; if (j >= 0 && j < bio.length) { [bio[i], bio[j]] = [bio[j], bio[i]]; A.touch(); A.refresh(); } };
      wrap.append(h('div', { class: 'card' }, h('div', { class: 'toolbar' },
        h('button', { class: 'small', onmousedown: cmd('bold') }, 'B'), h('button', { class: 'small', onmousedown: cmd('italic') }, 'I'),
        h('button', { class: 'small', onmousedown: e => { e.preventDefault(); const u = prompt('Link address (https://…)'); if (u) { document.execCommand('createLink', false, u); bio[i] = clean(ed.innerHTML); A.touch(); } } }, 'Link'),
        h('button', { class: 'small', onclick: move(-1) }, '↑'), h('button', { class: 'small', onclick: move(1) }, '↓'),
        h('button', { class: 'small danger', onclick: () => { if (confirm('Delete this paragraph?')) { bio.splice(i, 1); A.touch(); A.refresh(); } } }, 'Delete')), ed));
    });
    wrap.append(h('button', { class: 'primary', onclick: () => { bio.push('New paragraph'); A.touch(); A.refresh(); } }, '+ Add paragraph'));
    return wrap;
  }

  // ─── site settings, site preview, updates, export ──────
  const SITE_SECTIONS = [['about', 'About'], ['research', 'Research interests'], ['publications', 'Publications'], ['education', 'Education'], ['skills', 'Skills'], ['activities', 'Certifications'], ['awards', 'Awards']];
  function siteView() {
    const site = doc('site');
    const order = (site.order.length ? site.order : SITE_SECTIONS.map(s => s[0])).slice();
    SITE_SECTIONS.forEach(([k]) => { if (!order.includes(k)) order.push(k); });
    const num = h('input', { type: 'number', value: site.heroPublications, oninput: () => { site.heroPublications = num.value === '' ? '' : Number(num.value); A.touch(); } });
    const accent = h('input', { type: 'color', value: site.accent || '#00b4d8', oninput: () => { site.accent = accent.value; A.touch(); } });
    const pick = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    pick.addEventListener('change', async () => { if (pick.files[0]) { site.photo = await A.stageFile(pick.files[0], 'images/profile'); A.touch(); A.refresh(); } });
    const rows = order.map((k, i) => {
      const show = h('input', { type: 'checkbox', style: 'width:auto', onchange: () => { site.hidden = show.checked ? site.hidden.filter(x => x !== k) : site.hidden.concat(k); A.touch(); } });
      show.checked = !site.hidden.includes(k);
      const move = d => () => { const j = i + d; if (j >= 0 && j < order.length) { [order[i], order[j]] = [order[j], order[i]]; site.order = order; A.touch(); A.refresh(); } };
      return h('div', { class: 'strrow' }, show, h('span', { style: 'flex:1' }, SITE_SECTIONS.find(s => s[0] === k)[1]), h('button', { class: 'small', onclick: move(-1) }, '↑'), h('button', { class: 'small', onclick: move(1) }, '↓'));
    });
    return h('div', null,
      h('div', { class: 'card' }, h('h2', null, 'Site settings'), h('p', { class: 'hint' }, 'Use "Preview site" to check before publishing. Citations and h-index come from Google Scholar automatically.'),
        h('div', { class: 'row' }, A.labelled('Publications number at the top of the page', num), A.labelled('Accent colour', accent)),
        h('div', { class: 'toolbar' }, h('button', { class: 'small', onclick: () => { site.accent = ''; A.touch(); A.refresh(); } }, 'Default colour'),
          h('button', { class: 'small', onclick: () => pick.click() }, 'Change profile photo'), pick, h('span', { class: 'hint' }, site.photo || 'Current photo (default)'),
          site.photo ? h('button', { class: 'small', onclick: () => { site.photo = ''; A.touch(); A.refresh(); } }, 'Default photo') : null)),
      h('div', { class: 'card' }, h('h3', null, 'Sections: tick to show, arrows to reorder'), ...rows));
  }
  function previewView() {
    const frame = h('iframe', { class: 'sitefr', title: 'Preview of your website' });
    const size = (w, t) => h('button', { class: 'small', onclick: () => { frame.style.width = w; } }, t);
    (async () => {
      let html = await (await fetch('index.html', { cache: 'no-cache' })).text();
      Object.keys(A.DOCS).forEach(k => {
        let code = A.serializeDoc(k);
        S.uploads.forEach(u => { code = code.split(JSON.stringify(u.path)).join(JSON.stringify(u.url + (/\.pdf$/i.test(u.path) ? '#.pdf' : ''))); });
        const tag = '<script src="' + A.DOCS[k].path + '"></scr' + 'ipt>';
        html = html.split(tag).join('<script>' + code.replace(/<\/script/gi, '<\\/script') + '</scr' + 'ipt>');
      });
      frame.srcdoc = html.replace('<head>', '<head><base href="' + location.href.replace(/[^/]*([?#].*)?$/, '') + '">');
    })().catch(e => { frame.srcdoc = '<p>Preview failed: ' + String(e.message).replace(/</g, '') + '</p>'; });
    return h('div', null, h('div', { class: 'toolbar' }, size('100%', 'Desktop'), size('820px', 'Tablet'), size('390px', 'Phone'), h('span', { class: 'hint' }, 'Shows your unpublished changes. Newly uploaded files may not open in this preview.')), frame);
  }
  const FLOWS = [['update-metrics.yml', 'Google Scholar numbers', 'Uses about 9 SerpApi searches.'], ['update-badges.yml', 'Badges', 'No cost.']];
  function runView() {
    const box = h('div', { class: 'card' }, h('h2', null, 'Run updates now'), h('p', { class: 'hint' }, 'Your token also needs the permission "Actions: Read and write" for this.'));
    FLOWS.forEach(([file, name, note]) => {
      const status = h('div', { class: 'hint' }, 'Loading status…');
      const load = () => A.gh('/actions/workflows/' + file + '/runs?per_page=3').then(r => status.replaceChildren(...r.workflow_runs.map(x => h('div', null, new Date(x.created_at).toLocaleString() + ' — ' + (x.conclusion || x.status) + ' (' + x.event + ')'))))
        .catch(e => { status.textContent = 'Cannot read status: ' + e.message; });
      box.append(h('h3', null, name), h('p', { class: 'hint' }, note), h('div', { class: 'toolbar' },
        h('button', { class: 'primary', onclick: async () => {
          if (!confirm('Run the "' + name + '" update now? ' + note)) return;
          try { await A.gh('/actions/workflows/' + file + '/dispatches', { method: 'POST', body: { ref: A.CFG.branch } }); alert('Started. Press "Refresh status" in a minute.'); }
          catch (e) { alert('Could not start it: ' + e.message + '\nCheck the token has "Actions: Read and write".'); }
        } }, 'Run now'), h('button', { onclick: load }, 'Refresh status')), status);
      load();
    });
    return box;
  }
  const esc = s => stripTags(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove();
  }
  function cvHtml() {
    const P = doc('profile'), pubs = doc('publications');
    const sec = (t, items) => items.length ? '<h2>' + esc(t) + '</h2><ul>' + items.map(i => '<li>' + i + '</li>').join('') + '</ul>' : '';
    return '<!doctype html><meta charset="utf-8"><title>CV - ' + esc(P.name) + '</title><style>body{font:11pt/1.45 Georgia,serif;max-width:760px;margin:30px auto;padding:0 16px}h1{margin:0}h2{font-size:13pt;border-bottom:1px solid #999;margin-top:22px}li{margin:3px 0}</style>' +
      '<h1>' + esc(P.name) + '</h1><p>' + esc(P.title) + ', ' + esc(P.university) + '<br>' + esc(P.email) + ' · ' + esc(P.orcid) + '</p>' +
      sec('Education', P.education.map(e => '<b>' + esc(e.degree) + '</b>, ' + esc(e.field) + ', ' + esc(e.institution) + ' (' + esc(e.year) + ')')) +
      PUB_KINDS.map(([k, t]) => sec(t + 's', (pubs[k] || []).map(p => esc(p.authors) + ' (' + esc(p.year) + '). ' + esc(p.title) + '. <i>' + esc(p.journal || p.publisher) + '</i>. ' + esc(p.doi)))).join('') +
      sec('Skills', P.skillCategories.map(c => '<b>' + esc(c.name) + ':</b> ' + c.skills.map(s => esc(s.name)).join(', '))) +
      A.SECTIONS.map(([k, t]) => sec(t, L.rows().filter(r => r.section === k).map(r => esc(r.item.title) + ' (' + esc(r.item.year) + ')'))).join('');
  }
  function exportView() {
    const day = new Date().toISOString().slice(0, 10);
    return h('div', { class: 'card' }, h('h2', null, 'Export'), h('div', { class: 'toolbar' },
      h('button', { class: 'primary', onclick: () => download('portfolio-backup-' + day + '.json', JSON.stringify(Object.fromEntries(Object.keys(A.DOCS).map(k => [k, doc(k)])), null, 2), 'application/json') }, 'Download data backup'),
      h('button', { onclick: () => download('cv-' + day + '.html', cvHtml(), 'text/html') }, 'Download CV (open it and print to PDF)'),
      h('button', { onclick: () => { const rows = [['section', 'title', 'year', 'medal', 'files']].concat(L.rows().map(r => [r.label, r.item.title, r.item.year, r.item.medal || '', L.filesOf(r.item).join(' ; ')])); download('certificates-' + day + '.csv', '﻿' + rows.map(r => r.map(v => '"' + String(v || '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"').join(',')).join('\n'), 'text/csv'); } }, 'Download certificate list (CSV)')),
      h('p', { class: 'hint' }, 'The backup holds your text data. Certificate files stay in the GitHub repository.'));
  }

  Object.assign(A.views, { dashboard, search: searchView, forms: formsView, about: aboutView, trash: trashView, history: historyView, health: healthView, site: siteView, preview: previewView, run: runView, export: exportView });

  // ─── sidebar layout and theme ──────────────────────────
  const MENU = [
    ['', [['dashboard', 'Dashboard'], ['publish', 'Update website']]],
    ['Content', [['library', 'Library'], ['add', 'Add certificate'], ['bulk', 'Upload many'], ['forms', 'Quick add'], ['about', 'About me'], ['coauthors', 'Co-authors'], ['badges', 'Badges']]],
    ['All data', [['activities', 'Activities'], ['publications', 'Publications'], ['profile', 'Profile & links']]],
    ['Site', [['preview', 'Preview site'], ['site', 'Site settings'], ['run', 'Run updates'], ['export', 'Export']]],
    ['Safety', [['health', 'Health checks'], ['files', 'File sizes'], ['history', 'History'], ['trash', 'Trash']]]
  ];
  function setTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('adminTheme', t); } catch (e) { /* ignore */ }
  }
  let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  try { theme = localStorage.getItem('adminTheme') || theme; } catch (e) { /* ignore */ }
  setTheme(theme);

  S.tab = 'dashboard';
  A.shell = app => {
    const search = h('input', { type: 'search', placeholder: 'Search everything… (Enter)', value: query, 'aria-label': 'Search everything' });
    search.addEventListener('keydown', e => { if (e.key === 'Enter' && search.value.trim()) { query = search.value.trim(); go('search'); } });
    const view = A.views[S.tab] || dashboard;
    const side = h('aside', { class: 'side' }, h('div', { class: 'brand' }, 'Site admin'),
      h('nav', null, ...MENU.map(([group, items]) => [group ? h('div', { class: 'group' }, group) : null, ...items.map(([k, l]) => h('button', { class: S.tab === k ? 'on' : '', onclick: () => go(k) }, l))])));
    const top = h('header', null, search, h('span', { id: 'pending' }),
      h('button', { class: 'small', id: 'undo', title: 'Undo', onclick: undo, disabled: !past.length }, '↶ Undo'),
      h('button', { class: 'small', id: 'redo', title: 'Redo', onclick: redo, disabled: !future.length }, '↷ Redo'),
      h('button', { class: 'small', onclick: () => { setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); } }, '◐ Theme'),
      h('button', { class: 'small', onclick: () => { if (A.pendingN() && !confirm('Lock now? Your draft is kept in this browser.')) return; A.lockNow(); } }, 'Lock'));
    app.append(h('div', { class: 'shell' }, side, h('div', { class: 'content' }, top, h('main', null, S.msg && h('div', { class: 'msg ' + (S.msg.kind || '') }, S.msg.text), view()))));
  };
  // after publishing or discarding, the content is reloaded: start history afresh
  let seen = null;
  const shell = A.shell;
  A.shell = app => {
    if (S.docs.activities !== seen) { if (seen) { resetHistory(); kv('del', 'draft').catch(() => {}); } seen = S.docs.activities; if (current === null) resetHistory(); }
    shell(app);
  };
  document.addEventListener('keydown', e => {
    if (!S.token || /INPUT|TEXTAREA/.test(document.activeElement.tagName) || document.activeElement.isContentEditable) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  });
  A.render();
})();
