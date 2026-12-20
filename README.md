# Ghost-Traffic-Twin

A browser-native microservice resilience simulator for the Open Agentic Web Challenge. Developers can explore how overloaded services, queue backlogs and dependency failures cascade, then evaluate architecture changes against a simulated service-level objective (SLA).

## Features

- Interactive Canvas topology, traffic animation, queue depth, latency, error rate and estimated monthly VPS bill.
- Six ready-to-test architecture examples, a manual topology editor and agent-assisted architecture construction.
- Configurable traffic and SLA targets.
- Shared VPS planning with editable per-copy reservations, individual host specifications, OS reserve, fixed monthly bills, traffic estimates, budget checks and before/current comparisons.
- A small single-VPS example and shared VPS fleet planning with fractional CPU reservations, RAM/disk fit checks, replica placement and whole-host outage tests.
- Isolated smaller-fleet trials with placement, simulated SLA, fixed bill and correlated VPS outage comparison before approval.
- Traffic spikes, node failures, recovery, caching, circuit breakers, rate limits, replicas, autoscaling and retry backoff.
- A deterministic no-key Auto-fix playbook and an optional BYOK assistant with three cooperating agents.
- Version-checked blueprint locking after full placement, hosting budget, healthy services, cleared background queues and three stable simulated seconds at the required peak (the larger of preset peak and three times baseline, capped at 200,000 RPS). Export includes Mermaid, descriptive YAML, peak measurements and isolated failure trials.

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
| `apply_verified_repair_plan` | Write | Re-run and atomically apply the exact qualified repair trial at the current load, after approving its steps |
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

Start with Architecture and choose an example. Each example loads its own illustrative server configuration and normal/peak traffic. Search longer dropdowns using the Search button. Inspect server cards, edit a server directly, or use Edit all servers for the default fleet configuration.

1. **Service capacity** provides one editor per service for instance count, vCPU, RAM and storage reservations. Select Automatic to estimate requests/sec (RPS) from the stack and resources. New topology services use Automatic by default. Examples retain their configured workload ceilings to preserve their stress scenarios. A ceiling is optional and should reflect a workload or benchmark assumption. The live preview identifies the stack profile, CPU and RAM limits, and the resulting per-copy capacity. Change the stack in the topology editor. Use the traffic test to change offered RPS.
2. **Traffic test** shows incoming and successful requests, p99 latency, error rate and target status. Try Normal traffic, Peak traffic or Double peak, or enter a custom load from 100 to 200,000 requests/sec and select Run custom test.
3. **Failure test** stops a selected server or service at the current load. Use **Recovery** to restore failures and compare performance at the same traffic level.
4. **Capacity optimization** explains overloaded services, background queues and placement shortages. Edit the affected service, run Auto-fix or ask the AI architect. When current or proposed copies cannot fit, the Servers panel displays a candidate uniform VPS configuration and monthly estimate. Review fleet settings, service copies and any host overrides, then rerun the traffic test.
5. **Lock & export** becomes available after the existing placement and performance prerequisites are satisfied.

| Example | Server plan | Normal / peak RPS | Peak purpose |
| --- | --- | ---: | --- |
| Small web app | 1 × 2 vCPU, 4 GiB RAM | 200 / 650 | Shared-host capacity |
| Static website | 1 × 2 vCPU, 4 GiB RAM | 200 / 800 | Direct static delivery |
| Web app with cache | 1 × 4 vCPU, 8 GiB RAM | 400 / 1,400 | Cache-assisted reads |
| Background job processing | 1 × 4 vCPU, 8 GiB RAM | 200 / 800 | Asynchronous job processing |
| E-commerce | 3 × 8 vCPU, 16 GiB RAM | 2,500 / 24,000 | Flash-sale stress and repair |
| Telemetry ingest | 3 × 8 vCPU, 16 GiB RAM | 4,000 / 12,000 | Pipeline stress and repair |

All seven examples fit their initial server plan and meet the simulated performance targets at normal traffic. The e-commerce and telemetry peak scenarios intentionally stress the design. RPS limits, reservations and prices are illustrative and editable.

For a stateless service with a resource-constrained modeled capacity of 500 RPS per instance, three configured instances give 1,500 RPS theoretical capacity. If two copies fit and run, effective capacity is 1,000 RPS, reduced further during a simulated slowdown. The service cards show both capacities and running/desired instance counts. vCPU represents processing power, RAM working memory and storage disk space. Reservations constrain placement. Benchmark again after changing hardware, payload, queries or workload mix. The simulation assumes identical copies scale linearly and does not model real CPU contention, IOPS, memory pressure or network bottlenecks. Database read replicas contribute an illustrative read-routing boost only when the primary is available. Service capacity is distinct from end-to-end throughput; the traffic test measures queue depth, latency, errors and successful requests across the graph.

The architect receives the optional workload ceiling (null for Automatic), stack profile, modeled per-copy RPS, CPU and RAM limits, limiting factor, theoretical and effective capacity, running copies and placement data. For a saturated non-database bottleneck, inspection with sizing can run an isolated 20-second trial of a scale-out recommendation, bounded by the service's maximum instance count. The result includes placement, simulated SLA and the fixed monthly cost. An alternative uniform fleet estimate verifies resource fit and requires a separate performance test. Advice is read-only; changes still use browser approval.

The design follows cloud capacity planning concepts. Health and placement are assessed separately from serving capacity. The suggested scale-out count uses current incoming service RPS divided by per-copy capacity at an illustrative 75% utilization target, inspired by target-tracking policies. CPU, RAM and storage are hard placement reservations, and CPU utilization is not measured by the simulator. [AWS target tracking](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html) and [Google Cloud serving capacity](https://docs.cloud.google.com/compute/docs/autoscaler/scaling-load-balancing).

VPS recommendations search a bounded set of uniform Linux public IPv4 bundles from [Amazon Lightsail pricing](https://aws.amazon.com/lightsail/pricing/) (checked December 2026) for the lowest listed monthly fleet cost that passes the simulator's placement algorithm, including system reserve and pinned copies. Advertised memory and disk sizes are used as simulator reservation units. Taxes, extra services and bandwidth overages are excluded. The recommendation verifies resource fit for the requested copy counts, while the workload and SLA must be retested independently. No infrastructure is provisioned by the browser.

### Build a custom architecture

Choose an **Example architecture** and explore the running simulation, or select **Edit topology** to customize the current design. **Blank canvas** starts an independent empty draft.

1. Choose a service in the visual palette (Users, Gateway, Database, Cache and others), then click the diagram to place it. Start an empty design with Users, the source of requests. Press Enter after choosing a type for automatic placement.
2. Click a service to edit its name, type and **Technology / language / framework** in Properties. Choose e.g. Redis, Valkey or Memcached for caches; PostgreSQL, MySQL or MongoDB for databases; NGINX or Envoy for gateways; Kafka or RabbitMQ for queues; Node.js/NestJS, Python/FastAPI, Java/Spring Boot and other application stacks; Python/Celery or Node.js/BullMQ for workers. Select Other / custom for an unlisted stack. Drag the service to move it. Capacity, instance count and precise position are under Advanced service settings. Traffic settings control normal and peak requests per second.
3. Click the selected service's **+** port or **Connect to?**, then click the destination service. A dashed preview follows the pointer; arrows show request direction. Click an arrow to edit its call weight or delete it. Delete a selected service via Properties or the Delete key on the canvas. The Find section provides an alternative to selecting items on the diagram.
4. Follow the validation message until **Run simulation** is available. The draft has its own yellow status, and the live metrics still describe the previous design until the draft is applied. Cancel draft discards changes.

A topology supports one traffic source, up to 40 nodes and 120 connections, with every node reachable from the source and no directed cycles. Weights represent independent fractions of upstream calls. Workers default to asynchronous processing and caches default to an 85% hit ratio. Applying a custom architecture resets the simulation history and resilience settings while retaining SLA targets. Reset reloads the last applied custom architecture. Auto-fix tests eligible service scaling within the configured VPS fleet and reports the measured outcome.

### Shared VPS infrastructure planning

The app opens with **Small web app (single VPS)**, a reverse proxy, web application and database on one 2-vCPU, 4-GiB RAM, 40-GiB disk VPS. The editable example price is USD 10/month, with a USD 30 budget and 20% OS/system reserve. These are illustrative planning inputs. Providers offer bundled resources in this size class, such as the [Hetzner CX22 announcement](https://www.hetzner.com/pressroom/new-cx-plans/) and [Amazon Lightsail plans](https://aws.amazon.com/lightsail/pricing/). Enter the actual provider quote and resource units for your deployment.

For a budget-first exercise, set the hosting budget above the architecture picker. A manually set budget stays in effect when switching examples. Use the example budget button to restore the selected template's budget. **Small online shop ($8 budget)** models a lightweight, mostly read-oriented storefront with a reverse proxy, application and embedded SQLite on one illustrative $7 VPS (2 vCPU, 1 GiB RAM, 40 GiB disk, 20% reserve). It reserves 1.25 vCPU, 0.75 GiB RAM and 20 GiB disk, and assumes 100 normal / 300 peak RPS in short bursts, 2 average RPS across the month, 2 KB outbound per request and 500 RPS per application process. Replace the example throughput with a benchmark for the actual read/write mix; database locking, media transfer and storage I/O need separate measurements. The model predicts 35 ms p99 at normal load and 75 ms at peak, with 0% errors in both cases. The 20-second isolated outage comparison predicts 6000 ms and 100% errors if the only VPS fails at peak. The hosting estimate remains $7/month and leaves $1 under the budget. Backups, domain, taxes, transfer overages and inference are outside this hosting estimate.

Compare the same shop with two otherwise identical VPSs using Edit all servers. The measured illustrative bill becomes $14/month, $6 over budget, with the same 75 ms peak p99 and 0% request errors. The placement splits the proxy and application across the hosts; either host failure still yields 100% errors. This experiment demonstrates the cost of extra servers without replicated services or database failover. Durable job completion and data consistency require separate testing.

| Service | vCPU per copy | RAM (GiB) | Disk (GiB) |
| --- | ---: | ---: | ---: |
| Reverse proxy | 0.15 | 0.25 | 1 |
| Web app | 0.50 | 0.75 | 4 |
| Database | 0.65 | 1.50 | 15 |
| **Total reserved for services** | **1.30** | **2.50** | **20** |
| OS/system reserve | 0.40 | 0.80 | 8 |
| **Free after reserve** | **0.30** | **0.70** | **12** |

The capacity model uses illustrative role-specific CPU time, resident RAM and per-operation buffers, adjusted by stack-specific CPU and resident-memory factors in `js/sizing.js`. Unknown or incompatible stacks fall back to their generic role profile. CPU limit = floor(vCPU * 1,000 / CPU milliseconds per operation). RAM limit = floor(max(0, RAM GiB - resident GiB) * 1,048,576 / KiB per in-flight operation * 1,000 / residence milliseconds). Residence time is at least 50 ms or the configured base latency, whichever is greater. Automatic RPS is the minimum of both resource limits; a configured ceiling can reduce it further. For the same hypothetical lightweight backend with 0.5 vCPU and 0.5 GiB RAM, Node.js / Express (0.2 ms assumed CPU/operation) yields 2,500 RPS and Go / Gin (0.15 ms) yields 3,333 RPS. These parameters are scenario assumptions and do not establish performance rankings or measured benchmark results. A configured ceiling of 100,000 RPS still yields only 2,500 RPS for the Express example, and the editor highlights the mismatch. Green test status refers to observed simulated SLA at the current offered load; peak and readiness checks require separate evidence. The system reserve is the greater of the entered percentage or the minimum for each resource (0.1 vCPU, 0.2 GiB RAM and 1 GiB storage per host). Placement and fleet recommendations use the same reserve calculation.

- Use **Edit all servers** to edit the count (1?64), default CPU, RAM, disk, OS reserve and monthly price. **Edit server** on each card lets you override its resources and price, or restore the fleet defaults. All rented hosts contribute to the fixed monthly bill even while offline or idle.
- Under **Edit all servers & settings > Service reservations & placement**, edit each running service's CPU, memory and persistent disk and choose Auto or a specific host for each copy. Replicas use the same reservation as their primary. Auto placement spreads same-service copies when possible. Unplaced copies have zero simulated capacity and block lock.
- Set average external requests/second, outbound payload in decimal KB, month length and budget under **Edit all servers & settings > Traffic & budget assumptions**. Estimated outbound Mbps = scenario offered RPS ? outbound KB ? 8 / 1000. Monthly GB = average external RPS ? outbound KB ? 3600 ? monthly hours / 1,000,000. The default 10 average RPS and 2 KB yield 52.56 GB/month; at the simulated 650 RPS peak, outbound bandwidth is 10.4 Mbps. Transfer overages, internal traffic, taxes, backups, IOPS and AI inference are excluded.
- **Test server outage** makes all assigned copies on that host unavailable. There is no automatic repacking or database replica promotion during an outage. Select **Restore server** to recover. Hardware placement is recalculated on explicit topology or reservation changes.
- Auto-fix only commits instance increases or the full stress playbook if the resulting reservations fit on the current fleet. Increase server count or size if a repair requires additional reservations. Background jobs can accumulate a backlog even while incoming requests meet their targets.

At the 650 RPS simulated peak, the default small app measured p99 123 ms and 0% errors while all three service copies shared one VPS. The queueing results demonstrate the configured simulation assumptions. Actual hardware performance requires benchmarking.

For an explicitly rented multi-VPS fleet, **Compare hosting costs > Test lower-cost options** runs a separate 20-second simulation with one fewer VPS, checks complete placement, stable SLA and positive bill savings, and compares a VPS-1 outage. In the verified two-to-one trial, the monthly example bill fell from USD 20 to USD 10. The one-host outage resulted in 100% errors. **Apply tested VPS reduction** re-tests the exact proposal at the current version before committing. The architect can propose `configure_vps` with `requireSavings: true` and runtime-owned approval. Reducing service counts alone frees reservations without reducing the VPS bill. The legacy combined scaling action remains registered for compatibility.

The locked blueprint includes the selected technology, per-copy allocations, host prices and resource totals, pinning, OS reserve, available capacity, traffic assumptions, budget, stable peak evidence and isolated outage results alongside the diagram and YAML. Compare peak outage risk before locking to check each online VPS and whole worker service at the required peak for 20 simulated seconds. A single-host design can be eligible for export when it meets healthy-operation requirements, with its measured outage exposure included in the file. The request SLA and background-work health are reported separately, so asynchronous job failure cannot qualify a blueprint just because HTTP requests still succeed. Agent repair actions that increase unplaced copies are refused before changing the live topology. A cache insertion on a database path with a failed incoming cache is also refused, with the exact failed cache ID returned for recovery. Newly inserted caches use automatic stack/resource capacity. When the existing Auto-fix playbook qualifies in a 20-second isolated trial, the architect can delegate the exact plan and the resilience advisor can apply it in a single browser-approved action. The action rechecks version, steps, placement, budget, request SLA and background work before atomically applying the trial state. Manual planning edits and agent changes are local to the browser.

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

Open AI model settings, choose a browser-compatible provider/router, enter your credential and select a tool-capable model. The Gemini picker appears for Google AI Studio and includes Pro, Flash and Flash-Lite options, with a custom model field in advanced settings. Save and start after switching. Gemini 3.1 Flash Lite (`models/gemini-3.1-flash-lite`) was successfully tested with `https://generativelanguage.googleapis.com/v1beta/openai`. The runtime also offers Groq, OpenAI, OpenRouter and Otari configuration, including Connect with Otari where supported. Sign in and approve the site key or provide your own provider credential. Provider availability, pricing, quotas, CORS and tool-calling compatibility depend on the provider and selected model. The simulator works independently of inference. Use the settings panel to remove saved credentials and profiles after testing.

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

The shared-host model passed Node and Chromium checks for hardware reservations, workload-based external traffic, mixed VPS specifications and prices, manual placement, OS reserve, fixed bills, unplaced copies, host outage and recovery, verified fleet reduction, version checks, consent, mobile layout and locked export. The official local scripted checker returned PASS (25 pass, one HTTP loopback warning, two informational findings). Earlier per-resource cost results are historical because the hosting model has changed.

The December 20 capacity update passed specific Node and Chromium regressions for unchanged per-copy RPS after hardware changes, partial placement, slowdown, service and server outages, recovery, theoretical/effective capacity and read-only scale-out trials. Independent genuine Gemini runs verified the flash sale, repair, Redis recovery and lock scenarios. A separate real model review identified 1,000 theoretical RPS versus 500 effective RPS for a partially placed two-instance service and made no changes. Real model answers use simulated measurements and may vary by provider and prompt.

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
