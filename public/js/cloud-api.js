import {
  buildBrainstormPrompt,
  buildTurnSystemPrompt,
  buildWorldGenPrompt,
  extractJsonObject
} from './prompts.js';

const BROWSER_SAVES_KEY = 'storyroom_saved_slots_v2';

export async function callGroqDirect({ apiKey, model, temperature = 0.85, maxTokens = 2000, messages }) {
  const key = String(apiKey || '').trim();
  if (!key) {
    throw new Error('Add your Groq API key in Model Settings to play on GitHub Pages.');
  }

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify({
      model: model || 'openai/gpt-oss-120b',
      temperature,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
      messages
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Groq returned HTTP ${res.status}`);
  }
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('Empty response from Groq');
  return {
    parsed: extractJsonObject(content),
    model: data.model || model
  };
}

export async function runDirectTurn({ playerInput, gameState, history, lengthMode, paceMode = 'fast', llm }) {
  const systemPrompt = buildTurnSystemPrompt(gameState, playerInput, lengthMode, paceMode);
  const messages = [
    { role: 'system', content: systemPrompt },
    ...(Array.isArray(history) ? history.slice(-6) : []),
    { role: 'user', content: String(playerInput).slice(0, 2000) }
  ];
  return callGroqDirect({
    apiKey: llm.apiKey,
    model: llm.model,
    maxTokens: lengthMode === 'cinematic' ? 1650 : lengthMode === 'crisp' ? 800 : 1200,
    messages
  });
}

export async function runDirectBrainstorm({ direction, characterName, characterLook, traits, styleReference, llm }) {
  return callGroqDirect({
    apiKey: llm.apiKey,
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
}

export async function runDirectWorldGen({ promptText, characterName, characterLook, characterTraits, llm }) {
  return callGroqDirect({
    apiKey: llm.apiKey,
    model: llm.model,
    temperature: 0.88,
    maxTokens: 2200,
    messages: [
      { role: 'system', content: 'You are a grounded contemporary roleplay designer. Output strictly valid JSON.' },
      { role: 'user', content: buildWorldGenPrompt(promptText, characterName, characterLook, characterTraits) }
    ]
  });
}

export function buildDirectPollinationsUrl(prompt, seed = null) {
  const clean = String(prompt || '').trim();
  const s = seed || Math.floor(Math.random() * 9_000_000) + 1;
  const styled = `${clean}, candid realistic photograph, natural lighting, sharp focus, high detail`;
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(styled)}?width=1024&height=680&nologo=true&seed=${s}`;
}

export function readBrowserSaveMap() {
  try {
    const raw = localStorage.getItem(BROWSER_SAVES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function writeBrowserSaveMap(map) {
  try {
    localStorage.setItem(BROWSER_SAVES_KEY, JSON.stringify(map));
  } catch {
    // Strip heavy base64 images if browser localStorage quota is tight
    const slim = {};
    for (const [id, doc] of Object.entries(map || {})) {
      slim[id] = {
        ...doc,
        state: {
          ...doc.state,
          messages: (doc.state?.messages || []).map((m) => ({
            ...m,
            imageUrl: m.imageUrl && String(m.imageUrl).length > 4000 ? '' : m.imageUrl
          }))
        }
      };
    }
    localStorage.setItem(BROWSER_SAVES_KEY, JSON.stringify(slim));
  }
}

export function listBrowserSaves() {
  const map = readBrowserSaveMap();
  return Object.values(map)
    .map((doc) => {
      const byteSize = new TextEncoder().encode(JSON.stringify(doc)).length;
      const imageCount = Array.isArray(doc.state?.messages) ? doc.state.messages.filter((m) => m && m.imageUrl).length : 0;
      return {
        id: doc.id,
        storyId: doc.state?.storyId || doc.id,
        name: doc.name,
        title: doc.state?.title || 'Story',
        protagonist: doc.state?.protagonist?.name || 'Protagonist',
        turn: doc.state?.turn || 1,
        updatedAt: doc.updatedAt || 0,
        status: doc.status === 'archived' ? 'archived' : 'active',
        imageCount,
        byteSize
      };
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function pushSavesToGithubGist({ token, gistId, savesMap }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new Error('GitHub token (gist scope) is required for Gist sync.');

  // Keep Gist fast and lightweight by omitting oversized inline image blobs if present
  const compactMap = {};
  for (const [id, doc] of Object.entries(savesMap || {})) {
    compactMap[id] = {
      ...doc,
      state: {
        ...doc.state,
        messages: (doc.state?.messages || []).map((m) => ({
          ...m,
          imageUrl: m.imageUrl && String(m.imageUrl).length > 8000 ? '' : m.imageUrl
        }))
      }
    };
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${cleanToken}`
  };

  let targetId = String(gistId || '').trim();
  if (!targetId) {
    // Look for an existing private STORYROOM Gist first
    const listRes = await fetch('https://api.github.com/gists?per_page=30', { headers });
    if (listRes.ok) {
      const gists = await listRes.json();
      const found = (gists || []).find((g) => g.files && g.files['storyroom-rp-saves.json']);
      if (found) targetId = found.id;
    }
  }

  const payload = {
    description: 'STORYROOM RP — Private Cloud Saves',
    public: false,
    files: {
      'storyroom-rp-saves.json': {
        content: JSON.stringify(compactMap, null, 2)
      }
    }
  };

  const url = targetId ? `https://api.github.com/gists/${encodeURIComponent(targetId)}` : 'https://api.github.com/gists';
  const method = targetId ? 'PATCH' : 'POST';
  const res = await fetch(url, { method, headers, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `GitHub Gist HTTP ${res.status}`);
  return data.id;
}

export async function pullSavesFromGithubGist({ token, gistId }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new Error('GitHub token (gist scope) is required for Gist sync.');
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${cleanToken}`
  };

  let targetId = String(gistId || '').trim();
  if (!targetId) {
    const listRes = await fetch('https://api.github.com/gists?per_page=30', { headers });
    if (!listRes.ok) throw new Error(`GitHub Gist list HTTP ${listRes.status}`);
    const gists = await listRes.json();
    const found = (gists || []).find((g) => g.files && g.files['storyroom-rp-saves.json']);
    if (!found) return { gistId: '', savesMap: {} };
    targetId = found.id;
  }

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(targetId)}`, { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `GitHub Gist HTTP ${res.status}`);
  const raw = data?.files?.['storyroom-rp-saves.json']?.content || '{}';
  return {
    gistId: data.id,
    savesMap: JSON.parse(raw)
  };
}
