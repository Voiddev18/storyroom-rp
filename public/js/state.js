import { PRESET_SCENARIOS, RP_RULES_TEMPLATE } from './scenarios.js';

export const STORAGE_KEY = 'storyroom_rp_save_v2';

export const CAST_PALETTE = [
  '#e09f5a', // warm amber
  '#7aa2f7', // crisp blue
  '#73daca', // mint teal
  '#f7768e', // coral rose
  '#bb9af7', // soft lavender
  '#e0af68', // soft gold
  '#7dcfff', // sky cyan
  '#9ece6a'  // sage green
];

export function getCastColor(state, castId, name) {
  const list = state?.cast || [];
  let idx = -1;
  if (castId) {
    idx = list.findIndex((c) => c.id === castId);
  }
  if (idx === -1 && name) {
    const lower = String(name).trim().toLowerCase();
    idx = list.findIndex((c) => c.name?.toLowerCase() === lower);
  }
  if (idx >= 0) {
    return list[idx].color || CAST_PALETTE[idx % CAST_PALETTE.length];
  }
  // Deterministic hash for unlisted speaker names
  const str = String(name || 'speaker');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return CAST_PALETTE[hash % CAST_PALETTE.length];
}

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function uid(prefix = 'm') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildImageUrl(prompt, seed = null, quality = 'hd') {
  const clean = String(prompt || '').trim();
  if (!clean) return '';
  const s = seed || Math.floor(Math.random() * 9_000_000) + 1;
  return `/api/image?prompt=${encodeURIComponent(clean)}&width=1024&height=680&quality=${encodeURIComponent(quality)}&seed=${s}`;
}

export function buildStateFromTemplate(template) {
  const sc = template.scene || {};
  const pro = template.protagonist || {};
  return {
    scenarioId: template.id || 'custom',
    title: template.title || 'Untitled Story',
    vibe: template.vibe || 'Grounded Realistic Drama',
    premise: template.premise || template.tagline || '',
    masterPrompt: template.masterPrompt || buildDefaultPrompt(template),
    turn: 1,
    protagonist: {
      name: pro.name || 'Paige',
      age: Number(pro.age || 21),
      look: pro.look || 'Everyday casual outfit, natural realism',
      traits: pro.traits || 'Shy, observant, genuine'
    },
    scene: {
      location: sc.location || 'Neighborhood Cafe',
      timeOfDay: sc.timeOfDay || 'Afternoon',
      day: Number(sc.day || 1),
      atmosphere: sc.atmosphere || 'Quiet'
    },
    cast: (template.cast || []).map((c, idx) => ({
      id: c.id || `c_${idx + 1}`,
      name: c.name || `Character ${idx + 1}`,
      role: c.role || 'Acquaintance',
      personality: c.personality || 'Grounded, realistic',
      color: c.color || CAST_PALETTE[idx % CAST_PALETTE.length],
      warmth: clamp(Number(c.warmth ?? 45), 0, 100),
      tension: clamp(Number(c.tension ?? 25), 0, 100),
      impression: c.impression || 'Still sizing you up',
      present: c.present !== false,
      memories: Array.isArray(c.memories) ? [...c.memories] : []
    })),
    threads: (template.threads || []).map((t, idx) => ({
      id: t.id || `t_${idx + 1}`,
      title: t.title || 'Live thread',
      status: t.status || 'active'
    })),
    recentFacts: [`Opening scene at ${sc.location || 'the start'}.`],
    options: {
      A: template.options?.A || 'Respond quietly and feel out the room.',
      B: template.options?.B || 'Take a small step closer and engage directly.'
    },
    messages: [
      {
        id: uid('gm'),
        role: 'gm',
        text: template.openingNarrative || 'The room settles around you, waiting for your first move.',
        dialogue: Array.isArray(template.dialogue) ? template.dialogue : [],
        imagePrompt: template.imagePrompt || '',
        imageUrl: '',
        options: {
          A: template.options?.A || 'Respond quietly and feel out the room.',
          B: template.options?.B || 'Take a small step closer and engage directly.'
        },
        timestamp: Date.now()
      }
    ],
    undoSnapshot: null
  };
}

function buildDefaultPrompt(tpl) {
  const pro = tpl.protagonist || {};
  return `Create a grounded, realistic contemporary roleplay following ${pro.name || 'the protagonist'} (${pro.age || 20}).
${tpl.premise || tpl.tagline || ''}
${RP_RULES_TEMPLATE}`;
}

export function createNewStoryState(scenarioId) {
  const tpl = PRESET_SCENARIOS.find((s) => s.id === scenarioId) || PRESET_SCENARIOS[0];
  return buildStateFromTemplate(tpl);
}

export function createOfflineIdeaFallback({ direction = '', characterName = '', characterLook = '', traits = '' }) {
  const name = characterName?.trim() || 'Paige';
  const look = characterLook?.trim() || '5\'8", dark hair, understated casual jacket, natural features';
  const traitText = traits?.trim() || 'Shy, observant, calm';
  const cleanDir = direction?.trim() || 'a rainy late-evening bookstore & coffee spot where a quiet regular keeps turning up';
  return {
    id: `custom_${Date.now().toString(36)}`,
    title: `${name} — ${cleanDir.slice(0, 32)}${cleanDir.length > 32 ? '...' : ''}`,
    vibe: 'Grounded Realistic Drama',
    premise: `Grounded modern story centered on ${name}: ${cleanDir}.`,
    protagonist: { name, age: 21, look, traits: traitText },
    scene: { location: 'Main Street — Corner Spot', timeOfDay: 'Evening, 7:10 PM', day: 1, atmosphere: 'Rain-washed glass' },
    cast: [
      {
        id: 'c_1',
        name: 'Noah Halstead',
        role: 'Familiar face in the scene',
        personality: 'Relaxed, attentive, notices small details',
        warmth: 52,
        tension: 34,
        impression: 'Curious why you look lost in thought',
        present: true,
        memories: ['Held the door when the wind kicked up outside.']
      }
    ],
    threads: [{ id: 't_1', title: `Navigate ${cleanDir}`, status: 'active' }],
    masterPrompt: `Create a grounded, realistic contemporary roleplay starring ${name} (21).
Concept: ${cleanDir}. Look: ${look}. Personality: ${traitText}.
${RP_RULES_TEMPLATE}
START: ${name} steps in out of the evening air as the scene begins.`,
    openingNarrative:
      'Rain streaks the front glass outside while warm overhead bulbs hum softly above the counter. You tuck your cold hands into your sleeves for a second, letting the hum of low voices settle around you.\n\nAcross the room, Noah glances up from where he\'s leaning near the side table, folding down the corner of a paper cup lid before catching your eye with a small, easy nod.',
    dialogue: [
      {
        castId: 'c_1',
        name: 'Noah Halstead',
        line: '"Caught the rain before it got worse, huh?"',
        tone: 'warm'
      }
    ],
    options: {
      A: 'Offer a small quiet smile and step toward the side counter.',
      B: 'Shake your hair out lightly and admit the weather caught you off guard.'
    },
    imagePrompt: 'Candid 35mm film photograph inside a warm rainy evening neighborhood cafe, window light on wet pavement outside, realistic modern aesthetic'
  };
}

export function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.protagonist || !Array.isArray(parsed.messages)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoryState(state) {
  try {
    const copy = structuredClone(state);
    copy.undoSnapshot = null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(copy));
  } catch {
    try {
      // Fallback if inline base64 images exceed localStorage ~5MB quota
      const slim = structuredClone(state);
      slim.undoSnapshot = null;
      slim.messages = (slim.messages || []).map((m) => ({
        ...m,
        imageUrl: m.imageUrl && String(m.imageUrl).length > 4000 ? '' : m.imageUrl
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    } catch {
      // ignore storage errors
    }
  }
}

export function snapshotForUndo(state) {
  const clone = structuredClone(state);
  clone.undoSnapshot = null;
  return clone;
}

export function applyStateChanges(state, changes = {}, turnPayload = {}) {
  const logs = [];
  const sc = state.scene;

  if (changes.location && changes.location !== sc.location) {
    sc.location = String(changes.location);
    logs.push(`Location -> ${sc.location}`);
  }
  if (changes.timeOfDay && changes.timeOfDay !== sc.timeOfDay) {
    sc.timeOfDay = String(changes.timeOfDay);
  }
  if (changes.advanceDay) {
    sc.day += 1;
    logs.push(`Day ${sc.day}`);
  }
  if (changes.atmosphere) {
    sc.atmosphere = String(changes.atmosphere);
  }

  if (changes.threadUpdate && (changes.threadUpdate.id || changes.threadUpdate.title)) {
    const tu = changes.threadUpdate;
    const existing = state.threads.find((t) => (tu.id && t.id === tu.id) || (tu.title && t.title === tu.title));
    if (existing) {
      if (tu.status) existing.status = tu.status;
      if (tu.title) existing.title = tu.title;
    } else if (tu.title) {
      state.threads.push({
        id: tu.id || `t_${Date.now().toString(36)}`,
        title: tu.title,
        status: tu.status || 'active'
      });
    }
  }

  if (Array.isArray(changes.castUpdates)) {
    for (const cu of changes.castUpdates) {
      if (!cu || (!cu.id && !cu.name)) continue;
      let person = state.cast.find((c) => (cu.id && c.id === cu.id) || (cu.name && c.name.toLowerCase() === cu.name.toLowerCase()));
      if (!person && cu.name) {
        person = {
          id: cu.id || `c_${Date.now().toString(36)}`,
          name: cu.name,
          role: cu.role || 'Someone in the room',
          personality: cu.personality || 'Grounded, realistic',
          color: CAST_PALETTE[state.cast.length % CAST_PALETTE.length],
          warmth: 45,
          tension: 25,
          impression: cu.impression || 'Just met you',
          present: cu.present !== false,
          memories: []
        };
        state.cast.push(person);
        logs.push(`Met ${person.name}`);
      }
      if (!person) continue;
      if (typeof cu.present === 'boolean') person.present = cu.present;
      if (typeof cu.warmthDelta === 'number' && cu.warmthDelta !== 0) {
        person.warmth = clamp(person.warmth + clamp(Math.round(cu.warmthDelta), -20, 20), 0, 100);
      }
      if (typeof cu.tensionDelta === 'number' && cu.tensionDelta !== 0) {
        person.tension = clamp(person.tension + clamp(Math.round(cu.tensionDelta), -20, 20), 0, 100);
      }
      if (cu.impression) person.impression = String(cu.impression);
      if (cu.memory) {
        person.memories.push(String(cu.memory));
        if (person.memories.length > 8) person.memories.shift();
      }
    }
  }

  if (changes.newFact) {
    state.recentFacts.push(String(changes.newFact));
    if (state.recentFacts.length > 10) state.recentFacts.shift();
  }

  if (turnPayload.options && (turnPayload.options.A || turnPayload.options.B)) {
    state.options = {
      A: String(turnPayload.options.A || state.options.A),
      B: String(turnPayload.options.B || state.options.B)
    };
  }

  return logs;
}

export function runOfflineRpTurn(state, rawInput) {
  const input = String(rawInput || '').trim();
  const speaker = state.cast.find((c) => c.present !== false) || state.cast[0];
  const isEllipsis = input === '...';

  let narrative;
  let dialogue = [];

  if (isEllipsis) {
    narrative =
      `A quiet beat settles over ${state.scene.location}. ${speaker ? `${speaker.name} shifts weight slowly, watching your expression for a second without pushing.` : 'Ambient noise from the hallway softens outside the door.'}`;
  } else {
    narrative =
      `${speaker ? `${speaker.name} listens closely as the moment hangs between you, posture loosening just enough to let the room breathe.` : `The air inside ${state.scene.location} settles around your words.`} Daylight catches along the edge of the table while everyone waits to see where you steer it next.`;
    if (speaker) {
      dialogue = [
        {
          castId: speaker.id,
          name: speaker.name,
          line: '"Take your time. Nobody\'s rushing you."',
          tone: 'quiet'
        }
      ];
    }
  }

  return {
    narrative,
    dialogue,
    options: {
      A: 'Stay relaxed and keep the conversation moving naturally.',
      B: 'Shift your attention to what else is happening in the room.'
    },
    imagePrompt: null,
    stateChanges: {
      castUpdates: speaker ? [{ id: speaker.id, warmthDelta: 2 }] : []
    }
  };
}

export function exportStoryMarkdown(state) {
  const lines = [
    `# ${state.title}`,
    `*${state.vibe}* — ${state.protagonist.name} (Age ${state.protagonist.age})`,
    '',
    `## Master Prompt`,
    '```',
    state.masterPrompt || '',
    '```',
    '',
    '---',
    ''
  ];

  for (const m of state.messages) {
    if (m.role === 'user') {
      lines.push(`**${state.protagonist.name}:** ${m.text}`);
    } else {
      lines.push(m.text);
      if (Array.isArray(m.dialogue)) {
        for (const d of m.dialogue) {
          lines.push(`> **${d.name}:** ${d.line}`);
        }
      }
      if (m.imagePrompt) {
        lines.push(`*[Scene Visual Prompt: ${m.imagePrompt}]*`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}
