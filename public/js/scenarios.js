export const RP_RULES_TEMPLATE = `IMPORTANT AGE RULE: Every character involved in romance or adult tension is 18 or older. No minors.
PERSPECTIVE: I play my character in first-person ("I", "me", "my"). Describe the world and NPCs in second-person ("you") or observation. NEVER speak, act, decide, or invent thoughts for my character.
ELLIPSIS & OOC: A message of "..." means you write the next organic beat around me without steering my actions. Anything inside (...) is an out-of-character instruction.
FORMAT & PACING: Tight non-redundant pacing — action beats only when needed, speech in the main flow, others present may talk among themselves, at most 1 NPC speaks directly to me per beat (at the end; omit speech when alone). Never use phones or texts unless asked.
CREATIVE LICENSE: 70% my direction, 30% your organic twists and realistic social complications. Real people comply smoothly unless something genuinely clashes — never artificially roadblock. Infer fast typos silently.
OPTIONS: Always finish with two concise options (A and B) plus room to write my own.`;

export const PRESET_SCENARIOS = [
  {
    id: 'bailey_inheritance',
    title: 'Bailey — The Inheritance',
    vibe: 'Grounded Social Drama',
    premise:
      'Adopted into a cold household and wearing worn hand-me-downs, 18-year-old Bailey keeps her head down in senior seminar—until an unexpected biological family estate changes everything.',
    protagonist: {
      name: 'Bailey',
      age: 18,
      look: '5\'6", clear warm skin, dark wavy hair pulled back loosely, worn gray cardigan over faded jeans',
      traits: 'Shy, observant, quietly brilliant, keeps her head down and avoids drama',
      stats: {
        health: 88,
        mood: 58,
        energy: 76,
        social: 24,
        money: 38,
        status: 'Working-class · Scholarship',
        extras: [{ name: 'GPA', value: '4.0' }]
      },
      inventory: [
        { name: 'Worn gray cardigan', icon: '🧥', desc: 'Hand-me-down knit cardigan, washed soft at the cuffs.' },
        { name: 'Canvas bookbag', icon: '🎒', desc: 'Thrifted shoulder bag carrying your class folders and pens.' },
        { name: 'Underlined AP Lit novel', icon: '📖', desc: 'Dog-eared paperback marked with sharp pencil notes in the margins.' }
      ]
    },
    scene: {
      location: 'Oakridge Prep — Third-Floor Humanities Hallway',
      timeOfDay: 'Tuesday, 8:35 AM',
      day: 1,
      atmosphere: 'Quiet, cold fluorescents'
    },
    cast: [
      {
        id: 'c_claire',
        name: 'Tessa Brooks',
        role: 'Wealthy classmate who always talks down to you',
        personality: 'Polished, condescending in subtle ways, obsessed with family status and appearances',
        warmth: 20,
        tension: 65,
        status: 'Wealthy Elite',
        met: true,
        impression: 'Thinks you are invisible or charity-case quiet',
        present: true,
        memories: ['Made a quiet smirk at your thrifted backpack earlier this week.']
      },
      {
        id: 'c_mr_miller',
        name: 'Mr. Callahan',
        role: 'AP Literature instructor',
        personality: 'Dry, attentive, notices who actually did the reading',
        warmth: 58,
        tension: 15,
        status: 'Faculty',
        met: true,
        impression: 'Quietly respects your essays',
        present: true,
        memories: ['Wrote "sharpest analysis in the room" in the margin of your last paper.']
      },
      {
        id: 'c_executor',
        name: 'Graham Vance',
        role: 'Estate attorney (off-screen)',
        personality: 'Measured, punctual, carries paperwork that upends entire households',
        warmth: 50,
        tension: 20,
        status: 'Upper Class · Estate Counsel',
        met: false,
        impression: 'Has a sealed file with your birth name on it',
        present: false,
        memories: ['Scheduled an unannounced afternoon visit to the house.']
      }
    ],
    threads: [
      { id: 't_school', title: 'Get through an ordinary morning without Tessa picking a fight', status: 'active' },
      { id: 't_will', title: 'Something waiting back at your adoptive parents\' house tonight', status: 'active' }
    ],
    masterPrompt: `Create a grounded, realistic modern drama roleplay following Bailey (18).
Bailey was adopted into an unkind, cold household and grew up poor in worn hand-me-downs, though she is strikingly pretty, genuinely smart, and keeps her head down. Nothing extraordinary has happened yet — it starts on an ordinary morning before an unannounced biological inheritance flips her entire social circle upside down.
${RP_RULES_TEMPLATE}
CONSISTENCY: One classmate (Tessa Brooks) subtly looks down on Bailey; keep her consistent rather than cartoon-villainous.
START: An ordinary morning outside class before the first bell rings.`,
    openingNarrative:
      'The linoleum outside Room 312 still smells faintly like floor wax and damp wool coats. Your locker sticks for half a second before popping open, and the bottom seam of your canvas bag catches on the metal lip—the same faded gray sweater inside, washed soft enough that the cuffs are starting to fray.\n\nTwo lockers down, Tessa Brooks leans one shoulder against the wall with a paper coffee cup wrapped in a neat sleeve, talking low to someone beside her while glancing sideways at your scuffed sneakers. The five-minute warning bell buzzes overhead, and Mr. Callahan steps out of the classroom doorway holding a stack of graded essays, his eyes landing briefly on you before checking his watch.',
    dialogue: [
      {
        castId: 'c_mr_miller',
        name: 'Mr. Callahan',
        line: '"Morning, Bailey. Grab a seat whenever you\'re ready—we\'re starting with your section\'s essays first."',
        tone: 'warm'
      }
    ],
    options: {
      A: 'Nod politely to Mr. Callahan, slip past Tessa\'s shoulder, and take your usual desk near the window.',
      B: 'Close your locker quietly and wait half a beat at the doorway to ask Mr. Callahan what he meant by starting with your paper.'
    },
    imagePrompt:
      'Candid 35mm film photograph of a quiet shy college-age young woman in a worn gray cardigan at her hallway locker in morning sunlight, shallow depth of field, natural realistic tones'
  },
  {
    id: 'paige_ta',
    title: 'Paige — The Quiet Grad TA',
    vibe: 'University Academic Drama',
    premise:
      '22 and fast-tracked into a graduate TA spot on pure merit, shy soft-spoken Paige walks into a packed lecture hall where half the room is older than she is—and nobody expects her to run it.',
    protagonist: {
      name: 'Paige',
      age: 22,
      look: '5\'10", long dark hair, clear blue eyes, fitted black knit turtleneck and tailored slacks',
      traits: 'Shy, soft-spoken, brilliant, prefers precision over loudness',
      stats: {
        health: 90,
        mood: 66,
        energy: 74,
        social: 48,
        money: 420,
        status: 'Grad Stipend · Respected',
        extras: [{ name: 'Standing', value: 'Honors TA' }]
      },
      inventory: [
        { name: 'Yellow legal pad', icon: '📝', desc: 'Crisp ruled pad with your lecture outline and seminar notes.' },
        { name: 'Brass office key', icon: '🔑', desc: 'Department key for the graduate TA offices on the second floor.' },
        { name: 'Syllabus packet', icon: '📄', desc: 'Honors seminar reading list and weekly grading schedule.' }
      ]
    },
    scene: {
      location: 'Alder Hall — Lecture Room 204',
      timeOfDay: 'Monday, 1:58 PM',
      day: 1,
      atmosphere: 'Hushed curiosity, wooden desks'
    },
    cast: [
      {
        id: 'c_prof',
        name: 'Dr. Halloway',
        role: 'Department Chair',
        personality: 'Brisk, chronically overbooked, drops responsibility onto whoever can handle it',
        warmth: 55,
        tension: 30,
        status: 'Tenured Chair',
        met: true,
        impression: 'Knows you outscored every applicant, assumes you can swim',
        present: true,
        memories: ['Trusted you with the honors seminar syllabus three days ago.']
      },
      {
        id: 'c_student',
        name: 'Liam Mercer',
        role: 'Senior undergrad in the back row',
        personality: 'Observant, calm, never raises his hand lightly',
        warmth: 50,
        tension: 42,
        status: 'Senior Undergrad',
        met: true,
        impression: 'Watching closely when you take the lectern',
        present: true,
        memories: ['Noticed you walk in two minutes early carrying a single yellow legal pad.']
      },
      {
        id: 'c_rival',
        name: 'Devon Park',
        role: 'Second-year rival TA (off-screen)',
        personality: 'Loudly credentialed, still bitter he didn\'t get the honors section',
        warmth: 25,
        tension: 60,
        status: 'Rival Grad TA',
        met: true,
        impression: 'Waiting for you to stumble in front of Dr. Halloway',
        present: false,
        memories: ['Made a passive remark in the grad lounge about "skipping the line."']
      }
    ],
    threads: [
      { id: 't_first_class', title: 'Make it through your first solo lecture handoff', status: 'active' },
      { id: 't_office_hours', title: 'First round of office hours later this week', status: 'active' }
    ],
    masterPrompt: `Create an immersive, grounded academic and romantic drama roleplay set in a competitive university department.
The user plays Paige (22, 5'10", long black hair, striking blue eyes) in first-person ("I", "me", "my"). Fast-tracked into a grad TA role because she is genuinely brilliant, yet she is shy, soft-spoken, and unassuming rather than cold or aggressive.
${RP_RULES_TEMPLATE}
ENVIRONMENT: Drive university politics, subtle gossip from a resentful rival TA (Devon), and an attentive undergrad (Liam Mercer) who watches from the back row and keeps finding excuses to visit office hours.
BEGINNING: Begin right as Paige walks into Lecture Room 204 for her first session and Dr. Halloway hands her the room unexpectedly.`,
    openingNarrative:
      'The heavy oak door of Room 204 swings shut behind you with a dull thud that cuts straight across three separate conversations in the front rows. Forty-some undergrads look up expecting Dr. Halloway—then hesitate, their eyes catching on your height, the yellow legal pad tucked against your ribs, and the simple fact that you look younger than half the seniors sitting near the aisles.\n\nDr. Halloway stands beside the brass podium checking his leather briefcase, glances up at you with brief relief, and sets a single dry-erase marker onto the wood before gesturing toward the mic clip. Up in the very back row by the tall arched window, a dark-haired guy with a canvas jacket slung over his chair doesn\'t turn back to his laptop like everyone else.',
    dialogue: [
      {
        castId: 'c_prof',
        name: 'Dr. Halloway',
        line: '"Perfect timing. I have a faculty senate vote in ten minutes—Paige here is leading your section this term. Go ahead whenever you want the floor."',
        tone: 'pointed'
      }
    ],
    options: {
      A: 'Step quietly behind the podium, uncap the marker, and start writing the seminar prompt on the board so the staring stops.',
      B: 'Keep your voice calm and soft from the front step without touching the mic, letting the room lean in to listen.'
    },
    imagePrompt:
      'Candid 35mm photograph inside a sunlit wood-paneled university lecture hall, a tall 22 year old woman with long black hair and blue eyes in a black turtleneck standing beside a wooden lectern holding a yellow notepad, warm daylight'
  },
  {
    id: 'paige_press_pulp',
    title: 'Paige — Press & Pulp / City Life',
    vibe: 'Neighborhood Slice of Life',
    premise:
      'Early twenties in Hell\'s Kitchen—working early shifts at Press & Pulp juice bar, hitting the neighborhood gym afterward, and trying to keep life simple when familiar faces keep lingering at the counter.',
    protagonist: {
      name: 'Paige',
      age: 21,
      look: '5\'8", Mediterranean olive tone, athletic build, messy high bun, canvas apron over a dark tee',
      traits: 'Low-key, grounded, dry quiet humor, unbothered until someone genuinely matters',
      stats: {
        health: 94,
        mood: 74,
        energy: 78,
        social: 52,
        money: 640,
        status: 'Hourly Barista · Independent',
        extras: [{ name: 'Fitness', value: '88%' }]
      },
      inventory: [
        { name: 'Canvas shop apron', icon: '🥼', desc: 'Dark Press & Pulp work apron dusted lightly with cinnamon.' },
        { name: 'Gym duffle bag', icon: '🎒', desc: 'Packed behind the cold-press fridge with wraps, water, and clean gear.' },
        { name: 'Apartment keys', icon: '🗝️', desc: 'Brass keyring for your Hell\'s Kitchen walk-up.' }
      ]
    },
    scene: {
      location: 'Press & Pulp — Corner Counter on 9th Ave',
      timeOfDay: 'Thursday, 4:15 PM',
      day: 1,
      atmosphere: 'Blender hum, warm afternoon sun'
    },
    cast: [
      {
        id: 'c_claire',
        name: 'Claire Bennett',
        role: 'Old friend whose online following just blew up',
        personality: 'Effortlessly magnetic, slightly distracted by her loud crew, genuinely fond of you',
        warmth: 72,
        tension: 48,
        status: 'Rising Influencer',
        met: true,
        impression: 'Always lights up seeing you—though her friends crowd around her',
        present: true,
        memories: ['Used to grab late-night diner fries with you before her channel took off.']
      },
      {
        id: 'c_marco',
        name: 'Marco Ruiz',
        role: 'Shop owner & boss',
        personality: 'Easygoing, protective like an older cousin, hates noisy influencers blocking the door',
        warmth: 75,
        tension: 10,
        status: 'Small Business Owner',
        met: true,
        impression: 'Counts on you to keep the closing shift sane',
        present: true,
        memories: ['Let you keep your gym duffle behind the cold-press fridge.']
      }
    ],
    threads: [
      { id: 't_shift', title: 'Finish the last forty-five minutes of the counter shift', status: 'active' },
      { id: 't_claire', title: 'A rare uncrowded minute with Claire before closing', status: 'active' }
    ],
    masterPrompt: `Create a grounded, low-key contemporary slice-of-life roleplay set in Hell's Kitchen, New York.
The user plays Paige (21, Mediterranean olive skin, athletic build, understated and quiet) in first-person ("I", "me", "my"). She works at a neighborhood juice & sandwich spot called Press & Pulp and hits the gym down the block after shifts. She quietly likes Claire, whose social circle has gotten noisy and crowded lately.
${RP_RULES_TEMPLATE}
VIBE: Warm realism, street noise outside the glass, casual banter, organic small moments rather than soap-opera melodrama.
BEGINNING: Late afternoon lull at Press & Pulp when Claire slips in ahead of her friends.`,
    openingNarrative:
      'Late afternoon sun cuts slantwise across the front glass of Press & Pulp, catching the dust above the pastry jar and warming the stainless counter under your elbows. Traffic crawls outside on 9th Avenue while Marco wipes down the cold-press valves in back, humming under his breath.\n\nThe brass bell over the door chimes once—not a whole group this time, just Claire slipping inside alone in an oversized denim jacket, shaking hair out of her face with a small, relieved grin when she spots you behind the register.',
    dialogue: [
      {
        castId: 'c_claire',
        name: 'Claire Bennett',
        line: '"Hey. Tell me nobody ordered five acai bowls right before close—I escaped the group for twenty minutes just to breathe."',
        tone: 'warm'
      }
    ],
    options: {
      A: 'Lean lightly on the counter with a small half-smile and ask what she actually wants to drink.',
      B: 'Grab two cups from the stack and start making her usual without saying much first.'
    },
    imagePrompt:
      'Candid 35mm photograph inside a cozy sunlit city corner cafe juice bar in late afternoon, stainless counter, warm amber window light, realistic everyday New York neighborhood feel'
  }
];
