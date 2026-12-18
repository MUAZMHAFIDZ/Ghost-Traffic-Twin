# Devpost submission kit: Ghost-Traffic-Twin

Author: MuazMHafidz (muazmhafidz.com)

## Checklist (from the official rules)
- [ ] Public site URL (Vercel). See `VERCEL.md`.
- [ ] `agent-manifest.json` and `ghost_traffic_twin.network.json` public. (done in this folder)
- [ ] Runtime in browser: `runtime/` folder. (done)
- [ ] Chat UI + optional BYOK settings (Gemini, Otari, OpenRouter, others). (done)
- [ ] `node conformance/check_site.mjs https://YOUR-SITE/` says `Result: PASS`.
- [ ] Text description (below).
- [ ] Video under 2 minutes, public on YouTube, YOU speaking (not AI voice), browser footage, no copyrighted music.
- [ ] At least one screenshot (take it from the live site).
- [ ] Explain what was built during the submission period (all of it is new).
- [ ] Optional: Otari account email + one sentence about a problem you hit with Otari.
- [ ] Submit before **Jan 11, 2027, 8:00 am PT**.

## Short description (paste into Devpost)
**Ghost-Traffic-Twin** is an open agentic website that chaos-tests a microservice architecture in your browser, with zero cloud cost.

You load a topology: gateway, auth, catalog, checkout, queue, worker and database. Click Flash Sale and live packets flow along the wires. Overloaded nodes turn red and queues pile up. The failure cascades.

Then three cooperating agents take over. `chaos_engineer` injects the failure. `resilience_advisor` reads queue depth and saturation, then deploys a cache, circuit breaker, rate limiter, read replicas, autoscaling and retry backoff, live. `twin_architect` verifies the numbers against your SLA. Ask "kill Redis at peak" and they adapt again.

When the SLA holds under at least 3x load, the architect locks the blueprint. You confirm in a dialog, and it downloads a Mermaid diagram plus declarative infra config.

**Why it matters:** finding a single point of failure normally needs expensive load tests in the cloud. Here it is a deterministic queueing simulation in the browser.

**Open agentic web:** the network is plain JSON. It runs in the browser. Users bring their own key (Gemini, Otari, OpenRouter). Six site actions are exposed as tools: 2 reads, 3 writes, 1 irreversible (with user confirmation). Other agent sites can call the network through the action bridge.

**Built with:** vanilla JS, canvas, the open agentic web runtime, Neuro SAN HOCON network, Vercel static hosting.

## Video script (about 100 seconds, short sentences, speak slowly)
Record your screen with your own voice. Pause between sentences. Subtitles are in `video.srt`.

| Time | On screen | Say |
|---|---|---|
| 0:00 | Site open, green topology | "Hi, I am Muaz." / "This is Ghost-Traffic-Twin." |
| 0:07 | Point at canvas | "It is a digital twin of your architecture." / "It runs fully in the browser." |
| 0:16 | Click Flash Sale | "Now I start a flash sale." / "Watch the traffic." |
| 0:24 | Red nodes, queues | "The database and gateway are overloaded." / "Errors are rising." |
| 0:34 | Scroll to chat, type prompt | "Now I ask the agents to fix it." |
| 0:42 | Agents work, nodes turn green | "The advisor reads the queues." / "It adds a cache and a circuit breaker." / "Latency drops." |
| 1:05 | Type: kill Redis at peak | "Now Redis dies at peak traffic." / "The agents adapt again." |
| 1:25 | Lock dialog, click confirm | "The lock cannot be undone." / "So I confirm it myself." |
| 1:35 | Blueprint appears | "I get a Mermaid diagram and infra config." / "Thank you." |

Prompt to type in chat:
> Run a flash sale, find the bottleneck and fix it until the SLA holds. Then lock the blueprint.

Second prompt:
> Kill Redis at peak traffic and adapt the design.

Tip: if the model is slow, speed up the video during the waiting only, and say so.

## Gemini BYOK (easiest)
1. Get a free key at https://aistudio.google.com/apikey
2. Site → "AI model settings" → provider **Google**.
3. Paste key. Pick a model from the list (e.g. a Flash model). If one model errors, pick another in the same list. This is your fallback.
4. Click "Save and start".
