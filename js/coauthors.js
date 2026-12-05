/* Co-authors (data/coauthors.js): cards under the publications, small photos on
   each joint paper, and a pop-up with details. A photo opens the profile link
   if one is set; otherwise it is not a link. */
(function () {
  'use strict';
  if (typeof COAUTHORS === 'undefined') return;
  const people = (COAUTHORS.people || []).filter(p => p && p.name);
  if (!people.length) return;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const initials = n => n.replace(/^(dr|prof)\.?\s+/i, '').split(/[\s.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
  const norm = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '');

  function photo(p, cls) {
    const url = safeUrl(p.link);
    const box = el(url ? 'a' : 'span', 'ca-photo ' + cls);
    if (url) { box.href = url; box.target = '_blank'; box.rel = 'noopener noreferrer'; box.title = 'Open the profile of ' + p.name; box.setAttribute('aria-label', box.title); }
    if (p.photo) { const i = el('img'); i.src = encodeURI(p.photo); i.alt = p.name; i.loading = 'lazy'; i.onerror = () => { box.textContent = initials(p.name); }; box.append(i); }
    else box.textContent = initials(p.name);
    return box;
  }
  function nameButton(p, cls) {
    const b = el('button', cls); b.type = 'button';
    b.addEventListener('click', e => { e.stopPropagation(); open(p, b); });
    return b;
  }

  let modal = null, opener = null;
  function close() {
    if (!modal) return;
    modal.remove(); modal = null;
    document.body.style.overflow = '';
    if (opener) opener.focus();
  }
  function open(p, from) {
    close(); opener = from;
    modal = el('div', 'ca-overlay');
    const box = el('div', 'ca-modal'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', p.name);
    const x = el('button', 'ca-close', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = close;
    box.append(x, photo(p, 'big'), el('h3', '', p.name));
    if (p.affiliation) box.append(el('p', 'ca-aff', p.affiliation));
    if (safeUrl(p.link)) { const a = el('a', 'ca-link', 'View profile ↗'); a.href = p.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; box.append(a); }
    const titles = p.papers || [];
    if (titles.length) {
      box.append(el('h4', '', 'Joint papers (' + titles.length + ')'));
      const ul = el('ul'); titles.forEach(t => ul.append(el('li', '', t))); box.append(ul);
    }
    modal.append(box);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.body.append(modal);
    document.body.style.overflow = 'hidden';
    x.focus();
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  function cards() {
    const container = document.querySelector('#publications .pub-container');
    if (!container || document.getElementById('pub-coauthors')) return;
    const wrap = el('div', 'pub-coauthors'); wrap.id = 'pub-coauthors';
    wrap.append(el('div', 'ptc-title', 'Co-authors'));
    const grid = el('div', 'coauthor-grid');
    people.forEach(p => {
      const card = el('div', 'coauthor');
      const info = nameButton(p, 'coauthor-text ca-info');
      info.append(el('span', 'coauthor-name', p.name), el('span', 'coauthor-aff', p.affiliation || ''));
      card.append(photo(p, 'mid'), info);
      grid.append(card);
    });
    wrap.append(grid);
    container.insertAdjacentElement('afterend', wrap);
  }

  function onPublications() {
    document.querySelectorAll('.pub-card[data-pub-key]:not([data-ca])').forEach(card => {
      card.dataset.ca = '1';
      const item = ((typeof PUBLICATIONS !== 'undefined' && PUBLICATIONS[card.dataset.pubKey]) || [])[Number(card.dataset.pubIndex)];
      if (!item) return;
      const mine = people.filter(p => (p.papers || []).some(t => norm(t) === norm(item.title)));
      if (!mine.length) return;
      const row = el('div', 'ca-row');
      mine.forEach(p => {
        const chip = el('span', 'ca-chip');
        const n = nameButton(p, 'ca-chip-name'); n.textContent = p.name;
        chip.append(photo(p, 'small'), n);
        row.append(chip);
      });
      const authors = card.querySelector('.pub-authors');
      if (authors) authors.insertAdjacentElement('afterend', row); else card.append(row);
    });
  }

  function run() { cards(); onPublications(); }
  function start() {
    run();
    const host = document.getElementById('publications');
    if (host) new MutationObserver(run).observe(host, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0)); else setTimeout(start, 0);
})();
