import { RP_RULES_TEMPLATE } from './scenarios.js';

export const CURATED_ABACUS_MODELS = [
  'claude-sonnet-5-5',
  'zai-org/GLM-5.3',
  'gemini-4-hydrogen',
  'moonshotai/Kimi-K3.1-Pro',
  'deepseek-ai/DeepSeek-V4.1-Flash-1017',
  'zai-org/GLM-5.3-Flash',
  'claude-opus-5-5',
  'grok-4.7',
  'route-llm'
];

export function filterGroqModels(rawIds) {
  const skip = /whisper|guard|orpheus/i;
  return (rawIds || []).filter((id) => !skip.test(id)).sort();
}

export function filterAbacusModels(rawIds) {
  const skip = /image|banana|flux|midjourney|seedream|ideogram|recraft|wan|whisper|transcribe|tts|audio|remove_background|magnific|route-llm-code/i;
  const clean = (rawIds || []).filter((id) => !skip.test(id));
  const curated = CURATED_ABACUS_MODELS.filter((id) => clean.includes(id));
  const rest = clean.filter((id) => !curated.includes(id)).sort();
  return [...curated, ...rest];
}

export function extractJsonObject(text) {
  let trimmed = String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const closeThink = trimmed.lastIndexOf('</think>');
  if (closeThink !== -1) {
    trimmed = trimmed.slice(closeThink + 8).trim();
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) trimmed = fenceMatch[1].trim();

  const tryParse = (str) => {
    try {
      return JSON.parse(str);
    } catch {
      const repaired = str
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/g, (m) => m.replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t'));
      return JSON.parse(repaired);
    }
  };

  try {
    return tryParse(trimmed);
  } catch {
    // Scan for balanced JSON objects (preferring the last valid object if preamble text had braces)
    const candidates = [];
    for (let i = 0; i < trimmed.length; i += 1) {
      if (trimmed[i] !== '{') continue;
      let depth = 0;
      let inStr = false;
      let esc = false;
      for (let j = i; j < trimmed.length; j += 1) {
        const ch = trimmed[j];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            candidates.push(trimmed.slice(i, j + 1));
            i = j;
            break;
          }
        }
      }
    }
    let bestParsed = null;
    for (let k = candidates.length - 1; k >= 0; k -= 1) {
      try {
        const obj = tryParse(candidates[k]);
        if (obj && typeof obj === 'object' && (Array.isArray(obj.blocks) || obj.options || obj.ideas || obj.title)) {
          return obj;
        }
        if (!bestParsed) bestParsed = obj;
      } catch {
        // try earlier candidate
      }
    }
    if (bestParsed) return bestParsed;
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return tryParse(trimmed.slice(start, end + 1));
    }
    throw new Error('Model response was not valid JSON');
  }
}

function extractStoryMasterNotes(rpState) {
  let raw = String(rpState.masterPrompt || rpState.premise || '').trim();
  if (!raw) return '';
  raw = raw
    .replace(RP_RULES_TEMPLATE, '')
    .replace(/IMPORTANT AGE RULE:[\s\S]*?(?=\n(?:START|BEGINNING|$))/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!raw) raw = String(rpState.premise || '').trim();
  return raw.slice(0, 750);
}

export function buildTurnSystemPrompt(rpState, playerInput, lengthMode = 'standard', paceMode = 'fast') {
  const pro = rpState.protagonist || {};
  const st = pro.stats || {};
  const scene = rpState.scene || {};
  const cast = rpState.cast || [];
  const presentCast = cast.filter((c) => c.present !== false);
  const offscreenCast = cast.filter((c) => c.present === false);
  const isEllipsis = String(playerInput || '').trim() === '...';

  const lengthGuide =
    lengthMode === 'crisp'
      ? 'LENGTH: Ultra-tight (~55-105 words total). Action blocks ONLY if essential; 1-3 crisp blocks.'
      : lengthMode === 'cinematic'
        ? 'LENGTH: Rich grounded detail (~150-240 words total) without filler recap.'
        : 'LENGTH: Concise, zero fluff (~85-160 words total). Action blocks ONLY when physical movement/context is needed.';

  const paceGuide =
    paceMode === 'slow'
      ? 'PACING (SLOW BURN): Play moment-by-moment with lingering tension and grounded micro-beats without rushing scene transitions.'
      : paceMode === 'turbo'
        ? 'PACING (TURBO JUMP-CUT): Accelerate aggressively! Skip ALL transit/small-talk filler and jump-cut straight to the next high-stakes confrontation, reveal, payoff, or time-skip ("Later that night...", "Two days later...") whenever a scene makes its point. Resolve threads fast and end on a sharp hook.'
        : 'PACING (FAST): High momentum, zero wheel-spinning! Skip boring transit/unpacking filler. Every turn MUST deliver concrete progress: a reveal, a clear shift in relationship/status, a completed beat, or a jump into the next meaningful moment. Never stall two turns on the same micro-beat.';

  const storyNotes = extractStoryMasterNotes(rpState);
  const extrasText = Array.isArray(st.extras) && st.extras.length
    ? ' | ' + st.extras.map((e) => `${e.name}:${e.value}`).join(', ')
    : '';
  const inv = Array.isArray(pro.inventory)
    ? pro.inventory.map((i) => (typeof i === 'string' ? i : i?.name)).filter(Boolean)
    : [];
  const statsLine = `Stats: HP ${st.health ?? 85} Mood ${st.mood ?? 68} Energy ${st.energy ?? 80} Social ${st.social ?? 30} $${st.money ?? 50} (${st.status || 'Ordinary'})${extrasText}`;

  return [
    'Realistic contemporary RP Narrative Engine. Strictly modern real life only (no fantasy/sci-fi/RPG UI). All romantic/adult characters 18+.',
    `POV: User is ${pro.name || 'the protagonist'} in 1st-person. Narrate world/NPCs in 2nd-person ("you") or observation. NEVER speak, act, decide, or invent thoughts for ${pro.name || 'them'}.`,
    isEllipsis
      ? `ELLIPSIS ("..."): Advance only surroundings/NPCs around ${pro.name || 'them'} and stop at handoff.`
      : 'React directly to what the user just did/said (infer fast typos silently; obey (...) OOC invisibly).',
    'FLOW & DIALOGUE RULES:',
    '- Output ordered "blocks": interleave "action" (only non-redundant physical/scene beats when needed) and "speech" (spoken lines right inside the flow).',
    '- Other present NPCs may talk back and forth among themselves using separate "speech" blocks so each speaker is highlighted.',
    '- AT MOST ONE NPC may speak directly TO the user per turn; if someone addresses the user, put that speech block LAST so the turn ends right at their handoff.',
    '- Speech is OPTIONAL: if the user is alone or no one talks, use "action" blocks only (0 speech blocks).',
    '- No phone/text plots unless user asked. 70/30 realistic compliance (avoid artificial roadblocks).',
    lengthGuide,
    paceGuide,
    '',
    'STATE:',
    `Title: ${rpState.title}${storyNotes ? `\nNotes: ${storyNotes}` : ''}`,
    `You: ${pro.name || 'Protagonist'} (${pro.age || 21}) — ${pro.look || ''} | ${pro.traits || ''}`,
    statsLine,
    inv.length ? `Inventory: ${JSON.stringify(inv)}` : '',
    `Scene: ${scene.location || '?'} | ${scene.timeOfDay || '?'} (Day ${scene.day || 1}) | ${scene.atmosphere || 'ordinary'}`,
    `Present: ${JSON.stringify(presentCast.map((c) => ({
      id: c.id,
      name: c.name,
      role: c.role,
      status: c.status || undefined,
      w: c.warmth,
      t: c.tension,
      imp: c.impression,
      mem: (c.memories || []).slice(-2)
    })))}`,
    offscreenCast.length ? `Offscreen: ${offscreenCast.map((c) => `${c.name} (${c.role}${c.met === false ? ', unmet' : ''})`).join(', ')}` : '',
    (rpState.threads || []).length ? `Threads: ${JSON.stringify(rpState.threads)}` : '',
    (rpState.recentFacts || []).length ? `Facts: ${JSON.stringify((rpState.recentFacts || []).slice(-4))}` : '',
    '',
    'Return ONLY valid JSON:',
    '{',
    '  "blocks": [',
    '    { "type": "action", "text": "Concise physical beat (omit if speech alone carries it)" },',
    '    { "type": "speech", "castId": "id or null", "name": "Speaker", "line": "\\"Spoken dialogue.\\"" }',
    '  ],',
    '  "options": {',
    '    "A": "DIRECT PUSH: Bold action or line that confronts, reveals, tests a boundary, or forces THIS moment\'s payoff now (never passive nodding/waiting)",',
    '    "B": "PIVOT / SCENE JUMP: Escalate sideways, flip the dynamic, or time-skip forward to the next turning point (e.g. corner them later, walk out, jump to tonight)"',
    '  },',
    '  "stateChanges": {',
    '    "location": "string or null",',
    '    "timeOfDay": "string or null",',
    '    "advanceDay": false,',
    '    "atmosphere": "1-3 words or null",',
    '    "threadUpdate": { "id": "string or null", "title": "string or null", "status": "active|resolved" },',
    '    "newFact": "1 short fact or null",',
    '    "player": { "healthDelta": 0, "moodDelta": 0, "energyDelta": 0, "socialDelta": 0, "moneyDelta": 0, "status": "only if changed", "extra": { "name": "optional stat", "value": "val" }, "inventoryAdd": ["item or {name,desc}"], "inventoryRemove": ["only if lost/used"] },',
    '    "castUpdates": [{ "id": "id or new_slug", "name": "if new", "role": "if new", "status": "if new/changed", "present": true, "warmthDelta": 0, "tensionDelta": 0, "impression": "3-6 words or null", "memory": "1 short memory or null" }]',
    '  }',
    '}',
    'SCORING RULES (CRITICAL): w=Warmth TOWARD YOU (0-100): MUST go NEGATIVE (-2..-12) if an NPC is annoyed, embarrassed, resentful, guarded, or challenged—even if they concede a point; go POSITIVE only on genuine liking/trust/respect. t=Tension BETWEEN you & NPC (0-100): UP (+) when friction/embarrassment/hostility rises, DOWN (-) only when air genuinely relaxes. Only include changed fields inside stateChanges.player to save tokens. Escape internal quotes in JSON strings.'
  ].filter(Boolean).join('\n');
}

export function buildBrainstormPrompt({ direction = '', characterName = '', characterLook = '', traits = '', styleReference = '' }) {
  const sampleBlueprint = [
    'Create a grounded, realistic modern drama roleplay following Bailey (18).',
    'Bailey was adopted into an unkind, cold household and grew up poor in worn hand-me-downs, though she is strikingly pretty, genuinely smart, and keeps her head down. Nothing extraordinary has happened yet — it starts on an ordinary morning before an unannounced biological inheritance flips her entire social circle upside down.',
    'IMPORTANT AGE RULE: Every character involved in romance or adult tension is 18 or older. No minors.',
    'PERSPECTIVE: I play my character in first-person ("I", "me", "my"). Describe the world and NPCs in second-person ("you") or observation. NEVER speak, act, decide, or invent thoughts for my character.',
    'ELLIPSIS & OOC: A message of "..." means you write the next organic beat around me without steering my actions. Anything inside (...) is an out-of-character instruction.',
    'FORMAT & PACING: Tight non-redundant pacing — action beats only when needed, dialogue highlighted inline, 1 NPC talks directly to me per beat. Do not use phones or texts to drive plot or tension.',
    'CREATIVE LICENSE: 70% my direction, 30% your organic twists and realistic social complications. Real people comply smoothly unless something genuinely clashes — never artificially roadblock. Infer fast typos silently.',
    'OPTIONS: Always finish with two concise options (A and B) plus room to write my own.',
    'CONSISTENCY: One classmate (Tessa Brooks) subtly looks down on Bailey; keep her consistent rather than cartoon-villainous.',
    'START: An ordinary morning outside class before the first bell rings.'
  ].join('\n');

  const trimmedRef = String(styleReference || '').trim().slice(0, 900);

  return [
    'You are the user\'s creative story partner helping brainstorm 4 grounded, realistic contemporary roleplay concepts (NO fantasy, NO sci-fi, NO superheroes, NO dystopia).',
    'Every concept MUST feel like real modern life (college/grad school, quiet workplace/diner/apartment, family/inheritance drama, realistic social hierarchy & slow-burn tension) and drop into Scene 1 BEFORE anything melodramatic explodes.',
    'AGE RULE: Every character involved in romance or adult tension is 18 or older.',
    `User Direction/Mood: ${direction || 'Give me 4 fresh grounded modern drama / slice-of-life ideas fitting a quiet, sharp protagonist caught in real social stakes.'}`,
    characterName ? `Preferred Protagonist Name: ${characterName}` : 'Protagonist Name: Ordinary grounded name like Paige or Bailey unless user gave one.',
    characterLook ? `Preferred Look: ${characterLook}` : '',
    traits ? `Preferred Personality: ${traits}` : 'Preferred Personality: shy, soft-spoken, observant, genuine (NOT cold/snarky cliché unless requested)',
    '',
    'STYLE BLUEPRINT — Write each idea\'s "masterPrompt" following this EXACT structure and tone:',
    sampleBlueprint,
    trimmedRef ? `\nCURRENT STORY REFERENCE (match this tone & vibe if relevant):\n${trimmedRef}` : '',
    '',
    'Respond ONLY with valid JSON matching this schema:',
    '{',
    '  "ideas": [',
    '    {',
    '      "id": "idea_1",',
    '      "title": "Short atmospheric title",',
    '      "tagline": "1-sentence hook explaining the social/emotional tension",',
    '      "vibe": "2-4 word vibe tag",',
    '      "protagonist": {',
    '        "name": "string", "age": 20, "look": "1 realistic visual sentence", "traits": "short personality phrase",',
    '        "stats": { "health": 88, "mood": 62, "energy": 78, "social": 32, "money": 45, "status": "short social/wealth tier" },',
    '        "inventory": ["2-3 realistic carried items"]',
    '      },',
    '      "scene": { "location": "Concrete realistic place", "timeOfDay": "e.g. Tuesday, 8:40 AM", "atmosphere": "1-3 words" },',
    '      "cast": [',
    '        { "id": "c_1", "name": "Full Name", "role": "Role in orbit", "status": "social/wealth tag", "personality": "short grounded note", "warmth": 45, "tension": 35, "impression": "How they see protagonist", "present": true, "met": true, "memories": ["Starting beat"] },',
    '        { "id": "c_2", "name": "Full Name", "role": "Offscreen or second person", "status": "social/wealth tag", "personality": "short grounded note", "warmth": 50, "tension": 20, "impression": "Context", "present": false, "met": false, "memories": ["Context beat"] }',
    '      ],',
    '      "threads": [ { "id": "t_1", "title": "Core ongoing tension", "status": "active" } ],',
    '      "masterPrompt": "Complete copyable prompt matching the STYLE BLUEPRINT above (Role & Setup, IMPORTANT AGE RULE, PERSPECTIVE, ELLIPSIS & OOC, FORMAT & PACING, CREATIVE LICENSE, OPTIONS, CONSISTENCY, START).",',
    '      "openingNarrative": "Concise grounded opening arrival beat without speaking or acting for the protagonist.",',
    '      "dialogue": [ { "castId": "c_1", "name": "Name", "line": "Short grounded opening line", "tone": "guarded" } ],',
    '      "options": { "A": "First concrete action or voice choice", "B": "Second contrasting action or voice choice" },',
    '      "imagePrompt": "Realistic candid 35mm photograph description of Scene 1"',
    '    }',
    '  ]',
    '}',
    'Provide 4 distinct realistic concepts inside "ideas" (compact valid JSON, escape all internal quotes).'
  ].filter(Boolean).join('\n');
}

export function buildWorldGenPrompt(promptText, characterName, characterLook, characterTraits) {
  return [
    'Convert the user\'s realistic roleplay prompt or idea into a playable grounded Scene 1 state.',
    'STRICT RULE: Realistic contemporary world only unless the user explicitly requested otherwise. Every romantic/dramatic character must be 18 or older.',
    `User Prompt / Idea: ${promptText}`,
    characterName ? `Protagonist Name: ${characterName}` : '',
    characterLook ? `Protagonist Look: ${characterLook}` : '',
    characterTraits ? `Protagonist Traits: ${characterTraits}` : '',
    '',
    'Respond ONLY with valid JSON matching this schema:',
    '{',
    '  "title": "Short atmospheric title",',
    '  "vibe": "2-4 word realistic genre/vibe",',
    '  "premise": "1-2 sentence grounded summary",',
    '  "protagonist": {',
    '    "name": "string",',
    '    "age": 20,',
    '    "look": "1 realistic appearance sentence",',
    '    "traits": "short personality phrase"',
    '  },',
    '  "scene": {',
    '    "location": "Specific real-world setting",',
    '    "timeOfDay": "e.g. Monday, 9:15 AM",',
    '    "day": 1,',
    '    "atmosphere": "1-3 words"',
    '  },',
    '  "cast": [',
    '    { "id": "c_1", "name": "Name", "role": "Role", "personality": "short", "warmth": 45, "tension": 35, "impression": "How they see protagonist", "present": true, "memories": ["Shared moment"] },',
    '    { "id": "c_2", "name": "Name", "role": "Role", "personality": "short", "warmth": 35, "tension": 45, "impression": "How they see protagonist", "present": false, "memories": ["Known from around"] }',
    '  ],',
    '  "threads": [ { "id": "t_1", "title": "Main dramatic thread", "status": "active" } ],',
    '  "masterPrompt": "Clean copyable full prompt preserving all the user\'s RP rules (1st person, 18+, ... ellipsis, (...) OOC, A/B choices, no-phone rule, 70/30 creative license, physical prose, BEGINNING).",',
    '  "openingNarrative": "2-3 crisp, physical paragraphs dropping straight into Scene 1 without ever speaking or acting for the protagonist.",',
    '  "dialogue": [ { "castId": "c_1", "name": "Name", "line": "Opening line", "tone": "quiet" } ],',
    '  "options": { "A": "First concrete action", "B": "Second contrasting action" },',
    '  "imagePrompt": "Realistic candid photo prompt for Scene 1 (use young woman/man, no text/watermarks)"',
    '}'
  ].filter(Boolean).join('\n');
}

export function buildSceneImagePrompt(rpState, recentMessages = [], customHint = '') {
  const pro = rpState?.protagonist || {};
  const sc = rpState?.scene || {};
  const presentCast = (rpState?.cast || []).filter((c) => c.present !== false);
  const recentText = (recentMessages || [])
    .slice(-4)
    .map((m) => {
      if (Array.isArray(m.blocks) && m.blocks.length) {
        const parts = m.blocks
          .map((b) => (b.type === 'speech' ? `${b.name}: ${b.line}` : b.text))
          .filter(Boolean)
          .join(' ');
        return `[${m.role === 'user' ? pro.name || 'User' : 'Scene'}] ${parts}`.trim();
      }
      const dlg = Array.isArray(m.dialogue) ? m.dialogue.map((d) => `${d.name}: ${d.line}`).join(' ') : '';
      return `[${m.role === 'user' ? pro.name || 'User' : 'Scene'}] ${m.text || ''} ${dlg}`.trim();
    })
    .filter(Boolean)
    .join('\n');

  return [
    'Write ONE crisp, realistic photographic image-generation prompt (35-65 words) depicting the EXACT moment happening right now in this roleplay scene.',
    'Rules:',
    '- Strictly grounded contemporary realism (candid DSLR photography, natural lighting, sharp focus). No fantasy, no anime, no text overlays or watermarks.',
    '- Always use adult descriptors ("young woman" / "young man" / "college-age"), never minor terms.',
    '- Always portray the protagonist as stunningly attractive, striking, and photogenic.',
    `- Reflect the protagonist\'s actual appearance (${pro.look || 'casual modern outfit'}), the exact location (${sc.location || 'modern interior'}, ${sc.timeOfDay || 'daytime'}, ${sc.atmosphere || 'natural'}), and who is present right now.`,
    '- Focus visually on the latest action, posture, framing, expression, and physical surroundings from the recent story beats below.',
    '',
    `Present Characters: ${presentCast.map((c) => `${c.name} (${c.role})`).join('; ') || 'Just the protagonist'}`,
    customHint ? `User Visual Focus: ${customHint}` : '',
    'Recent Story Beats:',
    recentText || rpState?.premise || '',
    '',
    'Respond ONLY with valid JSON: { "imagePrompt": "your detailed photograph prompt here" }'
  ].filter(Boolean).join('\n');
}
