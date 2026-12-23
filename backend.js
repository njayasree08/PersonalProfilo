const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const WRITE_DIR = process.env.VERCEL ? '/tmp' : ROOT_DIR;
const DATA_DIR = path.join(WRITE_DIR, 'data');
const UPLOADS_DIR = path.join(WRITE_DIR, 'uploads');

// Vercel only allows writing to /tmp, so copy the saved content there
if (process.env.VERCEL) {
  try {
    fs.cpSync(path.join(ROOT_DIR, 'data'), DATA_DIR, { recursive: true, force: false });
    fs.cpSync(path.join(ROOT_DIR, 'uploads'), UPLOADS_DIR, { recursive: true, force: false });
  } catch (err) {
    console.error('Seed data copy skipped:', err.message);
  }
}
const PORTFOLIO_FILE = path.join(DATA_DIR, 'portfolio.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');

// ---- VERCEL BLOB STORAGE (persistent storage for serverless) ----
const IS_VERCEL = Boolean(process.env.VERCEL);
const USE_REMOTE_STORE = IS_VERCEL && Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const BLOB_PORTFOLIO_KEY = 'data/portfolio.json';
const BLOB_AUTH_KEY = 'data/auth.json';
const BLOB_UPLOAD_PREFIX = 'uploads/';
let blobModule = null;

function getBlob() {
  if (!blobModule) {
    blobModule = require('@vercel/blob');
  }
  return blobModule;
}

const remoteData = { loaded: false, portfolio: null, auth: null };

async function blobToBuffer(blob) {
  if (blob.stream) {
    const chunks = [];
    const reader = blob.stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  if (blob.downloadUrl) {
    const res = await fetch(blob.downloadUrl);
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }
  return null;
}

async function ensureRemoteData() {
  if (!USE_REMOTE_STORE || remoteData.loaded) return;
  remoteData.loaded = true;
  try {
    const { get, put } = getBlob();
    const [pBlob, aBlob] = await Promise.all([
      get(BLOB_PORTFOLIO_KEY, { access: 'public' }).catch(() => null),
      get(BLOB_AUTH_KEY, { access: 'public' }).catch(() => null)
    ]);
    if (pBlob) {
      const buf = await blobToBuffer(pBlob);
      if (buf) remoteData.portfolio = JSON.parse(buf.toString('utf8'));
    }
    if (aBlob) {
      const buf = await blobToBuffer(aBlob);
      if (buf) {
        remoteData.auth = JSON.parse(buf.toString('utf8'));
        if (remoteData.auth && remoteData.auth.hash) {
          authConfig = remoteData.auth;
        }
      }
    }
    // First run on Vercel: seed blobs from the repo files so later cold
    // starts read the same data even if /tmp was wiped.
    if (!pBlob) {
      const seeded = readPortfolio();
      remoteData.portfolio = seeded;
      await put(BLOB_PORTFOLIO_KEY, JSON.stringify(seeded, null, 2), {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json'
      }).catch(() => {});
    }
    if (!aBlob && authConfig) {
      await put(BLOB_AUTH_KEY, JSON.stringify(authConfig, null, 2), {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json'
      }).catch(() => {});
    }
  } catch (err) {
    console.error('Remote data init error:', err.message);
  }
}

const SESSION_COOKIE_NAME = 'portfolio_owner_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.zip': 'application/zip',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv; charset=utf-8',
  '.pbix': 'application/octet-stream'
};

function ensureDirs() {
  for (const dir of [DATA_DIR, UPLOADS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function hashPasscode(passcode, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(passcode), salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPasscode(passcode, authConfig) {
  if (!passcode || !authConfig || !authConfig.salt || !authConfig.hash) return false;
  const derived = crypto.scryptSync(String(passcode), authConfig.salt, 64);
  const stored = Buffer.from(authConfig.hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function ensureAuthConfig() {
  if (fs.existsSync(AUTH_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
    } catch {
      // Regenerate if unreadable
    }
  }
  const initialPasscode = process.env.OWNER_PASSCODE || 'owner2026';
  const { salt, hash } = hashPasscode(initialPasscode);
  const config = {
    salt,
    hash,
    sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(AUTH_FILE, JSON.stringify(config, null, 2), 'utf8');
  return config;
}

function defaultPortfolioData() {
  return {
    profile: {
      name: 'Alex Morgan',
      monogram: 'AM',
      headline: 'Crafting Resilient Software & Thoughtful Digital Experiences',
      roles: ['Full-Stack Developer', 'AI & Systems Builder', 'Software Engineering Intern'],
      availability: 'Open to Internships & Full-Time Roles',
      location: 'Bengaluru, India',
      email: 'alex.morgan@example.com',
      phone: '+91 98765 43210',
      github: 'https://github.com',
      linkedin: 'https://linkedin.com',
      website: 'https://example.com',
      photo: '',
      bio: 'I bridge classic engineering fundamentals with modern product design. Focused on fast, accessible web architectures, clean backend systems, and applied machine intelligence.',
      quote: 'Simplicity is the ultimate sophistication — in architecture, interface, and craft.',
      stats: [
        { label: 'Projects Shipped', value: 14, suffix: '+' },
        { label: 'Internships', value: 2, suffix: '' },
        { label: 'Core Technologies', value: 18, suffix: '+' },
        { label: 'Academic GPA', value: 9.2, suffix: '' }
      ]
    },
    experiences: [
      {
        id: 'exp-1',
        role: 'Software Engineering Intern',
        organization: 'Horizon Labs',
        period: 'May 2026 — Aug 2026',
        location: 'Remote / Hybrid',
        type: 'Internship',
        summary: 'Architected real-time analytics pipelines and modular dashboard components, cutting API p95 latency by 38% and shipping automated regression coverage.'
      },
      {
        id: 'exp-2',
        role: 'Frontend & UI Engineering Fellow',
        organization: 'Studio Craft',
        period: 'Dec 2025 — Feb 2026',
        location: 'Bengaluru',
        type: 'Fellowship',
        summary: 'Built accessible design-system primitives with fluid micro-interactions and zero-layout-shift performance across mobile and desktop viewports.'
      },
      {
        id: 'exp-3',
        role: 'B.Tech in Computer Science & Engineering',
        organization: 'National Institute of Technology',
        period: '2023 — 2027',
        location: 'India',
        type: 'Education',
        summary: 'Coursework in Data Structures, Operating Systems, Distributed Databases, and Machine Learning. Lead coordinator of the campus developer guild.'
      }
    ],
    projects: [
      {
        id: 'proj-1',
        title: 'AgroVision Intelligence',
        category: 'AI & Web',
        year: '2026',
        summary: 'Precision crop diagnostics and yield forecasting platform combining satellite telemetry with lightweight edge vision models.',
        tags: ['TypeScript', 'Python', 'FastAPI', 'Vision'],
        liveUrl: 'https://example.com',
        repoUrl: 'https://github.com',
        featured: true
      },
      {
        id: 'proj-2',
        title: 'Chronicle Vault CMS',
        category: 'Systems',
        year: '2026',
        summary: 'Zero-dependency document archival engine featuring HMAC session security, binary multipart streaming, and instant inline PDF previews.',
        tags: ['Node.js', 'Crypto', 'REST API', 'Security'],
        liveUrl: 'https://example.com',
        repoUrl: 'https://github.com',
        featured: true
      },
      {
        id: 'proj-3',
        title: 'Atelier Design System',
        category: 'Frontend',
        year: '2025',
        summary: 'Editorial UI kit blending serif typography with hardware-accelerated scroll choreography, 3D tilt cards, and dual light/dark palettes.',
        tags: ['CSS Grid', 'Canvas', 'Animations', 'A11y'],
        liveUrl: 'https://example.com',
        repoUrl: 'https://github.com',
        featured: false
      }
    ],
    skills: [
      { id: 'skill-1', name: 'JavaScript / TypeScript', category: 'Languages', level: 92 },
      { id: 'skill-2', name: 'Python & FastAPI', category: 'Backend & AI', level: 88 },
      { id: 'skill-3', name: 'Node.js & REST APIs', category: 'Backend & AI', level: 90 },
      { id: 'skill-4', name: 'React & Modern CSS', category: 'Frontend', level: 94 },
      { id: 'skill-5', name: 'SQL & Data Modeling', category: 'Systems', level: 85 },
      { id: 'skill-6', name: 'Git, Docker & Linux', category: 'Systems', level: 84 }
    ],
    posts: [
      {
        id: 'post-sample-1',
        title: 'Welcome to my portfolio',
        date: '2026',
        tags: ['Intro'],
        summary: 'A short note on what this site is and how it was built.',
        body: 'This portfolio is a zero-dependency Node.js application — no frameworks, no build step. Everything you see is served by a single server file with hand-crafted HTML, CSS, and JavaScript.\n\nSign in as Owner to add journal entries, edit projects, or upload new documents.'
      }
    ],
    meta: { visits: 0 },
    dashboards: [],
    documents: []
  };
}

function normalizePortfolio(parsed) {
  if (!Array.isArray(parsed.documents)) parsed.documents = [];
  if (!Array.isArray(parsed.experiences)) parsed.experiences = [];
  if (!Array.isArray(parsed.projects)) parsed.projects = [];
  if (!Array.isArray(parsed.skills)) parsed.skills = [];
  if (!Array.isArray(parsed.posts)) parsed.posts = [];
  if (!Array.isArray(parsed.dashboards)) parsed.dashboards = [];
  if (!parsed.meta || typeof parsed.meta !== 'object') parsed.meta = { visits: 0 };
  if (typeof parsed.meta.visits !== 'number') parsed.meta.visits = 0;
  return parsed;
}

function readPortfolio() {
  if (USE_REMOTE_STORE && remoteData.portfolio) {
    return remoteData.portfolio;
  }
  if (!fs.existsSync(PORTFOLIO_FILE)) {
    const seeded = defaultPortfolioData();
    fs.writeFileSync(PORTFOLIO_FILE, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
  try {
    return normalizePortfolio(JSON.parse(fs.readFileSync(PORTFOLIO_FILE, 'utf8')));
  } catch {
    const seeded = defaultPortfolioData();
    fs.writeFileSync(PORTFOLIO_FILE, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
}

async function writePortfolio(data) {
  if (USE_REMOTE_STORE) {
    remoteData.portfolio = data;
    try {
      const { put } = getBlob();
      await put(BLOB_PORTFOLIO_KEY, JSON.stringify(data, null, 2), {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json'
      });
    } catch (err) {
      console.error('Blob write error:', err.message);
    }
    return;
  }
  fs.writeFileSync(PORTFOLIO_FILE, JSON.stringify(data, null, 2), 'utf8');
}

async function writeAuthConfig() {
  if (USE_REMOTE_STORE) {
    remoteData.auth = authConfig;
    try {
      const { put } = getBlob();
      await put(BLOB_AUTH_KEY, JSON.stringify(authConfig, null, 2), {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json'
      });
    } catch (err) {
      console.error('Blob auth write error:', err.message);
    }
    return;
  }
  fs.writeFileSync(AUTH_FILE, JSON.stringify(authConfig, null, 2), 'utf8');
}

async function saveUploadFile(storedName, data, mimeType) {
  if (USE_REMOTE_STORE) {
    const { put } = getBlob();
    await put(`${BLOB_UPLOAD_PREFIX}${path.basename(storedName)}`, data, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: mimeType || 'application/octet-stream'
    });
    return;
  }
  fs.writeFileSync(path.join(UPLOADS_DIR, path.basename(storedName)), data);
}

async function readUploadFile(storedName) {
  const safe = path.basename(storedName);
  if (USE_REMOTE_STORE) {
    try {
      const { get } = getBlob();
      const blob = await get(`${BLOB_UPLOAD_PREFIX}${safe}`, { access: 'public' });
      if (blob) {
        const buf = await blobToBuffer(blob);
        if (buf) return buf;
      }
    } catch (err) {
      console.error('Blob read error:', err.message);
    }
  }
  const filePath = path.join(UPLOADS_DIR, safe);
  if (!filePath.startsWith(UPLOADS_DIR) || !fs.existsSync(filePath)) return null;
  return fs.promises.readFile(filePath);
}

async function deleteUploadFile(storedName) {
  const safe = path.basename(storedName);
  if (USE_REMOTE_STORE) {
    try {
      const { del } = getBlob();
      await del(`${BLOB_UPLOAD_PREFIX}${safe}`);
    } catch (err) {
      console.error('Blob delete error:', err.message);
    }
  }
  const target = path.join(UPLOADS_DIR, safe);
  if (target.startsWith(UPLOADS_DIR) && fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
}

async function createSampleOfferLetterIfEmpty() {
  const portfolio = readPortfolio();
  if (portfolio.documents.length > 0) return;

  const sampleName = 'sample-internship-offer-preview.svg';
  const storedName = `${Date.now()}-${sampleName}`;
  const sampleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1160" viewBox="0 0 900 1160">
  <rect width="900" height="1160" fill="#fbf8f1"/>
  <rect x="36" y="36" width="828" height="1088" fill="none" stroke="#c8a45d" stroke-width="2"/>
  <rect x="48" y="48" width="804" height="1064" fill="none" stroke="#e4d9c3" stroke-width="1"/>
  <text x="90" y="130" font-family="Georgia, serif" font-size="34" fill="#171717" font-weight="bold">HORIZON LABS TECHNOLOGIES</text>
  <text x="90" y="162" font-family="Arial, sans-serif" font-size="14" letter-spacing="3" fill="#8b6f35">OFFICIAL INTERNSHIP OFFER LETTER (SAMPLE)</text>
  <line x1="90" y1="190" x2="810" y2="190" stroke="#c8a45d" stroke-width="1.5"/>
  <text x="90" y="250" font-family="Arial, sans-serif" font-size="16" fill="#444">Date: May 04, 2026</text>
  <text x="90" y="285" font-family="Arial, sans-serif" font-size="16" fill="#444">Ref: HL/INT/2026/0482</text>
  <text x="90" y="355" font-family="Georgia, serif" font-size="22" fill="#171717">Dear Candidate,</text>
  <text x="90" y="410" font-family="Arial, sans-serif" font-size="16" fill="#333">We are pleased to extend an offer for the position of Software Engineering Intern</text>
  <text x="90" y="440" font-family="Arial, sans-serif" font-size="16" fill="#333">at Horizon Labs Technologies. Replace this sample document by signing into</text>
  <text x="90" y="470" font-family="Arial, sans-serif" font-size="16" fill="#333">Owner Mode and uploading your actual Internship Offer Letter (PDF, PNG, DOCX).</text>
  <rect x="90" y="530" width="720" height="190" rx="8" fill="#f3ede0" stroke="#dfd3ba"/>
  <text x="120" y="575" font-family="Arial, sans-serif" font-size="15" font-weight="bold" fill="#171717">INTERNSHIP SUMMARY</text>
  <text x="120" y="615" font-family="Arial, sans-serif" font-size="15" fill="#333">Role: Software Engineering Intern — Core Platform Team</text>
  <text x="120" y="648" font-family="Arial, sans-serif" font-size="15" fill="#333">Duration: 12 Weeks (May 2026 — August 2026)</text>
  <text x="120" y="681" font-family="Arial, sans-serif" font-size="15" fill="#333">Status: Confirmed &amp; Verified Credential Slot</text>
  <text x="90" y="830" font-family="Arial, sans-serif" font-size="15" fill="#555">Viewers can inspect and download credentials here. Only the Owner can upload, edit, or delete.</text>
  <line x1="90" y1="980" x2="310" y2="980" stroke="#333" stroke-width="1"/>
  <text x="90" y="1010" font-family="Georgia, serif" font-size="18" fill="#171717">Director of Engineering</text>
  <text x="90" y="1034" font-family="Arial, sans-serif" font-size="13" fill="#777">Horizon Labs Technologies</text>
  <circle cx="710" cy="975" r="54" fill="none" stroke="#c8a45d" stroke-width="2" stroke-dasharray="4 4"/>
  <text x="710" y="970" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="bold" fill="#8b6f35">VERIFIED</text>
  <text x="710" y="988" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" fill="#8b6f35">SAMPLE SLOT</text>
</svg>`;

  await saveUploadFile(storedName, sampleSvg, 'image/svg+xml');

  portfolio.documents.push({
    id: 'doc-sample-1',
    title: 'Software Engineering Internship Offer Letter (Sample)',
    category: 'Internship Offer Letter',
    issuer: 'Horizon Labs Technologies',
    issuedDate: 'May 2026',
    description: 'Sample offer letter preview. Unlock Owner Mode to upload your real PDF/image offer letter and remove this sample.',
    originalName: sampleName,
    storedName,
    mimeType: 'image/svg+xml',
    size: Buffer.byteLength(sampleSvg, 'utf8'),
    uploadedAt: new Date().toISOString()
  });

  await writePortfolio(portfolio);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function signToken(payloadObj, secret) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.role !== 'owner') return null;
    return parsed;
  } catch {
    return null;
  }
}

function isOwnerRequest(req, authConfig) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  return Boolean(verifyToken(token, authConfig.sessionSecret));
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readRawBody(req, maxBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const raw = await readRawBody(req, 1024 * 1024);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new Error('INVALID_JSON');
  }
}

function parseMultipart(buffer, contentType) {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) {
    throw new Error('INVALID_MULTIPART_BOUNDARY');
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const headerDelimiter = Buffer.from('\r\n\r\n');

  const fields = {};
  const files = [];

  let cursor = buffer.indexOf(boundaryBuf);
  while (cursor !== -1) {
    const nextCursor = buffer.indexOf(boundaryBuf, cursor + boundaryBuf.length);
    if (nextCursor === -1) break;

    let part = buffer.subarray(cursor + boundaryBuf.length, nextCursor);
    // Strip leading CRLF
    if (part.subarray(0, 2).toString('utf8') === '\r\n') {
      part = part.subarray(2);
    }
    // Strip trailing CRLF
    if (part.length >= 2 && part.subarray(part.length - 2).toString('utf8') === '\r\n') {
      part = part.subarray(0, part.length - 2);
    }

    const headerEnd = part.indexOf(headerDelimiter);
    if (headerEnd !== -1) {
      const headerText = part.subarray(0, headerEnd).toString('utf8');
      const bodyBuf = part.subarray(headerEnd + headerDelimiter.length);

      const dispMatch = headerText.match(/Content-Disposition:\s*form-data;\s*([^;\r\n]+(?:;\s*[^;\r\n]+)*)/i);
      if (dispMatch) {
        const nameMatch = headerText.match(/name="([^"]+)"/i);
        const filenameMatch = headerText.match(/filename="([^"]*)"/i);
        const typeMatch = headerText.match(/Content-Type:\s*([^\r\n]+)/i);
        const fieldName = nameMatch ? nameMatch[1] : '';

        if (filenameMatch && filenameMatch[1]) {
          files.push({
            fieldName,
            filename: path.basename(filenameMatch[1]),
            mimeType: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
            data: bodyBuf
          });
        } else if (fieldName) {
          fields[fieldName] = bodyBuf.toString('utf8');
        }
      }
    }

    cursor = nextCursor;
  }

  return { fields, files };
}

function sanitizeFileName(name) {
  return String(name || 'document')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
}

function serveStaticFile(reqPath, res) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const safePath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(fullPath).pipe(res);
}

ensureDirs();
let authConfig = ensureAuthConfig();
createSampleOfferLetterIfEmpty().catch((err) => console.error('Sample doc init error:', err.message));

// ---- GITHUB PROXY (cached, optional token) ----
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GH_CACHE_MS = 15 * 60 * 1000;
let ghCache = { payload: null, expiresAt: 0 };

function ghHeaders() {
  return {
    'User-Agent': 'personal-portfolio',
    Accept: 'application/vnd.github+json',
    ...(GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {})
  };
}

async function ghFetch(url) {
  const res = await fetch(url, { headers: ghHeaders() });
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  return res.json();
}

function pickTopRepos(repos, featuredPatterns, limit = 3) {
  const patterns = (featuredPatterns || []).map((p) => String(p).toLowerCase()).filter(Boolean);
  const score = (r) => (r.stargazers_count || 0) * 3 + (r.forks_count || 0) * 2;
  const matched = [];
  const used = new Set();
  for (const pat of patterns) {
    const found = repos.find((r) => !used.has(r.id) && r.name.toLowerCase().includes(pat));
    if (found) {
      used.add(found.id);
      matched.push(found);
    }
  }
  const rest = repos
    .filter((r) => !used.has(r.id))
    .sort((a, b) => score(b) - score(a) || new Date(b.pushed_at) - new Date(a.pushed_at));
  return [...matched, ...rest].slice(0, limit);
}

async function buildGitHubPayload() {
  const portfolio = readPortfolio();
  const githubUrl = portfolio.profile?.github || '';
  const match = githubUrl.match(/github\.com\/([A-Za-z0-9-]+)/);
  if (!match) return { configured: false };
  const username = match[1];

  const [user, repos, androidRepo] = await Promise.all([
    ghFetch(`https://api.github.com/users/${username}`),
    ghFetch(`https://api.github.com/users/${username}/repos?sort=pushed&per_page=30`),
    ghFetch(`https://api.github.com/repos/${username}/FlutterAndroid`).catch(() => null)
  ]);

  const topRepos = pickTopRepos(repos, portfolio.profile?.featuredRepos, 3);

  const langResults = await Promise.allSettled(
    topRepos.map((r) => ghFetch(`https://api.github.com/repos/${username}/${r.name}/languages`))
  );
  const totals = {};
  langResults.forEach((res) => {
    if (res.status !== 'fulfilled') return;
    Object.entries(res.value || {}).forEach(([lang, bytes]) => {
      totals[lang] = (totals[lang] || 0) + bytes;
    });
  });
  const languages = Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([lang, bytes]) => ({ lang, bytes }));

  const slimRepo = (r) => ({
    id: r.id,
    name: r.name,
    description: r.description || '',
    language: r.language || '',
    stargazers_count: r.stargazers_count || 0,
    forks_count: r.forks_count || 0,
    fork: Boolean(r.fork),
    pushed_at: r.pushed_at || '',
    html_url: r.html_url || ''
  });

  return {
    configured: true,
    username,
    profileUrl: `https://github.com/${username}`,
    user: {
      public_repos: user.public_repos || 0,
      followers: user.followers || 0,
      following: user.following || 0
    },
    originalCount: repos.filter((r) => !r.fork).length,
    repos: topRepos.map(slimRepo),
    featuredNames: (portfolio.profile?.featuredRepos || []).map((p) => p.toLowerCase()),
    languages,
    androidRepo: androidRepo
      ? {
          name: androidRepo.name,
          description: androidRepo.description || '',
          language: androidRepo.language || '',
          stargazers_count: androidRepo.stargazers_count || 0,
          forks_count: androidRepo.forks_count || 0,
          pushed_at: androidRepo.pushed_at || '',
          html_url: androidRepo.html_url || ''
        }
      : null
  };
}

const requestHandler = async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(parsedUrl.pathname);
    const method = req.method.toUpperCase();
    await ensureRemoteData();
    const isOwner = isOwnerRequest(req, authConfig);

    // ---- AUTH ENDPOINTS ----
    if (pathname === '/api/auth/status' && method === 'GET') {
      return sendJson(res, 200, { isOwner });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readJsonBody(req);
      if (!verifyPasscode(body.passcode, authConfig)) {
        return sendError(res, 401, 'Invalid owner passcode.');
      }
      const token = signToken(
        { role: 'owner', exp: Date.now() + SESSION_TTL_MS },
        authConfig.sessionSecret
      );
      const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
      return sendJson(res, 200, { isOwner: true }, { 'Set-Cookie': cookie });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookie = `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`;
      return sendJson(res, 200, { isOwner: false }, { 'Set-Cookie': cookie });
    }

    if (pathname === '/api/auth/change-passcode' && method === 'POST') {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const body = await readJsonBody(req);
      const current = String(body.currentPasscode || '');
      const next = String(body.newPasscode || '');
      if (!verifyPasscode(current, authConfig)) {
        return sendError(res, 403, 'Current passcode is incorrect.');
      }
      if (next.length < 4) {
        return sendError(res, 400, 'New passcode must be at least 4 characters.');
      }
      const { salt, hash } = hashPasscode(next);
      authConfig = {
        ...authConfig,
        salt,
        hash,
        updatedAt: new Date().toISOString()
      };
      await writeAuthConfig();
      return sendJson(res, 200, { ok: true, message: 'Owner passcode updated.' });
    }

    // ---- PORTFOLIO READ (PUBLIC VIEWER + OWNER) ----
    if (pathname === '/api/portfolio' && method === 'GET') {
      const portfolio = readPortfolio();
      const cookies = parseCookies(req);
      const extraHeaders = {};
      if (!cookies.portfolio_visit) {
        portfolio.meta.visits += 1;
        await writePortfolio(portfolio);
        extraHeaders['Set-Cookie'] = `portfolio_visit=1; Path=/; SameSite=Strict; Max-Age=${60 * 60 * 24 * 30}`;
      }
      return sendJson(res, 200, { ...portfolio, isOwner }, extraHeaders);
    }

    // ---- PROFILE UPDATE (OWNER ONLY) ----
    if (pathname === '/api/profile' && method === 'PUT') {
      if (!isOwner) return sendError(res, 401, 'Viewer mode is read-only. Sign in as Owner to edit.');
      const body = await readJsonBody(req);
      const portfolio = readPortfolio();
      portfolio.profile = {
        ...portfolio.profile,
        name: String(body.name ?? portfolio.profile.name).trim(),
        monogram: String(body.monogram ?? portfolio.profile.monogram).trim().slice(0, 4).toUpperCase(),
        headline: String(body.headline ?? portfolio.profile.headline).trim(),
        roles: Array.isArray(body.roles)
          ? body.roles.map((r) => String(r).trim()).filter(Boolean)
          : portfolio.profile.roles,
        availability: String(body.availability ?? portfolio.profile.availability).trim(),
        location: String(body.location ?? portfolio.profile.location).trim(),
        email: String(body.email ?? portfolio.profile.email).trim(),
        phone: String(body.phone ?? portfolio.profile.phone).trim(),
        github: String(body.github ?? portfolio.profile.github).trim(),
        linkedin: String(body.linkedin ?? portfolio.profile.linkedin).trim(),
        website: String(body.website ?? portfolio.profile.website).trim(),
        photo: String(body.photo ?? portfolio.profile.photo ?? '').trim().slice(0, 500),
        currently: {
          learning: String(body.currently?.learning ?? portfolio.profile.currently?.learning ?? '').trim(),
          building: String(body.currently?.building ?? portfolio.profile.currently?.building ?? '').trim(),
          reading: String(body.currently?.reading ?? portfolio.profile.currently?.reading ?? '').trim(),
          openTo: String(body.currently?.openTo ?? portfolio.profile.currently?.openTo ?? '').trim(),
          aspiring: String(body.currently?.aspiring ?? portfolio.profile.currently?.aspiring ?? '').trim()
        },
        featuredRepos: Array.isArray(body.featuredRepos)
          ? body.featuredRepos.map((r) => String(r).trim()).filter(Boolean).slice(0, 12)
          : (portfolio.profile.featuredRepos || []),
        bio: String(body.bio ?? portfolio.profile.bio).trim(),
        quote: String(body.quote ?? portfolio.profile.quote).trim(),
        stats: Array.isArray(body.stats) ? body.stats.slice(0, 4) : portfolio.profile.stats
      };
      await writePortfolio(portfolio);
      return sendJson(res, 200, portfolio.profile);
    }

    // ---- EXPERIENCES CRUD (OWNER ONLY) ----
    if (pathname === '/api/experiences' && method === 'POST') {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const body = await readJsonBody(req);
      const portfolio = readPortfolio();
      const item = {
        id: `exp-${crypto.randomUUID().slice(0, 8)}`,
        role: String(body.role || '').trim(),
        organization: String(body.organization || '').trim(),
        period: String(body.period || '').trim(),
        location: String(body.location || '').trim(),
        type: String(body.type || 'Internship').trim(),
        summary: String(body.summary || '').trim()
      };
      if (!item.role || !item.organization) {
        return sendError(res, 400, 'Role and organization are required.');
      }
      portfolio.experiences.unshift(item);
      await writePortfolio(portfolio);
      return sendJson(res, 201, item);
    }

    if (pathname.startsWith('/api/experiences/') && (method === 'PUT' || method === 'DELETE')) {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const id = pathname.replace('/api/experiences/', '');
      const portfolio = readPortfolio();
      const idx = portfolio.experiences.findIndex((e) => e.id === id);
      if (idx === -1) return sendError(res, 404, 'Experience entry not found.');

      if (method === 'DELETE') {
        portfolio.experiences.splice(idx, 1);
        await writePortfolio(portfolio);
        return sendJson(res, 200, { deleted: id });
      }

      const body = await readJsonBody(req);
      portfolio.experiences[idx] = {
        ...portfolio.experiences[idx],
        role: String(body.role ?? portfolio.experiences[idx].role).trim(),
        organization: String(body.organization ?? portfolio.experiences[idx].organization).trim(),
        period: String(body.period ?? portfolio.experiences[idx].period).trim(),
        location: String(body.location ?? portfolio.experiences[idx].location).trim(),
        type: String(body.type ?? portfolio.experiences[idx].type).trim(),
        summary: String(body.summary ?? portfolio.experiences[idx].summary).trim()
      };
      await writePortfolio(portfolio);
      return sendJson(res, 200, portfolio.experiences[idx]);
    }

    // ---- PROJECTS CRUD (OWNER ONLY) ----
    if (pathname === '/api/projects' && method === 'POST') {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const body = await readJsonBody(req);
      const portfolio = readPortfolio();
      const item = {
        id: `proj-${crypto.randomUUID().slice(0, 8)}`,
        title: String(body.title || '').trim(),
        category: String(body.category || 'Web').trim(),
        year: String(body.year || new Date().getFullYear()).trim(),
        summary: String(body.summary || '').trim(),
        tags: Array.isArray(body.tags)
          ? body.tags.map((t) => String(t).trim()).filter(Boolean)
          : String(body.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
        liveUrl: String(body.liveUrl || '').trim(),
        repoUrl: String(body.repoUrl || '').trim(),
        featured: Boolean(body.featured)
      };
      if (!item.title) return sendError(res, 400, 'Project title is required.');
      portfolio.projects.unshift(item);
      await writePortfolio(portfolio);
      return sendJson(res, 201, item);
    }

    if (pathname.startsWith('/api/projects/') && (method === 'PUT' || method === 'DELETE')) {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const id = pathname.replace('/api/projects/', '');
      const portfolio = readPortfolio();
      const idx = portfolio.projects.findIndex((p) => p.id === id);
      if (idx === -1) return sendError(res, 404, 'Project not found.');

      if (method === 'DELETE') {
        portfolio.projects.splice(idx, 1);
        await writePortfolio(portfolio);
        return sendJson(res, 200, { deleted: id });
      }

      const body = await readJsonBody(req);
      const nextTags = body.tags !== undefined
        ? (Array.isArray(body.tags)
            ? body.tags.map((t) => String(t).trim()).filter(Boolean)
            : String(body.tags).split(',').map((t) => t.trim()).filter(Boolean))
        : portfolio.projects[idx].tags;

      portfolio.projects[idx] = {
        ...portfolio.projects[idx],
        title: String(body.title ?? portfolio.projects[idx].title).trim(),
        category: String(body.category ?? portfolio.projects[idx].category).trim(),
        year: String(body.year ?? portfolio.projects[idx].year).trim(),
        summary: String(body.summary ?? portfolio.projects[idx].summary).trim(),
        tags: nextTags,
        liveUrl: String(body.liveUrl ?? portfolio.projects[idx].liveUrl).trim(),
        repoUrl: String(body.repoUrl ?? portfolio.projects[idx].repoUrl).trim(),
        featured: body.featured !== undefined ? Boolean(body.featured) : portfolio.projects[idx].featured
      };
      await writePortfolio(portfolio);
      return sendJson(res, 200, portfolio.projects[idx]);
    }

    // ---- SKILLS CRUD (OWNER ONLY) ----
    if (pathname === '/api/skills' && method === 'POST') {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const body = await readJsonBody(req);
      const portfolio = readPortfolio();
      const item = {
        id: `skill-${crypto.randomUUID().slice(0, 8)}`,
        name: String(body.name || '').trim(),
        category: String(body.category || 'Core').trim(),
        level: Math.min(100, Math.max(10, Number(body.level) || 80))
      };
      if (!item.name) return sendError(res, 400, 'Skill name is required.');
      portfolio.skills.push(item);
      await writePortfolio(portfolio);
      return sendJson(res, 201, item);
    }

    if (pathname.startsWith('/api/skills/') && (method === 'PUT' || method === 'DELETE')) {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const id = pathname.replace('/api/skills/', '');
      const portfolio = readPortfolio();
      const idx = portfolio.skills.findIndex((s) => s.id === id);
      if (idx === -1) return sendError(res, 404, 'Skill not found.');

      if (method === 'DELETE') {
        portfolio.skills.splice(idx, 1);
        await writePortfolio(portfolio);
        return sendJson(res, 200, { deleted: id });
      }

      const body = await readJsonBody(req);
      portfolio.skills[idx] = {
        ...portfolio.skills[idx],
        name: String(body.name ?? portfolio.skills[idx].name).trim(),
        category: String(body.category ?? portfolio.skills[idx].category).trim(),
        level: body.level !== undefined
          ? Math.min(100, Math.max(10, Number(body.level) || 80))
          : portfolio.skills[idx].level
      };
      await writePortfolio(portfolio);
      return sendJson(res, 200, portfolio.skills[idx]);
    }

    // ---- JOURNAL / NOTES CRUD (OWNER ONLY) ----
    if (pathname === '/api/posts' && method === 'POST') {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const body = await readJsonBody(req);
      const portfolio = readPortfolio();
      const item = {
        id: `post-${crypto.randomUUID().slice(0, 8)}`,
        title: String(body.title || '').trim(),
        date: String(body.date || new Date().getFullYear().toString()).trim(),
        summary: String(body.summary || '').trim(),
        tags: Array.isArray(body.tags)
          ? body.tags.map((t) => String(t).trim()).filter(Boolean)
          : String(body.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
        body: String(body.body || '').trim()
      };
      if (!item.title) return sendError(res, 400, 'Post title is required.');
      portfolio.posts.unshift(item);
      await writePortfolio(portfolio);
      return sendJson(res, 201, item);
    }

    if (pathname.startsWith('/api/posts/') && (method === 'PUT' || method === 'DELETE')) {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const id = pathname.replace('/api/posts/', '');
      const portfolio = readPortfolio();
      const idx = portfolio.posts.findIndex((p) => p.id === id);
      if (idx === -1) return sendError(res, 404, 'Post not found.');

      if (method === 'DELETE') {
        portfolio.posts.splice(idx, 1);
        await writePortfolio(portfolio);
        return sendJson(res, 200, { deleted: id });
      }

      const body = await readJsonBody(req);
      const nextTags = body.tags !== undefined
        ? (Array.isArray(body.tags)
            ? body.tags.map((t) => String(t).trim()).filter(Boolean)
            : String(body.tags).split(',').map((t) => t.trim()).filter(Boolean))
        : portfolio.posts[idx].tags;

      portfolio.posts[idx] = {
        ...portfolio.posts[idx],
        title: String(body.title ?? portfolio.posts[idx].title).trim(),
        date: String(body.date ?? portfolio.posts[idx].date).trim(),
        summary: String(body.summary ?? portfolio.posts[idx].summary).trim(),
        tags: nextTags,
        body: String(body.body ?? portfolio.posts[idx].body).trim()
      };
      await writePortfolio(portfolio);
      return sendJson(res, 200, portfolio.posts[idx]);
    }

    // ---- DASHBOARDS (EXCEL & POWER BI) ----
    if (pathname === '/api/dashboards' && method === 'POST') {
      if (!isOwner) return sendError(res, 401, 'Viewer mode is read-only. Sign in as Owner to upload dashboards.');
      const contentType = req.headers['content-type'] || '';
      if (!contentType.toLowerCase().includes('multipart/form-data')) {
        return sendError(res, 400, 'Multipart form data required.');
      }

      const raw = await readRawBody(req, MAX_UPLOAD_BYTES);
      const { fields, files } = parseMultipart(raw, contentType);
      if (!files.length) {
        return sendError(res, 400, 'Please select a dashboard file to upload.');
      }

      const file = files[0];
      const safeOrig = sanitizeFileName(file.filename);
      const ext = path.extname(safeOrig).toLowerCase();
      const storedName = `${Date.now()}-${crypto.randomUUID().slice(0, 6)}-${safeOrig}`;
      await saveUploadFile(storedName, file.data, file.mimeType);

      const detectedMime = MIME_TYPES[ext] || file.mimeType || 'application/octet-stream';
      const item = {
        id: `dash-${crypto.randomUUID().slice(0, 8)}`,
        title: String(fields.title || safeOrig).trim(),
        category: String(fields.category || 'Excel Dashboard').trim(),
        issuer: String(fields.issuer || '').trim(),
        issuedDate: String(fields.issuedDate || '').trim(),
        description: String(fields.description || '').trim(),
        originalName: safeOrig,
        storedName,
        mimeType: detectedMime,
        size: file.data.length,
        uploadedAt: new Date().toISOString()
      };

      const portfolio = readPortfolio();
      portfolio.dashboards.unshift(item);
      await writePortfolio(portfolio);
      return sendJson(res, 201, item);
    }

    if (pathname.startsWith('/api/dashboards/') && method === 'GET') {
      const isDownload = pathname.endsWith('/download');
      const id = isDownload
        ? pathname.replace('/api/dashboards/', '').replace(/\/download$/, '')
        : pathname.replace('/api/dashboards/', '');

      const portfolio = readPortfolio();
      const dash = portfolio.dashboards.find((d) => d.id === id);
      if (!dash) return sendError(res, 404, 'Dashboard not found.');

      const safeStored = path.basename(dash.storedName);
      const fileBuf = await readUploadFile(safeStored);
      if (!fileBuf) {
        return sendError(res, 404, 'Stored file missing.');
      }

      const dispositionType = isDownload ? 'attachment' : 'inline';
      res.writeHead(200, {
        'Content-Type': dash.mimeType || 'application/octet-stream',
        'Content-Disposition': `${dispositionType}; filename="${sanitizeFileName(dash.originalName)}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': fileBuf.length
      });
      return res.end(fileBuf);
    }

    if (pathname.startsWith('/api/dashboards/') && (method === 'PUT' || method === 'DELETE')) {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const id = pathname.replace('/api/dashboards/', '');
      const portfolio = readPortfolio();
      const idx = portfolio.dashboards.findIndex((d) => d.id === id);
      if (idx === -1) return sendError(res, 404, 'Dashboard not found.');

      if (method === 'DELETE') {
        const [removed] = portfolio.dashboards.splice(idx, 1);
        await writePortfolio(portfolio);
        await deleteUploadFile(removed.storedName);
        return sendJson(res, 200, { deleted: id });
      }

      const body = await readJsonBody(req);
      portfolio.dashboards[idx] = {
        ...portfolio.dashboards[idx],
        title: String(body.title ?? portfolio.dashboards[idx].title).trim(),
        category: String(body.category ?? portfolio.dashboards[idx].category).trim(),
        issuer: String(body.issuer ?? portfolio.dashboards[idx].issuer).trim(),
        issuedDate: String(body.issuedDate ?? portfolio.dashboards[idx].issuedDate).trim(),
        description: String(body.description ?? portfolio.dashboards[idx].description).trim()
      };
      await writePortfolio(portfolio);
      return sendJson(res, 200, portfolio.dashboards[idx]);
    }

    // ---- DOCUMENTS / OFFER LETTER VAULT ----
    if (pathname === '/api/files' && method === 'POST') {
      if (!isOwner) return sendError(res, 401, 'Viewer mode is read-only. Sign in as Owner to upload files.');
      const contentType = req.headers['content-type'] || '';
      if (!contentType.toLowerCase().includes('multipart/form-data')) {
        return sendError(res, 400, 'Multipart form data required.');
      }

      const raw = await readRawBody(req, MAX_UPLOAD_BYTES);
      const { fields, files } = parseMultipart(raw, contentType);
      if (!files.length) {
        return sendError(res, 400, 'Please select a file to upload.');
      }

      const file = files[0];
      const safeOrig = sanitizeFileName(file.filename);
      const ext = path.extname(safeOrig).toLowerCase();
      const storedName = `${Date.now()}-${crypto.randomUUID().slice(0, 6)}-${safeOrig}`;
      await saveUploadFile(storedName, file.data, file.mimeType);

      const detectedMime = MIME_TYPES[ext] || file.mimeType || 'application/octet-stream';
      const docItem = {
        id: `doc-${crypto.randomUUID().slice(0, 8)}`,
        title: String(fields.title || safeOrig).trim(),
        category: String(fields.category || 'Internship Offer Letter').trim(),
        issuer: String(fields.issuer || '').trim(),
        issuedDate: String(fields.issuedDate || '').trim(),
        description: String(fields.description || '').trim(),
        originalName: safeOrig,
        storedName,
        mimeType: detectedMime,
        size: file.data.length,
        uploadedAt: new Date().toISOString()
      };

      const portfolio = readPortfolio();
      portfolio.documents.unshift(docItem);
      await writePortfolio(portfolio);
      return sendJson(res, 201, docItem);
    }

    if (pathname.startsWith('/api/files/') && method === 'GET') {
      const isDownload = pathname.endsWith('/download');
      const id = isDownload
        ? pathname.replace('/api/files/', '').replace(/\/download$/, '')
        : pathname.replace('/api/files/', '');

      const portfolio = readPortfolio();
      const doc = portfolio.documents.find((d) => d.id === id);
      if (!doc) return sendError(res, 404, 'Document not found.');

      const safeStored = path.basename(doc.storedName);
      const fileBuf = await readUploadFile(safeStored);
      if (!fileBuf) {
        return sendError(res, 404, 'Stored file missing.');
      }

      const dispositionType = isDownload ? 'attachment' : 'inline';
      res.writeHead(200, {
        'Content-Type': doc.mimeType || 'application/octet-stream',
        'Content-Disposition': `${dispositionType}; filename="${sanitizeFileName(doc.originalName)}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': fileBuf.length
      });
      return res.end(fileBuf);
    }

    if (pathname.startsWith('/api/files/') && (method === 'PUT' || method === 'DELETE')) {
      if (!isOwner) return sendError(res, 401, 'Owner authentication required.');
      const id = pathname.replace('/api/files/', '');
      const portfolio = readPortfolio();
      const idx = portfolio.documents.findIndex((d) => d.id === id);
      if (idx === -1) return sendError(res, 404, 'Document not found.');

      if (method === 'DELETE') {
        const [removed] = portfolio.documents.splice(idx, 1);
        await writePortfolio(portfolio);
        await deleteUploadFile(removed.storedName);
        return sendJson(res, 200, { deleted: id });
      }

      const body = await readJsonBody(req);
      portfolio.documents[idx] = {
        ...portfolio.documents[idx],
        title: String(body.title ?? portfolio.documents[idx].title).trim(),
        category: String(body.category ?? portfolio.documents[idx].category).trim(),
        issuer: String(body.issuer ?? portfolio.documents[idx].issuer).trim(),
        issuedDate: String(body.issuedDate ?? portfolio.documents[idx].issuedDate).trim(),
        description: String(body.description ?? portfolio.documents[idx].description).trim()
      };
      await writePortfolio(portfolio);
      return sendJson(res, 200, portfolio.documents[idx]);
    }

    // ---- GITHUB PROXY (cached) ----
    if (pathname === '/api/github' && method === 'GET') {
      if (ghCache.payload && Date.now() < ghCache.expiresAt) {
        return sendJson(res, 200, ghCache.payload);
      }
      try {
        const payload = await buildGitHubPayload();
        if (!payload.error) {
          ghCache = { payload, expiresAt: Date.now() + GH_CACHE_MS };
        }
        return sendJson(res, 200, payload);
      } catch (err) {
        console.error('GitHub proxy error:', err.message);
        return sendJson(res, 200, { configured: true, error: true });
      }
    }

    if (pathname.startsWith('/api/')) {
      return sendError(res, 404, 'API route not found.');
    }

    // ---- STATIC FRONTEND ----
    serveStaticFile(pathname, res);
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return sendError(res, 413, 'File exceeds 25 MB limit.');
    }
    if (err.message === 'INVALID_JSON') {
      return sendError(res, 400, 'Invalid JSON body.');
    }
    console.error('Server error:', err);
    return sendError(res, 500, 'Internal server error.');
  }
};

if (IS_VERCEL) {
  module.exports = requestHandler;
} else {
  const server = http.createServer(requestHandler);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Portfolio server running at http://0.0.0.0:${PORT}`);
  });
}
