// Sketchbook — a small portfolio site with an admin panel.
// Data lives in a Supabase Postgres table, images in Supabase Storage.

const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const UPLOAD_BUCKET = 'uploads'; // gallery images: public
const ORDER_BUCKET = 'order-photos'; // customer photos: private, never served publicly
const SESSION_DAYS = 14;

if (!ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD is not set. Copy .env.example to .env and choose a password.');
  process.exit(1);
}

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('SUPABASE_URL and SUPABASE_SERVICE_KEY are not set. See .env.example.');
  process.exit(1);
}

// ---------- Supabase (plain fetch, no extra dependencies) ----------
function sb(pathname, opts = {}) {
  return fetch(SUPABASE_URL + pathname, {
    ...opts,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, ...opts.headers },
  });
}
async function sbCheck(r, what) {
  if (!r.ok) throw new Error(`Supabase ${what} failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  return r;
}
async function putFile(bucket, name, buffer, type) {
  await sbCheck(await sb(`/storage/v1/object/${bucket}/${name}`, { method: 'POST', headers: { 'Content-Type': type, 'x-upsert': 'true' }, body: buffer }), 'upload');
}
async function removeFile(bucket, name) {
  try { await sb(`/storage/v1/object/${bucket}/${name}`, { method: 'DELETE' }); } catch (e) { console.error(e.message); }
}
async function ensureBuckets() {
  for (const [id, pub] of [[UPLOAD_BUCKET, true], [ORDER_BUCKET, false]]) {
    const r = await sb('/storage/v1/bucket', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, name: id, public: pub }) });
    if (!r.ok && r.status !== 400 && r.status !== 409) await sbCheck(r, `create bucket ${id}`);
  }
}

// ---------- store: one JSON document in the `store` table ----------
const DEFAULT_DB = {
  settings: {
    name: 'Praveen',
    tagline: 'Pencil, charcoal and ink — drawn from life and from memory.',
    about: '',
    location: '',
    email: '',
    instagram: '',
    commissionsOpen: true,
    commissionsNote: 'Portraits of people and pets, drawn from your photos. Tell me who or what you would like drawn, the size you have in mind, and when you need it.',
    whatsapp: '',
    turnaround: 'about 7 to 10 days',
    packagesText: [
      'Pencil portrait | A5, one person | 1499 | Graphite on quality paper, drawn from your photo.',
      'Detailed portrait | A4, one or two people | 2499 | More tone and detail. Great for gifts.',
      'Pet portrait | A4, one pet | 1999 | Fur, eyes and character, drawn from your best photo.',
      'Family piece | A3, up to four people | 4499 | A larger drawing for a group or a couple.',
    ].join('\n'),
  },
  sketches: [],
  messages: [],
  orders: [],
};
const SETTING_LIMITS = { name: 60, tagline: 200, about: 3000, location: 80, email: 120, instagram: 60, commissionsNote: 600, whatsapp: 20, turnaround: 80, packagesText: 2000 };

// "Name | Size | Price | Description" per line
function parsePackages(text) {
  return String(text || '')
    .split('\n')
    .map((l) => l.split('|').map((x) => x.trim()))
    .filter((p) => p[0])
    .slice(0, 8)
    .map(([name, size = '', price = '', description = '']) => ({ name, size, price, description }));
}

async function loadDb() {
  const r = await sbCheck(await sb('/rest/v1/store?id=eq.1&select=data'), 'read (did you run supabase.sql?)');
  const rows = await r.json();
  if (!rows.length) return structuredClone(DEFAULT_DB);
  const d = rows[0].data;
  return { settings: { ...DEFAULT_DB.settings, ...d.settings }, sketches: d.sketches || [], messages: d.messages || [], orders: d.orders || [] };
}
let db = structuredClone(DEFAULT_DB);

// Saves run one after another so an older write can never land after a newer one.
let saving = Promise.resolve();
function saveDb() {
  const run = async () => {
    await sbCheck(await sb('/rest/v1/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ id: 1, data: db }),
    }), 'save');
  };
  saving = saving.then(run, run);
  return saving;
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function cleanSketchFields(body) {
  const out = {};
  if ('title' in body) out.title = str(body.title, 120);
  if ('description' in body) out.description = str(body.description, 2000);
  if ('medium' in body) out.medium = str(body.medium, 80);
  if ('category' in body) out.category = str(body.category, 40);
  if ('date' in body) out.date = /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : '';
  if ('credit' in body) out.credit = str(body.credit, 160);
  if ('hidden' in body) out.hidden = body.hidden === true || body.hidden === 'true';
  if ('featured' in body) out.featured = body.featured === true || body.featured === 'true';
  return out;
}

// ---------- sessions (signed cookie) ----------
function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
}
function makeToken() {
  const expires = Date.now() + SESSION_DAYS * 864e5;
  const payload = `admin.${expires}`;
  return `${payload}.${sign(payload)}`;
}
function verifyToken(token) {
  if (!token) return false;
  const i = token.lastIndexOf('.');
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expected = sign(payload);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(payload.split('.')[1]) > Date.now();
}
function getCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
function requireAdmin(req, res, next) {
  if (verifyToken(getCookie(req, 'sb_session'))) return next();
  res.status(401).json({ error: 'Sign in to the admin panel first.' });
}

// Simple login throttle: 8 attempts per 15 minutes per IP.
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60e3);
  attempts.set(ip, list);
  return list.length >= 8;
}

// ---------- uploads ----------
const MIME_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const imageFilter = (what) => (_req, file, cb) => {
  if (MIME_EXT[file.mimetype]) cb(null, true);
  else cb(new Error(`Only JPG, PNG, WebP or GIF ${what} can be uploaded.`));
};
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 30 }, fileFilter: imageFilter('images') });
const orderUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 5 }, fileFilter: imageFilter('photos') });
const newName = (file) => crypto.randomBytes(12).toString('hex') + MIME_EXT[file.mimetype];
// Store each file and give it its generated name.
async function storeFiles(bucket, files) {
  for (const f of files) f.filename = newName(f);
  await Promise.all(files.map((f) => putFile(bucket, f.filename, f.buffer, f.mimetype)));
}

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind the host's proxy: real client IP and https cookies
app.use(express.json({ limit: '100kb' }));
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  next();
});
// Gallery images live in the public bucket; keep the old /uploads/<file> URLs working.
app.get('/uploads/:file', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400');
  res.redirect(302, `${SUPABASE_URL}/storage/v1/object/public/${UPLOAD_BUCKET}/${encodeURIComponent(path.basename(req.params.file))}`);
});
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// On Netlify each request may land on a different instance, so reload the data first.
let bucketsReady;
if (process.env.SERVERLESS) {
  app.use('/api', wrap(async (_req, _res, next) => {
    bucketsReady ||= ensureBuckets().catch((e) => { bucketsReady = null; throw e; });
    await bucketsReady;
    db = await loadDb();
    next();
  }));
}

// Health check. Touches the database, which counts as activity so the Supabase project is not paused.
// Point a free uptime monitor (every 5 minutes) at this to also keep the host awake.
app.get('/api/health', wrap(async (_req, res) => {
  await sbCheck(await sb('/rest/v1/store?id=eq.1&select=id'), 'health');
  res.json({ ok: true });
}));

// Public API
app.get('/api/site', (_req, res) => {
  res.json({
    settings: { ...db.settings, packagesText: undefined },
    packages: parsePackages(db.settings.packagesText),
    sketches: db.sketches.filter((s) => !s.hidden),
  });
});

// Auth
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  if (tooManyAttempts(ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const given = Buffer.from(String(req.body.password || ''));
  const real = Buffer.from(ADMIN_PASSWORD);
  const ok = given.length === real.length && crypto.timingSafeEqual(given, real);
  if (!ok) {
    attempts.get(ip).push(Date.now());
    return res.status(401).json({ error: 'That password is not right.' });
  }
  attempts.delete(ip);
  res.cookie('sb_session', makeToken(), {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure,
    maxAge: SESSION_DAYS * 864e5,
  });
  res.json({ ok: true });
});
app.post('/api/logout', (_req, res) => {
  res.clearCookie('sb_session');
  res.json({ ok: true });
});
app.get('/api/me', (req, res) => res.json({ admin: verifyToken(getCookie(req, 'sb_session')) }));

// Admin API
app.get('/api/admin/sketches', requireAdmin, (_req, res) => res.json({ sketches: db.sketches, settings: db.settings }));

app.post('/api/admin/sketches', requireAdmin, upload.array('images', 30), wrap(async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one image to upload.' });
  await storeFiles(UPLOAD_BUCKET, req.files);
  const fields = cleanSketchFields(req.body);
  const created = req.files.map((f, i) => ({
    id: crypto.randomUUID(),
    file: f.filename,
    title: fields.title
      ? req.files.length > 1 ? `${fields.title} ${i + 1}` : fields.title
      : path.parse(f.originalname).name.replace(/[-_]+/g, ' ').slice(0, 120),
    description: fields.description || '',
    medium: fields.medium || '',
    category: fields.category || '',
    date: fields.date || new Date().toISOString().slice(0, 10),
    credit: fields.credit || '',
    hidden: false,
    featured: false,
    createdAt: new Date().toISOString(),
  }));
  db.sketches.unshift(...created);
  await saveDb();
  res.status(201).json({ sketches: created });
}));

app.patch('/api/admin/sketches/:id', requireAdmin, wrap(async (req, res) => {
  const s = db.sketches.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'That sketch no longer exists.' });
  const fields = cleanSketchFields(req.body);
  if (fields.featured) db.sketches.forEach((x) => (x.featured = false));
  Object.assign(s, fields);
  await saveDb();
  res.json({ sketch: s });
}));

app.put('/api/admin/sketches/:id/image', requireAdmin, upload.single('image'), wrap(async (req, res) => {
  const s = db.sketches.find((x) => x.id === req.params.id);
  if (!req.file) return res.status(400).json({ error: 'Choose an image.' });
  if (!s) return res.status(404).json({ error: 'That sketch no longer exists.' });
  await storeFiles(UPLOAD_BUCKET, [req.file]);
  const old = s.file;
  s.file = req.file.filename;
  await saveDb();
  removeFile(UPLOAD_BUCKET, old);
  res.json({ sketch: s });
}));

app.delete('/api/admin/sketches/:id', requireAdmin, wrap(async (req, res) => {
  const i = db.sketches.findIndex((x) => x.id === req.params.id);
  if (i === -1) return res.status(404).json({ error: 'That sketch no longer exists.' });
  const [s] = db.sketches.splice(i, 1);
  await saveDb();
  removeFile(UPLOAD_BUCKET, s.file);
  res.json({ ok: true });
}));

app.put('/api/admin/order', requireAdmin, wrap(async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
  const byId = new Map(db.sketches.map((s) => [s.id, s]));
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  const rest = db.sketches.filter((s) => !ids.includes(s.id));
  db.sketches = [...ordered, ...rest];
  await saveDb();
  res.json({ ok: true });
}));

app.put('/api/admin/settings', requireAdmin, wrap(async (req, res) => {
  const next = { commissionsOpen: req.body.commissionsOpen === true };
  for (const [k, max] of Object.entries(SETTING_LIMITS)) next[k] = str(req.body[k], max);
  next.name ||= db.settings.name;
  next.instagram = next.instagram.replace(/^@/, '');
  db.settings = next;
  await saveDb();
  res.json({ settings: db.settings });
}));

// Messages from the contact form
const sent = new Map();
app.post('/api/messages', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot field: bots fill it, people never see it
  const now = Date.now();
  const recent = (sent.get(req.ip) || []).filter((t) => now - t < 60 * 60e3);
  if (recent.length >= 5) return res.status(429).json({ error: 'You have sent several messages already. Try again in an hour.' });
  const msg = {
    id: crypto.randomUUID(),
    name: str(b.name, 80),
    email: str(b.email, 120),
    kind: str(b.kind, 40),
    message: str(b.message, 3000),
    read: false,
    createdAt: new Date().toISOString(),
  };
  if (!msg.name || !msg.message) return res.status(400).json({ error: 'Add your name and a message.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(msg.email)) return res.status(400).json({ error: 'Enter an email address so I can reply.' });
  recent.push(now);
  sent.set(req.ip, recent);
  db.messages.unshift(msg);
  db.messages = db.messages.slice(0, 500);
  await saveDb();
  res.status(201).json({ ok: true });
}));
app.get('/api/admin/messages', requireAdmin, (_req, res) => res.json({ messages: db.messages }));
app.patch('/api/admin/messages/:id', requireAdmin, wrap(async (req, res) => {
  const m = db.messages.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'That message no longer exists.' });
  m.read = req.body.read === true;
  await saveDb();
  res.json({ message: m });
}));
app.delete('/api/admin/messages/:id', requireAdmin, wrap(async (req, res) => {
  db.messages = db.messages.filter((x) => x.id !== req.params.id);
  await saveDb();
  res.json({ ok: true });
}));

// Orders: customers send photos and details; only the admin can see them.
const ordersSent = new Map();
const STATUSES = ['new', 'in progress', 'delivered', 'cancelled'];
app.post('/api/orders', orderUpload.array('photos', 5), wrap(async (req, res) => {
  const files = req.files || [];
  const drop = () => {};
  const b = req.body || {};
  if (b.website) { drop(); return res.json({ ok: true }); } // honeypot
  const now = Date.now();
  const recent = (ordersSent.get(req.ip) || []).filter((t) => now - t < 60 * 60e3);
  if (recent.length >= 5) { drop(); return res.status(429).json({ error: 'You have sent several orders already. Try again in an hour.' }); }
  const order = {
    id: crypto.randomUUID(),
    ref: crypto.randomBytes(3).toString('hex').toUpperCase(),
    name: str(b.name, 80),
    phone: str(b.phone, 30),
    email: str(b.email, 120),
    package: str(b.package, 80),
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(b.deadline) ? b.deadline : '',
    notes: str(b.notes, 3000),
    photos: [],
    status: 'new',
    createdAt: new Date().toISOString(),
  };
  const fail = (m) => { drop(); return res.status(400).json({ error: m }); };
  if (!order.name) return fail('Add your name.');
  if (!order.phone && !order.email) return fail('Add a phone number or an email so I can reach you.');
  if (order.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email)) return fail('That email address does not look right.');
  if (!files.length && !order.notes) return fail('Add a photo, or write a few words about what you need.');
  await storeFiles(ORDER_BUCKET, files);
  order.photos = files.map((f) => f.filename);
  recent.push(now);
  ordersSent.set(req.ip, recent);
  db.orders.unshift(order);
  await saveDb();
  res.status(201).json({ ok: true, ref: order.ref });
}));
app.get('/api/admin/orders', requireAdmin, (_req, res) => res.json({ orders: db.orders }));
app.get('/api/admin/order-photos/:file', requireAdmin, wrap(async (req, res) => {
  const file = path.basename(req.params.file);
  if (!db.orders.some((o) => o.photos.includes(file))) return res.status(404).end();
  const r = await sb(`/storage/v1/object/${ORDER_BUCKET}/${encodeURIComponent(file)}`);
  if (!r.ok) return res.status(404).end();
  res.set('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
  res.set('Cache-Control', 'private, max-age=3600');
  res.send(Buffer.from(await r.arrayBuffer()));
}));
app.patch('/api/admin/orders/:id', requireAdmin, wrap(async (req, res) => {
  const o = db.orders.find((x) => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'That order no longer exists.' });
  if (STATUSES.includes(req.body.status)) o.status = req.body.status;
  await saveDb();
  res.json({ order: o });
}));
app.delete('/api/admin/orders/:id', requireAdmin, wrap(async (req, res) => {
  const i = db.orders.findIndex((x) => x.id === req.params.id);
  if (i === -1) return res.status(404).json({ error: 'That order no longer exists.' });
  const [o] = db.orders.splice(i, 1);
  await saveDb();
  o.photos.forEach((f) => removeFile(ORDER_BUCKET, f));
  res.json({ ok: true });
}));

// Errors (including upload errors) come back as JSON with a readable message.
app.use((err, _req, res, _next) => {
  const msg =
    err.code === 'LIMIT_FILE_SIZE' ? 'Each photo must be under 15 MB.' : err.message || 'Something went wrong on the server.';
  res.status(err instanceof multer.MulterError || /image|photo/i.test(msg) ? 400 : 500).json({ error: msg });
});

module.exports = { app };

if (require.main === module) {
  (async () => {
    await ensureBuckets();
    db = await loadDb();
    app.listen(PORT, () => {
      console.log(`Sketchbook running at http://localhost:${PORT}`);
      console.log(`Admin panel at       http://localhost:${PORT}/admin`);
    });
  })().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
