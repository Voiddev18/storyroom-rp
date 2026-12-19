import { PRESET_SCENARIOS } from './scenarios.js';
import { buildTurnSystemPrompt } from './prompts.js';
import {
  buildDirectPollinationsUrl,
  listBrowserSaves,
  readBrowserSaveMap,
  runDirectBrainstorm,
  runDirectTurn,
  runDirectWorldGen,
  writeBrowserSaveMap
} from './cloud-api.js';
import {
  applyStateChanges,
  buildImageUrl,
  buildStateFromTemplate,
  cleanMessagesForStorage,
  createNewStoryState,
  createOfflineIdeaFallback,
  enforceImageCap,
  ensureProtagonistStats,
  ensureStoryId,
  exportStoryMarkdown,
  getCastColor,
  loadSavedState,
  MAX_IMAGES_PER_STORY,
  normalizeInventoryItem,
  normalizeTurnBlocks,
  runOfflineRpTurn,
  saveStoryState,
  snapshotForUndo,
  stripErrorMessages,
  twemojiSvgUrl
} from './state.js';

const SETTINGS_KEY = 'storyroom_llm_settings_v2';
const LAST_VIEWED_KEY = 'chess_last_viewed_at';
const HIDDEN_AT_KEY = 'chess_hidden_at';
const LOCK_IDLE_MS = 2 * 60 * 1000;
const RESUME_RELOAD_MS = 10 * 1000;
let swRegistration = null;
let swReloading = false;

function markViewedNow() {
  try {
    localStorage.setItem(LAST_VIEWED_KEY, String(Date.now()));
  } catch {
    // ignore storage quota errors
  }
}

function clearSavedPasscodeForRelock() {
  if (settings.passcode) {
    settings.passcode = '';
    saveSettings();
  }
  numpadCode = '';
  renderNumpadDots();
  if ($('lockErrorText')) $('lockErrorText').textContent = '';
}

function enforceIdleRelock() {
  let lastViewed = 0;
  try {
    lastViewed = Number(localStorage.getItem(LAST_VIEWED_KEY) || 0);
  } catch {
    lastViewed = 0;
  }
  if (lastViewed > 0 && Date.now() - lastViewed > LOCK_IDLE_MS) {
    clearSavedPasscodeForRelock();
    lockAppScreen();
    return true;
  }
  return false;
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed.manualAbacusModel) {
        parsed.abacusModel = 'claude-sonnet-5-5';
        if (parsed.provider === 'abacus') parsed.model = 'claude-sonnet-5-5';
      }
      return parsed;
    }
  } catch {
    // ignore
  }
  return {
    provider: 'abacus',
    manualProvider: false,
    manualAbacusModel: false,
    model: 'claude-sonnet-5-5',
    abacusModel: 'claude-sonnet-5-5',
    groqModel: 'openai/gpt-oss-120b',
    apiKey: '',
    abacusApiKey: '',
    baseUrl: 'http://127.0.0.1:1234/v1/chat/completions',
    lmModel: 'local-model',
    githubToken: '',
    gistId: '',
    passcode: '',
    lengthMode: 'standard',
    paceMode: 'fast',
    fontSize: 'md',
    readingFont: 'default',
    bionicReading: false,
    activeLeftTab: 'cast'
  };
}

const FONT_SIZE_PRESETS = {
  sm: { story: '12.5px', dialogue: '12.5px', choice: '12.5px' },
  md: { story: '14.5px', dialogue: '14.5px', choice: '12.5px' },
  lg: { story: '17px', dialogue: '17px', choice: '12.5px' },
  xl: { story: '20px', dialogue: '20px', choice: '12.5px' }
};

const READING_FONT_PRESETS = {
  default: { label: 'Default', family: 'var(--font-sans)' },
  lexend: { label: 'Lexend', family: '"Lexend", "Inter", system-ui, sans-serif' },
  atkinson: { label: 'Atkinson', family: '"Atkinson Hyperlegible", "Inter", system-ui, sans-serif' },
  serif: { label: 'Book', family: 'Georgia, "Palatino Linotype", "Book Antiqua", serif' }
};

function applyFontSize(sizeKey) {
  const key = FONT_SIZE_PRESETS[sizeKey] ? sizeKey : 'md';
  const preset = FONT_SIZE_PRESETS[key];
  const root = document.documentElement;
  root.style.setProperty('--story-font-size', preset.story);
  root.style.setProperty('--dialogue-font-size', preset.dialogue);
  root.style.setProperty('--choice-font-size', preset.choice);
  document.querySelectorAll('.font-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fontSize === key);
  });
}

function applyReadingPrefs() {
  const fontKey = READING_FONT_PRESETS[settings.readingFont] ? settings.readingFont : 'default';
  const fontPreset = READING_FONT_PRESETS[fontKey];
  const bionicOn = Boolean(settings.bionicReading);
  const root = document.documentElement;
  root.style.setProperty('--story-font-family', fontPreset.family);
  root.style.setProperty('--story-line-height', bionicOn ? '1.74' : '1.65');
  document.body.classList.toggle('bionic-on', bionicOn);

  const bionicBtn = $('bionicToggleBtn');
  if (bionicBtn) {
    bionicBtn.textContent = bionicOn ? 'On' : 'Off';
    bionicBtn.classList.toggle('active', bionicOn);
    bionicBtn.setAttribute('aria-pressed', bionicOn ? 'true' : 'false');
  }
  document.querySelectorAll('.reading-font-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.readingFont === fontKey);
  });
}

function bionicFixationLen(len) {
  if (len <= 1) return 1;
  if (len <= 3) return Math.ceil(len / 2);
  return Math.min(len - 1, Math.ceil(len * 0.45));
}

function renderFormattedReadingText(el, text) {
  const raw = String(text || '');
  if (!settings.bionicReading) {
    el.textContent = raw;
    return;
  }
  el.textContent = '';
  const frag = document.createDocumentFragment();
  const tokens = raw.split(/(\s+)/);
  for (const tok of tokens) {
    if (!tok) continue;
    if (/^\s+$/.test(tok)) {
      frag.appendChild(document.createTextNode(tok));
      continue;
    }
    const match = tok.match(/^([^A-Za-z0-9]*)([A-Za-z0-9'’-]+)([^A-Za-z0-9]*)$/);
    if (!match) {
      frag.appendChild(document.createTextNode(tok));
      continue;
    }
    const [, lead, word, trail] = match;
    if (lead) frag.appendChild(document.createTextNode(lead));
    const cut = bionicFixationLen(word.length);
    const head = document.createElement('span');
    head.className = 'bionic-head';
    head.textContent = word.slice(0, cut);
    frag.appendChild(head);
    const rest = word.slice(cut);
    if (rest) {
      const tail = document.createElement('span');
      tail.className = 'bionic-tail';
      tail.textContent = rest;
      frag.appendChild(tail);
    }
    if (trail) frag.appendChild(document.createTextNode(trail));
  }
  el.appendChild(frag);
}

let settings = loadSettings();
const initialLocalSave = loadSavedState();
const hadLocalDraftOnBoot = Boolean(initialLocalSave);
let state = initialLocalSave || createNewStoryState(PRESET_SCENARIOS[0].id);
let busy = false;
let hasEnvGroqKey = false;
let hasEnvAbacusKey = false;
let hasBackend = false;
let hasCloudSaves = false;
let appUnlocked = false;
let latestIdeas = [];
let cachedSaves = [];
let numpadCode = '';
let autosaveTimer = null;
let lastAutosaveLabel = '';
let lastCloudSyncAt = 0;
let runtimeName = 'unknown';
let activeDevTab = 'overview';
let activeSavesTab = 'active';
let activeCloudStoryId = '';
let editingMsgId = null;
let savesStorageMeta = { totalBytes: 0, limitBytes: 1024 * 1024 * 1024, percent: 0, count: 0 };
const devApiLogs = [];

function pushDevLog(entry) {
  devApiLogs.unshift({
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    ...entry
  });
  if (devApiLogs.length > 30) devApiLogs.length = 30;
}

function importHashCredentials() {
  const hash = String(window.location.hash || '').replace(/^#/, '');
  if (!hash) return;
  const params = new URLSearchParams(hash);
  let changed = false;
  const gKey = params.get('groq');
  if (gKey) {
    settings.apiKey = gKey.trim();
    settings.provider = 'groq';
    changed = true;
  }
  const gistTok = params.get('gist');
  if (gistTok) {
    settings.githubToken = gistTok.trim();
    changed = true;
  }
  if (changed) {
    saveSettings();
    history.replaceState(null, '', window.location.pathname + window.location.search);
    setTimeout(() => showToast('Device setup applied from link!'), 250);
  }
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (settings.passcode) headers['x-app-passcode'] = settings.passcode;
  const started = Date.now();
  const method = (options.method || 'GET').toUpperCase();
  const shortPath = String(url || '').split('?')[0];
  try {
    const res = await fetch(url, { cache: 'no-store', ...options, headers });
    pushDevLog({
      method,
      path: shortPath,
      status: res.status,
      ms: Date.now() - started,
      ok: res.ok
    });
    return res;
  } catch (err) {
    pushDevLog({
      method,
      path: shortPath,
      status: 'ERR',
      ms: Date.now() - started,
      ok: false,
      detail: err.message
    });
    throw err;
  }
}

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

function getActiveLlmConfig() {
  if (settings.provider === 'abacus') {
    return {
      provider: 'abacus',
      model: settings.abacusModel || 'claude-sonnet-5-5',
      apiKey: settings.abacusApiKey || ''
    };
  }
  if (settings.provider === 'lmstudio') {
    return {
      provider: 'lmstudio',
      model: settings.lmModel || 'local-model',
      baseUrl: settings.baseUrl || 'http://127.0.0.1:1234/v1/chat/completions'
    };
  }
  return {
    provider: settings.provider || 'groq',
    model: settings.groqModel || settings.model || 'openai/gpt-oss-120b',
    apiKey: settings.apiKey || ''
  };
}

function getBrainstormLlmConfig() {
  if (settings.provider === 'offline') return { provider: 'offline' };
  if (hasEnvGroqKey || settings.apiKey) {
    return {
      provider: 'groq',
      model: settings.groqModel || 'openai/gpt-oss-120b',
      apiKey: settings.apiKey || ''
    };
  }
  return getActiveLlmConfig();
}

function updateBrainstormNote() {
  const note = $('brainstormProviderNote');
  if (!note) return;
  const cfg = getBrainstormLlmConfig();
  if (cfg.provider === 'groq') {
    note.textContent = `Uses Groq (${(cfg.model || 'gpt-oss-120b').split('/').pop()}) · 0 Abacus credits`;
  } else if (cfg.provider === 'offline') {
    note.textContent = 'Offline Demo template mode';
  } else {
    note.textContent = `Uses ${cfg.provider} (${(cfg.model || '').split('/').pop()})`;
  }
}

function updateEngineBadge() {
  const dot = $('engineDot');
  const txt = $('engineStatusText');
  const settingsBtn = $('menuSettingsBtn');
  if (!dot || !txt) return;
  dot.classList.remove('ok', 'warn');

  if (settings.provider === 'offline') {
    dot.classList.add('warn');
    txt.textContent = 'Offline Demo';
  } else if (settings.provider === 'lmstudio') {
    dot.classList.add('ok');
    txt.textContent = `LM: ${settings.lmModel || 'local'}`;
  } else if (settings.provider === 'abacus') {
    if (settings.abacusApiKey || hasEnvAbacusKey) {
      dot.classList.add('ok');
      const fullModel = settings.abacusModel || 'claude-sonnet-5-5';
      const shortName = fullModel.split('/').pop();
      txt.textContent = `A · ${shortName}`;
      if (settingsBtn) settingsBtn.title = `Abacus AI: ${fullModel}`;
    } else {
      dot.classList.add('warn');
      txt.textContent = 'Abacus Key';
    }
  } else if (settings.apiKey || hasEnvGroqKey) {
    dot.classList.add('ok');
    const fullModel = settings.groqModel || settings.model || 'openai/gpt-oss-120b';
    const shortName = fullModel.split('/').pop();
    txt.textContent = `G · ${shortName}`;
    if (settingsBtn) settingsBtn.title = `Groq Cloud: ${fullModel}`;
  } else {
    dot.classList.add('warn');
    txt.textContent = 'Groq Key';
  }
  updateBrainstormNote();
}

async function createBackupSnapshot(targetState, label = null) {
  if (!targetState?.protagonist) return null;
  const backupName = label || `[Backup] ${targetState.title} (Turn ${targetState.turn || 1})`;
  const backupId = `backup_${Date.now().toString(36)}`;
  const copy = structuredClone(targetState);
  copy.undoSnapshot = null;

  if (hasCloudSaves) {
    const res = await apiFetch('/api/saves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: backupId, name: backupName, state: copy })
    });
    if (res.ok) {
      const d = await res.json().catch(() => ({}));
      if (d?.save) cachedSaves = [d.save, ...cachedSaves];
      return d?.save || null;
    }
    return null;
  }

  const map = readBrowserSaveMap();
  const doc = { id: backupId, name: backupName, updatedAt: Date.now(), state: copy };
  map[backupId] = doc;
  writeBrowserSaveMap(map);
  return { id: backupId, name: backupName, protagonist: copy.protagonist?.name, turn: copy.turn, updatedAt: doc.updatedAt };
}

async function persistStorySlot(targetState, { isActive = false, status = 'active', customName = null } = {}) {
  if (!targetState?.protagonist) return null;
  const storyId = ensureStoryId(targetState);
  enforceImageCap(targetState, MAX_IMAGES_PER_STORY);
  const copy = structuredClone(targetState);
  copy.undoSnapshot = null;
  copy.messages = cleanMessagesForStorage(copy.messages);
  copy.updatedAt = Date.now();
  const saveName = customName || copy.title || 'Story';

  if (hasCloudSaves) {
    const res = await apiFetch('/api/saves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: storyId, name: saveName, status, isActive, state: copy })
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    if (isActive) activeCloudStoryId = storyId;
    if (data?.save) {
      if (typeof data.save.updatedAt === 'number') {
        targetState.updatedAt = data.save.updatedAt;
      }
      cachedSaves = [data.save, ...cachedSaves.filter((x) => x.id !== data.save.id)];
    }
    return data?.save || null;
  }

  const map = readBrowserSaveMap();
  const doc = { id: storyId, name: saveName, status, updatedAt: Date.now(), state: copy };
  map[storyId] = doc;
  writeBrowserSaveMap(map);
  return {
    id: storyId,
    storyId,
    name: saveName,
    title: copy.title,
    protagonist: copy.protagonist?.name,
    turn: copy.turn,
    status,
    updatedAt: doc.updatedAt
  };
}

async function persistCurrentStoryBeforeSwitch(forceSave = false) {
  if (!appUnlocked || !state?.protagonist) return;
  clearTimeout(autosaveTimer);
  const hasProgress = forceSave || state.turn > 1 || (state.messages || []).length > 1 || (state.storyId && cachedSaves.some((s) => s.id === state.storyId));
  if (!hasProgress) return;
  await persistStorySlot(state, { isActive: false, status: 'active' }).catch(() => {});
}

async function flushAutosaveNow() {
  if (!hasCloudSaves || !appUnlocked || !state?.protagonist) return;
  clearTimeout(autosaveTimer);
  try {
    const saved = await persistStorySlot(state, { isActive: true, status: 'active' });
    if (saved) {
      saveStoryState(state);
      lastAutosaveLabel = 'Synced';
      lastCloudSyncAt = Date.now();
      if ($('storyTitleLine')) $('storyTitleLine').textContent = state.title || 'Untitled Story';
      if ($('storyMetaLine')) $('storyMetaLine').textContent = `Turn ${state.turn} · ${lastAutosaveLabel}`;
    }
  } catch {
    // silent retry on next prompt
  }
}

function scheduleAutosave(immediate = false) {
  if (!hasCloudSaves || !appUnlocked || !state?.protagonist) return;
  clearTimeout(autosaveTimer);
  if (immediate) {
    flushAutosaveNow();
    return;
  }
  autosaveTimer = setTimeout(flushAutosaveNow, 250);
}

async function syncFromCloudLive(showNotify = false, forcePull = false) {
  if (!hasCloudSaves || !appUnlocked || busy) return false;
  try {
    let doc = null;
    const res = await apiFetch('/api/saves/active');
    if (res.ok) {
      doc = await res.json().catch(() => null);
    }
    if (!doc?.state) {
      const legacyRes = await apiFetch('/api/saves/live_current');
      if (legacyRes.ok) doc = await legacyRes.json().catch(() => null);
    }

    const cloudState = doc?.state;
    if (!cloudState?.protagonist) return false;

    const cloudTs = Math.max(Number(cloudState.updatedAt || 0), Number(doc.updatedAt || 0));
    const localTs = Number(state?.updatedAt || 0);
    const cloudTurn = Number(cloudState.turn || 1);
    const localTurn = Number(state?.turn || 1);
    const cloudMsgs = Array.isArray(cloudState.messages) ? cloudState.messages.length : 0;
    const localMsgs = Array.isArray(state?.messages) ? state.messages.length : 0;
    const isDifferentStory = Boolean(cloudState.storyId && state?.storyId && cloudState.storyId !== state.storyId);
    const cloudAhead =
      cloudTurn > localTurn ||
      (cloudTurn === localTurn && cloudMsgs > localMsgs) ||
      cloudTs > localTs;

    const shouldPull = forcePull
      ? true
      : !hadLocalDraftOnBoot && localTurn === 1 && localMsgs <= 1
        ? true
        : isDifferentStory || cloudAhead;

    if (!shouldPull) {
      ensureStoryId(state);
      activeCloudStoryId = doc.id || state.storyId;
      return false;
    }

    cloudState.messages = stripErrorMessages(cloudState.messages);
    if (cloudTs > 0) cloudState.updatedAt = cloudTs;
    ensureStoryId(cloudState);
    if (doc.id && doc.id !== 'live_current') cloudState.storyId = doc.id;
    activeCloudStoryId = cloudState.storyId;
    state = cloudState;
    lastAutosaveLabel = 'Synced';
    lastCloudSyncAt = Date.now();
    renderAll(false);
    scrollFeedToBottom();
    if (showNotify) showToast(`Synced: ${state.title} (Turn ${state.turn})`);
    return true;
  } catch {
    return false;
  }
}

function scrollFeedToBottom() {
  const feed = $('storyFeed');
  if (!feed) return;
  feed.scrollTop = feed.scrollHeight;
  requestAnimationFrame(() => {
    feed.scrollTop = feed.scrollHeight;
    setTimeout(() => {
      feed.scrollTop = feed.scrollHeight;
    }, 60);
  });
}

function renderAll(triggerAutosave = true) {
  if (triggerAutosave && state) {
    state.updatedAt = Date.now();
  }
  renderLeftPanel();
  renderFeed();
  renderChoices();
  renderPromptBox();
  renderPresetsModal();
  updateEngineBadge();
  saveStoryState(state);
  if (triggerAutosave) scheduleAutosave();
}

function renderLeftPanel() {
  const pro = state.protagonist;
  const pStats = ensureProtagonistStats(state);
  const sc = state.scene;
  const autoTag = lastAutosaveLabel ? ` · ${lastAutosaveLabel}` : '';
  $('storyTitleLine').textContent = state.title || 'Untitled Story';
  $('storyMetaLine').textContent = `Turn ${state.turn}${autoTag}`;
  $('proNameHeader').textContent = pro.name;
  $('proAgeTag').textContent = `Age ${pro.age}`;
  $('proLookText').textContent = pro.look;
  $('proTraitsText').textContent = pro.traits;

  const pStatsWrap = $('proStatsWrap');
  if (pStatsWrap && pStats) {
    const pDelta = pro.lastStatDelta && pro.lastStatDelta.turn === state.turn ? pro.lastStatDelta : null;
    const fmtDelta = (val, isMoney = false) => {
      if (!val) return '';
      const cls = val > 0 ? 'pos' : 'neg';
      const label = isMoney ? `${val > 0 ? '+' : '-'}$${Math.abs(val)}` : `${val > 0 ? '+' : ''}${val}`;
      return `<span class="meter-delta ${cls}">${label}</span>`;
    };
    const extrasHtml = (pStats.extras || []).length
      ? `<div class="pro-extras-row">${pStats.extras
          .map((ex) => `<span class="pro-extra-chip">${escapeHtml(ex.name)}: <strong>${escapeHtml(ex.value)}</strong></span>`)
          .join('')}</div>`
      : '';
    pStatsWrap.innerHTML = `
      <div class="pro-status-bar">
        <span class="pro-money-pill">$${Number(pStats.money || 0).toLocaleString()} ${fmtDelta(pDelta?.money, true)}</span>
        <span class="pro-tier-pill">${escapeHtml(pStats.status || 'Ordinary')}</span>
      </div>
      <div class="pro-bars-grid">
        <div>
          <div class="meter-label"><span>Health</span><span>${pStats.health}% ${fmtDelta(pDelta?.health)}</span></div>
          <div class="meter-track"><div class="meter-fill health" style="width:${pStats.health}%"></div></div>
        </div>
        <div>
          <div class="meter-label"><span>Mood</span><span>${pStats.mood}% ${fmtDelta(pDelta?.mood)}</span></div>
          <div class="meter-track"><div class="meter-fill mood" style="width:${pStats.mood}%"></div></div>
        </div>
        <div>
          <div class="meter-label"><span>Energy</span><span>${pStats.energy}% ${fmtDelta(pDelta?.energy)}</span></div>
          <div class="meter-track"><div class="meter-fill energy" style="width:${pStats.energy}%"></div></div>
        </div>
        <div>
          <div class="meter-label"><span>Social</span><span>${pStats.social}% ${fmtDelta(pDelta?.social)}</span></div>
          <div class="meter-track"><div class="meter-fill social" style="width:${pStats.social}%"></div></div>
        </div>
      </div>
      ${extrasHtml}
    `;
  }

  $('sceneLocation').textContent = sc.location;
  $('sceneTime').textContent = `${sc.timeOfDay} (Day ${sc.day})`;
  $('sceneAtmos').textContent = sc.atmosphere;

  $('castCountTag').textContent = String(state.cast.length);
  const castList = $('castList');
  castList.innerHTML = '';

  let hasRecentCastShift = Boolean(
    pro.lastStatDelta &&
      pro.lastStatDelta.turn === state.turn &&
      (pro.lastStatDelta.health ||
        pro.lastStatDelta.mood ||
        pro.lastStatDelta.energy ||
        pro.lastStatDelta.social ||
        pro.lastStatDelta.money ||
        pro.lastStatDelta.inventoryAdded?.length ||
        pro.lastStatDelta.inventoryRemoved?.length)
  );
  for (const person of state.cast) {
    const color = getCastColor(state, person.id, person.name);
    const isUnmet = person.met === false;
    const delta = person.lastDelta && person.lastDelta.turn === state.turn ? person.lastDelta : null;
    if (delta && (delta.warmth || delta.tension || delta.isNew)) {
      hasRecentCastShift = true;
    }

    const wDeltaHtml =
      delta && delta.warmth
        ? `<span class="meter-delta ${delta.warmth > 0 ? 'pos' : 'neg'}">${delta.warmth > 0 ? '+' : ''}${delta.warmth}</span>`
        : '';
    const tDeltaHtml =
      delta && delta.tension
        ? `<span class="meter-delta ${delta.tension < 0 ? 'pos' : 'neg'}">${delta.tension > 0 ? '+' : ''}${delta.tension}</span>`
        : '';

    const metersOrUnmetHtml = isUnmet
      ? `<div class="cast-unmet-note">Not met yet · relationships unlock on first interaction</div>`
      : `<div class="cast-meters">
          <div>
            <div class="meter-label"><span>Warmth (to you)</span><span>${person.warmth}% ${wDeltaHtml}</span></div>
            <div class="meter-track"><div class="meter-fill warmth" style="width:${person.warmth}%"></div></div>
          </div>
          <div>
            <div class="meter-label"><span>Tension</span><span>${person.tension}% ${tDeltaHtml}</span></div>
            <div class="meter-track"><div class="meter-fill tension" style="width:${person.tension}%"></div></div>
          </div>
        </div>`;

    const statusBadgeHtml = person.status ? `<div class="cast-status-tag">${escapeHtml(person.status)}</div>` : '';

    const card = document.createElement('div');
    card.className = `cast-item${person.present === false ? ' offscreen' : ''}${delta ? ' just-updated' : ''}`;
    card.style.borderLeftColor = color;
    card.innerHTML = `
      <div class="cast-top">
        <span class="cast-name-wrap">
          <span class="cast-color-dot"></span>
          <span class="cast-name"></span>
        </span>
        <span class="cast-badge ${person.present === false ? 'away' : ''}">${delta?.isNew ? 'New' : isUnmet ? 'Unmet' : person.present === false ? 'Off-screen' : 'Here'}</span>
      </div>
      <div class="cast-role"></div>
      ${statusBadgeHtml}
      ${metersOrUnmetHtml}
      <div class="cast-impression"></div>
    `;
    card.querySelector('.cast-color-dot').style.background = color;
    const nameEl = card.querySelector('.cast-name');
    nameEl.textContent = person.name;
    nameEl.style.color = color;
    card.querySelector('.cast-role').textContent = person.role;
    card.querySelector('.cast-impression').textContent = person.impression || '';
    castList.appendChild(card);
  }

  const castBtn = $('mobileCastBtn');
  if (castBtn) {
    castBtn.classList.toggle('has-rel-update', hasRecentCastShift);
    const liveDot = $('castLiveDot');
    if (liveDot) liveDot.classList.toggle('hidden', !hasRecentCastShift);
  }

  const inv = Array.isArray(state.protagonist?.inventory) ? state.protagonist.inventory : [];
  const addedInv = new Set(
    (pro.lastStatDelta?.turn === state.turn && Array.isArray(pro.lastStatDelta?.inventoryAdded)
      ? pro.lastStatDelta.inventoryAdded
      : []
    ).map((x) => String(x || '').toLowerCase())
  );
  if ($('invCountTag')) $('invCountTag').textContent = String(inv.length);
  const invList = $('inventoryList');
  if (invList) {
    invList.innerHTML = '';
    if (!inv.length) {
      invList.innerHTML = '<div class="muted-small">Nothing carried right now.</div>';
    } else {
      for (const rawItem of inv) {
        const item = normalizeInventoryItem(rawItem);
        if (!item) continue;
        const itemKey = item.name.toLowerCase();
        const isNew = addedInv.has(itemKey);

        const card = document.createElement('div');
        card.className = `inventory-item-card${isNew ? ' is-new' : ''}`;

        const header = document.createElement('div');
        header.className = 'inventory-row-header';

        const left = document.createElement('span');
        left.className = 'inventory-row-left';

        const iconUrl = twemojiSvgUrl(item.icon);
        if (iconUrl) {
          const img = document.createElement('img');
          img.className = 'inv-twemoji';
          img.src = iconUrl;
          img.alt = '';
          img.loading = 'lazy';
          img.addEventListener('error', () => {
            const fallback = document.createElement('span');
            fallback.className = 'inv-emoji-fallback';
            fallback.textContent = item.icon;
            img.replaceWith(fallback);
          });
          left.appendChild(img);
        } else {
          const fallback = document.createElement('span');
          fallback.className = 'inv-emoji-fallback';
          fallback.textContent = item.icon;
          left.appendChild(fallback);
        }

        const label = document.createElement('span');
        label.className = 'inventory-item-name';
        label.textContent = item.name;
        left.appendChild(label);

        header.appendChild(left);
        if (isNew) {
          const badge = document.createElement('span');
          badge.className = 'inventory-new-badge';
          badge.textContent = 'New';
          header.appendChild(badge);
        }

        const descEl = document.createElement('div');
        descEl.className = 'inventory-desc';
        descEl.textContent = item.desc;

        card.append(header, descEl);
        invList.appendChild(card);
      }
    }
  }
  setLeftDrawerTab(settings.activeLeftTab || 'cast', false);
}

function setLeftDrawerTab(tabKey = 'cast', persist = true) {
  const key = ['myInfo', 'cast', 'inventory'].includes(tabKey) ? tabKey : 'cast';
  if (persist) {
    settings.activeLeftTab = key;
    saveSettings();
  }
  document.querySelectorAll('.left-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.leftTab === key);
  });
  const map = {
    myInfo: 'leftPaneMyInfo',
    cast: 'leftPaneCast',
    inventory: 'leftPaneInventory'
  };
  Object.entries(map).forEach(([k, id]) => {
    const pane = $(id);
    if (!pane) return;
    const active = k === key;
    pane.classList.toggle('active', active);
    if (active) pane.scrollTop = 0;
  });
}

function createDialogueBlockEl(d) {
  const speakerColor = getCastColor(state, d.castId, d.name);
  const db = document.createElement('div');
  db.className = 'dialogue-block';
  db.style.borderLeftColor = speakerColor;
  const sp = document.createElement('div');
  sp.className = 'dialogue-speaker';
  sp.style.color = speakerColor;
  sp.textContent = d.name || 'Someone';
  const ln = document.createElement('div');
  ln.className = 'dialogue-line';
  renderFormattedReadingText(ln, d.line);
  db.append(sp, ln);
  return db;
}

function buildRelChangeEl(deltaEvents) {
  const strip = document.createElement('div');
  strip.className = 'rel-changes-strip';
  for (const ev of deltaEvents) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'rel-chip';
    chip.title = 'Open Character & Cast';
    chip.addEventListener('click', () => {
      const targetTab =
        ev.type === 'player'
          ? ev.positive || ev.negative
            ? 'inventory'
            : 'myInfo'
          : 'cast';
      setLeftDrawerTab(targetTab);
      if (window.innerWidth <= 780) toggleCastDrawer();
    });

    if (ev.type === 'player') {
      const statName = document.createElement('span');
      statName.className = 'rel-chip-name';
      statName.textContent = ev.stat;
      chip.appendChild(statName);

      if (ev.text) {
        const valSpan = document.createElement('span');
        valSpan.className = 'rel-delta pos';
        valSpan.textContent = ev.text;
        chip.appendChild(valSpan);
      } else if (ev.positive || ev.negative) {
        statName.className = `rel-delta ${ev.positive ? 'pos' : 'neg'}`;
      } else if (ev.delta) {
        const valSpan = document.createElement('span');
        valSpan.className = `rel-delta ${ev.delta > 0 ? 'pos' : 'neg'}`;
        valSpan.textContent = ev.isMoney
          ? `${ev.delta > 0 ? '+' : '-'}$${Math.abs(ev.delta)}`
          : `${ev.delta > 0 ? '+' : ''}${ev.delta}`;
        chip.appendChild(valSpan);
      }
      strip.appendChild(chip);
      continue;
    }

    const dot = document.createElement('span');
    dot.className = 'cast-color-dot';
    dot.style.background = ev.color || getCastColor(state, ev.castId, ev.name);
    const nameSpan = document.createElement('span');
    nameSpan.className = 'rel-chip-name';
    nameSpan.textContent = ev.isNew ? `Met ${ev.name}` : ev.name;
    chip.append(dot, nameSpan);

    if (ev.warmthDelta) {
      const wSpan = document.createElement('span');
      wSpan.className = `rel-delta ${ev.warmthDelta > 0 ? 'pos' : 'neg'}`;
      wSpan.textContent = `Warmth ${ev.warmthDelta > 0 ? '+' : ''}${ev.warmthDelta}`;
      chip.appendChild(wSpan);
    }
    if (ev.tensionDelta) {
      const tSpan = document.createElement('span');
      tSpan.className = `rel-delta ${ev.tensionDelta < 0 ? 'pos' : 'neg'}`;
      tSpan.textContent = `Tension ${ev.tensionDelta > 0 ? '+' : ''}${ev.tensionDelta}`;
      chip.appendChild(tSpan);
    }
    strip.appendChild(chip);
  }
  return strip;
}

function makePreStateSnapshot(st) {
  return {
    turn: st.turn,
    scene: structuredClone(st.scene),
    protagonist: structuredClone(st.protagonist),
    cast: structuredClone(st.cast),
    threads: structuredClone(st.threads),
    recentFacts: structuredClone(st.recentFacts),
    options: structuredClone(st.options)
  };
}

function rewindToUserTurn(userMsgIndex) {
  const msg = state.messages?.[userMsgIndex];
  if (!msg || msg.role !== 'user') return false;
  const lastUserIdx = state.messages.map((m) => m.role).lastIndexOf('user');
  const snap = msg.preState || (userMsgIndex === lastUserIdx ? state.undoSnapshot : null);
  if (!snap) {
    showToast('Can only edit or reroll recent turns');
    return false;
  }
  const cloned = structuredClone(snap);
  state.turn = cloned.turn;
  state.scene = cloned.scene;
  state.protagonist = cloned.protagonist;
  state.cast = cloned.cast;
  state.threads = cloned.threads;
  state.recentFacts = cloned.recentFacts;
  state.options = cloned.options;
  state.messages = state.messages.slice(0, userMsgIndex);
  state.undoSnapshot = null;
  return true;
}

function chooseImageMode() {
  return new Promise((resolve) => {
    const modal = $('imageModeModal');
    const quickBtn = $('imgModeQuickBtn');
    const hdBtn = $('imgModeHdBtn');
    const closeBtn = $('imageModeCloseBtn');
    modal.classList.remove('hidden');

    const cleanup = (choice) => {
      modal.classList.add('hidden');
      quickBtn.removeEventListener('click', onQuick);
      hdBtn.removeEventListener('click', onHd);
      closeBtn.removeEventListener('click', onCancel);
      resolve(choice);
    };
    const onQuick = () => cleanup('quick');
    const onHd = () => cleanup('hd');
    const onCancel = () => cleanup(null);
    quickBtn.addEventListener('click', onQuick);
    hdBtn.addEventListener('click', onHd);
    closeBtn.addEventListener('click', onCancel);
  });
}

function buildQuickScenePrompt() {
  const pro = state.protagonist || {};
  const sc = state.scene || {};
  const adultTerm = Number(pro.age || 21) >= 25 ? 'young adult' : 'college-age young adult';
  return `super attractive ${adultTerm} (${pro.look || 'casual modern outfit'}), ${sc.location || 'modern interior'}, ${sc.atmosphere || 'natural light'}, candid realistic photo`;
}

function renderFeed() {
  const feed = $('storyFeed');
  feed.innerHTML = '';

  const lastUserIndex = state.messages.map((m) => m.role).lastIndexOf('user');

  state.messages.forEach((msg, index) => {
    const box = document.createElement('article');
    const isErrMsg = Boolean(msg.isError || String(msg.id || '').startsWith('err_'));
    box.className = `msg ${msg.role}${isErrMsg ? ' is-error' : ''}`;

    const head = document.createElement('div');
    head.className = 'msg-header';
    const author = document.createElement('span');
    author.className = 'msg-author';
    author.textContent = msg.role === 'user' ? `${state.protagonist.name} (You)` : 'Scene';
    const tag = document.createElement('span');
    const cr = msg.usage?.credits_used ?? msg.imagePromptUsage?.credits_used;
    const crLabel = typeof cr === 'number' ? ` · ${cr.toFixed(2)} cr` : '';
    tag.textContent = (msg.isImageOnly ? 'Image' : `Beat ${index + 1}`) + crLabel;
    head.append(author, tag);
    box.appendChild(head);

    if (msg.role === 'user' && editingMsgId === msg.id) {
      const wrap = document.createElement('div');
      wrap.className = 'inline-edit-wrap';
      const ta = document.createElement('textarea');
      ta.className = 'inline-edit-box';
      ta.value = msg.text || '';
      const actions = document.createElement('div');
      actions.className = 'inline-edit-actions';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn secondary compact-btn';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        editingMsgId = null;
        renderFeed();
      });
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn primary compact-btn';
      saveBtn.textContent = 'Save & Resend';
      saveBtn.addEventListener('click', () => {
        const nextText = ta.value.trim();
        if (!nextText) return;
        editingMsgId = null;
        if (!rewindToUserTurn(index)) return;
        renderAll(false);
        submitPlayerTurn(nextText);
      });
      actions.append(cancelBtn, saveBtn);
      wrap.append(ta, actions);
      box.appendChild(wrap);
      feed.appendChild(box);
      return;
    }

    if (Array.isArray(msg.blocks) && msg.blocks.length) {
      const flow = document.createElement('div');
      flow.className = 'msg-flow';
      for (const blk of msg.blocks) {
        if (blk.type === 'speech' && blk.line) {
          flow.appendChild(createDialogueBlockEl(blk));
        } else if (blk.text) {
          const prose = document.createElement('div');
          prose.className = 'msg-prose';
          const paragraphs = String(blk.text).split(/\n\s*\n/).filter(Boolean);
          for (const p of paragraphs) {
            const pEl = document.createElement('p');
            renderFormattedReadingText(pEl, p.trim());
            prose.appendChild(pEl);
          }
          flow.appendChild(prose);
        }
      }
      box.appendChild(flow);
    } else {
      if (msg.text) {
        const prose = document.createElement('div');
        prose.className = 'msg-prose';
        const paragraphs = String(msg.text).split(/\n\s*\n/).filter(Boolean);
        for (const p of paragraphs) {
          const pEl = document.createElement('p');
          renderFormattedReadingText(pEl, p.trim());
          prose.appendChild(pEl);
        }
        box.appendChild(prose);
      }

      if (Array.isArray(msg.dialogue)) {
        for (const d of msg.dialogue) {
          if (!d?.line) continue;
          box.appendChild(createDialogueBlockEl(d));
        }
      }
    }

    if (Array.isArray(msg.deltaEvents) && msg.deltaEvents.length) {
      box.appendChild(buildRelChangeEl(msg.deltaEvents));
    }

    if (msg.imageUrl || msg.imageLoading || msg.draftingPrompt) {
      const wrap = document.createElement('div');
      wrap.className = 'msg-image-wrap';

      if (msg.draftingPrompt) {
        const loader = document.createElement('div');
        loader.className = 'msg-image-loading';
        loader.textContent = 'Crafting visual prompt from current scene...';
        wrap.appendChild(loader);
      } else if (msg.imageLoading) {
        const loader = document.createElement('div');
        loader.className = 'msg-image-loading';
        loader.textContent = `Generating image: "${msg.imagePrompt}"...`;
        wrap.appendChild(loader);
      } else if (msg.imageUrl) {
        const img = document.createElement('img');
        img.src = msg.imageUrl;
        img.alt = msg.imagePrompt || 'Scene illustration';
        img.loading = 'lazy';
        img.addEventListener('load', scrollFeedToBottom);
        img.onerror = () => {
          img.replaceWith(
            Object.assign(document.createElement('div'), {
              className: 'msg-image-loading',
              textContent: 'Image service timed out or rate-limited — click Reroll to try again.'
            })
          );
        };
        wrap.appendChild(img);
      }

      const bar = document.createElement('div');
      bar.className = 'msg-image-bar';
      const cap = document.createElement('span');
      cap.className = 'msg-image-caption';
      cap.textContent = msg.imagePrompt || 'Generated image';
      const rerollBtn = document.createElement('button');
      rerollBtn.type = 'button';
      rerollBtn.className = 'mini-btn';
      rerollBtn.textContent = 'Reroll Image';
      rerollBtn.addEventListener('click', () => attachImageToMessage(msg.id, msg.imagePrompt, msg.isTempImage ? 'quick' : 'hd'));
      if (msg.isTempImage) {
        const tempBadge = document.createElement('span');
        tempBadge.className = 'msg-temp-badge';
        tempBadge.textContent = 'Temp (not saved)';
        bar.append(cap, tempBadge, rerollBtn);
      } else {
        bar.append(cap, rerollBtn);
      }
      wrap.appendChild(bar);
      box.appendChild(wrap);
    } else if (msg.imagePruned && msg.imagePrompt) {
      const wrap = document.createElement('div');
      wrap.className = 'msg-image-wrap';
      const bar = document.createElement('div');
      bar.className = 'msg-image-bar';
      const cap = document.createElement('span');
      cap.className = 'msg-image-caption';
      cap.textContent = `Older image cleared (${MAX_IMAGES_PER_STORY}-img cap): ${msg.imagePrompt}`;
      const rerollBtn = document.createElement('button');
      rerollBtn.type = 'button';
      rerollBtn.className = 'mini-btn';
      rerollBtn.textContent = 'Reroll Image';
      rerollBtn.addEventListener('click', () => attachImageToMessage(msg.id, msg.imagePrompt, 'hd'));
      bar.append(cap, rerollBtn);
      wrap.appendChild(bar);
      box.appendChild(wrap);
    } else if (msg.role === 'user') {
      const canRewind = Boolean(msg.preState || (index === lastUserIndex && state.undoSnapshot));
      if (canRewind && !busy) {
        const actions = document.createElement('div');
        actions.className = 'msg-footer-actions';
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'mini-btn';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => {
          editingMsgId = msg.id;
          renderFeed();
        });
        const rerollTurnBtn = document.createElement('button');
        rerollTurnBtn.type = 'button';
        rerollTurnBtn.className = 'circle-mini-btn';
        rerollTurnBtn.innerHTML = '&#8635;';
        rerollTurnBtn.title = 'Reroll this turn for a different outcome';
        rerollTurnBtn.addEventListener('click', () => {
          const originalText = msg.text;
          if (!rewindToUserTurn(index)) return;
          renderAll(false);
          submitPlayerTurn(originalText);
        });
        actions.append(editBtn, rerollTurnBtn);
        box.appendChild(actions);
      }
    } else if (isErrMsg) {
      const actions = document.createElement('div');
      actions.className = 'msg-footer-actions';
      if (msg.failedInput) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'mini-btn';
        retryBtn.textContent = 'Retry';
        retryBtn.addEventListener('click', () => {
          const retryText = msg.failedInput;
          const failedIdx = msg.failedUserMsgId
            ? state.messages.findIndex((m) => m.id === msg.failedUserMsgId)
            : -1;
          if (failedIdx >= 0) {
            rewindToUserTurn(failedIdx);
          } else {
            state.messages = stripErrorMessages(state.messages);
          }
          renderAll(false);
          submitPlayerTurn(retryText);
        });
        actions.appendChild(retryBtn);
      }
      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'mini-btn';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', () => {
        state.messages = stripErrorMessages(state.messages);
        renderAll(false);
      });
      actions.appendChild(dismissBtn);
      box.appendChild(actions);
    } else if (msg.role === 'gm') {
      const actions = document.createElement('div');
      actions.className = 'msg-footer-actions';
      const visBtn = document.createElement('button');
      visBtn.type = 'button';
      visBtn.className = 'mini-btn';
      visBtn.textContent = 'Generate Image';
      visBtn.addEventListener('click', async () => {
        const mode = await chooseImageMode();
        if (!mode) return;
        if (mode === 'quick') {
          await generateQuickSceneImage(msg.id);
        } else {
          await generateAiPromptThenImage(msg.id, index);
        }
      });
      actions.appendChild(visBtn);
      box.appendChild(actions);
    }

    feed.appendChild(box);
  });

  scrollFeedToBottom();
}

function updateSendButtonLabel() {
  const btn = $('sendTurnBtn');
  const hasText = $('playerInput').value.trim().length > 0;
  btn.textContent = hasText ? 'Send' : 'Next';
  btn.classList.toggle('is-next', !hasText);
}

function renderChoices() {
  $('choiceAText').textContent = state.options?.A || 'Respond quietly.';
  $('choiceBText').textContent = state.options?.B || 'Ask directly.';
  $('choiceABtn').disabled = busy;
  $('choiceBBtn').disabled = busy;
  $('sendTurnBtn').disabled = busy;
  $('undoBtn').disabled = busy || !state.undoSnapshot;
  updateSendButtonLabel();
}

function renderPromptBox() {
  $('masterPromptBox').value = state.masterPrompt || '';
}

function renderPresetsModal() {
  const grid = $('presetGrid');
  grid.innerHTML = '';
  for (const preset of PRESET_SCENARIOS) {
    const card = document.createElement('div');
    card.className = 'preset-card';
    card.innerHTML = `
      <h4></h4>
      <span class="tag" style="align-self:flex-start"></span>
      <p></p>
      <button type="button" class="btn primary compact-btn">Start This Story</button>
    `;
    card.querySelector('h4').textContent = preset.title;
    card.querySelector('.tag').textContent = preset.vibe;
    card.querySelector('p').textContent = preset.premise;
    card.querySelector('button').addEventListener('click', async () => {
      const ok = await showConfirmModal({
        title: 'Start New Story?',
        message: `Your current story ("${state.title}", Turn ${state.turn}) is automatically saved under Active Stories. Switch to "${preset.title}"?`,
        confirmLabel: 'Save Old & Start New'
      });
      if (!ok) return;
      await persistCurrentStoryBeforeSwitch(true);
      state = createNewStoryState(preset.id);
      closeModal('storiesModal');
      renderAll(false);
      await flushAutosaveNow();
      showToast(`Started: ${preset.title}`);
    });
    grid.appendChild(card);
  }
}

async function draftSceneImagePrompt(customHint = '', upToIndex = null) {
  const sliceMsgs = upToIndex !== null ? state.messages.slice(0, upToIndex + 1) : state.messages;
  const pro = state.protagonist || {};
  const fallback = `super attractive young adult (${pro.look || 'casual modern outfit'}), ${state.scene.location}, ${state.scene.atmosphere}, candid realistic photograph`;

  if (settings.provider === 'offline' || !hasBackend) {
    return { prompt: customHint ? `${customHint}, ${fallback}` : fallback, usage: null };
  }

  try {
    const res = await apiFetch('/api/image-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gameState: state,
        recentMessages: sliceMsgs.filter((m) => !m.id?.startsWith('err_') && !m.isImageOnly).slice(-4),
        customHint,
        llm: getBrainstormLlmConfig()
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.imagePrompt) {
      return { prompt: data.imagePrompt, usage: data.usage || null };
    }
  } catch {
    // fallback if prompt draft call fails
  }
  return { prompt: customHint ? `${customHint}, ${fallback}` : fallback, usage: null };
}

async function generateQuickSceneImage(msgId) {
  await attachImageToMessage(msgId, buildQuickScenePrompt(), 'quick');
}

async function generateAiPromptThenImage(msgId, msgIndex = null, customHint = '') {
  const target = state.messages.find((m) => m.id === msgId);
  if (!target) return;
  target.draftingPrompt = true;
  target.imageLoading = false;
  renderFeed();

  const drafted = await draftSceneImagePrompt(customHint, msgIndex);
  target.draftingPrompt = false;
  if (drafted.usage) target.imagePromptUsage = drafted.usage;
  await attachImageToMessage(msgId, drafted.prompt, 'hd');
}

async function attachImageToMessage(msgId, promptText, mode = 'hd') {
  const cleanPrompt = String(promptText || '').trim();
  if (!cleanPrompt) return;
  const target = state.messages.find((m) => m.id === msgId);
  if (!target) return;

  target.imagePrompt = cleanPrompt;
  target.imageLoading = true;
  renderFeed();

  const quality = settings.imageQuality || 'hd';
  const url = hasBackend ? buildImageUrl(cleanPrompt, null, quality, mode) : buildDirectPollinationsUrl(cleanPrompt);
  try {
    const res = await (hasBackend ? apiFetch(url) : fetch(url));
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const msg = err?.error?.message || err?.error || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    const imgModel = res.headers.get('X-Image-Model') || '';
    const isTemp = mode === 'quick' || imgModel.includes('pollinations');
    const blob = await res.blob();
    const dataUrl = await blobToDataUrl(blob);
    target.imageUrl = dataUrl;
    target.isTempImage = isTemp;
    target.imagePruned = false;
    target.imageLoading = false;

    if (isTemp) {
      renderFeed();
      showToast(imgModel === 'pollinations-fallback' ? 'Used backup image service (temp in chat)' : 'Quick temp image added (not saved)');
    } else {
      const pruned = enforceImageCap(state, MAX_IMAGES_PER_STORY);
      state.updatedAt = Date.now();
      renderFeed();
      saveStoryState(state);
      scheduleAutosave();
      showToast(pruned ? `Image saved (oldest rotated out at ${MAX_IMAGES_PER_STORY}-img cap)` : 'HD image saved in story');
    }
  } catch (err) {
    target.imageLoading = false;
    renderFeed();
    showToast(`Image failed: ${err.message}`);
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function generateStandaloneChatImage(rawPrompt, forceAutoDraft = false) {
  const prompt = String(rawPrompt || '').trim();
  const msgId = `img_${Date.now().toString(36)}`;

  if (!prompt || forceAutoDraft) {
    state.messages.push({
      id: msgId,
      role: 'gm',
      isImageOnly: true,
      text: '',
      dialogue: [],
      imagePrompt: 'Drafting scene prompt...',
      imageUrl: '',
      draftingPrompt: true,
      imageLoading: false,
      timestamp: Date.now()
    });
    renderFeed();
    $('imagineDrawer').classList.add('hidden');
    $('imaginePromptInput').value = '';
    await generateAiPromptThenImage(msgId, null, prompt);
    return;
  }

  state.messages.push({
    id: msgId,
    role: 'gm',
    isImageOnly: true,
    text: '',
    dialogue: [],
    imagePrompt: prompt,
    imageUrl: '',
    imageLoading: true,
    timestamp: Date.now()
  });
  renderFeed();
  $('imagineDrawer').classList.add('hidden');
  $('imaginePromptInput').value = '';

  await attachImageToMessage(msgId, prompt);
}

async function submitPlayerTurn(rawInput) {
  if (busy) return;
  const raw = String(rawInput || '').trim();
  const trimmed = raw || '...';

  // /img command directly in chat bar
  if (/^\/img(?:\s+|$)/i.test(trimmed)) {
    const imgPrompt = trimmed.replace(/^\/img\s*/i, '').trim();
    $('playerInput').value = '';
    await generateStandaloneChatImage(imgPrompt, !imgPrompt);
    return;
  }

  // Expand standalone "A" or "B" shortcuts
  let resolvedInput = trimmed;
  if (/^a$/i.test(trimmed) && state.options?.A) {
    resolvedInput = `[Option A] ${state.options.A}`;
  } else if (/^b$/i.test(trimmed) && state.options?.B) {
    resolvedInput = `[Option B] ${state.options.B}`;
  }

  const userMsgId = `u_${Date.now().toString(36)}`;
  const preState = makePreStateSnapshot(state);
  state.undoSnapshot = snapshotForUndo(state);
  state.messages.push({
    id: userMsgId,
    role: 'user',
    text: resolvedInput,
    preState,
    timestamp: Date.now()
  });
  $('playerInput').value = '';
  busy = true;
  renderAll(false);

  let turnSucceeded = false;
  try {
    const history = buildSerializedHistory(state.messages.slice(0, -1), 6);

    let payload;
    let turnUsage = null;
    let modelUsed = '';
    if (settings.provider === 'offline') {
      payload = runOfflineRpTurn(state, resolvedInput);
    } else if (!hasBackend && settings.provider === 'groq') {
      const data = await runDirectTurn({
        playerInput: resolvedInput,
        gameState: state,
        history,
        lengthMode: settings.lengthMode || 'standard',
        paceMode: settings.paceMode || 'fast',
        llm: {
          model: settings.groqModel || settings.model,
          apiKey: settings.apiKey
        }
      });
      payload = data.parsed;
      turnUsage = data.usage || null;
      modelUsed = data.model || '';
    } else {
      const res = await apiFetch('/api/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerInput: resolvedInput,
          gameState: state,
          history,
          lengthMode: settings.lengthMode || 'standard',
          paceMode: settings.paceMode || 'fast',
          llm: getActiveLlmConfig()
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      payload = data.parsed;
      turnUsage = data.usage || null;
      modelUsed = data.model || '';
    }

    state.turn += 1;
    state.messages = stripErrorMessages(state.messages);
    const { deltaEvents } = applyStateChanges(state, payload.stateChanges || {}, payload);
    const normalized = normalizeTurnBlocks(payload);

    state.messages.push({
      id: `gm_${Date.now().toString(36)}`,
      role: 'gm',
      blocks: normalized.blocks,
      text: normalized.text || (normalized.blocks.length ? '' : 'The room shifts quietly around you.'),
      dialogue: normalized.dialogue,
      deltaEvents,
      imagePrompt: payload.imagePrompt || '',
      imageUrl: '',
      options: { ...(state.options || {}) },
      usage: turnUsage,
      modelUsed,
      timestamp: Date.now()
    });
    turnSucceeded = true;
  } catch (err) {
    state.messages.push({
      id: `err_${Date.now().toString(36)}`,
      role: 'gm',
      isError: true,
      failedUserMsgId: userMsgId,
      failedInput: resolvedInput,
      text: `Could not reach AI engine (${err.message}). Check Model Settings or tap Retry.`,
      dialogue: [],
      timestamp: Date.now()
    });
  } finally {
    busy = false;
    renderAll(false);
    if (turnSucceeded) {
      await flushAutosaveNow();
    }
  }
}

async function runBrainstorm() {
  const btn = $('brainstormBtn');
  const container = $('ideasContainer');
  btn.disabled = true;
  btn.textContent = 'Thinking...';
  container.innerHTML = '<div class="empty-hint">Brainstorming grounded realistic ideas with your exact prompt format...</div>';

  const direction = $('ideaDirection').value.trim();
  const characterName = $('ideaName').value.trim();
  const characterLook = $('ideaLook').value.trim();
  const traits = $('ideaTraits').value.trim();
  const brainstormLlm = getBrainstormLlmConfig();

  try {
    let ideas = [];
    if (brainstormLlm.provider === 'offline') {
      ideas = [createOfflineIdeaFallback({ direction, characterName, characterLook, traits })];
    } else if (!hasBackend && brainstormLlm.provider === 'groq') {
      const data = await runDirectBrainstorm({
        direction,
        characterName,
        characterLook,
        traits,
        styleReference: state.masterPrompt || '',
        llm: { model: brainstormLlm.model, apiKey: brainstormLlm.apiKey }
      });
      ideas = Array.isArray(data.parsed?.ideas) ? data.parsed.ideas : [];
    } else {
      const res = await apiFetch('/api/brainstorm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          direction,
          characterName,
          characterLook,
          traits,
          styleReference: state.masterPrompt || '',
          llm: brainstormLlm
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      ideas = Array.isArray(data.parsed?.ideas) ? data.parsed.ideas : [];
    }

    latestIdeas = ideas;
    renderBrainstormIdeas();
  } catch (err) {
    container.innerHTML = `<div class="empty-hint">Brainstorm failed: ${err.message}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Brainstorm Ideas';
  }
}

function renderBrainstormIdeas() {
  const container = $('ideasContainer');
  container.innerHTML = '';
  if (!latestIdeas.length) {
    container.innerHTML = '<div class="empty-hint">No ideas returned yet. Try describing a vibe above.</div>';
    return;
  }

  for (const idea of latestIdeas) {
    const card = document.createElement('div');
    card.className = 'idea-card';
    card.innerHTML = `
      <div class="idea-title"></div>
      <div class="idea-vibe"></div>
      <div class="idea-tagline"></div>
      <div class="idea-actions">
        <button type="button" class="btn secondary compact-btn copy-idea-btn">Copy Prompt</button>
        <button type="button" class="btn primary compact-btn play-idea-btn">Play Scene 1</button>
      </div>
    `;
    card.querySelector('.idea-title').textContent = idea.title || 'Untitled Concept';
    card.querySelector('.idea-vibe').textContent = idea.vibe || 'Realistic Drama';
    card.querySelector('.idea-tagline').textContent = idea.tagline || '';

    card.querySelector('.copy-idea-btn').addEventListener('click', async () => {
      await copyText(idea.masterPrompt || idea.tagline || '');
      showToast('Copied concept prompt!');
    });

    card.querySelector('.play-idea-btn').addEventListener('click', async () => {
      const ok = await showConfirmModal({
        title: 'Start New Story?',
        message: `Your current story ("${state.title}", Turn ${state.turn}) is automatically saved under Active Stories. Start "${idea.title || 'New Story'}"?`,
        confirmLabel: 'Save Old & Start New'
      });
      if (!ok) return;
      await persistCurrentStoryBeforeSwitch(true);
      state = buildStateFromTemplate(idea);
      renderAll(false);
      await flushAutosaveNow();
      showToast(`Launched: ${state.title}`);
    });

    container.appendChild(card);
  }
}

async function launchCustomWorldFromPrompt(promptText, extra = {}) {
  const clean = String(promptText || '').trim();
  if (!clean) {
    showToast('Write or paste a story direction/prompt first');
    return;
  }

  const launchBtn = $('buildCustomSceneBtn');
  const pasteBtn = $('launchPastedPromptBtn');
  launchBtn.disabled = true;
  pasteBtn.disabled = true;

  try {
    let tpl;
    if (settings.provider === 'offline') {
      tpl = createOfflineIdeaFallback({ direction: clean, ...extra });
    } else if (!hasBackend && settings.provider === 'groq') {
      const data = await runDirectWorldGen({
        promptText: clean,
        characterName: extra.characterName || '',
        characterLook: extra.characterLook || '',
        characterTraits: extra.traits || '',
        llm: { model: settings.model, apiKey: settings.apiKey }
      });
      tpl = data.parsed;
    } else {
      const res = await apiFetch('/api/generate-world', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          promptText: clean,
          characterName: extra.characterName || '',
          characterLook: extra.characterLook || '',
          characterTraits: extra.traits || '',
          llm: getActiveLlmConfig()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      tpl = data.parsed;
    }

    const nextTitle = tpl?.title || 'Custom Story';
    const ok = await showConfirmModal({
      title: 'Start New Story?',
      message: `Your current story ("${state.title}", Turn ${state.turn}) is automatically saved under Active Stories. Start "${nextTitle}"?`,
      confirmLabel: 'Save Old & Start New'
    });
    if (!ok) return;
    await persistCurrentStoryBeforeSwitch(true);
    state = buildStateFromTemplate(tpl);
    closeModal('storiesModal');
    renderAll(false);
    await flushAutosaveNow();
    showToast(`Started: ${state.title}`);
  } catch (err) {
    showToast(`Could not build scene: ${err.message}`);
  } finally {
    launchBtn.disabled = false;
    pasteBtn.disabled = false;
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const tmp = document.createElement('textarea');
    tmp.value = text;
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
  }
}

function showConfirmModal({ title = 'Confirm', message = '', confirmLabel = 'Continue', danger = false } = {}) {
  return new Promise((resolve) => {
    const modal = $('confirmModal');
    const okBtn = $('confirmOkBtn');
    const cancelBtn = $('confirmCancelBtn');
    const closeBtn = $('confirmCloseBtn');
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    okBtn.textContent = confirmLabel;
    okBtn.className = danger ? 'btn danger' : 'btn primary';
    modal.classList.remove('hidden');

    const cleanup = (result) => {
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onCancel);
      resolve(result);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onCancel);
  });
}

function openModal(id) {
  $(id).classList.remove('hidden');
}

function closeModal(id) {
  $(id).classList.add('hidden');
}

function syncSettingsModal() {
  $('providerSelect').value = settings.provider || 'abacus';
  $('abacusModelSelect').value = settings.abacusModel || 'claude-sonnet-5-5';
  $('abacusApiKeyInput').value = settings.abacusApiKey || '';
  $('groqModelSelect').value = settings.groqModel || 'openai/gpt-oss-120b';
  $('groqApiKeyInput').value = settings.apiKey || '';
  $('lmUrlInput').value = settings.baseUrl || 'http://127.0.0.1:1234/v1/chat/completions';
  $('lmModelInput').value = settings.lmModel || 'local-model';
  $('imageQualitySelect').value = settings.imageQuality || 'hd';
  const isLocalhost = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  $('copyPhoneLinkBtn').classList.toggle('hidden', !(isLocalhost && (hasEnvGroqKey || settings.apiKey)));
  toggleProviderFields();
}

function toggleProviderFields() {
  const p = $('providerSelect').value;
  $('abacusFields').classList.toggle('hidden', p !== 'abacus');
  $('groqFields').classList.toggle('hidden', p !== 'groq');
  $('lmstudioFields').classList.toggle('hidden', p !== 'lmstudio');
}

function setRightDrawerTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === tabId));
}

function toggleRightDrawer(tabId = null) {
  const ws = $('workspace');
  ws.classList.remove('cast-open');
  const isOpen = ws.classList.contains('drawer-open');
  if (tabId) {
    const activeTab = document.querySelector('.tab-btn.active')?.dataset?.tab;
    if (isOpen && activeTab === tabId) {
      ws.classList.remove('drawer-open');
    } else {
      setRightDrawerTab(tabId);
      ws.classList.add('drawer-open');
    }
  } else {
    ws.classList.toggle('drawer-open');
  }
}

function toggleCastDrawer() {
  const ws = $('workspace');
  ws.classList.remove('drawer-open');
  ws.classList.toggle('cast-open');
}

function closeMenuDropdown() {
  $('menuDropdown').classList.add('hidden');
  $('menuToggleBtn').setAttribute('aria-expanded', 'false');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildSerializedHistory(sourceMessages = state.messages, limit = 6) {
  return (sourceMessages || [])
    .filter((m) => !m.isImageOnly && !m.isError && !String(m.id || '').startsWith('err_'))
    .slice(-limit)
    .map((m) => {
      if (m.role === 'user') {
        return { role: 'user', content: String(m.text || '').trim() || '...' };
      }
      const blocks = Array.isArray(m.blocks) && m.blocks.length
        ? m.blocks.map((b) =>
            b.type === 'speech'
              ? { type: 'speech', name: b.name, line: b.line }
              : { type: 'action', text: b.text }
          )
        : [
            ...(m.text ? [{ type: 'action', text: m.text }] : []),
            ...((Array.isArray(m.dialogue) ? m.dialogue : []).map((d) => ({
              type: 'speech',
              name: d.name,
              line: d.line
            })))
          ];
      const turnObj = { blocks };
      if (m.options?.A || m.options?.B) {
        turnObj.options = {
          A: String(m.options.A || ''),
          B: String(m.options.B || '')
        };
      }
      return {
        role: 'assistant',
        content: JSON.stringify(turnObj)
      };
    });
}

function setDevTab(tabName) {
  activeDevTab = tabName || 'overview';
  document.querySelectorAll('.dev-tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.devTab === activeDevTab);
  });
  const map = {
    overview: 'devPaneOverview',
    memory: 'devPaneMemory',
    prompt: 'devPanePrompt',
    raw: 'devPaneRaw'
  };
  Object.entries(map).forEach(([key, id]) => {
    $(id).classList.toggle('active', key === activeDevTab);
  });
}

function renderDevInspector() {
  const cfg = getActiveLlmConfig();
  const totalCredits = (state.messages || []).reduce((sum, m) => {
    const c1 = typeof m.usage?.credits_used === 'number' ? m.usage.credits_used : 0;
    const c2 = typeof m.imagePromptUsage?.credits_used === 'number' ? m.imagePromptUsage.credits_used : 0;
    return sum + c1 + c2;
  }, 0);
  const lastUsageMsg = [...(state.messages || [])].reverse().find((m) => m.usage || m.imagePromptUsage);
  const lastUsage = lastUsageMsg?.usage || lastUsageMsg?.imagePromptUsage || null;

  const keySource =
    cfg.provider === 'abacus'
      ? settings.abacusApiKey
        ? 'Custom key'
        : hasEnvAbacusKey
          ? 'Server secret'
          : 'Missing'
      : cfg.provider === 'groq'
        ? settings.apiKey
          ? 'Custom key'
          : hasEnvGroqKey
            ? 'Server secret'
            : 'Missing'
        : cfg.provider;

  const syncLabel = lastCloudSyncAt ? new Date(lastCloudSyncAt).toLocaleTimeString() : 'Not yet';

  $('devPaneOverview').innerHTML = `
    <div class="dev-kv-grid">
      <div class="dev-kv"><div class="dev-kv-label">Provider</div><div class="dev-kv-val">${escapeHtml(cfg.provider)} (${escapeHtml(keySource)})</div></div>
      <div class="dev-kv"><div class="dev-kv-label">Active Model</div><div class="dev-kv-val">${escapeHtml(cfg.model || 'offline')}</div></div>
      <div class="dev-kv"><div class="dev-kv-label">Runtime / Cloud KV</div><div class="dev-kv-val">${escapeHtml(runtimeName)} · ${hasCloudSaves ? 'KV On' : 'Local Only'}</div></div>
      <div class="dev-kv"><div class="dev-kv-label">Live Sync</div><div class="dev-kv-val">${escapeHtml(lastAutosaveLabel || 'Idle')} (${escapeHtml(syncLabel)})</div></div>
      <div class="dev-kv"><div class="dev-kv-label">Story Turn / Beats</div><div class="dev-kv-val">Turn ${state.turn || 1} · Day ${state.scene?.day || 1} · ${(state.messages || []).length} msgs</div></div>
      <div class="dev-kv"><div class="dev-kv-label">Response / Pace</div><div class="dev-kv-val">${escapeHtml(settings.lengthMode || 'standard')} · ${escapeHtml(settings.paceMode || 'fast')} · ${escapeHtml((settings.imageQuality || 'hd').toUpperCase())}</div></div>
      <div class="dev-kv"><div class="dev-kv-label">Session Abacus Cr</div><div class="dev-kv-val">${totalCredits > 0 ? totalCredits.toFixed(2) + ' cr' : 'N/A'}</div></div>
      <div class="dev-kv"><div class="dev-kv-label">Last Turn Usage</div><div class="dev-kv-val">${lastUsage ? `${lastUsage.prompt_tokens ?? '?'} in / ${lastUsage.completion_tokens ?? '?'} out${typeof lastUsage.credits_used === 'number' ? ` · ${lastUsage.credits_used.toFixed(2)} cr` : ''}` : 'No API turn yet'}</div></div>
    </div>
    <div class="dev-toolbar">
      <button type="button" class="btn secondary compact-btn" id="devPullSyncBtn">Pull Cloud Live</button>
      <button type="button" class="btn secondary compact-btn" id="devPushSyncBtn">Force Push Live</button>
    </div>
  `;

  $('devPullSyncBtn').addEventListener('click', async () => {
    const ok = await syncFromCloudLive(true, true);
    if (!ok) showToast('No cloud save found');
    renderDevInspector();
  });
  $('devPushSyncBtn').addEventListener('click', async () => {
    if (!hasCloudSaves) {
      showToast('Cloud KV not active');
      return;
    }
    const saved = await persistStorySlot(state, { isActive: true, status: 'active' });
    if (saved) {
      lastAutosaveLabel = 'Synced';
      lastCloudSyncAt = Date.now();
      renderLeftPanel();
      showToast('Pushed live state to cloud');
      renderDevInspector();
    } else {
      showToast('Cloud push failed');
    }
  });

  const threadsHtml = (state.threads || []).length
    ? state.threads
        .map(
          (t) =>
            `<div class="dev-card"><strong>${escapeHtml(t.title)}</strong> <span class="muted-small">[${escapeHtml(t.id)} · ${escapeHtml(t.status || 'active')}]</span></div>`
        )
        .join('')
    : '<div class="muted-small">No active threads recorded.</div>';

  const factsHtml = (state.recentFacts || []).length
    ? state.recentFacts.map((f, i) => `<div class="dev-card">#${i + 1}: ${escapeHtml(f)}</div>`).join('')
    : '<div class="muted-small">No facts stored yet.</div>';

  const castHtml = (state.cast || [])
    .map((c) => {
      const mems = (c.memories || []).length
        ? `<div class="muted-small" style="margin-top:4px;">Memories: ${c.memories.map(escapeHtml).join(' | ')}</div>`
        : '';
      return `<div class="dev-card">
        <strong>${escapeHtml(c.name)}</strong> <span class="muted-small">(${escapeHtml(c.id)} · ${c.present === false ? 'Off-screen' : 'Present'} · Warmth ${c.warmth} / Tension ${c.tension})</span>
        <div class="muted-small" style="margin-top:2px;">Impression: ${escapeHtml(c.impression || '—')}</div>
        ${mems}
      </div>`;
    })
    .join('');

  $('devPaneMemory').innerHTML = `
    <div class="dev-section-title">Scene Context</div>
    <div class="dev-card">${escapeHtml(state.scene?.location)} · ${escapeHtml(state.scene?.timeOfDay)} (Day ${state.scene?.day || 1}) · Vibe: ${escapeHtml(state.scene?.atmosphere)}</div>
    <div class="dev-section-title">Tracked Threads (${(state.threads || []).length})</div>
    <div class="dev-block-list">${threadsHtml}</div>
    <div class="dev-section-title">Recent Facts Buffer (${(state.recentFacts || []).length}/10)</div>
    <div class="dev-block-list">${factsHtml}</div>
    <div class="dev-section-title">Cast Memory &amp; Meters (${(state.cast || []).length})</div>
    <div class="dev-block-list">${castHtml}</div>
  `;

  const draftInput = $('playerInput')?.value?.trim() || '...';
  const sysPrompt = buildTurnSystemPrompt(state, draftInput, settings.lengthMode || 'standard', settings.paceMode || 'fast');
  const approxTokens = Math.ceil(sysPrompt.length / 4);
  $('devPromptStats').textContent = `${sysPrompt.length.toLocaleString()} chars (~${approxTokens.toLocaleString()} tokens) · ${settings.lengthMode || 'standard'} · ${settings.paceMode || 'fast'}`;
  $('devSystemPromptPre').textContent = sysPrompt;
  $('devHistoryPre').textContent = JSON.stringify(buildSerializedHistory(), null, 2);

  $('devLogCountLabel').textContent = `Recent API Calls (${devApiLogs.length})`;
  $('devApiLogsList').innerHTML = devApiLogs.length
    ? devApiLogs
        .map(
          (l) =>
            `<div class="dev-log-row${l.ok ? '' : ' err'}"><span>${escapeHtml(l.time)} ${escapeHtml(l.method)} ${escapeHtml(l.path)}</span><span>${escapeHtml(l.status)} · ${l.ms}ms</span></div>`
        )
        .join('')
    : '<div class="muted-small">No API requests logged in this tab yet.</div>';

  const sanitizedState = structuredClone(state);
  if (Array.isArray(sanitizedState.messages)) {
    sanitizedState.messages = sanitizedState.messages.map((m) => ({
      ...m,
      imageUrl: m.imageUrl && String(m.imageUrl).startsWith('data:') ? `[data-url ${m.imageUrl.length} chars]` : m.imageUrl
    }));
  }
  sanitizedState.undoSnapshot = sanitizedState.undoSnapshot ? '[snapshot present]' : null;
  $('devRawStatePre').textContent = JSON.stringify(sanitizedState, null, 2);
}

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function renderStorageUsage() {
  const label = $('savesStorageLabel');
  const stats = $('savesStorageStats');
  const fill = $('savesStorageFill');
  if (!label || !stats || !fill) return;
  const total = Number(savesStorageMeta.totalBytes || 0);
  const limit = Number(savesStorageMeta.limitBytes || (hasCloudSaves ? 1024 * 1024 * 1024 : 5 * 1024 * 1024));
  const pct = limit > 0 ? Math.min(100, (total / limit) * 100) : 0;
  label.textContent = hasCloudSaves ? 'Cloud KV Storage' : 'Browser Storage';
  stats.textContent = `${formatBytes(total)} / ${formatBytes(limit)} (${pct < 0.01 && total > 0 ? '<0.01' : pct.toFixed(2)}%)`;
  fill.style.width = `${total > 0 ? Math.max(1.5, pct) : 0}%`;
  fill.classList.toggle('warn', pct >= 60 && pct < 85);
  fill.classList.toggle('high', pct >= 85);
}

function setSavesTab(tab) {
  activeSavesTab = tab === 'archived' ? 'archived' : 'active';
  document.querySelectorAll('.saves-tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.savesTab === activeSavesTab);
  });
  renderSavesRows(cachedSaves);
}

async function openSavesModal() {
  openModal('savesModal');
  if (appUnlocked && state?.protagonist) {
    await flushAutosaveNow();
  }
  await refreshSavesList();
}

function renderSavesRows(saves) {
  const all = (saves || []).filter((s) => s.id !== 'live_current');
  const activeList = all.filter((s) => s.status !== 'archived');
  const archivedList = all.filter((s) => s.status === 'archived');
  if ($('savesActiveCount')) $('savesActiveCount').textContent = String(activeList.length);
  if ($('savesArchivedCount')) $('savesArchivedCount').textContent = String(archivedList.length);

  const visible = activeSavesTab === 'archived' ? archivedList : activeList;
  const currentId = ensureStoryId(state);
  const listEl = $('savesList');
  listEl.innerHTML = '';

  if (!visible.length) {
    listEl.innerHTML =
      activeSavesTab === 'archived'
        ? '<div class="empty-hint">No archived stories yet. Archive paused or finished stories from the Active tab anytime.</div>'
        : '<div class="empty-hint">No active cloud stories yet. Play a turn or click Save Snapshot below to store your story.</div>';
    return;
  }

  for (const s of visible) {
    const isPlayingNow = Boolean(s.id === currentId || s.id === activeCloudStoryId || (s.storyId && s.storyId === currentId));
    const isArchived = s.status === 'archived';
    const isProtected = String(s.id || '').startsWith('autosave_');
    const row = document.createElement('div');
    row.className = `save-row${isPlayingNow ? ' is-playing' : ''}`;
    const when = s.updatedAt ? new Date(s.updatedAt).toLocaleString() : '';
    const imgInfo = typeof s.imageCount === 'number' ? ` · ${s.imageCount}/${MAX_IMAGES_PER_STORY} imgs` : '';
    const sizeInfo = typeof s.byteSize === 'number' ? ` · ${formatBytes(s.byteSize)}` : '';
    row.innerHTML = `
      <div>
        <div class="save-row-title"><span class="save-name-text"></span>${isPlayingNow ? '<span class="save-active-pill">Playing Now</span>' : ''}</div>
        <div class="save-row-meta"></div>
      </div>
      <div class="save-row-actions">
        ${isPlayingNow ? '' : '<button type="button" class="btn primary compact-btn load-save-btn">Play</button>'}
        <button type="button" class="btn secondary compact-btn archive-save-btn">${isArchived ? 'Restore' : 'Archive'}</button>
        ${isProtected ? '' : '<button type="button" class="btn secondary compact-btn del-save-btn">Delete</button>'}
      </div>
    `;
    row.querySelector('.save-name-text').textContent = s.name;
    row.querySelector('.save-row-meta').textContent = `${s.protagonist || 'Protagonist'} · Turn ${s.turn || 1}${imgInfo}${sizeInfo}${when ? ` · ${when}` : ''}`;

    const loadBtn = row.querySelector('.load-save-btn');
    if (loadBtn) {
      loadBtn.addEventListener('click', async () => {
        loadBtn.disabled = true;
        try {
          await persistCurrentStoryBeforeSwitch();
          let doc = null;
          if (hasCloudSaves) {
            const loadRes = await apiFetch(`/api/saves/${encodeURIComponent(s.id)}`);
            doc = await loadRes.json();
          } else {
            doc = readBrowserSaveMap()[s.id];
          }
          if (doc?.state) {
            doc.state.messages = stripErrorMessages(doc.state.messages);
            if (!doc.state.storyId) doc.state.storyId = s.id;
            state = doc.state;
            activeCloudStoryId = s.id;
            if (isArchived && hasCloudSaves) {
              await apiFetch(`/api/saves/${encodeURIComponent(s.id)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'active', setActive: true })
              }).catch(() => {});
            } else if (hasCloudSaves) {
              await apiFetch(`/api/saves/${encodeURIComponent(s.id)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ setActive: true })
              }).catch(() => {});
            }
            closeModal('savesModal');
            renderAll(false);
            scrollFeedToBottom();
            showToast(`Switched to: ${s.name}`);
          }
        } finally {
          loadBtn.disabled = false;
        }
      });
    }

    const archBtn = row.querySelector('.archive-save-btn');
    if (archBtn) {
      archBtn.addEventListener('click', async () => {
        const nextStatus = isArchived ? 'active' : 'archived';
        archBtn.disabled = true;
        try {
          if (hasCloudSaves) {
            const res = await apiFetch(`/api/saves/${encodeURIComponent(s.id)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: nextStatus })
            });
            if (!res.ok) throw new Error('Update failed');
          } else {
            const map = readBrowserSaveMap();
            if (map[s.id]) {
              map[s.id].status = nextStatus;
              writeBrowserSaveMap(map);
            }
          }
          s.status = nextStatus;
          renderSavesRows(cachedSaves);
          showToast(nextStatus === 'archived' ? 'Moved to Archived' : 'Restored to Active');
        } catch (err) {
          showToast(err.message || 'Archive failed');
        } finally {
          archBtn.disabled = false;
        }
      });
    }

    const delBtn = row.querySelector('.del-save-btn');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        const ok = await showConfirmModal({
          title: 'Delete Story?',
          message: `Permanently delete "${s.name}" (Turn ${s.turn || 1})? This cannot be undone.`,
          confirmLabel: 'Delete Permanently',
          danger: true
        });
        if (!ok) return;
        if (hasCloudSaves) {
          await apiFetch(`/api/saves/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
        } else {
          const map = readBrowserSaveMap();
          delete map[s.id];
          writeBrowserSaveMap(map);
        }
        if (activeCloudStoryId === s.id) activeCloudStoryId = '';
        await refreshSavesList();
        showToast('Story deleted');
      });
    }
    listEl.appendChild(row);
  }
}

async function refreshSavesList(optimisticSave = null) {
  const listEl = $('savesList');
  if (!optimisticSave) listEl.innerHTML = '<div class="muted-small">Loading saves...</div>';
  try {
    let saves = [];
    if (hasCloudSaves) {
      const res = await apiFetch('/api/saves');
      const data = await res.json();
      saves = Array.isArray(data.saves) ? data.saves : [];
      if (data.activeStoryId) activeCloudStoryId = data.activeStoryId;
      if (data.storage) savesStorageMeta = data.storage;
    } else {
      saves = listBrowserSaves();
      const totalBytes = saves.reduce((sum, x) => sum + Number(x.byteSize || 0), 0);
      savesStorageMeta = {
        totalBytes,
        limitBytes: 5 * 1024 * 1024,
        percent: Number(((totalBytes / (5 * 1024 * 1024)) * 100).toFixed(2)),
        count: saves.length
      };
    }
    if (optimisticSave && !saves.some((x) => x.id === optimisticSave.id)) {
      saves = [optimisticSave, ...saves];
    }
    cachedSaves = saves;
    renderStorageUsage();
    renderSavesRows(saves);
  } catch (err) {
    listEl.innerHTML = `<div class="empty-hint">Could not load saves: ${err.message}</div>`;
  }
}

function renderNumpadDots() {
  const dots = document.querySelectorAll('#pinDots span');
  dots.forEach((dot, idx) => {
    dot.classList.toggle('filled', idx < numpadCode.length);
  });
}

async function submitNumpadUnlock() {
  if (!numpadCode.length) return;
  $('lockErrorText').textContent = '';
  settings.passcode = numpadCode;
  saveSettings();
  const ok = await initHealth();
  if (!ok) {
    numpadCode = '';
    renderNumpadDots();
    $('lockErrorText').textContent = 'Wrong access code';
  }
}

function revealUnlockedApp() {
  appUnlocked = true;
  markViewedNow();
  $('bootScreen').classList.add('hidden');
  $('passcodeModal').classList.add('hidden');
  $('appShell').classList.remove('hidden');
  scrollFeedToBottom();
}

function lockAppScreen() {
  appUnlocked = false;
  $('appShell').classList.add('hidden');
  $('bootScreen').classList.remove('hidden');
  $('passcodeModal').classList.remove('hidden');
}

function bindEvents() {
  $('playerInput').addEventListener('input', updateSendButtonLabel);

  $('composerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    submitPlayerTurn($('playerInput').value);
  });

  $('playerInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitPlayerTurn($('playerInput').value);
    }
  });

  $('choiceABtn').addEventListener('click', () => {
    submitPlayerTurn(`[Option A] ${state.options?.A || 'A'}`);
  });

  $('choiceBBtn').addEventListener('click', () => {
    submitPlayerTurn(`[Option B] ${state.options?.B || 'B'}`);
  });

  $('undoBtn').addEventListener('click', () => {
    if (!state.undoSnapshot) return;
    state = state.undoSnapshot;
    renderAll();
    showToast('Undid last turn');
  });

  $('insertOocBtn').addEventListener('click', () => {
    const ta = $('playerInput');
    const cur = ta.value.trim();
    ta.value = cur ? `${cur} ()` : '()';
    ta.focus();
    ta.setSelectionRange(ta.value.length - 1, ta.value.length - 1);
  });

  $('toggleImagineBtn').addEventListener('click', () => {
    const drawer = $('imagineDrawer');
    drawer.classList.toggle('hidden');
    if (!drawer.classList.contains('hidden')) {
      $('imaginePromptInput').focus();
    }
  });

  $('closeImagineBtn').addEventListener('click', () => {
    $('imagineDrawer').classList.add('hidden');
  });

  $('useSceneVisualBtn').addEventListener('click', async () => {
    const btn = $('useSceneVisualBtn');
    const inp = $('imaginePromptInput');
    btn.disabled = true;
    btn.textContent = 'Drafting...';
    const customHint = inp.value.trim();
    const drafted = await draftSceneImagePrompt(customHint);
    inp.value = drafted.prompt;
    btn.disabled = false;
    btn.textContent = 'Draft Prompt';
  });

  $('autoSceneImageBtn').addEventListener('click', () => {
    generateStandaloneChatImage($('imaginePromptInput').value, true);
  });

  $('generateImageBtn').addEventListener('click', () => {
    const val = $('imaginePromptInput').value.trim();
    generateStandaloneChatImage(val, !val);
  });

  $('imaginePromptInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      generateStandaloneChatImage($('imaginePromptInput').value);
    }
  });

  // Font size pills inside hamburger dropdown
  document.querySelectorAll('.font-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      settings.fontSize = btn.dataset.fontSize || 'md';
      saveSettings();
      applyFontSize(settings.fontSize);
      showToast(`Story text: ${btn.textContent}`);
    });
  });

  $('bionicToggleBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    settings.bionicReading = !settings.bionicReading;
    saveSettings();
    applyReadingPrefs();
    renderFeed(false);
    showToast(`ADHD Bold: ${settings.bionicReading ? 'On' : 'Off'}`);
  });

  document.querySelectorAll('.reading-font-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      settings.readingFont = btn.dataset.readingFont || 'default';
      saveSettings();
      applyReadingPrefs();
      showToast(`Reading font: ${btn.textContent}`);
    });
  });

  // Prose length toggle
  document.querySelectorAll('.len-btn').forEach((btn) => {
    if (btn.dataset.len === (settings.lengthMode || 'standard')) btn.classList.add('active');
    else btn.classList.remove('active');

    btn.addEventListener('click', () => {
      document.querySelectorAll('.len-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      settings.lengthMode = btn.dataset.len;
      saveSettings();
    });
  });

  // Story pacing speed toggle
  document.querySelectorAll('.pace-btn').forEach((btn) => {
    if (btn.dataset.pace === (settings.paceMode || 'fast')) btn.classList.add('active');
    else btn.classList.remove('active');

    btn.addEventListener('click', () => {
      document.querySelectorAll('.pace-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      settings.paceMode = btn.dataset.pace || 'fast';
      saveSettings();
      showToast(`Pacing: ${btn.textContent}`);
    });
  });

  // Right panel tabs & close button
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setRightDrawerTab(btn.dataset.tab));
  });

  $('closeRightDrawerBtn').addEventListener('click', () => {
    $('workspace').classList.remove('drawer-open');
  });

  $('mobileCastBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleCastDrawer();
  });

  $('closeLeftDrawerBtn').addEventListener('click', () => {
    $('workspace').classList.remove('cast-open');
  });

  document.querySelectorAll('.left-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLeftDrawerTab(btn.dataset.leftTab || 'cast');
    });
  });

  // Hamburger dropdown
  $('menuToggleBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    const dd = $('menuDropdown');
    const willOpen = dd.classList.contains('hidden');
    dd.classList.toggle('hidden', !willOpen);
    $('menuToggleBtn').setAttribute('aria-expanded', String(willOpen));
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-wrap')) closeMenuDropdown();
    if (!e.target.closest('#leftDrawer') && !e.target.closest('#mobileCastBtn')) {
      $('workspace').classList.remove('cast-open');
    }
  });

  $('menuPromptBtn').addEventListener('click', () => {
    closeMenuDropdown();
    toggleRightDrawer('promptTab');
  });

  $('menuSavesBtn').addEventListener('click', () => {
    closeMenuDropdown();
    openSavesModal();
  });

  $('menuPresetsBtn').addEventListener('click', () => {
    closeMenuDropdown();
    openModal('storiesModal');
  });

  $('menuSettingsBtn').addEventListener('click', () => {
    closeMenuDropdown();
    syncSettingsModal();
    openModal('settingsModal');
  });

  $('menuDevBtn').addEventListener('click', () => {
    closeMenuDropdown();
    renderDevInspector();
    setDevTab(activeDevTab);
    openModal('devModal');
  });

  $('devRefreshBtn').addEventListener('click', () => {
    renderDevInspector();
    showToast('Inspector refreshed');
  });

  document.querySelectorAll('.dev-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setDevTab(btn.dataset.devTab));
  });

  $('devCopyPromptBtn').addEventListener('click', async () => {
    await copyText($('devSystemPromptPre').textContent || '');
    showToast('System prompt copied');
  });

  $('devCopyStateBtn').addEventListener('click', async () => {
    await copyText($('devRawStatePre').textContent || '');
    showToast('State JSON copied');
  });

  $('menuExportBtn').addEventListener('click', () => {
    const md = exportStoryMarkdown(state);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${state.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.querySelectorAll('.saves-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setSavesTab(btn.dataset.savesTab));
  });

  $('savesNewStoryBtn').addEventListener('click', () => {
    closeModal('savesModal');
    openModal('storiesModal');
  });

  $('downloadSaveJsonBtn').addEventListener('click', () => {
    const payload = JSON.stringify({ name: state.title, updatedAt: Date.now(), state }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${state.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-save.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('importSaveJsonInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const importedState = parsed?.state || parsed;
      if (!importedState?.protagonist) throw new Error('Invalid save file');
      await persistCurrentStoryBeforeSwitch(true);
      importedState.messages = stripErrorMessages(importedState.messages || []);
      ensureStoryId(importedState);
      state = importedState;
      closeModal('devModal');
      renderAll(false);
      await flushAutosaveNow();
      showToast(`Imported: ${state.title}`);
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  });

  $('copyPromptBtn').addEventListener('click', async () => {
    await copyText($('masterPromptBox').value);
    showToast('Master Prompt copied to clipboard!');
  });

  $('savePromptBtn').addEventListener('click', () => {
    state.masterPrompt = $('masterPromptBox').value;
    state.updatedAt = Date.now();
    saveStoryState(state);
    scheduleAutosave();
    showToast('Updated story prompt rules');
  });

  $('brainstormBtn').addEventListener('click', runBrainstorm);

  $('buildCustomSceneBtn').addEventListener('click', () => {
    launchCustomWorldFromPrompt($('ideaDirection').value, {
      characterName: $('ideaName').value,
      characterLook: $('ideaLook').value,
      traits: $('ideaTraits').value
    });
  });

  $('launchPastedPromptBtn').addEventListener('click', () => {
    launchCustomWorldFromPrompt($('pasteCustomPrompt').value);
  });

  $('providerSelect').addEventListener('change', toggleProviderFields);

  $('copyPhoneLinkBtn').addEventListener('click', async () => {
    try {
      let url = '';
      if (settings.apiKey) {
        url = `https://voiddev18.github.io/storyroom-rp/#groq=${encodeURIComponent(settings.apiKey)}`;
      } else if (hasBackend) {
        const res = await apiFetch('/api/local-phone-link');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        url = data.url;
      }
      if (!url) throw new Error('Enter a Groq key first');
      await copyText(url);
      showToast('Copied one-tap phone link! Open it once on your phone.');
    } catch (err) {
      showToast(`Could not build link: ${err.message}`);
    }
  });

  document.querySelectorAll('#numpadGrid [data-digit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (numpadCode.length >= 8) return;
      numpadCode += btn.dataset.digit;
      $('lockErrorText').textContent = '';
      renderNumpadDots();
      if (numpadCode.length === 8) {
        submitNumpadUnlock();
      }
    });
  });

  $('numpadClearBtn').addEventListener('click', () => {
    numpadCode = '';
    $('lockErrorText').textContent = '';
    renderNumpadDots();
  });

  $('numpadBackBtn').addEventListener('click', () => {
    numpadCode = numpadCode.slice(0, -1);
    $('lockErrorText').textContent = '';
    renderNumpadDots();
  });

  $('unlockPasscodeBtn').addEventListener('click', submitNumpadUnlock);

  document.addEventListener('keydown', (e) => {
    if ($('passcodeModal').classList.contains('hidden')) return;
    if (/^[0-9]$/.test(e.key)) {
      if (numpadCode.length < 8) {
        numpadCode += e.key;
        $('lockErrorText').textContent = '';
        renderNumpadDots();
        if (numpadCode.length === 8) submitNumpadUnlock();
      }
    } else if (e.key === 'Backspace') {
      numpadCode = numpadCode.slice(0, -1);
      renderNumpadDots();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submitNumpadUnlock();
    }
  });

  $('saveSettingsBtn').addEventListener('click', () => {
    const provider = $('providerSelect').value;
    settings.provider = provider;
    settings.manualProvider = true;
    settings.imageQuality = $('imageQualitySelect').value || 'hd';
    if (provider === 'abacus') {
      settings.abacusModel = $('abacusModelSelect').value;
      settings.manualAbacusModel = true;
      settings.abacusApiKey = $('abacusApiKeyInput').value.trim();
    } else if (provider === 'groq') {
      settings.groqModel = $('groqModelSelect').value;
      settings.model = settings.groqModel;
      settings.apiKey = $('groqApiKeyInput').value.trim();
    } else if (provider === 'lmstudio') {
      settings.baseUrl = $('lmUrlInput').value.trim();
      settings.lmModel = $('lmModelInput').value.trim() || 'local-model';
    }
    saveSettings();
    updateEngineBadge();
    closeModal('settingsModal');
    showToast('Settings saved');
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
}

async function initHealth() {
  let unlocked = true;
  try {
    const res = await apiFetch('/api/health');
    if (res.ok) {
      const data = await res.json();
      hasBackend = Boolean(data.ok);
      runtimeName = data.runtime || 'node';
      hasEnvGroqKey = Boolean(data.hasEnvGroqKey);
      hasEnvAbacusKey = Boolean(data.hasEnvAbacusKey);
      hasCloudSaves = data.runtime === 'cloudflare' ? Boolean(data.hasCloudSaves) : true;
      if (data.requiresPasscode && !data.passcodeValid) {
        unlocked = false;
      }
      if (!settings.manualProvider) {
        if (hasEnvAbacusKey) {
          settings.provider = 'abacus';
          settings.abacusModel = settings.abacusModel || 'claude-sonnet-5-5';
          saveSettings();
        } else if (hasEnvGroqKey) {
          settings.provider = 'groq';
          settings.groqModel = settings.groqModel || 'openai/gpt-oss-120b';
          saveSettings();
        }
      } else if (settings.provider === 'offline' && (hasEnvAbacusKey || hasEnvGroqKey)) {
        settings.provider = hasEnvAbacusKey ? 'abacus' : 'groq';
        saveSettings();
      }
    }
  } catch {
    hasBackend = false;
    hasEnvGroqKey = false;
    hasEnvAbacusKey = false;
  }

  if (!unlocked) {
    lockAppScreen();
    return false;
  }

  revealUnlockedApp();

  if (hasBackend) {
    try {
      const mRes = await apiFetch('/api/models');
      const mData = await mRes.json();
      if (Array.isArray(mData.models) && mData.models.length > 0) {
        const sel = $('groqModelSelect');
        sel.innerHTML = '';
        for (const m of mData.models) {
          const opt = document.createElement('option');
          opt.value = m;
          opt.textContent = m === 'openai/gpt-oss-120b' ? `${m} (Recommended)` : m;
          sel.appendChild(opt);
        }
        if (!mData.models.includes(settings.groqModel)) {
          settings.groqModel = mData.models.includes('openai/gpt-oss-120b') ? 'openai/gpt-oss-120b' : mData.models[0];
          saveSettings();
        }
      }
      if (Array.isArray(mData.abacusModels) && mData.abacusModels.length > 0) {
        const abSel = $('abacusModelSelect');
        abSel.innerHTML = '';
        for (const m of mData.abacusModels) {
          const opt = document.createElement('option');
          opt.value = m;
          opt.textContent = m === 'claude-sonnet-5-5' ? `${m} (Default)` : m;
          abSel.appendChild(opt);
        }
        if (!mData.abacusModels.includes(settings.abacusModel)) {
          settings.abacusModel = mData.abacusModels.includes('claude-sonnet-5-5') ? 'claude-sonnet-5-5' : mData.abacusModels[0];
          saveSettings();
        }
      }
    } catch {
      // ignore model list errors
    }

    await syncFromCloudLive(false);
  }

  updateEngineBadge();
  return true;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    try {
      localStorage.setItem(HIDDEN_AT_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    if (appUnlocked) markViewedNow();
    return;
  }

  if (document.visibilityState === 'visible') {
    const relocked = enforceIdleRelock();
    let hiddenAt = 0;
    try {
      hiddenAt = Number(localStorage.getItem(HIDDEN_AT_KEY) || 0);
      localStorage.removeItem(HIDDEN_AT_KEY);
    } catch {
      hiddenAt = 0;
    }
    const hiddenMs = hiddenAt > 0 ? Date.now() - hiddenAt : 0;

    if (swRegistration) {
      swRegistration.update().catch(() => {});
    }

    const hasDraft = Boolean($('playerInput')?.value?.trim());
    if (navigator.onLine !== false && !busy && !hasDraft && hiddenMs >= RESUME_RELOAD_MS) {
      window.location.reload();
      return;
    }

    if (appUnlocked && !busy && !relocked) {
      markViewedNow();
      syncFromCloudLive(true);
    }
  }
});

window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    window.location.reload();
  }
});

window.addEventListener('pagehide', () => {
  if (appUnlocked) markViewedNow();
});

window.addEventListener('focus', () => {
  if (appUnlocked && !busy && Date.now() - lastCloudSyncAt > 4000) {
    syncFromCloudLive(false);
  }
});

setInterval(() => {
  if (document.visibilityState === 'visible' && appUnlocked) {
    markViewedNow();
  }
}, 15000);

importHashCredentials();
applyFontSize(settings.fontSize || 'md');
applyReadingPrefs();
bindEvents();
renderAll(false);
enforceIdleRelock();
initHealth();
if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (swReloading || busy || $('playerInput')?.value?.trim()) return;
    swReloading = true;
    window.location.reload();
  });
  navigator.serviceWorker
    .register('/sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      swRegistration = reg;
      reg.update().catch(() => {});
    })
    .catch(() => {});
}
