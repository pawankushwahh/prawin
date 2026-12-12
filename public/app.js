const $ = (id) => document.getElementById(id);
let all = [];
let shown = [];
let current = 0;
let settings = {};

const fmtDate = (d) =>
  d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short' }) : '';
const url = (s) => `url("/uploads/${s.file}")`;

function el(tag, props = {}, children = []) {
  const n = Object.assign(document.createElement(tag), props);
  for (const c of [].concat(children)) if (c) n.append(c);
  return n;
}

function contactLinks(message) {
  const links = [];
  const wa = (settings.whatsapp || '').replace(/\D/g, '');
  if (wa) links.push(el('a', { className: 'wa', href: `https://wa.me/${wa}?text=${encodeURIComponent(message)}`, target: '_blank', rel: 'noopener', textContent: 'WhatsApp' }));
  if (settings.instagram) links.push(el('a', { href: `https://instagram.com/${encodeURIComponent(settings.instagram)}`, target: '_blank', rel: 'noopener', textContent: 'Instagram' }));
  if (settings.email) links.push(el('a', { href: `mailto:${settings.email}?subject=${encodeURIComponent('Portrait order')}`, textContent: 'Email' }));
  return links;
}

async function init() {
  const res = await fetch('/api/site');
  if (!res.ok) throw new Error();
  const data = await res.json();
  settings = data.settings;
  all = data.sketches;
  const s = settings;

  document.title = `${s.name} | Hand-drawn portraits from your photos`;
  document.querySelectorAll('[data-name]').forEach((n) => (n.textContent = s.name));
  document.querySelectorAll('[data-turnaround]').forEach((n) => (n.textContent = s.turnaround));
  $('tagline').textContent = s.tagline;
  $('foot-copy').textContent = `© ${new Date().getFullYear()} ${s.name}. Please ask before using any drawing.`;

  // Pick pictures for each slot, avoiding repeats where possible
  const used = new Set();
  const pick = (pred) => {
    const x = all.find((d) => pred(d) && !used.has(d.id)) || all.find((d) => !used.has(d.id)) || all[0];
    if (x) used.add(x.id);
    return x;
  };
  const hero = pick((d) => /mountain|cabin|street/i.test(d.title) || d.category === 'Places');
  const portrait = pick((d) => d.featured || d.category === 'Portraits');
  const place = pick((d) => d.category === 'Places');
  if (hero) $('hero-img').src = `/uploads/${hero.file}`; else $('hero-art').hidden = true;
  if (portrait) $('feature-img').src = `/uploads/${portrait.file}`, $('feature-img').alt = portrait.title || ''; else $('feature-tile').hidden = true;
  const av = pick((d) => d.category === 'Portraits');
  document.querySelectorAll('[data-avatar]').forEach((n) => {
    if (av) n.style.backgroundImage = url(av); else n.textContent = (s.name || '?')[0].toUpperCase();
  });
  document.querySelectorAll('.step .shot').forEach((n, i) => {
    const d = pick(() => true) || all[i];
    if (d) n.style.backgroundImage = url(d);
  });
  if (place) $('story-img').style.backgroundImage = url(place); else $('story-img').hidden = true;

  // Commission status + note
  $('commission-status').textContent = s.commissionsOpen ? 'Taking orders now' : 'Orders are paused for now';
  $('commission-status').classList.toggle('closed', !s.commissionsOpen);
  $('commission-note').textContent = s.commissionsNote;

  // About
  if (s.location) $('location').textContent = `Based in ${s.location}`;
  const paras = (s.about || '').split(/\n\s*\n/).filter((p) => p.trim());
  $('about-text').replaceChildren(...(paras.length ? paras : ['A few words about the artist will appear here.']).map((t) => el('p', { textContent: t.trim() })));

  // Strip of recent drawings
  $('strip').replaceChildren(...all.slice(0, 10).map((d, i) => {
    const b = el('button', { type: 'button', ariaLabel: d.title || 'Open drawing' }, el('img', { src: `/uploads/${d.file}`, alt: d.title || '', loading: 'lazy' }));
    b.onclick = () => { shown = all; open(i); };
    return b;
  }));
  if (!all.length) document.querySelector('.strip').hidden = true;

  // Packages
  const sel = $('package-select');
  const packs = data.packages || [];
  $('packages').replaceChildren(...packs.map((p) => {
    const btn = el('a', { className: 'btn dark', href: '#order', textContent: 'Order this' });
    btn.onclick = () => { sel.value = p.name; };
    return el('article', { className: 'pack' }, [
      el('h3', { textContent: p.name }),
      p.size && el('span', { className: 'size', textContent: p.size }),
      p.price && el('span', { className: 'price', textContent: /^[\d.,\s]+$/.test(p.price) ? `₹${Number(p.price.replace(/[^\d.]/g, '')).toLocaleString('en-IN')}` : p.price }),
      p.description && el('p', { textContent: p.description }),
      btn,
    ]);
  }));
  if (!packs.length) $('prices').hidden = true;
  sel.replaceChildren(...[...packs.map((p) => p.name), 'Something else / not sure yet'].map((n) => el('option', { value: n, textContent: n })));

  // Contact links
  const hello = `Hi ${s.name}, I'd like to order a portrait.`;
  for (const id of ['quick-links', 'foot-links']) {
    const links = contactLinks(hello);
    $(id).replaceChildren(...links);
    if (!links.length && id === 'quick-links') $(id).hidden = true;
  }
  if (!contactLinks('').length) $('foot-links').replaceChildren(el('a', { href: '#order', textContent: 'Use the order form' }));

  if (!s.commissionsOpen) {
    $('order-btn').textContent = 'Send my enquiry';
    $('order-title').textContent = 'Get in touch';
  }

  // Filters + gallery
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
  $('work-count').textContent = all.length ? `${all.length} drawing${all.length > 1 ? 's' : ''}. Tap one to see it larger.` : '';
  const g = $('gallery');
  g.replaceChildren();
  $('empty').hidden = list.length > 0;
  list.forEach((s, i) => {
    const img = el('img', { src: `/uploads/${s.file}`, alt: s.title || 'Drawing', loading: i < 6 ? 'eager' : 'lazy', decoding: 'async' });
    const card = el('button', { type: 'button', className: 'sheet' }, [
      el('div', { className: 'frame' }, img),
      el('div', { className: 'caption' }, [el('span', { textContent: s.title }), el('small', { textContent: s.category || fmtDate(s.date) })]),
    ]);
    card.onclick = () => open(i);
    g.append(card);
  });
}

// Lightbox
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
$('v-order').onclick = () => $('viewer').close();
$('viewer').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') open(current - 1);
  if (e.key === 'ArrowRight') open(current + 1);
});
$('viewer').addEventListener('click', (e) => {
  if (e.target.classList.contains('viewer-art')) $('viewer').close();
});

// Floating order button: hidden while the hero or the form is on screen
const fab = $('fab');
const visible = new Set();
const io = new IntersectionObserver((entries) => {
  for (const e of entries) (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target));
  fab.classList.toggle('off', visible.size > 0);
}, { threshold: 0.15 });
io.observe(document.querySelector('.hero'));
io.observe($('order'));

// Order form
// Phones take big photos, and the host limits each request to about 6 MB, so shrink before sending.
async function shrink(file, maxSide, quality) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}
const form = $('order-form');
const input = form.elements.photos;
const drop = $('drop');
const MAX_FILES = 5, MAX_MB = 15;
let chosen = [];

function setFiles(list) {
  const msg = $('form-msg');
  msg.textContent = ''; msg.className = 'form-msg';
  const imgs = [...list].filter((f) => /^image\/(jpeg|png|webp|gif)$/.test(f.type));
  if (imgs.length < list.length) { msg.className = 'form-msg bad'; msg.textContent = 'Only JPG, PNG, WebP or GIF photos can be used.'; }
  const ok = imgs.filter((f) => f.size <= MAX_MB * 1048576);
  if (ok.length < imgs.length) { msg.className = 'form-msg bad'; msg.textContent = `Each photo must be under ${MAX_MB} MB.`; }
  chosen = ok.slice(0, MAX_FILES);
  if (ok.length > MAX_FILES) { msg.className = 'form-msg bad'; msg.textContent = `Up to ${MAX_FILES} photos. I kept the first ${MAX_FILES}.`; }
  const box = $('previews');
  box.replaceChildren(...chosen.map((f) => {
    const img = el('img', { src: URL.createObjectURL(f), alt: f.name });
    img.onload = () => URL.revokeObjectURL(img.src);
    return img;
  }));
  $('drop-text').innerHTML = chosen.length
    ? `<b>${chosen.length} photo${chosen.length > 1 ? 's' : ''} ready</b><br>Tap to choose different ones`
    : '<b>Add your photo</b><br>Drop it here, or tap to choose';
}
input.onchange = () => setFiles(input.files);
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => { e.preventDefault(); setFiles(e.dataTransfer.files); });

form.onsubmit = async (e) => {
  e.preventDefault();
  const msg = $('form-msg');
  const btn = $('order-btn');
  const bad = (t) => { msg.className = 'form-msg bad'; msg.textContent = t; };
  msg.className = 'form-msg'; msg.textContent = '';
  const f = form.elements;
  if (!f.name.value.trim()) return bad('Add your name.');
  if (!f.phone.value.trim() && !f.email.value.trim()) return bad('Add a phone number or an email so I can reach you.');
  if (f.email.value.trim() && !f.email.checkValidity()) return bad('That email address does not look right.');
  if (!chosen.length && !f.notes.value.trim()) return bad('Add a photo, or write a few words about what you need.');

  const fd = new FormData();
  for (const k of ['name', 'phone', 'email', 'deadline', 'notes', 'package', 'website']) fd.append(k, f[k].value);
  for (const p of chosen) fd.append('photos', await shrink(p, 1600, 0.82));
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Sending…';
  try {
    const res = await fetch('/api/orders', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The order did not send. Please try again.');
    $('ref').textContent = data.ref || '';
    $('thanks-links').replaceChildren(...contactLinks(`Hi ${settings.name}, I just sent an order on your website (ref ${data.ref}).`));
    form.reset(); setFiles([]);
    form.hidden = true;
    $('thanks').hidden = false;
    $('thanks').scrollIntoView({ block: 'center' });
  } catch (err) {
    bad(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
};
$('again').onclick = () => { $('thanks').hidden = true; form.hidden = false; };

init().catch(() => {
  $('empty').hidden = false;
  $('empty').textContent = 'The page could not load. Refresh to try again.';
});
