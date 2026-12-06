/* Which extra details each certificate section has. Used by the website (js/app.js)
   and by the admin panel, so both always agree. Add a section here to give it its own form. */
const SECTION_FIELDS = (function () {
  'use strict';
  const POSITIONS = ['1st place', '2nd place', '3rd place', 'Champion', 'Runner-up', 'Finalist', 'Special mention', 'Participant'];
  const ROLES = ['Participant', 'Presenter', 'Speaker', 'Organiser', 'Volunteer', 'Attendee'];
  const DURATIONS = ['1 year', '2 years', '3 years', '5 years', 'Lifetime'];
  const spec = {
    memberships: {
      medal: false, yearLabel: 'Member since (year)',
      fields: [
        { key: 'duration', label: 'Duration', icon: 'fa-hourglass-half', options: DURATIONS, placeholder: 'e.g. Lifetime, 1 year' },
        { key: 'organisation', label: 'Organisation', icon: 'fa-building', placeholder: 'Society or body that issued it' },
        { key: 'number', label: 'Membership number', icon: 'fa-hashtag', prefix: 'No. ', placeholder: 'Optional' }
      ]
    },
    awards: { medal: true, fields: [{ key: 'position', label: 'Position', icon: 'fa-trophy', options: POSITIONS }, { key: 'prize', label: 'Prize', icon: 'fa-gift', placeholder: 'e.g. Cash prize, trophy' }] },
    competitions: { medal: true, fields: [{ key: 'position', label: 'Position', icon: 'fa-trophy', options: POSITIONS }, { key: 'prize', label: 'Prize', icon: 'fa-gift', placeholder: 'e.g. Cash prize, trophy' }] },
    courses: { medal: false, fields: [{ key: 'duration', label: 'Duration', icon: 'fa-clock', placeholder: 'e.g. 40 hours, 6 weeks' }, { key: 'grade', label: 'Grade / score', icon: 'fa-star', placeholder: 'e.g. 92%, A+' }] },
    webCourses: { medal: false, fields: [{ key: 'duration', label: 'Duration', icon: 'fa-clock', placeholder: 'e.g. 40 hours, 6 weeks' }, { key: 'grade', label: 'Grade / score', icon: 'fa-star', placeholder: 'e.g. 92%, A+' }] },
    trainings: { medal: false, fields: [{ key: 'duration', label: 'Duration', icon: 'fa-clock', placeholder: 'e.g. 5 days, 40 hours' }, { key: 'grade', label: 'Grade / score', icon: 'fa-star', placeholder: 'e.g. 92%, A+' }] },
    conferences: { medal: false, fields: [{ key: 'role', label: 'Role', icon: 'fa-user-tag', options: ROLES }, { key: 'place', label: 'Place', icon: 'fa-location-dot', placeholder: 'City / venue' }] },
    workshops: { medal: false, fields: [{ key: 'role', label: 'Role', icon: 'fa-user-tag', options: ROLES }, { key: 'place', label: 'Place', icon: 'fa-location-dot', placeholder: 'City / venue' }] },
    webinars: { medal: false, fields: [{ key: 'role', label: 'Role', icon: 'fa-user-tag', options: ROLES }, { key: 'place', label: 'Organiser / platform', icon: 'fa-location-dot' }] },
    invitedTalks: { medal: false, fields: [{ key: 'role', label: 'Role', icon: 'fa-user-tag', options: ROLES }, { key: 'place', label: 'Place', icon: 'fa-location-dot', placeholder: 'City / venue' }] },
    bloodDonation: { medal: false, yearLabel: 'Year', fields: [{ key: 'place', label: 'Place / camp', icon: 'fa-location-dot', placeholder: 'Hospital, camp or organiser' }] }
  };
  const fallback = { medal: true, fields: [] };
  return {
    spec: key => spec[key] || fallback,
    keys: () => [...new Set(Object.values(spec).flatMap(s => s.fields.map(f => f.key)))],
    // small HTML chips shown under a title on the website (values are escaped)
    chips(key, item) {
      const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const out = this.spec(key).fields.filter(f => item[f.key]).map(f =>
        '<span class="cert-chip"><i class="fas ' + f.icon + '"></i> ' + esc((f.prefix || '') + item[f.key]) + '</span>');
      return out.length ? '<div class="cert-meta">' + out.join('') + '</div>' : '';
    }
  };
})();
