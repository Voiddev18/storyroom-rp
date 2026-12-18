import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBrainstormPrompt,
  buildSceneImagePrompt,
  buildTurnSystemPrompt,
  buildWorldGenPrompt,
  extractJsonObject,
  filterAbacusModels,
  filterGroqModels
} from './public/js/prompts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const SAVES_DIR = path.join(__dirname, 'saves');
const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

// Load local .env if present without overriding existing environment variables
try {
  const envText = await fs.readFile(path.join(__dirname, '.env'), 'utf8');
  for (const rawLine of envText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (!(k in process.env)) process.env[k] = v;
    }
  }
} catch {
  // .env is optional
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

function sendJson(res, statusCode, data) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

async function readJsonBody(req, maxBytes = 512_000) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

async function callLlmProvider({ provider, apiKey, baseUrl, model, temperature, maxTokens = 2000, messages }) {
  const isLm = provider === 'lmstudio';
  const isAbacus = provider === 'abacus';
  const resolvedUrl = isLm
    ? (baseUrl || 'http://127.0.0.1:1234/v1/chat/completions')
    : isAbacus
      ? 'https://routellm.abacus.ai/v1/chat/completions'
      : 'https://api.groq.com/openai/v1/chat/completions';

  const headers = { 'Content-Type': 'application/json' };
  if (!isLm) {
    const key = apiKey || (isAbacus ? process.env.ABACUS_API_KEY : process.env.GROQ_API_KEY);
    if (!key) {
      const err = new Error(isAbacus ? 'Missing Abacus AI API key' : 'Missing Groq API key');
      err.statusCode = 400;
      throw err;
    }
    headers.Authorization = `Bearer ${key}`;
  }

  const body = {
    model: model || (isLm ? 'local-model' : isAbacus ? 'claude-sonnet-5-5' : 'openai/gpt-oss-120b'),
    temperature: typeof temperature === 'number' ? temperature : 0.85,
    max_tokens: maxTokens,
    messages
  };

  if (!isLm) {
    body.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);

  try {
    const response = await fetch(resolvedUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = data?.error?.message || `Provider returned HTTP ${response.status}`;
      const err = new Error(msg);
      err.statusCode = response.status;
      throw err;
    }
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty response from model');
    return {
      parsed: extractJsonObject(content),
      usage: data.usage || null,
      model: data.model || body.model
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function handleImageProxy(req, res, requestUrl) {
  const prompt = (requestUrl.searchParams.get('prompt') || '').trim();
  if (!prompt) {
    return sendJson(res, 400, { error: 'prompt query parameter is required' });
  }
  const width = clampInt(requestUrl.searchParams.get('width'), 256, 1024, 1024);
  const height = clampInt(requestUrl.searchParams.get('height'), 256, 1024, 680);
  const seed = clampInt(requestUrl.searchParams.get('seed'), 1, 9_999_999, Math.floor(Math.random() * 9_000_000) + 1);

  const styledPrompt = `${prompt}, candid realistic photograph, natural lighting, sharp focus, high detail`;
  const upstreamUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(styledPrompt)}?width=${width}&height=${height}&nologo=true&seed=${seed}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    let upstream = await fetch(upstreamUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'StoryroomRP/1.0' }
    });
    if (upstream.status === 503) {
      await new Promise((r) => setTimeout(r, 1200));
      upstream = await fetch(upstreamUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'StoryroomRP/1.0' }
      });
    }
    if (!upstream.ok) {
      if (upstream.status === 429 || upstream.status === 402 || upstream.status === 503) {
        return sendJson(res, 429, { error: 'Quick image service is on ~45s cooldown — try again in a moment.' });
      }
      const errBody = await upstream.json().catch(() => null);
      const errMsg = errBody?.error?.message || `Image generator returned HTTP ${upstream.status}`;
      return sendJson(res, 502, { error: errMsg });
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      return sendJson(res, 502, { error: 'Image generator did not return an image' });
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=3600',
      'X-Image-Model': 'pollinations-quick'
    });
    res.end(buf);
  } catch (err) {
    const code = err.name === 'AbortError' ? 504 : 502;
    return sendJson(res, code, { error: err.message || 'Image generation failed' });
  } finally {
    clearTimeout(timeout);
  }
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(val, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function checkPasscode(req) {
  const expected = process.env.APP_PASSCODE || '';
  if (!expected) return true;
  const provided = String(req.headers['x-app-passcode'] || '');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleApi(req, res, requestUrl) {
  const pathname = requestUrl.pathname;
  const requiresPasscode = Boolean(process.env.APP_PASSCODE);
  const passcodeValid = checkPasscode(req);

  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      hasEnvGroqKey: Boolean(process.env.GROQ_API_KEY),
      hasEnvAbacusKey: Boolean(process.env.ABACUS_API_KEY),
      requiresPasscode,
      passcodeValid,
      node: process.version
    });
  }

  if (!passcodeValid) {
    return sendJson(res, 401, { error: 'Passcode required', requiresPasscode: true });
  }

  if (req.method === 'GET' && pathname === '/api/local-phone-link') {
    const remote = req.socket?.remoteAddress || '';
    const isLocalhost = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLocalhost || requiresPasscode || process.env.RENDER || !process.env.GROQ_API_KEY) {
      return sendJson(res, 403, { error: 'Only available on local PC session' });
    }
    const url = `https://voiddev18.github.io/storyroom-rp/#groq=${encodeURIComponent(process.env.GROQ_API_KEY)}`;
    return sendJson(res, 200, { url });
  }

  if (req.method === 'GET' && pathname === '/api/models') {
    const [models, abacusModels] = await Promise.all([
      process.env.GROQ_API_KEY
        ? fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` } })
            .then((r) => r.json())
            .then((d) => filterGroqModels((d.data || []).map((m) => m.id)))
            .catch(() => [])
        : [],
      process.env.ABACUS_API_KEY
        ? fetch('https://routellm.abacus.ai/v1/models', { headers: { Authorization: `Bearer ${process.env.ABACUS_API_KEY}` } })
            .then((r) => r.json())
            .then((d) => filterAbacusModels((d.data || []).map((m) => m.id)))
            .catch(() => [])
        : []
    ]);
    return sendJson(res, 200, { models, abacusModels });
  }

  if (req.method === 'GET' && pathname === '/api/image') {
    return handleImageProxy(req, res, requestUrl);
  }

  if (req.method === 'POST' && pathname === '/api/turn') {
    try {
      const body = await readJsonBody(req);
      const { playerInput, gameState, history = [], llm = {}, lengthMode = 'standard' } = body;
      if (!playerInput || !gameState) {
        return sendJson(res, 400, { error: 'playerInput and gameState are required' });
      }

      const systemPrompt = buildTurnSystemPrompt(gameState, playerInput, lengthMode);
      const messages = [
        { role: 'system', content: systemPrompt },
        ...(Array.isArray(history) ? history.slice(-6) : []),
        { role: 'user', content: String(playerInput).slice(0, 2000) }
      ];

      const result = await callLlmProvider({
        provider: llm.provider || 'groq',
        apiKey: llm.apiKey || '',
        baseUrl: llm.baseUrl || '',
        model: llm.model || '',
        temperature: llm.temperature,
        maxTokens: lengthMode === 'cinematic' ? 1650 : lengthMode === 'crisp' ? 800 : 1200,
        messages
      });

      return sendJson(res, 200, result);
    } catch (err) {
      const code = err.statusCode || (err.name === 'AbortError' ? 504 : 500);
      return sendJson(res, code, { error: err.message || 'Turn failed' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/brainstorm') {
    try {
      const body = await readJsonBody(req);
      const { direction = '', characterName = '', characterLook = '', traits = '', styleReference = '', llm = {} } = body;
      const result = await callLlmProvider({
        provider: llm.provider || 'groq',
        apiKey: llm.apiKey || '',
        baseUrl: llm.baseUrl || '',
        model: llm.model || '',
        temperature: 0.92,
        maxTokens: 3200,
        messages: [
          {
            role: 'system',
            content: 'You are a grounded realistic interactive fiction designer. Output strictly valid JSON with realistic contemporary concepts only.'
          },
          {
            role: 'user',
            content: buildBrainstormPrompt({ direction, characterName, characterLook, traits, styleReference })
          }
        ]
      });

      return sendJson(res, 200, result);
    } catch (err) {
      const code = err.statusCode || (err.name === 'AbortError' ? 504 : 500);
      return sendJson(res, code, { error: err.message || 'Brainstorm failed' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/generate-world') {
    try {
      const body = await readJsonBody(req);
      const { promptText, characterName = '', characterLook = '', characterTraits = '', llm = {} } = body;
      if (!promptText) {
        return sendJson(res, 400, { error: 'promptText is required' });
      }

      const result = await callLlmProvider({
        provider: llm.provider || 'groq',
        apiKey: llm.apiKey || '',
        baseUrl: llm.baseUrl || '',
        model: llm.model || '',
        temperature: 0.88,
        maxTokens: 2400,
        messages: [
          {
            role: 'system',
            content: 'You are a grounded contemporary roleplay designer. Output strictly valid JSON.'
          },
          {
            role: 'user',
            content: buildWorldGenPrompt(promptText, characterName, characterLook, characterTraits)
          }
        ]
      });

      return sendJson(res, 200, result);
    } catch (err) {
      const code = err.statusCode || (err.name === 'AbortError' ? 504 : 500);
      return sendJson(res, code, { error: err.message || 'Scene creation failed' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/image-prompt') {
    try {
      const body = await readJsonBody(req);
      const { gameState, recentMessages = [], customHint = '', llm = {} } = body;
      if (!gameState) {
        return sendJson(res, 400, { error: 'gameState is required' });
      }
      const result = await callLlmProvider({
        provider: llm.provider || 'groq',
        apiKey: llm.apiKey || '',
        baseUrl: llm.baseUrl || '',
        model: llm.model || '',
        temperature: 0.75,
        maxTokens: 500,
        messages: [
          { role: 'system', content: 'You turn live roleplay scenes into grounded, vivid realistic photograph prompts. Output strictly valid JSON.' },
          { role: 'user', content: buildSceneImagePrompt(gameState, recentMessages, customHint) }
        ]
      });
      return sendJson(res, 200, { imagePrompt: result.parsed?.imagePrompt || '', usage: result.usage || null });
    } catch (err) {
      const code = err.statusCode || (err.name === 'AbortError' ? 504 : 500);
      return sendJson(res, code, { error: err.message || 'Image prompt failed' });
    }
  }

  if (pathname === '/api/saves' || pathname.startsWith('/api/saves/')) {
    return handleSavesApi(req, res, pathname);
  }

  return sendJson(res, 404, { error: 'Unknown API endpoint' });
}

function sanitizeSaveId(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 64);
}

const DISK_QUOTA_BYTES = 1024 * 1024 * 1024;
const ACTIVE_META_FILE = '_active_meta.json';

function countStateImages(state) {
  return Array.isArray(state?.messages) ? state.messages.filter((m) => m && m.imageUrl).length : 0;
}

async function readActiveStoryMeta() {
  try {
    const raw = await fs.readFile(path.join(SAVES_DIR, ACTIVE_META_FILE), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function handleSavesApi(req, res, pathname) {
  await fs.mkdir(SAVES_DIR, { recursive: true });

  if (req.method === 'GET' && pathname === '/api/saves') {
    const [entries, activeMeta] = await Promise.all([
      fs.readdir(SAVES_DIR).catch(() => []),
      readActiveStoryMeta()
    ]);
    const saves = [];
    let totalBytes = 0;
    for (const file of entries) {
      if (!file.endsWith('.json') || file === ACTIVE_META_FILE) continue;
      try {
        const raw = await fs.readFile(path.join(SAVES_DIR, file), 'utf8');
        const byteSize = Buffer.byteLength(raw, 'utf8');
        totalBytes += byteSize;
        const doc = JSON.parse(raw);
        const id = doc.id || file.replace(/\.json$/, '');
        if (id === 'live_current') continue;
        saves.push({
          id,
          storyId: doc.state?.storyId || id,
          name: doc.name || doc.state?.title || 'Untitled Save',
          title: doc.state?.title || 'Story',
          protagonist: doc.state?.protagonist?.name || 'Protagonist',
          turn: doc.state?.turn || 1,
          updatedAt: doc.updatedAt || 0,
          status: doc.status === 'archived' ? 'archived' : 'active',
          imageCount: countStateImages(doc.state),
          byteSize
        });
      } catch {
        // skip corrupted save
      }
    }
    saves.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return sendJson(res, 200, {
      saves,
      activeStoryId: activeMeta?.storyId || '',
      storage: {
        totalBytes,
        limitBytes: DISK_QUOTA_BYTES,
        percent: Number(((totalBytes / DISK_QUOTA_BYTES) * 100).toFixed(4)),
        count: saves.length
      }
    });
  }

  if (req.method === 'GET' && pathname === '/api/saves/active') {
    const activeMeta = await readActiveStoryMeta();
    const candidates = [activeMeta?.storyId, 'live_current'].filter(Boolean);
    for (const id of candidates) {
      try {
        const raw = await fs.readFile(path.join(SAVES_DIR, `${id}.json`), 'utf8');
        return sendJson(res, 200, JSON.parse(raw));
      } catch {
        // try fallback
      }
    }
    return sendJson(res, 200, { exists: false, state: null });
  }

  if (req.method === 'POST' && pathname === '/api/saves') {
    try {
      const body = await readJsonBody(req, 15_000_000);
      const { id, name, state, status = 'active', isActive = false } = body;
      if (!state || !state.protagonist) {
        return sendJson(res, 400, { error: 'Valid story state is required' });
      }
      const saveName = String(name || state.title || 'Saved Roleplay').trim().slice(0, 80);
      const saveId = sanitizeSaveId(id || state.storyId || `${saveName}_${Date.now().toString(36)}`);
      const saveStatus = status === 'archived' ? 'archived' : 'active';
      const updatedAt = Date.now();
      const doc = { id: saveId, name: saveName, status: saveStatus, updatedAt, state };
      const serialized = JSON.stringify(doc);
      const byteSize = Buffer.byteLength(serialized, 'utf8');
      await fs.writeFile(path.join(SAVES_DIR, `${saveId}.json`), serialized, 'utf8');
      if (isActive) {
        await fs.writeFile(path.join(SAVES_DIR, ACTIVE_META_FILE), JSON.stringify({ storyId: saveId, updatedAt }), 'utf8');
        if (saveId !== 'live_current') {
          await fs.unlink(path.join(SAVES_DIR, 'live_current.json')).catch(() => {});
        }
      }
      return sendJson(res, 200, {
        save: {
          id: doc.id,
          storyId: state.storyId || saveId,
          name: doc.name,
          title: state.title,
          protagonist: state.protagonist?.name,
          turn: state.turn,
          updatedAt: doc.updatedAt,
          status: saveStatus,
          imageCount: countStateImages(state),
          byteSize
        }
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message || 'Save failed' });
    }
  }

  const rawId = pathname.slice('/api/saves/'.length);
  const saveId = sanitizeSaveId(rawId);
  if (!saveId) return sendJson(res, 400, { error: 'Invalid save ID' });
  const filePath = path.join(SAVES_DIR, `${saveId}.json`);

  if (req.method === 'GET') {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      return sendJson(res, 200, JSON.parse(raw));
    } catch {
      if (saveId === 'live_current') return sendJson(res, 200, { exists: false, state: null });
      return sendJson(res, 404, { error: 'Save not found' });
    }
  }

  if (req.method === 'PATCH') {
    try {
      const body = await readJsonBody(req);
      const raw = await fs.readFile(filePath, 'utf8');
      const doc = JSON.parse(raw);
      if (body.status === 'active' || body.status === 'archived') doc.status = body.status;
      if (body.name && String(body.name).trim()) doc.name = String(body.name).trim().slice(0, 80);
      doc.updatedAt = Date.now();
      const serialized = JSON.stringify(doc);
      const byteSize = Buffer.byteLength(serialized, 'utf8');
      await fs.writeFile(filePath, serialized, 'utf8');
      if (body.setActive) {
        await fs.writeFile(path.join(SAVES_DIR, ACTIVE_META_FILE), JSON.stringify({ storyId: saveId, updatedAt: doc.updatedAt }), 'utf8');
      }
      return sendJson(res, 200, {
        save: {
          id: saveId,
          storyId: doc.state?.storyId || saveId,
          name: doc.name,
          title: doc.state?.title || 'Story',
          protagonist: doc.state?.protagonist?.name || 'Protagonist',
          turn: doc.state?.turn || 1,
          updatedAt: doc.updatedAt,
          status: doc.status === 'archived' ? 'archived' : 'active',
          imageCount: countStateImages(doc.state),
          byteSize
        }
      });
    } catch {
      return sendJson(res, 404, { error: 'Save not found' });
    }
  }

  if (req.method === 'DELETE') {
    if (saveId === 'live_current' || saveId.startsWith('autosave_')) {
      return sendJson(res, 403, { error: 'Auto-save cannot be deleted' });
    }
    await fs.unlink(filePath).catch(() => {});
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
}

async function handleStatic(res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  if (requestUrl.pathname.startsWith('/api/')) {
    return handleApi(req, res, requestUrl);
  }
  return handleStatic(res, requestUrl.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`Storyroom RP server listening at http://${HOST}:${PORT}`);
});
