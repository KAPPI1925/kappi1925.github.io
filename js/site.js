/* Applies data/site.js: hero publication count, hidden / reordered sections,
   accent colour and profile photo. */
(function () {
  'use strict';
  if (typeof SITE === 'undefined') return;
  const first = document.querySelector('.hero-stats .stat-number');
  if (first && Number.isFinite(Number(SITE.heroPublications)) && SITE.heroPublications !== '') first.dataset.target = Number(SITE.heroPublications);

  const sec = id => document.getElementById(id);
  const link = id => document.querySelector('.nav-links a[data-section="' + id + '"]');
  const order = (SITE.order || []).filter(sec);
  if (order.length) {
    const contact = sec('contact');
    order.filter(id => id !== 'contact').forEach(id => contact.parentNode.insertBefore(sec(id), contact));
    const list = document.querySelector('.nav-links');
    order.concat('contact').forEach(id => { const a = link(id); if (a && list) list.append(a.parentElement); });
  }
  (SITE.hidden || []).forEach(id => {
    if (sec(id)) sec(id).style.display = 'none';
    const a = link(id); if (a) a.parentElement.remove();
  });
  if (/^#[0-9a-f]{6}$/i.test(SITE.accent || '')) {
    const st = document.createElement('style');
    st.textContent = ':root, :root[data-theme] { --accent: ' + SITE.accent + '; --accent-light: ' + SITE.accent + '; --accent-glow: ' + SITE.accent + '4d; }';
    document.head.append(st);
  }
  if (SITE.photo) document.querySelectorAll('.hero-image, .logo-avatar').forEach(i => { i.src = SITE.photo.startsWith('blob:') ? SITE.photo : encodeURI(SITE.photo); });
})();
