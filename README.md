# STORYROOM — Realistic AI Roleplay & Image Studio

A grounded, realistic interactive roleplay app built with zero external npm dependencies. Works both locally with `node server.js` and statically on **GitHub Pages** from desktop or mobile.

## Features
- **Grounded Realistic Presets & Custom Prompts:** Start with contemporary stories (*Bailey — The Inheritance*, *Paige — The Quiet Grad TA*, *Paige — Press & Pulp / City Life*) or brainstorm fresh concepts on demand.
- **Roleplay Engine Rules:** 1st-person protagonist control, clickable **A / B** options, empty-box **Next** beat progression (`...`), `(OOC)` instructions, silent typo tolerance, and adjustable prose length (**Crisp** / **Standard** / **Cinematic**).
- **Color-Coded Cast:** Scrollable **People & Dynamics** panel where each character's color matches their spoken dialogue blocks in chat.
- **In-Chat AI Images:** Generate images directly in the story feed via `+ Image`, `/img <prompt>`, or **Generate Scene Image** (powered by Pollinations).
- **Saves & Phone Sync:** Local saves (`saves/*.json` on PC or `localStorage` on phone), `.json` import/download, and optional **Private GitHub Gist Sync** using your own browser-stored `gist` token.

## Local Run
```powershell
node server.js
```
Open `http://127.0.0.1:3456/` (optionally put `GROQ_API_KEY=...` in a local `.env` file, or paste your key in **Model Settings**).
