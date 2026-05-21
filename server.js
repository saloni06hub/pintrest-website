const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const exifr = require('exifr');
const sharp = require('sharp');
const session = require('express-session');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const PORT = Number(process.env.PORT || 3000);
const ADMIN_USER = 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-me-now';

const PUBLIC_DIR = path.join(__dirname, 'public');
const PHOTOS_DIR = path.join(PUBLIC_DIR, 'photos');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');
const WATERMARK_PATH = path.join(__dirname, 'watermark.jpg');
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'photos.json');
const USERS_PATH = path.join(DATA_DIR, 'users.json');
const SAVES_PATH = path.join(DATA_DIR, 'saves.json');

const SESSION_SECRET = process.env.SESSION_SECRET || '';

function timingSafeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseBasicAuth(req) {
  const header = req.headers.authorization;
  if (!header || !header.toLowerCase().startsWith('basic ')) return null;
  const base64 = header.slice(6);
  let decoded = '';
  try {
    decoded = Buffer.from(base64, 'base64').toString('utf8');
  } catch {
    return null;
  }
  const idx = decoded.indexOf(':');
  if (idx === -1) return null;
  return { user: decoded.slice(0, idx), pass: decoded.slice(idx + 1) };
}

function requireAdmin(req, res, next) {
  const creds = parseBasicAuth(req);
  const ok =
    creds &&
    creds.user === ADMIN_USER &&
    timingSafeEqual(creds.pass, ADMIN_PASSWORD);

  if (!ok) {
    res.setHeader('WWW-Authenticate', 'Basic realm="VAELO Admin"');
    return res.status(401).send('Authentication required.');
  }
  return next();
}

async function ensureDirs() {
  await fs.mkdir(PHOTOS_DIR, { recursive: true });
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  await fs.mkdir(DATA_DIR, { recursive: true });

  // Ensure auth data files exist
  try {
    await fs.access(USERS_PATH);
  } catch {
    await fs.writeFile(USERS_PATH, JSON.stringify({ users: [] }, null, 2), 'utf8');
  }
  try {
    await fs.access(SAVES_PATH);
  } catch {
    await fs.writeFile(SAVES_PATH, JSON.stringify({ saves: [] }, null, 2), 'utf8');
  }
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, data) {
  const tmp = `${filePath}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

async function readUsers() {
  const data = await readJson(USERS_PATH, { users: [] });
  return Array.isArray(data.users) ? data : { users: [] };
}

async function writeUsers(data) {
  await writeJson(USERS_PATH, data);
}

async function readSaves() {
  const data = await readJson(SAVES_PATH, { saves: [] });
  return Array.isArray(data.saves) ? data : { saves: [] };
}

async function writeSaves(data) {
  await writeJson(SAVES_PATH, data);
}

function requireViewer(req, res, next) {
  if (req.session && req.session.userId) return next();
  return res.status(401).json({ error: 'Login required' });
}

function safeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

async function readDb() {
  try {
    const raw = await fs.readFile(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.photos)) {
      return { photos: [] };
    }
    return parsed;
  } catch {
    return { photos: [] };
  }
}

async function writeDb(db) {
  const tmp = `${DB_PATH}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
  await fs.rename(tmp, DB_PATH);
}

function makeId() {
  return crypto.randomBytes(12).toString('hex');
}

function sanitizeTitle(filename) {
  const base = filename.replace(path.extname(filename), '');
  return base.replace(/[_-]+/g, ' ').trim();
}

function formatExposureTime(exposureTime) {
  if (!exposureTime) return null;
  if (typeof exposureTime === 'string') return exposureTime;
  if (typeof exposureTime === 'number') {
    if (exposureTime >= 1) return `${exposureTime}s`;
    const denom = Math.round(1 / exposureTime);
    return `1/${denom}s`;
  }
  if (typeof exposureTime === 'object' && exposureTime.numerator && exposureTime.denominator) {
    return `${exposureTime.numerator}/${exposureTime.denominator}s`;
  }
  return null;
}

async function extractExif(filePath) {
  try {
    const exif = await exifr.parse(filePath, {
      tiff: true,
      exif: true,
      ifd0: true,
      gps: false,
      mergeOutput: true,
    });

    if (!exif) return {};

    return {
      cameraMake: exif.Make || null,
      cameraModel: exif.Model || null,
      lensModel: exif.LensModel || exif.Lens || null,
      iso: exif.ISO || null,
      aperture: exif.FNumber ? `f/${Number(exif.FNumber).toFixed(1)}` : null,
      shutterSpeed: formatExposureTime(exif.ExposureTime),
      focalLength: exif.FocalLength ? `${Math.round(exif.FocalLength)}mm` : null,
      capturedAt: exif.DateTimeOriginal ? new Date(exif.DateTimeOriginal).toISOString() : null,
    };
  } catch {
    return {};
  }
}

async function syncFolderPhotosIntoDb(db) {
  const files = await fs.readdir(PHOTOS_DIR);
  const photoFiles = files.filter((f) => /\.(jpe?g|png|webp|gif|avif)$/i.test(f));

  const existingBySrc = new Set(db.photos.map((p) => p.src));
  let added = 0;

  for (const filename of photoFiles) {
    const src = `/photos/${filename}`;
    if (existingBySrc.has(src)) continue;

    const fullPath = path.join(PHOTOS_DIR, filename);
    const exif = await extractExif(fullPath);

    db.photos.unshift({
      id: makeId(),
      src,
      filename,
      storage: 'photos',
      title: sanitizeTitle(filename),
      description: '',
      tags: [],
      exif,
      createdAt: new Date().toISOString(),
    });
    added += 1;
  }

  return { added };
}

async function applyWatermark(inputPath) {
  try {
    await fs.access(WATERMARK_PATH);
  } catch {
    const err = new Error('watermark.jpg not found');
    // Custom code so the route can distinguish this case
    err.code = 'WATERMARK_MISSING';
    throw err;
  }

  const image = sharp(inputPath);
  const meta = await image.metadata();
  if (!meta.width || !meta.height) {
    return;
  }

  const targetWidth = Math.max(1, Math.round(meta.width * 0.15));
  const watermarkBuffer = await sharp(WATERMARK_PATH)
    .resize({ width: targetWidth })
    .toBuffer();
  const watermarkMeta = await sharp(watermarkBuffer).metadata();

  const margin = 20;
  const left = Math.max(0, (meta.width || 0) - (watermarkMeta.width || 0) - margin);
  const top = Math.max(0, (meta.height || 0) - (watermarkMeta.height || 0) - margin);

  const tempPath = `${inputPath}.wm`;

  await image
    .composite([
      {
        input: watermarkBuffer,
        left,
        top,
        blend: 'over',
        opacity: 0.4,
      },
    ])
    .toFile(tempPath);

  // Replace the original un-watermarked file with the watermarked one
  await fs.unlink(inputPath);
  await fs.rename(tempPath, inputPath);
  console.log(`[watermark] applied to ${inputPath} (${meta.width}x${meta.height})`);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = /\.(jpe?g|png|webp|gif|avif)$/i.test(ext) ? ext : '.jpg';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
});

async function main() {
  await ensureDirs();

  const app = express();

  app.disable('x-powered-by');
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  const sessionSecret = SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  app.use(session({
    name: 'vaelo.sid',
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      maxAge: 1000 * 60 * 60 * 24 * 14, // 14 days
    },
  }));

  // Protected admin UI (define BEFORE static to avoid bypass via /admin or /admin.html)
  app.get(['/admin', '/admin.html'], requireAdmin, (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
  });

  // Public UI
  app.get(['/', '/index.html'], (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Static frontend
  app.use(express.static(PUBLIC_DIR, {
    extensions: ['html'],
    etag: true,
    maxAge: '1h',
  }));

  // --- Public API ---
  // Viewer auth
  app.get('/api/auth/me', async (req, res) => {
    const userId = req.session?.userId;
    if (!userId) return res.json({ user: null });
    const usersDb = await readUsers();
    const user = usersDb.users.find((u) => u.id === userId);
    if (!user) return res.json({ user: null });
    return res.json({ user: { id: user.id, email: user.email } });
  });

  app.post('/api/auth/register', async (req, res) => {
    const email = safeEmail(req.body?.email);
    const password = String(req.body?.password || '');

    if (!email || !email.includes('@')) return res.status(400).json({ error: 'Valid email required' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

    const usersDb = await readUsers();
    const exists = usersDb.users.some((u) => u.email === email);
    if (exists) return res.status(409).json({ error: 'Email already registered' });

    const passwordHash = await bcrypt.hash(password, 10);
    const user = { id: makeId(), email, passwordHash, createdAt: new Date().toISOString() };
    usersDb.users.push(user);
    await writeUsers(usersDb);

    req.session.userId = user.id;
    return res.status(201).json({ user: { id: user.id, email: user.email } });
  });

  app.post('/api/auth/login', async (req, res) => {
    const email = safeEmail(req.body?.email);
    const password = String(req.body?.password || '');
    const usersDb = await readUsers();
    const user = usersDb.users.find((u) => u.email === email);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

    req.session.userId = user.id;
    return res.json({ user: { id: user.id, email: user.email } });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!req.session) return res.json({ ok: true });
    req.session.destroy(() => res.json({ ok: true }));
  });

  // Viewer saves (favorites)
  app.get('/api/saves', requireViewer, async (req, res) => {
    const savesDb = await readSaves();
    const ids = savesDb.saves
      .filter((s) => s.userId === req.session.userId)
      .map((s) => s.photoId);
    res.json({ ids });
  });

  app.post('/api/saves/:photoId', requireViewer, async (req, res) => {
    const photoId = String(req.params.photoId);
    const db = await readDb();
    const exists = db.photos.some((p) => p.id === photoId);
    if (!exists) return res.status(404).json({ error: 'Photo not found' });

    const savesDb = await readSaves();
    const already = savesDb.saves.some((s) => s.userId === req.session.userId && s.photoId === photoId);
    if (!already) {
      savesDb.saves.push({ id: makeId(), userId: req.session.userId, photoId, savedAt: new Date().toISOString() });
      await writeSaves(savesDb);
    }
    res.json({ ok: true });
  });

  app.delete('/api/saves/:photoId', requireViewer, async (req, res) => {
    const photoId = String(req.params.photoId);
    const savesDb = await readSaves();
    const before = savesDb.saves.length;
    savesDb.saves = savesDb.saves.filter((s) => !(s.userId === req.session.userId && s.photoId === photoId));
    if (savesDb.saves.length !== before) await writeSaves(savesDb);
    res.json({ ok: true });
  });

  app.get('/api/photos', async (req, res) => {
    const offset = Math.max(0, Number(req.query.offset || 0));
    const limit = Math.min(60, Math.max(1, Number(req.query.limit || 18)));

    const db = await readDb();
    const category = String(req.query.category || '').trim().toLowerCase();

    const all = category
      ? db.photos.filter((p) => (p.tags || []).some((t) => String(t).toLowerCase() === category))
      : db.photos;

    const items = all.slice(offset, offset + limit);
    const nextOffset = offset + items.length;

    res.json({
      items,
      nextOffset: nextOffset >= all.length ? null : nextOffset,
      total: all.length,
    });
  });

  app.get('/api/photos/:id', async (req, res) => {
    const db = await readDb();
    const photo = db.photos.find((p) => p.id === req.params.id);
    if (!photo) return res.status(404).json({ error: 'Not found' });
    return res.json(photo);
  });

  app.get('/api/photos/:id/download', async (req, res) => {
    const db = await readDb();
    const photo = db.photos.find((p) => p.id === req.params.id);
    if (!photo) return res.status(404).send('Not found');

    const localPath = path.join(PUBLIC_DIR, photo.src.replace(/^\//, ''));
    return res.download(localPath, photo.filename);
  });

  // --- Admin API ---
  app.get('/api/admin/photos', requireAdmin, async (_req, res) => {
    const db = await readDb();
    res.json({ items: db.photos });
  });

  app.post('/api/admin/photos', requireAdmin, upload.single('photo'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Missing file field "photo"' });

    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const tags = String(req.body.tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const src = `/uploads/${req.file.filename}`;
    const fullPath = path.join(UPLOADS_DIR, req.file.filename);

    try {
      await applyWatermark(fullPath);
    } catch (err) {
      console.error('Failed to apply watermark', err);
      try {
        await fs.unlink(fullPath);
      } catch {
        // ignore cleanup failure
      }
      if (err && err.code === 'WATERMARK_MISSING') {
        return res.status(500).json({ error: 'watermark.jpg is missing on the server' });
      }
      return res.status(500).json({ error: 'Failed to process uploaded image' });
    }

    const exif = await extractExif(fullPath);

    const db = await readDb();
    const record = {
      id: makeId(),
      src,
      filename: req.file.filename,
      storage: 'uploads',
      title: title || sanitizeTitle(req.file.originalname || req.file.filename),
      description,
      tags,
      exif,
      createdAt: new Date().toISOString(),
    };

    db.photos.unshift(record);
    await writeDb(db);

    res.status(201).json(record);
  });

  app.patch('/api/admin/photos/:id', requireAdmin, async (req, res) => {
    const db = await readDb();
    const idx = db.photos.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });

    const current = db.photos[idx];

    const next = {
      ...current,
      title: typeof req.body.title === 'string' ? req.body.title.trim() : current.title,
      description: typeof req.body.description === 'string' ? req.body.description.trim() : current.description,
      tags: Array.isArray(req.body.tags) ? req.body.tags.map(String) : current.tags,
    };

    db.photos[idx] = next;
    await writeDb(db);
    res.json(next);
  });

  app.delete('/api/admin/photos/:id', requireAdmin, async (req, res) => {
    const db = await readDb();
    const idx = db.photos.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });

    const [removed] = db.photos.splice(idx, 1);
    await writeDb(db);

    const localPath = path.join(PUBLIC_DIR, removed.src.replace(/^\//, ''));
    try {
      await fs.unlink(localPath);
    } catch {
      // ignore
    }

    res.json({ ok: true });
  });

  app.post('/api/admin/rescan', requireAdmin, async (_req, res) => {
    const db = await readDb();
    const result = await syncFolderPhotosIntoDb(db);
    await writeDb(db);
    res.json({ ok: true, ...result, total: db.photos.length });
  });

  // Initial sync (adds public/photos/* into the DB the first time)
  {
    const db = await readDb();
    const result = await syncFolderPhotosIntoDb(db);
    if (result.added > 0) await writeDb(db);

    if (ADMIN_PASSWORD === 'change-me-now') {
      console.warn('[VAELO] WARNING: ADMIN_PASSWORD is still "change-me-now". Set it in a .env file.');
    }
    if (!SESSION_SECRET) {
      console.warn('[VAELO] WARNING: SESSION_SECRET is not set. Viewer login sessions will reset when the server restarts.');
    }
  }

  app.listen(PORT, () => {
    console.log(`VAELO running at http://localhost:${PORT}`);
    console.log('Visitor:  /');
    console.log('Admin:    /admin  (Basic Auth user: admin)');
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
