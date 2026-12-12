const $ = (id) => document.getElementById(id);
let all = [];
let shown = [];
let current = 0;

const fmtDate = (d) =>
  d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short' }) : '';

function el(tag, props = {}, children = []) {
  const n = Object.assign(document.createElement(tag), props);
  for (const c of [].concat(children)) if (c) n.append(c);
  return n;
}

async function init() {
  const res = await fetch('/api/site');
  if (!res.ok) throw new Error();
  const { settings: s, sketches } = await res.json();
  all = sketches;

  document.title = `${s.name}, drawings`;
  document.querySelectorAll('[data-name]').forEach((n) => (n.textContent = s.name));
  $('tagline').textContent = s.tagline;
  $('foot-copy').textContent = `© ${new Date().getFullYear()} ${s.name}. Please ask before using any drawing.`;
  if (s.location) $('hero-note').textContent = `Drawing in ${s.location}`;

  // Hero: the featured drawing, or the newest one
  const hero = all.find((x) => x.featured) || all[0];
  if (hero) {
    $('hero-art').hidden = false;
    $('hero-img').src = `/uploads/${hero.file}`;
    $('hero-img').alt = hero.title || 'Featured drawing';
    $('hero-caption').textContent = hero.title;
    $('hero-open').onclick = () => { shown = all; open(all.indexOf(hero)); };
  }

  // About
  if (s.location) { $('loc-row').hidden = false; $('location').textContent = s.location; }
  const paras = (s.about || '').split(/\n\s*\n/).filter((p) => p.trim());
  $('about-text').replaceChildren(
    ...(paras.length ? paras : ['A few words about the artist will appear here.']).map((t) => el('p', { textContent: t.trim() }))
  );

  // Commissions
  $('commission-status').textContent = s.commissionsOpen ? 'Taking commissions now' : 'Commissions are closed for now';
  $('commission-status').classList.toggle('closed', !s.commissionsOpen);
  $('commission-note').textContent = s.commissionsOpen
    ? s.commissionsNote
    : 'You can still send a message about buying a drawing or anything else.';
  if (!s.commissionsOpen) $('hero-commission').textContent = 'Get in touch';
  const links = [];
  if (s.email) links.push(el('a', { href: `mailto:${s.email}`, textContent: s.email }));
  if (s.instagram) links.push(el('a', { href: `https://instagram.com/${encodeURIComponent(s.instagram)}`, textContent: `Instagram @${s.instagram}`, rel: 'noopener', target: '_blank' }));
  $('contact-links').replaceChildren(...links.map((a) => el('li', {}, a)));

  // Filters
  const cats = [...new Set(all.map((x) => x.category).filter(Boolean))];
  if (cats.length > 1) {
    const f = $('filters');
    f.hidden = false;
    for (const c of ['All', ...cats]) {
      const b = el('button', { type: 'button', textContent: c });
      b.setAttribute('aria-pressed', c === 'All');
      b.onclick = () => {
        f.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
        render(c === 'All' ? all : all.filter((x) => x.category === c));
      };
      f.append(b);
    }
  }
  render(all);
}

function render(list) {
  shown = list;
  $('work-count').textContent = all.length ? `${all.length} drawing${all.length > 1 ? 's' : ''} so far` : '';
  const g = $('gallery');
  g.replaceChildren();
  $('empty').hidden = list.length > 0;
  list.forEach((s, i) => {
    const img = el('img', { src: `/uploads/${s.file}`, alt: s.title || 'Drawing', loading: i < 6 ? 'eager' : 'lazy', decoding: 'async' });
    const card = el('button', { type: 'button', className: 'sheet' }, [
      el('div', { className: 'frame' }, img),
      el('div', { className: 'caption' }, [el('span', { textContent: s.title }), el('small', { textContent: fmtDate(s.date) })]),
    ]);
    card.onclick = () => open(i);
    g.append(card);
  });
}

function open(i) {
  current = (i + shown.length) % shown.length;
  const s = shown[current];
  $('v-img').src = `/uploads/${s.file}`;
  $('v-img').alt = s.title || 'Drawing';
  $('v-title').textContent = s.title;
  $('v-meta').textContent = [s.medium, s.category, fmtDate(s.date)].filter(Boolean).join(', ');
  $('v-desc').textContent = s.description;
  $('v-credit').textContent = s.credit;
  $('v-prev').hidden = $('v-next').hidden = shown.length < 2;
  if (!$('viewer').open) $('viewer').showModal();
}

$('v-close').onclick = () => $('viewer').close();
$('v-prev').onclick = () => open(current - 1);
$('v-next').onclick = () => open(current + 1);
$('viewer').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') open(current - 1);
  if (e.key === 'ArrowRight') open(current + 1);
});
$('viewer').addEventListener('click', (e) => {
  if (e.target.classList.contains('viewer-art')) $('viewer').close();
});

// Border under the top bar once the page scrolls
const bar = document.querySelector('.topbar');
addEventListener('scroll', () => bar.classList.toggle('scrolled', scrollY > 8), { passive: true });

// Contact form
$('contact-form').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $('form-msg');
  const btn = f.querySelector('button[type=submit]');
  msg.className = 'form-msg';
  msg.textContent = '';
  if (!f.elements.name.value.trim() || !f.elements.message.value.trim()) {
    msg.className = 'form-msg bad';
    msg.textContent = 'Add your name and a message.';
    return;
  }
  if (!f.elements.email.checkValidity() || !f.elements.email.value) {
    msg.className = 'form-msg bad';
    msg.textContent = 'Enter an email address so I can reply.';
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Sending…';
  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(f))),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The message did not send. Try again.');
    f.reset();
    msg.className = 'form-msg good';
    msg.textContent = 'Message sent. You will get a reply by email.';
  } catch (err) {
    msg.className = 'form-msg bad';
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send message';
  }
};

init().catch(() => {
  $('empty').hidden = false;
  $('empty').textContent = 'The drawings could not load. Refresh the page to try again.';
});
