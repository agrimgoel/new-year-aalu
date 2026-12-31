const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const Redis = require('ioredis');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const { SUPABASE_URL, SUPABASE_KEY, ADMIN_PASSWORD, REDIS_URL, PORT = 3000 } = process.env;
if (!SUPABASE_URL || !SUPABASE_KEY || !ADMIN_PASSWORD) throw new Error('Set SUPABASE_URL, SUPABASE_KEY, ADMIN_PASSWORD');

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const redis = REDIS_URL ? new Redis(REDIS_URL, { maxRetriesPerRequest: 1 }) : null;
redis?.on('error', e => console.log('Redis:', e.message));
const bucket = db.storage.from('love');
const upload = multer({ dest: '/tmp' });
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const ok = r => { if (r.error) throw r.error; return r.data; };
const clear = () => redis?.del('content').catch(() => {});

app.get('/api/content', async (req, res) => {
  const hit = await redis?.get('content').catch(() => null);
  if (hit) return res.type('json').send(hit);
  const s = ok(await db.from('settings').select('data').eq('id', 1).maybeSingle());
  const photos = ok(await db.from('photos').select('*').order('id'));
  const body = JSON.stringify({ settings: s?.data || {}, photos });
  await redis?.set('content', body, 'EX', 3600).catch(() => {});
  res.type('json').send(body);
});

const fails = new Map();
const hash = s => crypto.createHash('sha256').update(String(s)).digest();
function admin(req, res, next) {
  const f = fails.get(req.ip) || { n: 0, t: Date.now() };
  if (Date.now() - f.t > 900000) Object.assign(f, { n: 0, t: Date.now() });
  if (f.n >= 10) return res.status(429).send('Too many tries. Wait 15 minutes.');
  if (crypto.timingSafeEqual(hash(req.get('x-password')), hash(ADMIN_PASSWORD))) return next();
  f.n++; fails.set(req.ip, f);
  res.status(401).send('Wrong password');
}
app.set('trust proxy', 1);

async function put(name, data, contentType) {
  ok(await bucket.upload(name, data, { contentType, cacheControl: '31536000' }));
  return bucket.getPublicUrl(name).data.publicUrl;
}
async function saveSettings(patch) {
  const s = ok(await db.from('settings').select('data').eq('id', 1).maybeSingle());
  ok(await db.from('settings').upsert({ id: 1, data: { ...s?.data, ...patch } }));
  await clear();
}

app.get('/api/check', admin, (req, res) => res.send('ok'));
app.put('/api/settings', admin, async (req, res) => { await saveSettings(req.body); res.send('ok'); });

app.post('/api/photo', admin, upload.single('file'), async (req, res) => {
  try {
    const webp = await sharp(req.file.path).rotate()
      .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 }).toBuffer();
    const filePath = crypto.randomUUID() + '.webp';
    const url = await put(filePath, webp, 'image/webp');
    ok(await db.from('photos').insert({ path: filePath, url, caption: req.body.caption || '' }));
    await clear();
    res.send('ok');
  } finally { await fs.rm(req.file.path, { force: true }); }
});

app.delete('/api/photo/:id', admin, async (req, res) => {
  const p = ok(await db.from('photos').delete().eq('id', req.params.id).select().single());
  await bucket.remove([p.path]);
  await clear();
  res.send('ok');
});

app.post('/api/song', admin, upload.single('file'), async (req, res) => {
  try {
    const url = await put(crypto.randomUUID() + '.mp3', await fs.readFile(req.file.path), 'audio/mpeg');
    await saveSettings({ song: url });
    res.send('ok');
  } finally { await fs.rm(req.file.path, { force: true }); }
});

app.post('/api/bg-song', admin, upload.single('file'), async (req, res) => {
  try {
    const url = await put(crypto.randomUUID() + '.mp3', await fs.readFile(req.file.path), 'audio/mpeg');
    await saveSettings({ bgSong: url });
    res.send('ok');
  } finally { await fs.rm(req.file.path, { force: true }); }
});

app.use((err, req, res, next) => { console.error(err); res.status(500).send(err.message); });
if (require.main === module) app.listen(PORT, () => console.log('http://localhost:' + PORT));
module.exports = app;
