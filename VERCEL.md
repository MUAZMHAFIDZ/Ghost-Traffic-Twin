# Deploy to Vercel (5 minutes)

This is a **static site**. No build step, no server, no env vars. The visitor brings their own LLM key (BYOK).

## Option A: Vercel CLI
```bash
npm i -g vercel
cd Ghost-Traffic-Twin
vercel          # first time: log in, accept defaults, "Other" framework, output dir "."
vercel --prod   # gives https://ghost-traffic-twin.vercel.app (or similar)
```

## Option B: GitHub + dashboard
1. Push this folder to a **public** GitHub repo (the folder itself is the repo root).
2. vercel.com → Add New → Project → import the repo.
3. Framework Preset: **Other**. Build Command: empty. Output Directory: `.` → Deploy.

## Required: CORS headers
`vercel.json` (already in this folder) sends `Access-Control-Allow-Origin: *` on the public agent files so other agent sites can call this one. Do not delete it.

## Verify after deploy
```bash
git clone https://github.com/cognizant-ai-labs/agentic-web
cd agentic-web
node conformance/check_site.mjs https://YOUR-SITE.vercel.app/
```
It must end with `Result: PASS` (Stage 1 is pass/fail). Needs Node 22+ and Chrome. To also test the real model request, set `CONFORMANCE_OTARI_API_KEY` to a **throwaway key** first.

## Check list before submitting
- [ ] `https://YOUR-SITE/agent-manifest.json` opens in a browser.
- [ ] `https://YOUR-SITE/ghost_traffic_twin.network.json` opens in a browser.
- [ ] Open the site, add your key under "AI model settings", run the demo prompt.
- [ ] After testing, delete your saved key in the settings panel.

## Bring-your-own-key (what to tell judges)
Open "AI model settings". Pick **Google (Gemini)**: paste a free AI Studio key, then choose any model from the list. Or use Otari or OpenRouter. The host never pays for LLM calls.
