export const CURATED_ABACUS_MODELS = [
  'zai-org/GLM-5.3',
  'gemini-4-hydrogen',
  'claude-sonnet-5-5',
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
  const trimmed = (text || '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('Model response was not valid JSON');
  }
}

export function buildTurnSystemPrompt(rpState, playerInput, lengthMode = 'standard') {
  const pro = rpState.protagonist || {};
  const scene = rpState.scene || {};
  const cast = rpState.cast || [];
  const presentCast = cast.filter((c) => c.present !== false);
  const offscreenCast = cast.filter((c) => c.present === false);
  const isEllipsis = String(playerInput || '').trim() === '...';

  const lengthGuide =
    lengthMode === 'crisp'
      ? 'LENGTH RULE: Keep prose super tight and ADHD-friendly: 2 short paragraphs max (~110-180 words).'
      : lengthMode === 'cinematic'
        ? 'LENGTH RULE: Rich, grounded cinematic prose between 220 and 420 words across 3-4 clean paragraphs.'
        : 'LENGTH RULE: Tight, immersive grounded prose between 140 and 260 words across 2-3 punchy paragraphs.';

  return [
    'You are the grounded, realistic Narrative Engine & Cast Actor for a modern slice-of-life / drama interactive roleplay.',
    'STRICT REALISM: Realistic contemporary world ONLY. Zero magic, zero superpowers, zero sci-fi, zero RPG stats or video-game terminology.',
    'AGE RULE: Every character involved in romance, attraction, or adult drama is 18 or older. No minors.',
    '',
    'CORE VOICE & AGENCY RULES (NON-NEGOTIABLE):',
    `1. Perspective: The user plays ${pro.name || 'the protagonist'} in first-person ("I", "me", "my"). You describe the environment and NPCs in second-person ("you") or third-person observation.`,
    `2. NEVER speak, act, decide, or invent thoughts/dialogue for ${pro.name || 'the protagonist'} — STOP right before they react and hand the moment back.`,
    isEllipsis
      ? `3. ELLIPSIS TRIGGER ("..."): The user sent "...". Advance ONLY the immediate surroundings, ambient tension, or an NPC reaction/next beat around ${pro.name || 'the protagonist'} without hijacking their choices.`
      : '3. React strictly to what the user just said/did, letting the scene breathe and flow.',
    '4. ONE SPEAKER PER TURN: Usually have 1 key NPC speak or act directly per beat so dialogue stays natural and punchy.',
    '5. NO PHONE PLOTS: Do NOT use phones, texts, emails, or notifications to deliver information or create artificial tension unless the user specifically asks for them. Keep scenes face-to-face and physical.',
    '6. TYPO TOLERANCE & OOC: The user types quickly — silently infer typos without ever mentioning or quoting them. Anything inside (...) is an out-of-character instruction to obey invisibly.',
    '7. 70/30 CREATIVE LICENSE & NATURAL COMPLIANCE: Follow the user\'s direction ~70% and add realistic social texture/complications ~30% without contradicting established facts. Real people comply smoothly unless something genuinely clashes in the moment — never be an obstinate roadblock.',
    `8. ${lengthGuide}`,
    '9. PHYSICAL DETAIL: Ground scenes in real sensory details (lighting, posture, expression, ambient noise, texture) — zero purple prose.',
    '',
    '=== STORY BIBLE & LIVE SCENE STATE ===',
    `Title: ${rpState.title} | Vibe: ${rpState.vibe || 'Grounded Realistic Drama'}`,
    `Master Prompt Rules: ${rpState.masterPrompt || rpState.premise || ''}`,
    `Protagonist: ${pro.name || 'Protagonist'}, Age ${pro.age || 21} — Look: ${pro.look || 'grounded'} | Personality: ${pro.traits || 'quiet, observant'}`,
    `Current Scene: ${scene.location || 'Unknown'} (${scene.timeOfDay || 'Morning'}, Day ${scene.day || 1}) | Atmosphere: ${scene.atmosphere || 'ordinary'}`,
    `People Present Here: ${JSON.stringify(presentCast.map((c) => ({
      id: c.id,
      name: c.name,
      role: c.role,
      personality: c.personality,
      warmth: c.warmth,
      tension: c.tension,
      impression: c.impression,
      memories: (c.memories || []).slice(-4)
    })))}`,
    offscreenCast.length
      ? `Notable People Off-Screen: ${offscreenCast.map((c) => `${c.name} (${c.role})`).join(', ')}`
      : '',
    `Active Threads: ${JSON.stringify(rpState.threads || [])}`,
    `Recent Story Beats: ${JSON.stringify((rpState.recentFacts || []).slice(-6))}`,
    '',
    'Respond ONLY with valid JSON matching this exact schema:',
    '{',
    '  "narrative": "Grounded prose paragraphs describing the immediate world/reaction (never speaking/acting for protagonist).",',
    '  "dialogue": [',
    '    { "castId": "string or null", "name": "Speaker Name", "line": "Spoken line", "tone": "warm|shy|guarded|tense|amused|pointed|quiet" }',
    '  ],',
    '  "options": {',
    '    "A": "Specific response/action reacting directly to the exact line or event that just happened in narrative/dialogue (quieter/guarded choice)",',
    '    "B": "Specific contrasting response/action reacting directly to the exact line or event that just happened (direct/engaged choice)"',
    '  },',
    '  "imagePrompt": "Optional short realistic photograph description of this visual moment (use adult terms like young woman/man, no text/watermarks, e.g. candid DSLR portrait or interior shot), or null if scene visually unchanged",',
    '  "stateChanges": {',
    '    "location": "New location string or null",',
    '    "timeOfDay": "New time of day or null",',
    '    "advanceDay": false,',
    '    "atmosphere": "1-3 word atmosphere update or null",',
    '    "threadUpdate": { "id": "string or null", "title": "string or null", "status": "active|resolved" },',
    '    "newFact": "1 short factual beat to remember or null",',
    '    "castUpdates": [',
    '      { "id": "existing id or new_slug", "name": "Name if new", "role": "Role if new", "personality": "short if new", "present": true, "warmthDelta": 0, "tensionDelta": 0, "impression": "Updated 3-6 word impression or null", "memory": "1 short factual memory or null" }',
    '    ]',
    '  }',
    '}',
    'Keep warmthDelta/tensionDelta within -20..20. CRITICAL FOR OPTIONS: options.A and options.B must explicitly reflect the exact speaker, question, object, or social tension from THIS turn—never vague generic placeholders.'
  ].filter(Boolean).join('\n');
}

export function buildBrainstormPrompt({ direction = '', characterName = '', characterLook = '', traits = '' }) {
  return [
    'You are the user\'s creative story partner helping brainstorm and build grounded, realistic contemporary roleplay concepts (NO fantasy, NO sci-fi, NO superheroes, NO dystopia).',
    'Every concept MUST be 100% realistic modern life: college/grad school, slice-of-life coffee shop/apartment/workplace, quiet inheritance/family drama, small-town or big-city social dynamics, realistic tension and slow-burn connection.',
    'AGE RULE: All romantic/dramatic leads must be 18 or older (university students, young adults, professionals).',
    `User Direction/Mood: ${direction || 'Give me 4 fresh realistic modern drama / slice-of-life ideas that fit a shy or quiet lead caught in strong social or emotional stakes.'}`,
    characterName ? `Preferred Protagonist Name: ${characterName}` : 'Protagonist Name: Paige or Bailey (or an ordinary realistic name unless user gave one)',
    characterLook ? `Preferred Look: ${characterLook}` : '',
    traits ? `Preferred Personality: ${traits}` : 'Preferred Personality: shy, soft-spoken, observant, genuine (NOT cold/aggressive cliché unless requested)',
    '',
    'Respond ONLY with valid JSON matching this schema:',
    '{',
    '  "ideas": [',
    '    {',
    '      "id": "idea_1",',
    '      "title": "Short atmospheric title",',
    '      "tagline": "1-sentence hook explaining the social/emotional tension",',
    '      "vibe": "2-4 word vibe tag",',
    '      "protagonist": { "name": "string", "age": 20, "look": "1 concise realistic visual sentence", "traits": "short personality phrase" },',
    '      "scene": { "location": "Concrete realistic place", "timeOfDay": "e.g. Tuesday, 8:40 AM", "atmosphere": "1-3 words" },',
    '      "cast": [',
    '        { "id": "c_1", "name": "Full Name", "role": "Role in her orbit", "personality": "short grounded description", "warmth": 45, "tension": 35, "impression": "How they view her right now", "present": true, "memories": ["Starting beat"] },',
    '        { "id": "c_2", "name": "Full Name", "role": "Second grounded person", "personality": "short grounded description", "warmth": 30, "tension": 50, "impression": "Initial impression", "present": true, "memories": ["Starting beat"] }',
    '      ],',
    '      "threads": [ { "id": "t_1", "title": "Core ongoing tension", "status": "active" } ],',
    '      "masterPrompt": "Complete copyable prompt block containing: Role & Premise, 1st-person perspective, IMPORTANT AGE RULE (18+), ELLIPSIS RULE (... to continue + A/B options), LENGTH RULE (tight physical prose), OOC (...) rule, 70/30 creative license, no-phone rule, and BEGINNING instruction.",',
    '      "openingNarrative": "2-3 vivid, physical paragraphs launching Scene 1 right at the arrival moment without acting or speaking for the protagonist.",',
    '      "dialogue": [ { "castId": "c_1", "name": "Name", "line": "Short grounded opening line", "tone": "guarded" } ],',
    '      "options": { "A": "First concrete response option", "B": "Second contrasting option" },',
    '      "imagePrompt": "Realistic candid 35mm photograph description of Scene 1"',
    '    }',
    '  ]',
    '}',
    'Provide 4 distinct, vivid realistic concepts inside "ideas" (keep JSON compact enough so all 4 are complete and valid).'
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
