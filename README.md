# Ghost-Traffic-Twin

A browser-native microservice resilience simulator for the Open Agentic Web Challenge. Developers can explore how overloaded services, queue backlogs and dependency failures cascade, then evaluate architecture changes against a simulated service-level objective (SLA).

## Features

- Interactive Canvas topology, traffic animation, queue depth, latency, error rate and estimated hourly cost.
- E-commerce and telemetry-ingest templates, plus a manual topology editor and agent-assisted architecture construction.
- Configurable traffic and SLA targets.
- Traffic spikes, node failures, recovery, caching, circuit breakers, rate limits, replicas, autoscaling and retry backoff.
- A deterministic no-key Auto-fix playbook and an optional BYOK assistant with three cooperating agents.
- Version-checked blueprint locking after the current design has sustained at least three times baseline traffic within its SLA. Export includes Mermaid and descriptive YAML.

## Architecture

```mermaid
flowchart TD
  User[Visitor] --> UI[Canvas and controls]
  User --> Chat[Agent chat and consent]
  Chat --> Runtime[Browser runtime]
  Manifest[Manifest and resolved JSON network] --> Runtime
  Runtime --> Architect[twin_architect]
  Architect --> Chaos[chaos_engineer]
  Architect --> Advisor[resilience_advisor]
  Architect --> Actions[Registered site actions]
  Chaos --> Actions
  Advisor --> Actions
  Actions --> Review[Review writes and lock]
  Review --> Sim[Browser-local simulation]
  Actions --> Sim
  UI --> Sim
  Runtime -->|Selected model and BYOK| Provider[Inference provider]
  Runtime -->|Explicit approval| Peer[Public peer network artifacts]
  Sim --> Blueprint[Markdown blueprint]
```

The architect can construct or revise a topology from a natural-language description, coordinate tests, check measurements and verify the SLA. The chaos engineer runs the requested scenario. The resilience advisor applies patterns using measured saturation and verifies their effects. The browser runtime supplies the tools, delegates between agents, validates arguments, reviews writes and returns action receipts.

| Site action | Effect | Purpose |
| --- | --- | --- |
| `inspect_node_queue_depth` | Read | Current node and end-to-end metrics |
| `replace_topology` | Write | Atomically replace the local architecture with a version-checked, validated graph |
| `read_sla_targets` | Read | Targets, SLA status and tested peak |
| `inject_chaos_spike` | Write | Change load or simulate a node failure |
| `deploy_resilience_pattern` | Write | Apply a resilience change |
| `rebalance_routing_weights` | Write | Shift database reads to replicas |
| `lock_architecture_blueprint` | Irreversible | Freeze a qualified design and export it |

## Open Agentic Web integration

The public `agent-manifest.json` declares `ghost_traffic_twin`, its front agent, resolved network and action module. `ghost_traffic_twin.hocon` is the source, and `ghost_traffic_twin.network.json` is the browser-loadable Neuro SAN data artifact. The runtime uses JSON Schema-compatible schemas and local action handlers. `links.json` and `.well-known/` expose discovery metadata. The Vercel configuration allows CORS for public agent artifacts.

The optional `external_review` link accepts an exact network URL supplied by the visitor. It requires approval before contact, uses the caller's selected model and router, and exchanges structured tool results. A public action bridge exposes default SLA/topology information to compatible callers. Live simulation state and changes are scoped to the local page. Peer coded tools are disabled.

## Run locally

From this repository, serve the files over HTTP on loopback (Node 22+ recommended for conformance testing):

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/`. Select Flash Sale and Auto-fix to explore without a key. Use a server with the headers in `vercel.json` for cross-origin and conformance tests.

### Build a custom architecture

Choose a **Topology template** and explore the running simulation, or select **Edit topology** to customize the current design. **Blank canvas** starts an independent empty draft.

1. Choose a service in the visual palette (Users, Gateway, Database, Cache and others), then click the diagram to place it. Start an empty design with Users, the source of requests. Press Enter after choosing a type for automatic placement.
2. Click a service to edit its name and type in Properties. Drag it to move it. Capacity, instance count and precise position are under Advanced service settings. Traffic settings control normal and peak requests per second.
3. Click the selected service's **+** port or **Connect to?**, then click the destination service. A dashed preview follows the pointer; arrows show request direction. Click an arrow to edit its call weight or delete it. Delete a selected service via Properties or the Delete key on the canvas. The Find section provides an alternative to selecting items on the diagram.
4. Follow the validation message until **Run simulation** is available. The draft has its own yellow status, and the live metrics still describe the previous design until the draft is applied. Cancel draft discards changes.

A topology supports one traffic source, up to 40 nodes and 120 connections, with every node reachable from the source and no directed cycles. Weights represent independent fractions of upstream calls. Workers default to asynchronous processing and caches default to an 85% hit ratio. Applying a custom architecture resets the simulation history and resilience settings while retaining SLA targets. Reset reloads the last applied custom architecture. Auto-fix scales eligible custom services and adds database read replicas, reporting the measured outcome.

### AI configuration

Open AI model settings, choose a browser-compatible provider/router, enter your credential and select a tool-capable model. Save and start. Gemini 3.1 Flash Lite (`models/gemini-3.1-flash-lite`) was successfully tested with `https://generativelanguage.googleapis.com/v1beta/openai`. Provider availability, pricing, quotas and CORS depend on the provider. The simulator works independently of inference. Use the settings panel to remove saved credentials and profiles after testing.

Example prompts:

- Build a client source, API gateway, auth service, orders backend, Redis cache, database, queue and worker. Use 1000 baseline and 5000 peak rps.
- Run a flash sale and tell me where the system breaks.
- Fix the bottleneck so we meet the SLA, then verify it.
- Kill Redis at peak traffic and adapt the design (after adding Redis).
- Lock the architecture blueprint.
- Consult an external agent network for an independent review.

## Deploy to Vercel

Import the repository as a static project. Use the repository root, Other framework preset, empty build/install commands and `.` as output directory. No environment variables are required for BYOK. Use the public HTTPS URL to run the official checker.

## Testing

Clone the [official agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) alongside this project. From that repository, run:

```sh
node conformance/check_site.mjs https://YOUR-SITE.vercel.app/
node conformance/check_site.mjs http://127.0.0.1:8080/ --local-site --scripted-only
```

The local check needs a CORS-enabled static server and Chrome/Chromium. A scripted check exercises browser integration with predetermined model responses. The official local scripted check passed on December 18, 2026. Separate live Chromium runs with Gemini 3.1 Flash Lite verified flash-sale injection, agent-driven SLA repair, Redis failure and recovery, and blueprint locking and download. The initial combined run encountered a provider quota limit; separate runs succeeded. A separate live Gemini 3.1 Flash Lite run constructed an eight-node, eight-connection custom architecture in two model calls and one approved action. At 1,000 baseline rps the simulated p99 was 86 ms with 0% errors; the configured 5,000 rps peak was not tested in that run. The local scripted checker passed again after the topology editor was added. The public HTTPS check still needs to be run after deployment.

Agent instructions reuse settled measurements from action receipts to reduce redundant model requests. After a provider rate-limit error, check the simulator's current state before continuing and allow the provider quota to recover. Completed local changes are visible in the topology and activity log.

## Security, privacy and limitations

- All traffic, failure injection and topology changes are browser-local. Metrics are simulated estimates and the YAML is a descriptive artifact for design discussion.
- The selected model provider receives prompts and relevant tool results. Credentials are stored per the runtime's local/session profile behavior and are sent to the selected inference provider. Other same-origin scripts can access browser storage.
- Runtime-owned dialogs show action destination and validated arguments. Declining a change prevents execution. Unknown outcomes require checking the page before retrying.
- External access defaults to closed and visitor-approved binding. The runtime rejects invalid peer names, unsupported peer executable code, blocked origins and redirected public artifact requests.
- Model decisions may vary. Auto-fix follows a fixed playbook that may fail stricter SLAs or heavier scenarios. A real benchmark needs production-representative measurements.

## Attribution and license

The original Ghost-Traffic-Twin application is licensed under the [Apache License 2.0](LICENSE), copyright 2026 MuazMHafidz. See [NOTICE](NOTICE) for project attribution. The browser runtime derives from [Cognizant AI Lab agentic-web](https://github.com/cognizant-ai-labs/agentic-web) and [nsdeploy](https://github.com/cognizant-ai-lab/nsdeploy), using the Neuro SAN network data model and bundled runtime libraries. See [runtime documentation](runtime/README.md) and [upstream Apache 2.0 license](runtime/LICENSE.txt) for attribution and modification notes.
