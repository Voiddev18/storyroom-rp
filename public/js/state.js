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

export function twemojiSvgUrl(emoji) {
  const cps = [];
  for (const ch of String(emoji || '📦')) {
    const cp = ch.codePointAt(0);
    if (cp && cp !== 0xfe0f) cps.push(cp.toString(16));
  }
  return `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/${cps.join('-') || '1f4e6'}.svg`;
}

const ITEM_ICON_RULES = [
  [/cardigan|sweater|jacket|coat|hoodie|shirt|blazer|top/i, '🧥', 'Everyday clothing worn or carried in this scene.'],
  [/dress|skirt|outfit|gown/i, '👗', 'Outfit kept ready for the occasion.'],
  [/sneaker|shoe|boot|heel/i, '👟', 'Footwear currently worn or packed.'],
  [/bookbag|backpack|duffle|bag|tote|purse|satchel/i, '🎒', 'Carryall bag holding your everyday essentials.'],
  [/novel|book|journal|diary|textbook/i, '📖', 'Book or reading material with you.'],
  [/pad|notebook|notes|syllabus|paper|file|document|dossier|will|record|folder/i, '📄', 'Written notes or documents tied to the story.'],
  [/letter|envelope|card|invite|mail/i, '✉️', 'Sealed or folded correspondence in your possession.'],
  [/key/i, '🔑', 'Key granting access to a door, locker, or office.'],
  [/phone|cell/i, '📱', 'Your personal phone.'],
  [/coffee|tea|latte|cup|mug|drink|juice|smoothie|bottle/i, '☕', 'Drink or cup currently with you.'],
  [/wallet|cash|money|bill|check|credit/i, '💵', 'Money, wallet, or payment card on you.'],
  [/ring|necklace|bracelet|watch|locket|earring/i, '💍', 'Personal jewelry or keepsake item.'],
  [/glasses|sunglasses/i, '👓', 'Eyewear tucked in your bag or worn.'],
  [/pen|pencil|marker/i, '✏️', 'Writing utensil ready for quick notes.'],
  [/apron/i, '🥼', 'Work apron worn during shifts.'],
  [/camera|photo|picture/i, '📷', 'Camera or printed keepsake photograph.'],
  [/umbrella/i, '☂️', 'Compact umbrella ready for rain.']
];

export function normalizeInventoryItem(rawItem) {
  if (rawItem && typeof rawItem === 'object') {
    const name = String(rawItem.name || rawItem.item || '').trim().slice(0, 60);
    if (!name) return null;
    const rule = ITEM_ICON_RULES.find(([re]) => re.test(name));
    return {
      name,
      icon: String(rawItem.icon || '').trim() || (rule ? rule[1] : '🏷️'),
      desc: String(rawItem.desc || '').trim().slice(0, 180) || (rule ? rule[2] : 'Item acquired during the story.')
    };
  }
  const name = String(rawItem || '').trim().slice(0, 60);
  if (!name) return null;
  const rule = ITEM_ICON_RULES.find(([re]) => re.test(name));
  return {
    name,
    icon: rule ? rule[1] : '🏷️',
    desc: rule ? rule[2] : 'Item acquired during the story.'
  };
}

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function normalizeTurnBlocks(payload = {}) {
  const blocks = [];
  if (Array.isArray(payload.blocks) && payload.blocks.length) {
    for (const raw of payload.blocks) {
      if (!raw || typeof raw !== 'object') continue;
      if (raw.type === 'speech' && raw.line) {
        blocks.push({
          type: 'speech',
          castId: raw.castId || null,
          name: raw.name || 'Someone',
          line: String(raw.line).trim()
        });
      } else if (raw.text && String(raw.text).trim()) {
        blocks.push({
          type: 'action',
          text: String(raw.text).trim()
        });
      }
    }
  }

  if (!blocks.length) {
    if (payload.narrative && String(payload.narrative).trim()) {
      blocks.push({ type: 'action', text: String(payload.narrative).trim() });
    }
    if (Array.isArray(payload.dialogue)) {
      for (const d of payload.dialogue) {
        if (!d?.line) continue;
        blocks.push({
          type: 'speech',
          castId: d.castId || null,
          name: d.name || 'Someone',
          line: String(d.line).trim()
        });
      }
    }
  }

  const textParts = blocks.filter((b) => b.type === 'action').map((b) => b.text);
  const dialogue = blocks
    .filter((b) => b.type === 'speech')
    .map((b) => ({ castId: b.castId, name: b.name, line: b.line }));

  return {
    blocks,
    text: textParts.join('\n\n'),
    dialogue
  };
}

function uid(prefix = 'm') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildImageUrl(prompt, seed = null, quality = 'hd', mode = 'hd') {
  const clean = String(prompt || '').trim();
  if (!clean) return '';
  const s = seed || Math.floor(Math.random() * 9_000_000) + 1;
  return `/api/image?prompt=${encodeURIComponent(clean)}&width=1024&height=680&quality=${encodeURIComponent(quality)}&mode=${encodeURIComponent(mode)}&seed=${s}`;
}

export function ensureProtagonistStats(state) {
  if (!state?.protagonist) return null;
  if (!state.protagonist.stats || typeof state.protagonist.stats !== 'object') {
    const id = state.scenarioId || '';
    state.protagonist.stats = id === 'bailey_inheritance'
      ? { health: 88, mood: 58, energy: 76, social: 24, money: 38, status: 'Working-class · Scholarship', extras: [{ name: 'GPA', value: '4.0' }] }
      : { health: 86, mood: 68, energy: 80, social: 40, money: 120, status: 'Ordinary', extras: [] };
  } else {
    const s = state.protagonist.stats;
    if (typeof s.health !== 'number') s.health = 85;
    if (typeof s.mood !== 'number') s.mood = 68;
    if (typeof s.energy !== 'number') s.energy = 80;
    if (typeof s.social !== 'number') s.social = 35;
    if (typeof s.money !== 'number') s.money = 100;
    if (!s.status) s.status = 'Ordinary';
    if (!Array.isArray(s.extras)) s.extras = [];
  }
  if (!Array.isArray(state.protagonist.inventory)) {
    state.protagonist.inventory = state.scenarioId === 'bailey_inheritance'
      ? [
          { name: 'Worn gray cardigan', icon: '🧥', desc: 'Hand-me-down knit cardigan, washed soft at the cuffs.' },
          { name: 'Canvas bookbag', icon: '🎒', desc: 'Thrifted shoulder bag carrying your class folders and pens.' },
          { name: 'Underlined AP Lit novel', icon: '📖', desc: 'Dog-eared paperback marked with sharp pencil notes in the margins.' }
        ]
      : [
          { name: 'Keys', icon: '🔑', desc: 'Your everyday keyring.' },
          { name: 'Wallet', icon: '💵', desc: 'Slim wallet with ID and a few bills.' }
        ];
  } else {
    state.protagonist.inventory = state.protagonist.inventory.map(normalizeInventoryItem).filter(Boolean);
  }
  if (Array.isArray(state.cast)) {
    for (const c of state.cast) {
      if (c.met === undefined) {
        c.met = c.id === 'c_executor' ? false : c.present !== false;
      }
      if (!c.status && c.id === 'c_claire' && state.scenarioId === 'bailey_inheritance') c.status = 'Wealthy Elite';
      if (!c.status && c.id === 'c_mr_miller' && state.scenarioId === 'bailey_inheritance') c.status = 'Faculty';
      if (!c.status && c.id === 'c_executor' && state.scenarioId === 'bailey_inheritance') c.status = 'Upper Class · Counsel';
    }
  }
  return state.protagonist.stats;
}

export const MAX_IMAGES_PER_STORY = 10;

export function ensureStoryId(state) {
  if (!state) return '';
  if (!state.storyId) {
    const slug = String(state.title || state.scenarioId || 'story')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || 'story';
    state.storyId = `story_${slug}_${Date.now().toString(36)}`;
  }
  return state.storyId;
}

export function enforceImageCap(state, maxImages = MAX_IMAGES_PER_STORY) {
  if (!Array.isArray(state?.messages)) return 0;
  const withImg = state.messages.filter((m) => m && m.imageUrl && !m.isTempImage);
  const excess = withImg.length - maxImages;
  if (excess <= 0) return 0;
  for (let i = 0; i < excess; i += 1) {
    withImg[i].imageUrl = '';
    withImg[i].imagePruned = true;
  }
  return excess;
}

export function buildStateFromTemplate(template) {
  const sc = template.scene || {};
  const pro = template.protagonist || {};
  const proStats = pro.stats || {};
  const slug = String(template.title || template.id || 'story')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'story';
  return {
    storyId: `story_${slug}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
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
      traits: pro.traits || 'Shy, observant, genuine',
      stats: {
        health: clamp(Number(proStats.health ?? 86), 0, 100),
        mood: clamp(Number(proStats.mood ?? 68), 0, 100),
        energy: clamp(Number(proStats.energy ?? 80), 0, 100),
        social: clamp(Number(proStats.social ?? 40), 0, 100),
        money: Number(proStats.money ?? 120),
        status: proStats.status || 'Ordinary',
        extras: Array.isArray(proStats.extras) ? proStats.extras.map((e) => ({ ...e })) : []
      },
      inventory: Array.isArray(pro.inventory) ? pro.inventory.map(normalizeInventoryItem).filter(Boolean) : []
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
      status: c.status || '',
      met: c.met !== undefined ? Boolean(c.met) : c.present !== false,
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

export function stripErrorMessages(messages = []) {
  const removeIds = new Set();
  for (const m of messages) {
    if (m && (m.isError || String(m.id || '').startsWith('err_'))) {
      removeIds.add(m.id);
      if (m.failedUserMsgId) removeIds.add(m.failedUserMsgId);
    }
  }
  return (messages || []).filter((m) => m && !removeIds.has(m.id));
}

export function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.protagonist || !Array.isArray(parsed.messages)) return null;
    parsed.messages = stripErrorMessages(parsed.messages);
    ensureStoryId(parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function cleanMessagesForStorage(messages = []) {
  const cleaned = stripErrorMessages(messages).map((m) => {
    const out = { ...m };
    if (out.isTempImage) {
      out.imageUrl = '';
      delete out.isTempImage;
    }
    return out;
  });
  // Keep preState only on the 6 most recent user turns to keep saved JSON compact
  let userSeen = 0;
  for (let i = cleaned.length - 1; i >= 0; i -= 1) {
    if (cleaned[i].role === 'user') {
      userSeen += 1;
      if (userSeen > 6 && cleaned[i].preState) {
        delete cleaned[i].preState;
      }
    }
  }
  return cleaned;
}

export function saveStoryState(state) {
  try {
    ensureStoryId(state);
    enforceImageCap(state, MAX_IMAGES_PER_STORY);
    const copy = structuredClone(state);
    copy.undoSnapshot = null;
    copy.messages = cleanMessagesForStorage(copy.messages);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(copy));
  } catch {
    try {
      // Fallback if inline base64 images exceed localStorage ~5MB quota
      const slim = structuredClone(state);
      slim.undoSnapshot = null;
      slim.messages = cleanMessagesForStorage(slim.messages).map((m) => ({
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
  const deltaEvents = [];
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
      let isNew = false;
      let person = state.cast.find((c) => (cu.id && c.id === cu.id) || (cu.name && c.name.toLowerCase() === cu.name.toLowerCase()));
      if (!person && cu.name) {
        isNew = true;
        person = {
          id: cu.id || `c_${Date.now().toString(36)}`,
          name: cu.name,
          role: cu.role || 'Someone in the room',
          personality: cu.personality || 'Grounded, realistic',
          status: cu.status || '',
          met: true,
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
      if (cu.status) person.status = String(cu.status).slice(0, 40);
      if (cu.met === true || cu.present === true || cu.warmthDelta || cu.tensionDelta) {
        person.met = true;
      }

      let wDelta = 0;
      if (typeof cu.warmthDelta === 'number' && cu.warmthDelta !== 0) {
        const prevW = person.warmth;
        person.warmth = clamp(person.warmth + clamp(Math.round(cu.warmthDelta), -20, 20), 0, 100);
        wDelta = person.warmth - prevW;
      }

      let tDelta = 0;
      if (typeof cu.tensionDelta === 'number' && cu.tensionDelta !== 0) {
        const prevT = person.tension;
        person.tension = clamp(person.tension + clamp(Math.round(cu.tensionDelta), -20, 20), 0, 100);
        tDelta = person.tension - prevT;
      }

      if (cu.impression) person.impression = String(cu.impression);
      if (cu.memory) {
        person.memories.push(String(cu.memory));
        if (person.memories.length > 8) person.memories.shift();
      }

      if (isNew || wDelta !== 0 || tDelta !== 0) {
        person.lastDelta = {
          turn: state.turn,
          warmth: wDelta,
          tension: tDelta,
          isNew
        };
        deltaEvents.push({
          type: 'cast',
          castId: person.id,
          name: person.name,
          color: person.color || getCastColor(state, person.id, person.name),
          warmthDelta: wDelta,
          tensionDelta: tDelta,
          warmthNow: person.warmth,
          tensionNow: person.tension,
          isNew
        });
      }
    }
  }

  if (changes.player && typeof changes.player === 'object') {
    const pStats = ensureProtagonistStats(state);
    const p = changes.player;
    const pDelta = { turn: state.turn, health: 0, mood: 0, energy: 0, social: 0, money: 0 };
    const meterMap = [
      ['healthDelta', 'health', 'Health'],
      ['moodDelta', 'mood', 'Mood'],
      ['energyDelta', 'energy', 'Energy'],
      ['socialDelta', 'social', 'Social']
    ];
    for (const [dKey, key, label] of meterMap) {
      const val = Number(p[dKey] || 0);
      if (!Number.isNaN(val) && val !== 0) {
        const prev = pStats[key];
        pStats[key] = clamp(prev + clamp(Math.round(val), -25, 25), 0, 100);
        const diff = pStats[key] - prev;
        if (diff !== 0) {
          pDelta[key] = diff;
          deltaEvents.push({ type: 'player', stat: label, delta: diff });
        }
      }
    }
    const mDelta = Number(p.moneyDelta || 0);
    if (!Number.isNaN(mDelta) && mDelta !== 0) {
      pStats.money = Math.round((Number(pStats.money || 0) + mDelta) * 100) / 100;
      pDelta.money = mDelta;
      deltaEvents.push({ type: 'player', stat: 'Money', delta: mDelta, isMoney: true });
    }
    if (p.status && String(p.status).trim()) {
      pStats.status = String(p.status).trim().slice(0, 48);
      deltaEvents.push({ type: 'player', stat: 'Status', text: pStats.status });
    }
    if (p.extra && p.extra.name && p.extra.value !== undefined) {
      const eName = String(p.extra.name).trim().slice(0, 24);
      const eVal = String(p.extra.value).trim().slice(0, 24);
      if (eName && eVal) {
        const idx = pStats.extras.findIndex((x) => x.name.toLowerCase() === eName.toLowerCase());
        if (idx >= 0) pStats.extras[idx].value = eVal;
        else {
          pStats.extras.push({ name: eName, value: eVal });
          if (pStats.extras.length > 5) pStats.extras.shift();
        }
      }
    }
    if (!Array.isArray(state.protagonist.inventory)) state.protagonist.inventory = [];
    state.protagonist.inventory = state.protagonist.inventory.map(normalizeInventoryItem).filter(Boolean);
    const inv = state.protagonist.inventory;
    const invAdded = [];
    const invRemoved = [];
    const toAdd = Array.isArray(p.inventoryAdd) ? p.inventoryAdd : p.inventoryAdd ? [p.inventoryAdd] : [];
    for (const rawItem of toAdd) {
      const item = normalizeInventoryItem(rawItem);
      if (!item) continue;
      if (!inv.some((x) => x.name.toLowerCase() === item.name.toLowerCase())) {
        inv.push(item);
        if (inv.length > 24) inv.shift();
        invAdded.push(item.name);
        deltaEvents.push({ type: 'player', stat: `+ ${item.name}`, positive: true });
      }
    }
    const toRemove = Array.isArray(p.inventoryRemove) ? p.inventoryRemove : p.inventoryRemove ? [p.inventoryRemove] : [];
    for (const rawItem of toRemove) {
      const needle = (typeof rawItem === 'object' ? rawItem?.name : rawItem) || '';
      const item = String(needle).trim().toLowerCase();
      if (!item) continue;
      const idx = inv.findIndex((x) => x.name.toLowerCase() === item);
      if (idx >= 0) {
        const [removed] = inv.splice(idx, 1);
        invRemoved.push(removed.name);
        deltaEvents.push({ type: 'player', stat: `- ${removed.name}`, negative: true });
      }
    }
    pDelta.inventoryAdded = invAdded;
    pDelta.inventoryRemoved = invRemoved;
    state.protagonist.lastStatDelta = pDelta;
  }

  if (changes.newFact) {
    state.recentFacts.push(String(changes.newFact));
    if (state.recentFacts.length > 10) state.recentFacts.shift();
  }

  const rawOpts = turnPayload.options || changes.options;
  if (Array.isArray(rawOpts) && rawOpts.length >= 2) {
    const optA = String(rawOpts[0] || '').trim();
    const optB = String(rawOpts[1] || '').trim();
    if (optA || optB) {
      state.options = {
        A: optA || state.options.A,
        B: optB || state.options.B
      };
    }
  } else if (rawOpts && typeof rawOpts === 'object') {
    const optA = String(rawOpts.A || rawOpts.a || '').trim();
    const optB = String(rawOpts.B || rawOpts.b || '').trim();
    if (optA || optB) {
      state.options = {
        A: optA || state.options.A,
        B: optB || state.options.B
      };
    }
  }

  return { logs, deltaEvents };
}

export function runOfflineRpTurn(state, rawInput) {
  const input = String(rawInput || '').trim();
  const speaker = state.cast.find((c) => c.present !== false) || state.cast[0];
  const isEllipsis = input === '...';

  const blocks = [];
  if (isEllipsis) {
    blocks.push({
      type: 'action',
      text: `${speaker ? `${speaker.name} glances your way for a second without pushing.` : `Quiet settles over ${state.scene.location}.`}`
    });
  } else if (speaker) {
    blocks.push({ type: 'action', text: `${speaker.name} listens closely, posture loosening slightly.` });
    blocks.push({ type: 'speech', castId: speaker.id, name: speaker.name, line: '"Take your time. Nobody\'s rushing you."' });
  } else {
    blocks.push({ type: 'action', text: `The quiet inside ${state.scene.location} leaves the room to you.` });
  }

  return {
    blocks,
    options: {
      A: 'Take a small step forward and adjust your stance.',
      B: 'Keep your eyes steady and answer plainly.'
    },
    stateChanges: {
      castUpdates: speaker ? [{ id: speaker.id, warmthDelta: 2, tensionDelta: -1 }] : []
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
    } else if (Array.isArray(m.blocks) && m.blocks.length) {
      for (const b of m.blocks) {
        if (b.type === 'speech') {
          lines.push(`> **${b.name}:** ${b.line}`);
        } else if (b.text) {
          lines.push(b.text);
        }
      }
      if (m.imagePrompt) {
        lines.push(`*[Scene Visual Prompt: ${m.imagePrompt}]*`);
      }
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
