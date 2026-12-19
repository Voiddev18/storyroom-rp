import {
  buildBrainstormPrompt,
  buildSceneImagePrompt,
  buildTurnSystemPrompt,
  buildWorldGenPrompt,
  extractJsonObject,
  filterAbacusModels,
  filterGroqModels
} from './js/prompts.js';

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function timingSafeMatch(expected, provided) {
  const a = new TextEncoder().encode(String(expected || ''));
  const b = new TextEncoder().encode(String(provided || ''));
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a[i] || 0) ^ (b[i] || 0);
  }
  return diff === 0;
}

function checkPasscode(request, env) {
  const expected = env.APP_PASSCODE || '';
  if (!expected) return true;
  const provided = request.headers.get('x-app-passcode') || '';
  return timingSafeMatch(expected, provided);
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(val, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeSaveId(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 64);
}

function normalizeChatMessages(messages) {
  const sysParts = [];
  const rawTurns = [];
  for (const m of messages || []) {
    if (!m || !m.role) continue;
    const text = String(m.content || '').trim();
    if (!text) continue;
    if (m.role === 'system') {
      sysParts.push(text);
    } else if (m.role === 'user' || m.role === 'assistant') {
      rawTurns.push({ role: m.role, content: text });
    }
  }

  // Merge consecutive same-role messages so strict OpenAI/DeepSeek/GLM templates never fail
  const turns = [];
  for (const t of rawTurns) {
    const prev = turns[turns.length - 1];
    if (prev && prev.role === t.role) {
      prev.content = `${prev.content}\n\n${t.content}`;
    } else {
      turns.push({ ...t });
    }
  }

  // Ensure the first non-system turn is always 'user'
  if (turns.length && turns[0].role === 'assistant') {
    turns.unshift({ role: 'user', content: '[Opening scene]' });
  }

  const out = [];
  if (sysParts.length) {
    out.push({ role: 'system', content: sysParts.join('\n\n') });
  }
  out.push(...turns);
  return out;
}

async function callLlmProvider(env, { provider = 'groq', apiKey, model, temperature, maxTokens = 2200, messages }) {
  const isAbacus = provider === 'abacus';
  const endpoint = isAbacus
    ? 'https://routellm.abacus.ai/v1/chat/completions'
    : 'https://api.groq.com/openai/v1/chat/completions';
  const key = apiKey || (isAbacus ? env.ABACUS_API_KEY : env.GROQ_API_KEY);
  if (!key) {
    const err = new Error(isAbacus ? 'Missing ABACUS_API_KEY secret on Cloudflare' : 'Missing GROQ_API_KEY secret on Cloudflare');
    err.statusCode = 400;
    throw err;
  }

  const chosenModel = model || (isAbacus ? 'claude-sonnet-5-5' : 'openai/gpt-oss-120b');
  const effectiveMaxTokens = isAbacus && !/^claude/i.test(chosenModel)
    ? Math.max(maxTokens, 2600)
    : maxTokens;
  const normalizedMessages = normalizeChatMessages(messages);

  const runFetch = async (useJsonFormat) => {
    const body = {
      model: chosenModel,
      temperature: typeof temperature === 'number' ? temperature : 0.85,
      max_tokens: effectiveMaxTokens,
      messages: normalizedMessages
    };
    if (useJsonFormat) body.response_format = { type: 'json_object' };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`
      },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    return { res, data, modelName: body.model };
  };

  let { res, data, modelName } = await runFetch(true);
  if (!res.ok && (res.status === 400 || res.status === 422)) {
    // Fallback if a specific model does not accept response_format: json_object
    ({ res, data, modelName } = await runFetch(false));
  }

  if (!res.ok) {
    const err = new Error(data?.error?.message || `${isAbacus ? 'Abacus AI' : 'Groq'} (${modelName}) returned HTTP ${res.status}`);
    err.statusCode = res.status;
    throw err;
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error(`Empty response from ${modelName}`);
  return {
    parsed: extractJsonObject(content),
    usage: data.usage || null,
    model: data.model || modelName
  };
}

async function decodeWorkersAiImage(resp, modelLabel) {
  if (!resp) return null;
  const hdrs = {
    'Content-Type': 'image/jpeg',
    'Cache-Control': 'public, max-age=3600',
    'X-Image-Model': modelLabel
  };
  if (resp instanceof ReadableStream || resp instanceof Uint8Array || resp instanceof ArrayBuffer) {
    return new Response(resp, { status: 200, headers: hdrs });
  }
  if (typeof resp.image === 'string' && resp.image.length > 50) {
    const bin = atob(resp.image);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Response(bytes, { status: 200, headers: hdrs });
  }
  return null;
}

async function handleImageProxy(url, env) {
  const prompt = (url.searchParams.get('prompt') || '').trim();
  if (!prompt) return jsonResponse({ error: 'prompt query parameter is required' }, 400);

  const mode = (url.searchParams.get('mode') || 'hd').toLowerCase();
  const quality = (url.searchParams.get('quality') || 'hd').toLowerCase();
  const width = clampInt(url.searchParams.get('width'), 256, 1024, 1024);
  const height = clampInt(url.searchParams.get('height'), 256, 1024, 680);
  const seed = clampInt(url.searchParams.get('seed'), 1, 9_999_999, Math.floor(Math.random() * 9_000_000) + 1);
  const styled = `${prompt}, candid realistic photograph, natural lighting, sharp focus, high detail`;

  // 1. Prefer Cloudflare Workers AI when mode !== 'quick':
  //    - 'ultra' uses FLUX.2 Klein 9B (~7/day free on 10k Neurons)
  //    - 'hd' (default) uses FLUX.2 Klein 4B (~95-125/day free) -> FLUX.1 Schnell (~130/day)
  if (mode !== 'quick' && env?.AI) {
    const flux2Model = quality === 'ultra'
      ? '@cf/black-forest-labs/flux-2-klein-9b'
      : '@cf/black-forest-labs/flux-2-klein-4b';
    const flux2Label = quality === 'ultra' ? 'cf-flux-2-klein-9b' : 'cf-flux-2-klein-4b';

    try {
      const form = new FormData();
      form.append('prompt', styled);
      form.append('width', String(width));
      form.append('height', String(height));
      const formResp = new Response(form);
      const flux2 = await env.AI.run(flux2Model, {
        multipart: {
          body: formResp.body,
          contentType: formResp.headers.get('content-type')
        }
      });
      const out2 = await decodeWorkersAiImage(flux2, flux2Label);
      if (out2) return out2;
    } catch {
      // fall through to flux-1-schnell
    }

    try {
      const flux1 = await env.AI.run('@cf/black-forest-labs/flux-1-schnell', {
        prompt: styled,
        steps: 6,
        seed
      });
      const out1 = await decodeWorkersAiImage(flux1, 'cf-flux-1-schnell');
      if (out1) return out1;
    } catch {
      // fall through to Pollinations fallback
    }
  }

  // 2. Quick mode or fallback to Pollinations when Workers AI quota is exhausted
  const upstreamUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(styled)}?width=${width}&height=${height}&nologo=true&seed=${seed}`;

  let upstream = await fetch(upstreamUrl, { headers: { 'User-Agent': 'StoryroomRP/1.0' } });
  if (upstream.status === 503) {
    await new Promise((r) => setTimeout(r, 1200));
    upstream = await fetch(upstreamUrl, { headers: { 'User-Agent': 'StoryroomRP/1.0' } });
  }
  if (!upstream.ok) {
    if (upstream.status === 429 || upstream.status === 402 || upstream.status === 503) {
      return jsonResponse({ error: 'Quick image service is on ~45s cooldown — try again in a moment.' }, 429);
    }
    const errBody = await upstream.json().catch(() => null);
    const errMsg = errBody?.error?.message || `Image generator returned HTTP ${upstream.status}`;
    return jsonResponse({ error: errMsg }, 502);
  }

  const contentType = upstream.headers.get('content-type') || 'image/jpeg';
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
      'X-Image-Model': mode === 'quick' ? 'pollinations-quick' : 'pollinations-fallback'
    }
  });
}

const KV_FREE_LIMIT_BYTES = 1024 * 1024 * 1024; // 1 GB Cloudflare KV free plan storage limit

function countStateImages(state) {
  return Array.isArray(state?.messages) ? state.messages.filter((m) => m && m.imageUrl).length : 0;
}

async function handleSavesKv(request, env, pathname) {
  const kv = env.SAVES_KV;
  if (!kv) {
    return jsonResponse({ error: 'Cloudflare KV (SAVES_KV) is not bound yet' }, 501);
  }

  if (request.method === 'GET' && pathname === '/api/saves') {
    const [listed, activeMeta] = await Promise.all([
      kv.list({ prefix: 'save:' }),
      kv.get('meta:active_story_id', 'json').catch(() => null)
    ]);
    const saves = [];
    let totalBytes = 0;
    for (const entry of listed.keys || []) {
      let m = entry.metadata ? { ...entry.metadata } : null;
      if (!m || typeof m.byteSize !== 'number') {
        const raw = await kv.get(entry.name, 'text').catch(() => '');
        const byteSize = raw ? new TextEncoder().encode(raw).length : 0;
        const doc = raw ? JSON.parse(raw) : null;
        if (doc) {
          m = {
            id: doc.id,
            storyId: doc.state?.storyId || doc.id,
            name: doc.name,
            title: doc.state?.title || 'Story',
            protagonist: doc.state?.protagonist?.name || 'Protagonist',
            turn: doc.state?.turn || 1,
            updatedAt: doc.updatedAt || 0,
            status: doc.status === 'archived' ? 'archived' : 'active',
            imageCount: countStateImages(doc.state),
            byteSize
          };
        }
      }
      if (m) {
        totalBytes += Number(m.byteSize || 0);
        if (m.id !== 'live_current') saves.push(m);
      }
    }
    const filteredSaves = saves.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return jsonResponse({
      saves: filteredSaves,
      activeStoryId: activeMeta?.storyId || '',
      storage: {
        totalBytes,
        limitBytes: KV_FREE_LIMIT_BYTES,
        percent: Number(((totalBytes / KV_FREE_LIMIT_BYTES) * 100).toFixed(4)),
        count: filteredSaves.length
      }
    });
  }

  if (request.method === 'GET' && pathname === '/api/saves/active') {
    const activeMeta = await kv.get('meta:active_story_id', 'json').catch(() => null);
    let doc = null;
    if (activeMeta?.storyId) {
      doc = await kv.get(`save:${activeMeta.storyId}`, 'json').catch(() => null);
    }
    if (!doc) {
      doc = await kv.get('save:live_current', 'json').catch(() => null);
    }
    if (!doc) {
      return jsonResponse({ exists: false, state: null }, 200);
    }
    return jsonResponse(doc);
  }

  if (request.method === 'POST' && pathname === '/api/saves') {
    const body = await request.json().catch(() => ({}));
    const { id, name, state, status = 'active', isActive = false } = body;
    if (!state || !state.protagonist) {
      return jsonResponse({ error: 'Valid story state is required' }, 400);
    }
    const saveName = String(name || state.title || 'Saved Roleplay').trim().slice(0, 80);
    const saveId = sanitizeSaveId(id || state.storyId || `${saveName}_${Date.now().toString(36)}`);
    const saveStatus = status === 'archived' ? 'archived' : 'active';
    const updatedAt = Date.now();
    state.updatedAt = updatedAt;
    const doc = { id: saveId, name: saveName, status: saveStatus, updatedAt, state };
    const serialized = JSON.stringify(doc);
    const byteSize = new TextEncoder().encode(serialized).length;
    const meta = {
      id: saveId,
      storyId: state.storyId || saveId,
      name: saveName,
      title: state.title || 'Story',
      protagonist: state.protagonist?.name || 'Protagonist',
      turn: state.turn || 1,
      updatedAt,
      status: saveStatus,
      imageCount: countStateImages(state),
      byteSize
    };
    await kv.put(`save:${saveId}`, serialized, { metadata: meta });
    if (isActive) {
      await kv.put('meta:active_story_id', JSON.stringify({ storyId: saveId, updatedAt }));
      if (saveId !== 'live_current') {
        await kv.delete('save:live_current').catch(() => {});
      }
    }
    return jsonResponse({ save: meta, activeStoryId: isActive ? saveId : undefined });
  }

  const saveId = sanitizeSaveId(pathname.slice('/api/saves/'.length));
  if (!saveId) return jsonResponse({ error: 'Invalid save ID' }, 400);

  if (request.method === 'GET') {
    const doc = await kv.get(`save:${saveId}`, 'json');
    if (!doc) {
      if (saveId === 'live_current') return jsonResponse({ exists: false, state: null }, 200);
      return jsonResponse({ error: 'Save not found' }, 404);
    }
    return jsonResponse(doc);
  }

  if (request.method === 'PATCH') {
    const body = await request.json().catch(() => ({}));
    const doc = await kv.get(`save:${saveId}`, 'json').catch(() => null);
    if (!doc) return jsonResponse({ error: 'Save not found' }, 404);
    if (body.status === 'active' || body.status === 'archived') {
      doc.status = body.status;
    }
    if (body.name && String(body.name).trim()) {
      doc.name = String(body.name).trim().slice(0, 80);
    }
    doc.updatedAt = Date.now();
    const serialized = JSON.stringify(doc);
    const byteSize = new TextEncoder().encode(serialized).length;
    const meta = {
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
    };
    await kv.put(`save:${saveId}`, serialized, { metadata: meta });
    if (body.setActive) {
      await kv.put('meta:active_story_id', JSON.stringify({ storyId: saveId, updatedAt: doc.updatedAt }));
    }
    return jsonResponse({ save: meta });
  }

  if (request.method === 'DELETE') {
    if (saveId === 'live_current' || saveId.startsWith('autosave_')) {
      return jsonResponse({ error: 'Auto-save cannot be deleted' }, 403);
    }
    const activeMeta = await kv.get('meta:active_story_id', 'json').catch(() => null);
    await kv.delete(`save:${saveId}`);
    if (activeMeta?.storyId === saveId) {
      await kv.delete('meta:active_story_id').catch(() => {});
    }
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const requiresPasscode = Boolean(env.APP_PASSCODE);
    const passcodeValid = checkPasscode(request, env);

    if (request.method === 'GET' && pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        hasEnvGroqKey: Boolean(env.GROQ_API_KEY),
        hasEnvAbacusKey: Boolean(env.ABACUS_API_KEY),
        requiresPasscode,
        passcodeValid,
        hasCloudSaves: Boolean(env.SAVES_KV),
        runtime: 'cloudflare'
      });
    }

    if (!passcodeValid) {
      return jsonResponse({ error: 'Passcode required', requiresPasscode: true }, 401);
    }

    if (request.method === 'GET' && pathname === '/api/models') {
      const [groqList, abacusList] = await Promise.all([
        env.GROQ_API_KEY
          ? fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` } })
              .then((r) => r.json())
              .then((d) => filterGroqModels((d.data || []).map((m) => m.id)))
              .catch(() => [])
          : [],
        env.ABACUS_API_KEY
          ? fetch('https://routellm.abacus.ai/v1/models', { headers: { Authorization: `Bearer ${env.ABACUS_API_KEY}` } })
              .then((r) => r.json())
              .then((d) => filterAbacusModels((d.data || []).map((m) => m.id)))
              .catch(() => [])
          : []
      ]);
      return jsonResponse({ models: groqList, abacusModels: abacusList });
    }

    if (request.method === 'GET' && pathname === '/api/image') {
      return handleImageProxy(url, env);
    }

    if (request.method === 'POST' && pathname === '/api/turn') {
      try {
        const body = await request.json().catch(() => ({}));
        const { playerInput, gameState, history = [], llm = {}, lengthMode = 'standard', paceMode = 'fast' } = body;
        if (!playerInput || !gameState) {
          return jsonResponse({ error: 'playerInput and gameState are required' }, 400);
        }
        const result = await callLlmProvider(env, {
          provider: llm.provider || 'groq',
          apiKey: llm.apiKey || '',
          model: llm.model,
          temperature: llm.temperature,
          maxTokens: lengthMode === 'cinematic' ? 1650 : lengthMode === 'crisp' ? 800 : 1200,
          messages: [
            { role: 'system', content: buildTurnSystemPrompt(gameState, playerInput, lengthMode, paceMode) },
            ...(Array.isArray(history) ? history.slice(-6) : []),
            { role: 'user', content: String(playerInput).slice(0, 2000) }
          ]
        });
        return jsonResponse(result);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Turn failed' }, err.statusCode || 500);
      }
    }

    if (request.method === 'POST' && pathname === '/api/brainstorm') {
      try {
        const body = await request.json().catch(() => ({}));
        const { direction = '', characterName = '', characterLook = '', traits = '', styleReference = '', llm = {} } = body;
        const result = await callLlmProvider(env, {
          provider: llm.provider || 'groq',
          apiKey: llm.apiKey || '',
          model: llm.model,
          temperature: 0.92,
          maxTokens: 3200,
          messages: [
            {
              role: 'system',
              content: 'You are a grounded realistic interactive fiction designer. Output strictly valid JSON with realistic contemporary concepts only.'
            },
            { role: 'user', content: buildBrainstormPrompt({ direction, characterName, characterLook, traits, styleReference }) }
          ]
        });
        return jsonResponse(result);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Brainstorm failed' }, err.statusCode || 500);
      }
    }

    if (request.method === 'POST' && pathname === '/api/generate-world') {
      try {
        const body = await request.json().catch(() => ({}));
        const { promptText, characterName = '', characterLook = '', characterTraits = '', llm = {} } = body;
        if (!promptText) return jsonResponse({ error: 'promptText is required' }, 400);
        const result = await callLlmProvider(env, {
          provider: llm.provider || 'groq',
          apiKey: llm.apiKey || '',
          model: llm.model,
          temperature: 0.88,
          maxTokens: 2400,
          messages: [
            { role: 'system', content: 'You are a grounded contemporary roleplay designer. Output strictly valid JSON.' },
            { role: 'user', content: buildWorldGenPrompt(promptText, characterName, characterLook, characterTraits) }
          ]
        });
        return jsonResponse(result);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Scene creation failed' }, err.statusCode || 500);
      }
    }

    if (request.method === 'POST' && pathname === '/api/image-prompt') {
      try {
        const body = await request.json().catch(() => ({}));
        const { gameState, recentMessages = [], customHint = '', llm = {} } = body;
        if (!gameState) return jsonResponse({ error: 'gameState is required' }, 400);
        const result = await callLlmProvider(env, {
          provider: llm.provider || 'groq',
          apiKey: llm.apiKey || '',
          model: llm.model,
          temperature: 0.75,
          maxTokens: 500,
          messages: [
            { role: 'system', content: 'You turn live roleplay scenes into grounded, vivid realistic photograph prompts. Output strictly valid JSON.' },
            { role: 'user', content: buildSceneImagePrompt(gameState, recentMessages, customHint) }
          ]
        });
        return jsonResponse({ imagePrompt: result.parsed?.imagePrompt || '', usage: result.usage || null });
      } catch (err) {
        return jsonResponse({ error: err.message || 'Image prompt failed' }, err.statusCode || 500);
      }
    }

    if (pathname === '/api/saves' || pathname.startsWith('/api/saves/')) {
      return handleSavesKv(request, env, pathname);
    }

    return jsonResponse({ error: 'Unknown API endpoint' }, 404);
  }
};
