# Ghost-Traffic-Twin

A browser-native microservice resilience simulator for the Open Agentic Web Challenge. Developers can explore how overloaded services, queue backlogs and dependency failures cascade, then evaluate architecture changes against a simulated service-level objective (SLA).

## Features

- Interactive Canvas topology, traffic animation, queue depth, latency, error rate and estimated monthly VPS bill.
- Small web app, E-commerce and telemetry-ingest templates, plus a manual topology editor and agent-assisted architecture construction.
- Configurable traffic and SLA targets.
- Shared VPS planning with editable per-copy reservations, individual host specifications, OS reserve, fixed monthly bills, traffic estimates, budget checks and before/current comparisons.
- A small single-VPS example and shared VPS fleet planning with fractional CPU reservations, RAM/disk fit checks, replica placement and whole-host outage tests.
- Isolated smaller-fleet trials with placement, simulated SLA, fixed bill and correlated VPS outage comparison before approval.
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
| `inspect_node_queue_depth` | Read | Current metrics, optional architecture, sizing, budget, comparison and independent savings trials |
| `replace_topology` | Write | Atomically replace the local architecture with a version-checked, validated graph |
| `read_sla_targets` | Read | Targets, SLA status and tested peak |
| `inject_chaos_spike` | Write | Change load or simulate a node or VPS failure/recovery |
| `deploy_resilience_pattern` | Write | Apply a resilience change |
| `apply_budget_plan` | Write | Compatibility action for earlier scaling plans; under fixed VPS billing, service reductions alone yield no hosting savings |
| `configure_vps` | Write | Configure a version-checked, fixed-price VPS fleet and measure the resulting placement and SLA |
| `rebalance_routing_weights` | Write | Shift database reads to replicas |
| `lock_architecture_blueprint` | Irreversible | Freeze a qualified design and export it |

## Open Agentic Web integration

The challenge's submission-period baseline is [Profile 0.2 at revision fd872b9](https://github.com/cognizant-ai-labs/agentic-web/blob/fd872b9221aeb8ff762b75a5badbf84b23c133cc/docs/worldwide_agentic_web_mvp_spec.md). The site is verified using the official conformance checker and the project-specific tests.

The public `agent-manifest.json` declares `ghost_traffic_twin`, its front agent, resolved network and action module. `ghost_traffic_twin.hocon` is the source, and `ghost_traffic_twin.network.json` is the browser-loadable Neuro SAN data artifact. The runtime uses JSON Schema-compatible schemas and local action handlers. `links.json` and `.well-known/` expose discovery metadata. The Vercel configuration allows CORS for public agent artifacts.

The optional `external_review` link accepts an exact network URL supplied by the visitor. It requires approval before contact, uses the caller's selected model and router, and exchanges structured tool results. A public action bridge exposes default SLA/topology information to compatible callers. Live simulation state and changes are scoped to the local page. Peer coded tools are disabled.

## Run locally

From this repository, serve the files over HTTP on loopback (Node 22+ recommended for conformance testing):

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/`. Start with the default single VPS, simulate **Peak traffic** and test a host outage without a key. Use a server with the headers in `vercel.json` for cross-origin and conformance tests.

### Dashboard workflow

Start with Deployment and inspect the server cards, including service placement, CPU, memory, disk, system reserve and remaining capacity. Traffic test shows incoming and successful requests, p99 latency, error rate and target status. Run Peak traffic or a local failure, review the bottleneck explanation and try Auto-fix or the AI architect. Lock & export becomes available after the existing placement and performance prerequisites are satisfied. Architecture opens the interactive topology editor. Detailed fleet, reservation, traffic and budget inputs are under Advanced Settings.

### Build a custom architecture

Choose a **Architecture template** and explore the running simulation, or select **Edit topology** to customize the current design. **Blank canvas** starts an independent empty draft.

1. Choose a service in the visual palette (Users, Gateway, Database, Cache and others), then click the diagram to place it. Start an empty design with Users, the source of requests. Press Enter after choosing a type for automatic placement.
2. Click a service to edit its name, type and **Technology / language / framework** in Properties. Choose e.g. Redis, Valkey or Memcached for caches; PostgreSQL, MySQL or MongoDB for databases; NGINX or Envoy for gateways; Kafka or RabbitMQ for queues; Node.js/NestJS, Python/FastAPI, Java/Spring Boot and other application stacks; Python/Celery or Node.js/BullMQ for workers. Select Other / custom for an unlisted stack. Drag the service to move it. Capacity, instance count and precise position are under Advanced service settings. Traffic settings control normal and peak requests per second.
3. Click the selected service's **+** port or **Connect to?**, then click the destination service. A dashed preview follows the pointer; arrows show request direction. Click an arrow to edit its call weight or delete it. Delete a selected service via Properties or the Delete key on the canvas. The Find section provides an alternative to selecting items on the diagram.
4. Follow the validation message until **Run simulation** is available. The draft has its own yellow status, and the live metrics still describe the previous design until the draft is applied. Cancel draft discards changes.

A topology supports one traffic source, up to 40 nodes and 120 connections, with every node reachable from the source and no directed cycles. Weights represent independent fractions of upstream calls. Workers default to asynchronous processing and caches default to an 85% hit ratio. Applying a custom architecture resets the simulation history and resilience settings while retaining SLA targets. Reset reloads the last applied custom architecture. Auto-fix tests eligible service scaling within the configured VPS fleet and reports the measured outcome.

### Shared VPS infrastructure planning

The app opens with **Small web app (single VPS)**, a reverse proxy, web application and database on one 2-vCPU, 4-GiB RAM, 40-GiB disk VPS. The editable example price is USD 10/month, with a USD 30 budget and 20% OS/system reserve. These are illustrative planning inputs. Providers offer bundled resources in this size class, such as the [Hetzner CX22 announcement](https://www.hetzner.com/pressroom/new-cx-plans/) and [Amazon Lightsail plans](https://aws.amazon.com/lightsail/pricing/). Enter the actual provider quote and resource units for your deployment.

| Service | vCPU per copy | RAM (GiB) | Disk (GiB) |
| --- | ---: | ---: | ---: |
| Reverse proxy | 0.15 | 0.25 | 1 |
| Web app | 0.50 | 0.75 | 4 |
| Database | 0.65 | 1.50 | 15 |
| **Total reserved for services** | **1.30** | **2.50** | **20** |
| OS/system reserve | 0.40 | 0.80 | 8 |
| **Free after reserve** | **0.30** | **0.70** | **12** |

The per-copy reservations are lightweight illustrative allocations independent of the simulator's configured throughput and latency. Real CPU and memory needs depend on the workload, technology, dataset and measurements. Changing RPS alone does not increase hardware reservations. Technology choices remain available in the graph and blueprint. Set measured reservations and simulated capacity independently.

- Under **Deployment > Advanced Settings > VPS fleet**, edit the count (1?64), default CPU, RAM, disk, OS reserve and monthly price. **Individual VPS specifications** lets you override the resources and price of any host. All rented hosts contribute to the fixed monthly bill even while offline or idle.
- Under **Advanced Settings > Service reservations & placement**, edit each running service's CPU, memory and persistent disk and choose Auto or a specific host for each copy. Replicas use the same reservation as their primary. Auto placement spreads same-service copies when possible. Unplaced copies have zero simulated capacity and block lock.
- Set average external requests/second, outbound payload in decimal KB, month length and budget under **Advanced Settings > Traffic & budget assumptions**. Estimated outbound Mbps = scenario offered RPS ? outbound KB ? 8 / 1000. Monthly GB = average external RPS ? outbound KB ? 3600 ? monthly hours / 1,000,000. The default 10 average RPS and 2 KB yield 52.56 GB/month; at the simulated 650 RPS peak, outbound bandwidth is 10.4 Mbps. Transfer overages, internal traffic, taxes, backups, IOPS and AI inference are excluded.
- **Simulate VPS failure** makes all assigned copies on that host unavailable. There is no automatic repacking or database replica promotion during an outage. Restore VPS to recover. Hardware placement is recalculated on explicit topology or reservation changes.
- Larger E-commerce and telemetry templates retain their synthetic stress scenarios. They may have unplaced copies on the starting VPS. Adjust service counts, measured reservations or fleet specifications to explore these workloads. Auto-fix only commits instance increases or the full stress playbook if the resulting reservations fit on the current fleet.

At the 650 RPS simulated peak, the default small app measured p99 123 ms and 0% errors while all three service copies shared one VPS. The queueing results demonstrate the configured simulation assumptions. Actual hardware performance requires benchmarking.

For an explicitly rented multi-VPS fleet, **Compare hosting costs > Test lower-cost options** runs a separate 20-second simulation with one fewer VPS, checks complete placement, stable SLA and positive bill savings, and compares a VPS-1 outage. In the verified two-to-one trial, the monthly example bill fell from USD 20 to USD 10. The one-host outage resulted in 100% errors. **Apply tested VPS reduction** re-tests the exact proposal at the current version before committing. The architect can propose `configure_vps` with `requireSavings: true` and runtime-owned approval. Reducing service counts alone frees reservations without reducing the VPS bill. The legacy combined scaling action remains registered for compatibility.

The locked blueprint includes the selected technology, per-copy allocations, host prices and resource totals, pinning, OS reserve, available capacity, traffic assumptions, budget and availability alongside the diagram and YAML. Manual planning edits and agent changes are local to the browser.

### Reuse the planning model

The Apache-2.0 licensed [placement module](js/placement.js), [sizing module](js/sizing.js) and [simulation module](js/sim.js) are pure JavaScript modules used by the browser UI and Node verification. Teams can import them into their own architecture labs or planning tools without a provider key or runtime service.

```js
import { Sim } from "./js/sim.js";

const twin = new Sim();
const estimate = twin.sizing();
console.log(estimate.totals, estimate.budget);
const review = twin.savingsTrials();
console.log(review.vpsReduction);
```

Technology names describe illustrative architecture choices. Product names and trademarks belong to their respective owners.

### AI configuration

Open AI model settings, choose a browser-compatible provider/router, enter your credential and select a tool-capable model. Save and start. Gemini 3.1 Flash Lite (`models/gemini-3.1-flash-lite`) was successfully tested with `https://generativelanguage.googleapis.com/v1beta/openai`. Provider availability, pricing, quotas and CORS depend on the provider. The simulator works independently of inference. Use the settings panel to remove saved credentials and profiles after testing.

Example prompts:

- Build a client source, API gateway, auth service, orders backend, Redis cache, database, queue and worker. Use 1000 baseline and 5000 peak rps.
- Build an NGINX gateway, NestJS backend, Memcached cache, PostgreSQL database, RabbitMQ queue and Python/Celery worker with 1,000 baseline and 4,000 peak rps.
- Run a flash sale and tell me where the system breaks.
- Fix the bottleneck so we meet the SLA, then verify it.
- Estimate the infrastructure cost, check my monthly budget, and recommend lower-cost scaling options that preserve the simulated SLA and resilience.
- With the small web app template, configure two 2-vCPU, 4-GiB RAM, 40-GiB VPSs for USD 10 each per month with a 20% reserve. Test whether one VPS fits at peak and explain the outage trade-off before proposing a change.
- Simulate failure of VPS vps-1 and report the affected services and measured SLA.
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

The current shared-host model passed Node and Chromium checks for independent hardware reservations, workload-based external traffic, mixed VPS specifications and prices, manual placement, OS reserve, fixed bills, unplaced copies, host outage and recovery, verified fleet reduction, version checks, consent, mobile layout and locked export. The official local scripted checker returned PASS (25 pass, one HTTP loopback warning, two informational findings). Earlier per-resource cost results are historical because the hosting model has changed.

A new live Gemini 3.1 Flash Lite browser run applied the qualified two-to-one consolidation with three verified model calls and one approved `configure_vps` write. The final simulation measured 650 RPS, 123 ms p99, 0% errors and a USD 10/month illustrative bill. Five further verified model calls delegated a host outage to the chaos engineer with one approved write. The resulting simulation had 6000 ms p99 and 100% errors while the VPS bill remained USD 10/month.

Agent instructions reuse settled measurements from action receipts to reduce redundant model requests. After a provider rate-limit error, check the simulator's current state before continuing and allow the provider quota to recover. Completed local changes are visible in the topology and activity log.

## Security, privacy and limitations

- All traffic, failure injection and topology changes are browser-local. Metrics are simulated estimates and the YAML is a descriptive artifact for design discussion.
- The selected model provider receives prompts and relevant tool results. Credentials are stored per the runtime's local/session profile behavior and are sent to the selected inference provider. Other same-origin scripts can access browser storage.
- Runtime-owned dialogs show action destination and validated arguments. Declining a change prevents execution. Unknown outcomes require checking the page before retrying.
- External access defaults to closed and visitor-approved binding. The runtime rejects invalid peer names, unsupported peer executable code, blocked origins and redirected public artifact requests.
- Model decisions may vary. Auto-fix follows a fixed playbook that may fail stricter SLAs or heavier scenarios. A real benchmark needs production-representative measurements.

## Attribution and license

The original Ghost-Traffic-Twin application is licensed under the [Apache License 2.0](LICENSE), copyright 2026 MuazMHafidz. See [NOTICE](NOTICE) for project attribution. The browser runtime derives from [Cognizant AI Lab agentic-web](https://github.com/cognizant-ai-labs/agentic-web) and [nsdeploy](https://github.com/cognizant-ai-lab/nsdeploy), using the Neuro SAN network data model and bundled runtime libraries. See [runtime documentation](runtime/README.md) and [upstream Apache 2.0 license](runtime/LICENSE.txt) for attribution and modification notes.
