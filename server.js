'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { execFile } = require('child_process');
const express = require('express');
const multer = require('multer');
const archiver = require('archiver');
const qrcode = require('qrcode');
const { WebSocketServer } = require('ws');
const { nanoid } = require('nanoid');

const PORT = process.env.PORT || 5390;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB per file, generous for a LAN/tailnet tool

for (const dir of [DATA_DIR, UPLOAD_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

/** In-memory item registry. Items are ephemeral: they vanish when deleted or on server restart,
 *  since this is a transfer pad, not permanent storage. */
const items = new Map();

function publicItem(item) {
  const { diskPath, folderDir, ...rest } = item;
  return rest;
}

function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload });
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(msg);
  }
}

function safeFilename(name) {
  const noControlChars = Array.from(String(name))
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('');
  return noControlChars.replace(/[\\/:*?"<>|]/g, '_').slice(0, 255) || 'file';
}

// ---- storage for plain file uploads ----
const fileStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, `${nanoid(10)}-${safeFilename(file.originalname)}`),
});
const uploadFiles = multer({ storage: fileStorage, limits: { fileSize: MAX_UPLOAD_BYTES } });

// ---- storage for folder uploads (multiple files with relative paths) ----
const folderStorageRoot = path.join(UPLOAD_DIR, 'folders');
fs.mkdirSync(folderStorageRoot, { recursive: true });

const uploadFolder = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 5000 },
});

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/items', (req, res) => {
  res.json([...items.values()].sort((a, b) => b.createdAt - a.createdAt).map(publicItem));
});

app.post('/api/text', (req, res) => {
  const content = typeof req.body.content === 'string' ? req.body.content : '';
  if (!content.trim()) return res.status(400).json({ error: 'content is required' });
  const label = (req.body.label && String(req.body.label).trim()) || 'Passcode';

  const id = nanoid(10);
  const item = {
    id,
    kind: 'text',
    label: label.slice(0, 120),
    content,
    createdAt: Date.now(),
  };
  items.set(id, item);
  broadcast('item-added', publicItem(item));
  res.json(publicItem(item));
});

app.post('/api/files', uploadFiles.array('files', 50), (req, res) => {
  const created = [];
  for (const file of req.files || []) {
    const id = nanoid(10);
    const item = {
      id,
      kind: 'file',
      name: file.originalname,
      size: file.size,
      mime: file.mimetype,
      diskPath: file.path,
      createdAt: Date.now(),
    };
    items.set(id, item);
    created.push(item);
  }
  for (const item of created) broadcast('item-added', publicItem(item));
  res.json(created.map(publicItem));
});

// Handles Android/Chrome's Web Share Target (manifest.json's share_target): when the
// installed PWA is picked from the OS share sheet, the browser POSTs the shared
// files/text/url straight here, then we redirect back into the app.
app.post('/share-target', uploadFiles.array('files', 50), (req, res) => {
  const created = [];
  for (const file of req.files || []) {
    const id = nanoid(10);
    const item = {
      id,
      kind: 'file',
      name: file.originalname,
      size: file.size,
      mime: file.mimetype,
      diskPath: file.path,
      createdAt: Date.now(),
    };
    items.set(id, item);
    created.push(item);
  }

  const text = [req.body.title, req.body.text, req.body.url].filter(Boolean).join('\n').trim();
  if (text && created.length === 0) {
    const id = nanoid(10);
    const item = {
      id,
      kind: 'text',
      label: 'Shared from phone',
      content: text,
      createdAt: Date.now(),
    };
    items.set(id, item);
    created.push(item);
  }

  for (const item of created) broadcast('item-added', publicItem(item));
  res.redirect(303, '/');
});

app.post('/api/folder', uploadFolder.array('files', 5000), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'no files received' });
  }

  // Relative paths arrive as a JSON array in the "paths" field, same order as "files".
  let relPaths;
  try {
    relPaths = JSON.parse(req.body.paths || '[]');
  } catch {
    return res.status(400).json({ error: 'invalid paths metadata' });
  }
  if (relPaths.length !== req.files.length) {
    return res.status(400).json({ error: 'paths/files length mismatch' });
  }

  const rootName = safeFilename(req.body.folderName || 'folder');
  const id = nanoid(10);
  const folderDir = path.join(folderStorageRoot, `${id}-${rootName}`);
  fs.mkdirSync(folderDir, { recursive: true });

  let totalSize = 0;
  let fileCount = 0;
  for (let i = 0; i < req.files.length; i++) {
    const file = req.files[i];
    // relPaths[i] includes the top-level folder name as its first segment (from
    // webkitRelativePath); drop it since folderDir already represents that folder
    // and the zip download re-adds item.name as the archive's root prefix.
    const segments = String(relPaths[i] || file.originalname).split('/');
    const rel = (segments.length > 1 ? segments.slice(1) : segments)
      .map(safeFilename)
      .join('/');
    const destPath = path.join(folderDir, rel);
    // Guard against path traversal escaping folderDir despite sanitization above.
    if (!destPath.startsWith(folderDir + path.sep) && destPath !== folderDir) continue;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, file.buffer);
    totalSize += file.size;
    fileCount++;
  }

  const item = {
    id,
    kind: 'folder',
    name: rootName,
    size: totalSize,
    fileCount,
    folderDir,
    createdAt: Date.now(),
  };
  items.set(id, item);
  broadcast('item-added', publicItem(item));
  res.json(publicItem(item));
});

app.get('/api/download/:id', async (req, res) => {
  const item = items.get(req.params.id);
  if (!item) return res.status(404).send('Not found');

  if (item.kind === 'file') {
    return res.download(item.diskPath, item.name);
  }

  if (item.kind === 'folder') {
    res.attachment(`${item.name}.zip`);
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', (err) => res.status(500).end(String(err)));
    archive.pipe(res);
    archive.directory(item.folderDir, item.name);
    return archive.finalize();
  }

  return res.status(400).send('Item is not downloadable');
});

app.delete('/api/items/:id', (req, res) => {
  const item = items.get(req.params.id);
  if (!item) return res.status(404).json({ error: 'not found' });

  items.delete(item.id);
  try {
    if (item.kind === 'file' && item.diskPath) fs.rmSync(item.diskPath, { force: true });
    if (item.kind === 'folder' && item.folderDir) fs.rmSync(item.folderDir, { recursive: true, force: true });
  } catch (err) {
    console.error('cleanup failed for', item.id, err);
  }
  broadcast('item-removed', { id: item.id });
  res.json({ ok: true });
});

app.get('/api/connect-info', async (req, res) => {
  const [addresses, androidApkUrl] = await Promise.all([resolveShareAddresses(), getAndroidApkUrl()]);
  res.json({ port: PORT, addresses, androidApkUrl });
});

app.get('/api/qr.png', async (req, res) => {
  const target = req.query.url;
  if (!target) return res.status(400).send('url query param required');
  try {
    const buf = await qrcode.toBuffer(String(target), { width: 320, margin: 1 });
    res.type('png').send(buf);
  } catch (err) {
    res.status(500).send(String(err));
  }
});

function getTailscaleIPv4() {
  return new Promise((resolve) => {
    execFile('tailscale', ['ip', '-4'], { timeout: 3000 }, (err, stdout) => {
      if (err) return resolve(null);
      const ip = stdout.trim().split('\n')[0];
      resolve(ip || null);
    });
  });
}

// Best-effort link to this clone's GitHub Releases APK (mirrors the same
// derivation setup.sh uses), so the web UI's download button isn't hardcoded
// to any one fork/owner.
function getAndroidApkUrl() {
  return new Promise((resolve) => {
    execFile('git', ['remote', 'get-url', 'origin'], { cwd: __dirname, timeout: 3000 }, (err, stdout) => {
      if (err) return resolve(null);
      const match = stdout.trim().match(/github\.com[:/]+([^/]+)\/([^/.]+?)(\.git)?$/);
      if (!match) return resolve(null);
      resolve(`https://github.com/${match[1]}/${match[2]}/releases/latest/download/app-debug.apk`);
    });
  });
}

function getLanIPv4s() {
  const nets = os.networkInterfaces();
  const result = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) result.push(net.address);
    }
  }
  return result;
}

function getTailscaleDNSName() {
  return new Promise((resolve) => {
    execFile('tailscale', ['status', '--json'], { timeout: 3000 }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        const status = JSON.parse(stdout);
        const dnsName = status?.Self?.DNSName;
        resolve(dnsName ? dnsName.replace(/\.$/, '') : null);
      } catch {
        resolve(null);
      }
    });
  });
}

// Returns the MagicDNS hostname `tailscale serve` is actively proxying to our
// own port, if any — i.e. the HTTPS address is confirmed to actually work
// right now, not just theoretically available.
function getTailscaleServeHostname(port) {
  return new Promise((resolve) => {
    execFile('tailscale', ['serve', 'status', '--json'], { timeout: 3000 }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        const status = JSON.parse(stdout);
        const web = status?.Web || {};
        const wantProxy = `http://localhost:${port}`;
        for (const hostPort of Object.keys(web)) {
          const proxy = web[hostPort]?.Handlers?.['/']?.Proxy;
          if (proxy === wantProxy) {
            resolve(hostPort.replace(/:\d+$/, ''));
            return;
          }
        }
        resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

async function resolveShareAddresses() {
  const tailscaleIP = await getTailscaleIPv4();
  const lanIPs = getLanIPv4s().filter((ip) => ip !== tailscaleIP);
  const dnsName = await getTailscaleDNSName();
  const serveHostname = await getTailscaleServeHostname(PORT);

  const addresses = [];
  // Prefer the HTTPS address first — and only if `tailscale serve` is
  // confirmed to actually be proxying our port right now — since it's
  // consistently more reliable than dialing an arbitrary app port directly
  // (tailscaled's own connection is always warm; a fresh direct connection
  // to a random port can stall on first contact and time out).
  if (serveHostname) {
    addresses.push({ label: 'Tailscale HTTPS', url: `https://${serveHostname}` });
  }
  if (tailscaleIP) addresses.push({ label: 'Tailscale', url: `http://${tailscaleIP}:${PORT}` });
  for (const ip of lanIPs) addresses.push({ label: 'LAN', url: `http://${ip}:${PORT}` });
  if (dnsName && !serveHostname) {
    addresses.push({
      label: 'Tailscale HTTPS',
      url: `https://${dnsName}`,
      note: 'Requires `tailscale serve --bg --https=443 http://localhost:' + PORT + '` and HTTPS certs enabled in your tailnet admin console — needed to install the app or use Android share-to on your phone.',
    });
  }
  return addresses;
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (socket) => {
  socket.send(JSON.stringify({ type: 'init', payload: [...items.values()].map(publicItem) }));
});

server.listen(PORT, '0.0.0.0', async () => {
  const addresses = await resolveShareAddresses();
  console.log(`tailshare listening on port ${PORT}`);
  if (addresses.length === 0) {
    console.log('No Tailscale or LAN address detected yet. Open http://localhost:' + PORT + ' locally,');
    console.log('or run `tailscale up` and restart once your tailnet IP is assigned.');
  }
  for (const { label, url } of addresses) {
    console.log(`  [${label}] ${url}`);
  }
});
