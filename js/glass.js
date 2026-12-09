/* Liquid glass effects (see css/glass.css): background orbs, droplets, liquid tab pill,
   pointer light on cards and water-drop ripple on press. Purely visual. */
(function () {
  'use strict';
  const admin = !!document.getElementById('app');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.body.classList.add('lg');
  if (admin) document.body.classList.add('lg-admin');

  const aurora = document.createElement('div');
  aurora.className = 'lg-aurora';
  aurora.setAttribute('aria-hidden', 'true');
  aurora.innerHTML = '<i></i><i></i><i></i><i></i>';
  document.body.prepend(aurora);

  // water droplets that merge and separate behind the hero photo
  const photo = document.querySelector('.hero-image-wrapper');
  if (photo) {
    const goo = document.createElement('div');
    goo.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="lg-goo"><feGaussianBlur in="SourceGraphic" stdDeviation="12"/><feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11"/></filter></svg>';
    document.body.append(goo.firstChild);
    const drops = document.createElement('div');
    drops.className = 'lg-drops';
    drops.setAttribute('aria-hidden', 'true');
    drops.innerHTML = '<b class="core"></b>';
    // [size px, start x%, start y%, travel x, travel y, seconds]
    [[64, 16, 30, '-46px', '-30px', 7], [46, 84, 24, '40px', '-38px', 9], [56, 80, 78, '46px', '34px', 8],
     [34, 20, 80, '-34px', '40px', 6], [28, 50, 10, '10px', '-44px', 5]].forEach(d => {
      const b = document.createElement('b');
      b.style.cssText = `--s:${d[0]}px;left:${d[1]}%;top:${d[2]}%;--dx:${d[3]};--dy:${d[4]};--t:${d[5]}s`;
      drops.append(b);
    });
    photo.prepend(drops);
  }

  // liquid pill behind the active tab / menu item
  const GROUPS = admin ? ['.side nav'] : ['.nav-links', '.pub-tabs', '.activities-tabs'];
  const last = {};
  function place(box, key) {
    const on = box.querySelector('.active, .on');
    let pill = box.querySelector(':scope > .lg-pill');
    if (!on || !on.offsetWidth) { if (pill) pill.style.display = 'none'; return; }
    const b = box.getBoundingClientRect(), r = on.getBoundingClientRect();
    const pos = {
      left: r.left - b.left - box.clientLeft + box.scrollLeft, top: r.top - b.top - box.clientTop + box.scrollTop,
      w: r.width, h: r.height
    };
    pos.right = box.clientWidth - pos.left - pos.w;
    pos.bottom = box.clientHeight - pos.top - pos.h;
    const set = p => ['left', 'right', 'top', 'bottom'].forEach(k => { pill.style[k] = p[k] + 'px'; });
    if (!pill) {
      box.classList.add('lg-liquid');
      pill = document.createElement(box.tagName === 'UL' ? 'li' : 'span');
      pill.className = 'lg-pill';
      pill.setAttribute('aria-hidden', 'true');
      box.append(pill);
      if (last[key]) { set(last[key]); void pill.offsetWidth; }
    }
    pill.style.display = '';
    if (last[key]) pill.className = 'lg-pill ' + (pos.left >= last[key].left ? 'fwd' : 'back');
    set(pos);
    last[key] = pos;
  }
  let queued = false;
  function pills() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; GROUPS.forEach(s => { const el = document.querySelector(s); if (el) place(el, s); }); });
  }
  // the blue bar stays on the current item; the hovered item only gets a clear glass highlight
  const setHot = el => {
    const old = document.querySelector('.lg-hot');
    if (old === el) return;
    if (old) old.classList.remove('lg-hot');
    if (el) el.classList.add('lg-hot');
  };
  if (matchMedia('(hover: hover)').matches) {
    document.addEventListener('pointerover', e => {
      const item = e.target.closest && e.target.closest('a, button');
      setHot(item && item.closest(GROUPS.join(',')) ? item : null);
    });
    document.documentElement.addEventListener('pointerleave', () => setHot(null));
  }

  // only react to changes that can move the pill (not to every class change on the page)
  const GSEL = GROUPS.join(',');
  const hitsGroup = n => n.nodeType === 1 && (n.matches(GSEL) || !!n.querySelector(GSEL) || !!n.closest(GSEL));
  new MutationObserver(list => {
    const move = list.some(m => {
      const t = m.target;
      if (t.classList && t.classList.contains('lg-pill')) return false;
      if (m.type === 'attributes') return hitsGroup(t);
      return hitsGroup(t) || [...m.addedNodes].some(hitsGroup);
    });
    if (move) pills();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', pills);
  addEventListener('load', pills);
  if (document.fonts) document.fonts.ready.then(pills);
  setTimeout(pills, 900);
  pills();

  // light that follows the pointer across glass cards
  const CARDS = '.research-card,.pub-card,.timeline-card,.skill-category,.award-card,.cert-item,.ptc-card,.coauthor,.contact-link,.card,.sect';
  if (!calm && matchMedia('(hover: hover)').matches) {
    let moveEv = null;
    document.addEventListener('pointermove', e => {
      const first = !moveEv;
      moveEv = e;
      if (!first) return;
      requestAnimationFrame(() => {   // at most one repaint per frame
        const ev = moveEv; moveEv = null;
        const c = ev.target.closest && ev.target.closest(CARDS);
        if (!c) return;
        const r = c.getBoundingClientRect();
        c.style.setProperty('--mx', (ev.clientX - r.left) + 'px');
        c.style.setProperty('--my', (ev.clientY - r.top) + 'px');
      });
    }, { passive: true });
    document.addEventListener('pointerout', e => {
      const c = e.target.closest && e.target.closest(CARDS);
      if (c && !c.contains(e.relatedTarget)) { c.style.removeProperty('--mx'); c.style.removeProperty('--my'); }
    });
  }

  // water-drop ripple on press
  document.addEventListener('pointerdown', e => {
    const b = !calm && e.target.closest && e.target.closest('button,.btn,.social-link,.pub-link,.contact-link');
    if (!b || getComputedStyle(b).position === 'static') return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
    const s = document.createElement('span');
    s.className = 'lg-ripple';
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    b.append(s);
    setTimeout(() => s.remove(), 700);
  });
})();
