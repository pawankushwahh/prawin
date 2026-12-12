const $ = (id) => document.getElementById(id);
let sketches = [];
let toastTimer;

function toast(msg, bad = false) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('bad', bad);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.endsWith('/login')) showLogin();
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// ---------- auth ----------
function showLogin() {
  $('dash').hidden = true;
  $('login').hidden = false;
}
async function showDash() {
  $('login').hidden = true;
  $('dash').hidden = false;
  const data = await api('/api/admin/sketches');
  sketches = data.sketches;
  fillSettings(data.settings);
  renderList();
  loadMessages();
  loadOrders();
}

$('login-form').onsubmit = async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  try {
    await api('/api/login', json('POST', { password: e.target.password.value }));
    e.target.reset();
    showDash();
  } catch (err) {
    $('login-error').textContent = err.message;
  }
};
$('logout').onclick = async () => {
  await api('/api/logout', { method: 'POST' });
  showLogin();
};

// ---------- upload ----------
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
const uploadForm = $('upload-form');
const fileInput = uploadForm.images;
const drop = $('drop');

function showPreviews() {
  const box = $('previews');
  box.replaceChildren();
  const files = [...fileInput.files];
  $('drop-text').textContent = files.length
    ? `${files.length} image${files.length > 1 ? 's' : ''} ready to upload. Click to choose different ones.`
    : 'Drop images here, or click to choose. You can pick several at once.';
  for (const f of files) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(f);
    img.alt = f.name;
    img.onload = () => URL.revokeObjectURL(img.src);
    box.append(img);
  }
}
fileInput.onchange = showPreviews;
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  fileInput.files = e.dataTransfer.files;
  showPreviews();
});

uploadForm.onsubmit = async (e) => {
  e.preventDefault();
  const btn = $('upload-btn');
  btn.disabled = true;
  btn.textContent = 'Uploading…';
  try {
    // Shrink, then send in batches of about 4 MB to stay under the host's request limit.
    const files = await Promise.all([...fileInput.files].map((f) => shrink(f, 2400, 0.88)));
    const batches = [];
    let cur = [], size = 0;
    for (const f of files) {
      if (cur.length && size + f.size > 4e6) { batches.push(cur); cur = []; size = 0; }
      cur.push(f); size += f.size;
    }
    if (cur.length) batches.push(cur);
    const added = [];
    for (const batch of batches) {
      const fd = new FormData(uploadForm);
      fd.delete('images');
      batch.forEach((f) => fd.append('images', f));
      const data = await api('/api/admin/sketches', { method: 'POST', body: fd });
      added.push(...data.sketches);
    }
    const data = { sketches: added };
    sketches.unshift(...data.sketches);
    renderList();
    uploadForm.reset();
    showPreviews();
    toast(`Uploaded ${data.sketches.length} sketch${data.sketches.length > 1 ? 'es' : ''}`);
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Upload';
  }
};

// ---------- list ----------
const FIELDS = ['title', 'medium', 'category', 'date', 'description', 'credit'];
function renderList() {
  const list = $('list');
  list.replaceChildren();
  $('count').textContent = sketches.length ? `(${sketches.length})` : '';
  $('list-empty').hidden = sketches.length > 0;

  const cats = [...new Set(sketches.map((s) => s.category).filter(Boolean))];
  $('cat-list').replaceChildren(...cats.map((c) => Object.assign(document.createElement('option'), { value: c })));

  sketches.forEach((s, i) => {
    const li = $('row-tpl').content.firstElementChild.cloneNode(true);
    const f = li.querySelector('form');
    li.classList.toggle('is-hidden', !!s.hidden);
    li.querySelector('img').src = `/uploads/${s.file}`;
    li.querySelector('img').alt = s.title;
    for (const k of FIELDS) f.elements[k].value = s[k] || '';
    f.elements.hidden.checked = !!s.hidden;
    f.elements.featured.checked = !!s.featured;
    li.querySelector('[data-act=up]').disabled = i === 0;
    li.querySelector('[data-act=down]').disabled = i === sketches.length - 1;

    f.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const body = Object.fromEntries(FIELDS.map((k) => [k, f.elements[k].value]));
        body.hidden = f.elements.hidden.checked;
        body.featured = f.elements.featured.checked;
        const { sketch } = await api(`/api/admin/sketches/${s.id}`, json('PATCH', body));
        if (sketch.featured) sketches.forEach((x) => (x.featured = false));
        Object.assign(s, sketch);
        renderList();
        toast('Saved');
      } catch (err) { toast(err.message, true); }
    };

    li.querySelector('[data-act=delete]').onclick = async () => {
      if (!confirm(`Delete "${s.title || 'this sketch'}"? The image file is removed too, and this can't be undone.`)) return;
      try {
        await api(`/api/admin/sketches/${s.id}`, { method: 'DELETE' });
        sketches = sketches.filter((x) => x.id !== s.id);
        renderList();
        toast('Deleted');
      } catch (err) { toast(err.message, true); }
    };

    li.querySelector('[data-act=replace]').onchange = async (e) => {
      const fd = new FormData();
      fd.append('image', await shrink(e.target.files[0], 2400, 0.88));
      try {
        const { sketch } = await api(`/api/admin/sketches/${s.id}/image`, { method: 'PUT', body: fd });
        Object.assign(s, sketch);
        renderList();
        toast('Image replaced');
      } catch (err) { toast(err.message, true); }
    };

    const move = async (dir) => {
      const j = i + dir;
      [sketches[i], sketches[j]] = [sketches[j], sketches[i]];
      renderList();
      list.children[j]?.querySelector(`[data-act=${dir < 0 ? 'up' : 'down'}]`)?.focus();
      try { await api('/api/admin/order', json('PUT', { ids: sketches.map((x) => x.id) })); }
      catch (err) { toast(err.message, true); }
    };
    li.querySelector('[data-act=up]').onclick = () => move(-1);
    li.querySelector('[data-act=down]').onclick = () => move(1);

    list.append(li);
  });
}

// ---------- settings ----------
const SETTINGS = ['name', 'location', 'email', 'instagram', 'whatsapp', 'turnaround', 'tagline', 'packagesText', 'about', 'commissionsNote'];
function fillSettings(s) {
  const f = $('settings-form');
  for (const k of SETTINGS) f.elements[k].value = s[k] || '';
  f.elements.commissionsOpen.checked = !!s.commissionsOpen;
}
$('settings-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const f = e.target;
    const body = Object.fromEntries(SETTINGS.map((k) => [k, f.elements[k].value]));
    body.commissionsOpen = f.elements.commissionsOpen.checked;
    const { settings } = await api('/api/admin/settings', json('PUT', body));
    fillSettings(settings);
    toast('Site details saved');
  } catch (err) { toast(err.message, true); }
};

// ---------- messages ----------
async function loadMessages() {
  const { messages } = await api('/api/admin/messages');
  const box = $('msgs');
  box.replaceChildren();
  const unread = messages.filter((m) => !m.read).length;
  $('msg-count').textContent = messages.length ? `(${unread} new)` : '';
  $('msgs-empty').hidden = messages.length > 0;
  for (const m of messages) {
    const li = document.createElement('li');
    li.className = 'msg' + (m.read ? ' read' : '');
    const head = document.createElement('div');
    head.className = 'msg-head';
    const who = document.createElement('strong');
    who.textContent = m.name;
    const mail = document.createElement('a');
    mail.href = `mailto:${m.email}?subject=${encodeURIComponent('Re: ' + (m.kind || 'your message'))}`;
    mail.textContent = m.email;
    const when = document.createElement('span');
    when.className = 'msg-meta';
    when.textContent = `${m.kind ? m.kind + ', ' : ''}${new Date(m.createdAt).toLocaleString()}`;
    head.append(who, mail, when);
    const body = document.createElement('p');
    body.textContent = m.message;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'ghost';
    toggle.textContent = m.read ? 'Mark as new' : 'Mark as read';
    toggle.onclick = async () => {
      try { await api(`/api/admin/messages/${m.id}`, json('PATCH', { read: !m.read })); loadMessages(); }
      catch (err) { toast(err.message, true); }
    };
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'danger';
    del.textContent = 'Delete';
    del.onclick = async () => {
      if (!confirm(`Delete the message from ${m.name}?`)) return;
      try { await api(`/api/admin/messages/${m.id}`, { method: 'DELETE' }); loadMessages(); toast('Message deleted'); }
      catch (err) { toast(err.message, true); }
    };
    actions.append(toggle, del);
    li.append(head, body, actions);
    box.append(li);
  }
}

// ---------- orders ----------
const STATUSES = ['new', 'in progress', 'delivered', 'cancelled'];
async function loadOrders() {
  const { orders } = await api('/api/admin/orders');
  const box = $('orders');
  box.replaceChildren();
  const fresh = orders.filter((o) => o.status === 'new').length;
  $('order-count').textContent = orders.length ? `(${fresh} new)` : '';
  $('orders-empty').hidden = orders.length > 0;
  for (const o of orders) {
    const li = document.createElement('li');
    li.className = 'msg' + (o.status === 'delivered' || o.status === 'cancelled' ? ' read' : '');
    const head = document.createElement('div');
    head.className = 'msg-head';
    const who = document.createElement('strong');
    who.textContent = `${o.name} · #${o.ref}`;
    head.append(who);
    const phone = o.phone.replace(/[^\d+]/g, '');
    if (o.phone) {
      const wa = document.createElement('a');
      wa.href = `https://wa.me/${phone.replace(/\D/g, '')}`;
      wa.target = '_blank'; wa.rel = 'noopener';
      wa.textContent = o.phone + ' (WhatsApp)';
      head.append(wa);
    }
    if (o.email) {
      const mail = document.createElement('a');
      mail.href = `mailto:${o.email}?subject=${encodeURIComponent('Your portrait order #' + o.ref)}`;
      mail.textContent = o.email;
      head.append(mail);
    }
    const when = document.createElement('span');
    when.className = 'msg-meta';
    when.textContent = new Date(o.createdAt).toLocaleString();
    head.append(when);

    const meta = document.createElement('p');
    meta.textContent = [o.package, o.deadline && `needed by ${o.deadline}`].filter(Boolean).join(' · ');
    meta.style.fontWeight = '600';
    li.append(head, meta);
    if (o.notes) { const n = document.createElement('p'); n.textContent = o.notes; li.append(n); }

    if (o.photos.length) {
      const ph = document.createElement('div');
      ph.className = 'previews';
      for (const f of o.photos) {
        const a = document.createElement('a');
        a.href = `/api/admin/order-photos/${f}`;
        a.target = '_blank';
        a.title = 'Open full size';
        const img = document.createElement('img');
        img.src = a.href;
        img.alt = 'Customer photo';
        img.style.width = img.style.height = '110px';
        a.append(img);
        ph.append(a);
      }
      li.append(ph);
    }

    const actions = document.createElement('div');
    actions.className = 'actions';
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', 'Order status');
    sel.style.cssText = 'padding:.45rem;border-radius:6px;border:1px solid var(--smudge);background:var(--sheet)';
    for (const s of STATUSES) sel.append(Object.assign(document.createElement('option'), { value: s, textContent: s, selected: s === o.status }));
    sel.onchange = async () => {
      try { await api(`/api/admin/orders/${o.id}`, json('PATCH', { status: sel.value })); loadOrders(); toast('Status updated'); }
      catch (err) { toast(err.message, true); }
    };
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'danger'; del.textContent = 'Delete';
    del.onclick = async () => {
      if (!confirm(`Delete order #${o.ref} from ${o.name}? Their photos are deleted too.`)) return;
      try { await api(`/api/admin/orders/${o.id}`, { method: 'DELETE' }); loadOrders(); toast('Order deleted'); }
      catch (err) { toast(err.message, true); }
    };
    actions.append(sel, del);
    li.append(actions);
    box.append(li);
  }
}

// ---------- start ----------
api('/api/me').then(({ admin }) => (admin ? showDash() : showLogin())).catch(showLogin);
