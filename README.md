# Ghost-Traffic-Twin

A browser-native microservice resilience simulator for the Open Agentic Web Challenge. Developers can explore how overloaded services, queue backlogs and dependency failures cascade, then evaluate architecture changes against a simulated service-level objective (SLA).

## Features

- Interactive Canvas topology, traffic animation, queue depth, latency, error rate and estimated hourly cost.
- Small web app, E-commerce and telemetry-ingest templates, plus a manual topology editor and agent-assisted architecture construction.
- Configurable traffic and SLA targets.
- Infrastructure sizing by service, editable resource heuristics and illustrative USD rates, hourly/monthly cost breakdown, budget checks, and before/current architecture comparisons.
- A small single-VPS example and shared VPS fleet planning with fractional CPU reservations, RAM/disk fit checks, replica placement and whole-host outage tests.
- Independent lower-cost scaling trials that preserve configured database replicas and at least two instances of each tested service, measuring the simulated SLA at the current target load.
- A bounded budget optimizer that tests cumulative scaling reductions and compares cache-outage behavior before offering an explicitly approved application.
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
| `apply_budget_plan` | Write | Re-test and apply a version-checked combined scaling plan with positive savings and stable SLA |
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

Open `http://127.0.0.1:8080/`. Select Flash Sale and Auto-fix to explore without a key. Use a server with the headers in `vercel.json` for cross-origin and conformance tests.

### Build a custom architecture

Choose a **Topology template** and explore the running simulation, or select **Edit topology** to customize the current design. **Blank canvas** starts an independent empty draft.

1. Choose a service in the visual palette (Users, Gateway, Database, Cache and others), then click the diagram to place it. Start an empty design with Users, the source of requests. Press Enter after choosing a type for automatic placement.
2. Click a service to edit its name, type and **Technology / language / framework** in Properties. Choose e.g. Redis, Valkey or Memcached for caches; PostgreSQL, MySQL or MongoDB for databases; NGINX or Envoy for gateways; Kafka or RabbitMQ for queues; Node.js/NestJS, Python/FastAPI, Java/Spring Boot and other application stacks; Python/Celery or Node.js/BullMQ for workers. Select Other / custom for an unlisted stack. Drag the service to move it. Capacity, instance count and precise position are under Advanced service settings. Traffic settings control normal and peak requests per second.
3. Click the selected service's **+** port or **Connect to?**, then click the destination service. A dashed preview follows the pointer; arrows show request direction. Click an arrow to edit its call weight or delete it. Delete a selected service via Properties or the Delete key on the canvas. The Find section provides an alternative to selecting items on the diagram.
4. Follow the validation message until **Run simulation** is available. The draft has its own yellow status, and the live metrics still describe the previous design until the draft is applied. Cancel draft discards changes.

A topology supports one traffic source, up to 40 nodes and 120 connections, with every node reachable from the source and no directed cycles. Weights represent independent fractions of upstream calls. Workers default to asynchronous processing and caches default to an 85% hit ratio. Applying a custom architecture resets the simulation history and resilience settings while retaining SLA targets. Reset reloads the last applied custom architecture. Auto-fix scales eligible custom services and adds database read replicas, reporting the measured outcome.

### Infrastructure sizing and cost

The **Infrastructure sizing & cost** panel estimates provisioned vCPU, RAM (GiB), storage (GiB), outbound network capacity (Mbps) and monthly traffic (decimal GB) for every service. The external traffic source has no infrastructure charge. Its table shows monthly CPU, RAM, storage and network costs per service, plus hourly and monthly totals. The default monthly budget is USD 5,000; it is a planning target independent of blueprint SLA qualification.

The templates include illustrative technology choices, and custom topology services can choose a listed stack, a custom name, or Generic. Technology appears in the diagram, sizing table, agent inspection, Mermaid/YAML and sizing JSON exports. Earlier topology data without a technology field is accepted as Generic. The simulation and resource profiles use service type, configured RPS, instance count and resilience settings. Select the stack, then adjust capacity and sizing assumptions using benchmark data from the intended workload.

Open **Pricing, budget & calculation assumptions** to edit the illustrative unit rates, monthly hours, average capacity utilization, outbound request size and budget. Expand **Per-service sizing profiles** to edit the RPS per vCPU, minimum CPU/storage and memory/storage ratios for each service type. Apply estimates or restore defaults. Inputs are local to the browser session and carry across topology changes and resets. Lock freezes the estimate inputs with the exported blueprint.

| Default assumption | Value |
| --- | ---: |
| CPU | USD 0.035 / vCPU-hour |
| RAM | USD 0.005 / GiB-hour |
| Storage | USD 0.10 / GiB-month |
| Network | USD 0.01 / GB of outbound traffic |
| Month | 730 hours |
| Average capacity used for traffic | 10% |
| Outbound payload | 2 kB per request |

For example, each gateway instance rated at 4,000 RPS uses the default 2,000 RPS/vCPU heuristic, so its allocation is 2 vCPU, 4 GiB RAM and 10 GiB storage. Three such instances require 6 vCPU, 12 GiB RAM, 30 GiB storage and 192 Mbps of estimated outbound capacity. The network estimate assumes the configured capacity, payload and average utilization over the chosen month. Prices are illustrative planning inputs with no cloud provider affiliation. Sizing profiles are engineering heuristics and need workload benchmarks, storage retention and availability validation before real procurement.

The estimate charges every configured instance and read replica continuously, including failed services. Replica resources are sized like their primary; actual routing and replica throughput follow the simulator's resilience rules. Rate limiting, circuit breaking and retry backoff share the service allocation. Monthly cost sums CPU and RAM hourly allocations multiplied by hours, storage monthly cost and estimated outbound traffic cost. Hourly cost is the monthly total divided by hours. Managed-service premiums, backup, IOPS, taxes, discounts and model inference are excluded.

Run Flash Sale, then Auto-fix. The comparison shows the snapshot before the complete repair versus current live resource and SLA measurements, with both costs recalculated at the current assumptions. Individual architecture replacements, resilience changes, routing changes and resets also capture a before snapshot. Compare offered load and SLA targets when interpreting results.

Select **Test lower-cost options** to evaluate up to three independent reductions and search for a combined budget plan. Each trial runs 20 simulated seconds on an isolated copy at the current target load, preserving at least two copies of each reduced non-database service and existing database replicas. A qualified trial must meet the SLA at stable load for at least three simulated seconds. The combined search tries at most 12 cumulative reductions in descending per-instance cost, retains only qualifying lower-cost combinations, and stops at the budget target or search limit. When a cache is running, a separate whole-cache-node outage probe compares the original and proposed architectures. It exposes the failure trade-off; it does not prove production failover tolerance or a globally optimal configuration. Results become stale after a version change.

With default assumptions, the E-commerce playbook increases the provisioned estimate from USD 1,785.66/month to USD 5,322.20/month, while the simulated peak SLA improves from a breach to p99 427 ms and 0% errors. At the 24,000 RPS peak, the combined budget trial reduces Auth 10→9, Gateway 9→7 and Catalog 10→9 instances. The applied plan measured USD 4,954.23/month, p99 475 ms and 0% errors, saving USD 367.98/month and meeting the USD 5,000 budget. The separate cache-outage probe exposes an SLA breach for both architectures, with the reduced design showing higher p99. The budget optimizer prioritizes a stable SLA at the selected load; the resilience trade-off remains visible.

Select **Apply tested scaling plan** to re-test the entire proposal and apply the reductions if the current version, input, stable SLA and positive savings qualify. The agent can use `apply_budget_plan` with the exact plan returned by inspect, subject to runtime-owned write approval. A stale or unqualified plan changes no instances. Re-run chaos tests before locking the architecture.

The architect agent can read sizing and budget via `includeSizing` and run independent and combined trials via `evaluateSavings` on the existing read action. Advice stays read-only; agent-proposed scaling changes still go through the runtime's approval. The locked Markdown blueprint includes machine-readable JSON for resources, per-resource costs, rates, profiles, assumptions and budget alongside its Mermaid and YAML.

### Single VPS and shared hosting

Select **Small web app (single VPS)** to start with a reverse proxy, web application and database sharing one virtual server. When entering from per-resource pricing, the example installs modest workload profiles and a 4 vCPU, 8 GiB RAM, 80 GiB disk VPS at an illustrative USD 20/month with a USD 30 monthly budget. Edit the **Deployment & VPS placement** inputs to model a fleet of 1–64 identical VPSs, select per-resource pricing, or change the resources, operating-system/headroom reserve and fixed price. The deployment settings and sizing profiles carry across resets. The larger templates represent higher-load workloads, which may require adjusted profiles and more resources. Reload the page to return to the initial E-commerce per-resource estimates.

The scheduler reserves fractional CPU, RAM and persistent storage per whole service copy. It distributes copies of a service across distinct VPSs when possible and accounts for the reserve on each host. Copies that cannot fit all three resources are displayed as unplaced and contribute zero throughput. The host table shows allocations and resource headroom, while the service table shows estimated demand. The fixed monthly bill is `VPS count × price per VPS`, even with spare resources or a failed host. Service network estimates remain informational; included bandwidth and metered overages are provider-specific and excluded from the fixed bill.

Press **Fail VPS** to simulate all copies on a host becoming unavailable together, then **Restore VPS** to recover. Other hosts retain their assignments during an outage. A database primary failure blocks database service even if read replicas survive, because automatic promotion is outside this model. Resource reservations use the editable demand profiles, without CPU overcommit, paging, IOPS modeling or automatic failover. Explicit changes to service counts, profiles or fleet settings recalculate placement. Unplaced copies prevent blueprint locking.

At 650 simulated RPS, the small example consumes 1.75 vCPU, 4 GiB RAM and 48 GiB disk within the single VPS's usable 3.6 vCPU, 7.2 GiB RAM and 72 GiB disk. A deterministic test measured p99 123 ms with zero errors. With two VPSs, **Test lower-cost options** probes consolidation to one at the current load, including a separate VPS-1 outage before and after. Both fleets met the normal SLA in the test, and the monthly estimate fell from USD 40 to USD 20. The outage produced 67.18% errors on the two-VPS design and 100% on the one-VPS design, exposing its shared failure domain. Timing and assumptions can affect results.

Select **Apply tested VPS reduction** to re-test the exact cheaper fleet and apply it when the current version, placement, stable SLA and positive savings qualify. The architect can inspect placement, test consolidation and propose `configure_vps` with `requireSavings: true` and an expected version for visitor approval. The chaos engineer can simulate `kill_host` and `restore_host` through the existing write action. All placement and failure testing happens in the browser. The exported sizing JSON includes each host's reservations, assignments, availability, unplaced copies and fixed bill.

### Reuse the planning model

The Apache-2.0 licensed [placement module](js/placement.js), [sizing module](js/sizing.js) and [simulation module](js/sim.js) are pure JavaScript modules used by the browser UI and Node verification. Teams can import them into their own architecture labs or planning tools without a provider key or runtime service.

```js
import { Sim } from "./js/sim.js";

const twin = new Sim("ecommerce");
const estimate = twin.sizing();
console.log(estimate.totals, estimate.budget);
const review = twin.savingsTrials();
console.log(review.combined);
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
- Apply the tested combined budget plan if it meets my budget and simulated SLA. Explain the cache outage trade-off.
- With the small web app template, configure two 4-vCPU, 8-GiB RAM, 80-GiB VPSs for USD 20 each per month with a 10% reserve. Test whether one VPS fits at peak and explain the outage trade-off before proposing a change.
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

After sizing and technology selection were implemented, the official local scripted checker passed again, along with browser tests for editable sizing profiles, budget, comparison, read-only savings trials, technology selections, lock/export and existing peer/consent behavior. Two real Gemini 3.1 Flash Lite model calls returned a read-only cost recommendation grounded in the independent trials. Another live run constructed the requested NGINX, NestJS, Memcached, PostgreSQL, RabbitMQ and Celery stack in two verified calls and one approved graph replacement. At baseline 1,000 rps it measured 158 ms p99 and 0% errors; its configured peak of 4,000 rps was not stress-tested.

The combined budget optimizer passed the browser sizing regression, including an agent-declined write, manual application, live measurements, cache-outage comparison and locked export. A separate real Gemini 3.1 Flash Lite run used seven verified model calls, delegated the budget change to the resilience advisor and applied the plan with one approved write. The resulting simulated peak was 24,000 RPS, p99 475 ms, 0% errors and an illustrative monthly estimate of USD 4,954.23. The local official scripted checker passed (25 PASS, one loopback HTTP warning, two informational findings).

The shared VPS feature passed deterministic Node and scripted Chromium checks for resource fit, fractional CPU, unplaced copies, fixed cost, replica spreading, host failure and recovery, isolated consolidation trials, qualified application, version checks, agent approval and cancellation, mobile layout and locked export. A genuine Gemini 3.1 Flash Lite browser run applied the tested two-to-one VPS reduction after one approval (three verified real model calls), reaching USD 20/month, p99 123 ms, 0% errors and 650 RPS survived. The next turn delegated a whole-host outage to the chaos engineer (five verified real calls, one approval), resulting in 6000 ms p99 and 100% errors. Those values are local simulation measurements.

Agent instructions reuse settled measurements from action receipts to reduce redundant model requests. After a provider rate-limit error, check the simulator's current state before continuing and allow the provider quota to recover. Completed local changes are visible in the topology and activity log.

## Security, privacy and limitations

- All traffic, failure injection and topology changes are browser-local. Metrics are simulated estimates and the YAML is a descriptive artifact for design discussion.
- The selected model provider receives prompts and relevant tool results. Credentials are stored per the runtime's local/session profile behavior and are sent to the selected inference provider. Other same-origin scripts can access browser storage.
- Runtime-owned dialogs show action destination and validated arguments. Declining a change prevents execution. Unknown outcomes require checking the page before retrying.
- External access defaults to closed and visitor-approved binding. The runtime rejects invalid peer names, unsupported peer executable code, blocked origins and redirected public artifact requests.
- Model decisions may vary. Auto-fix follows a fixed playbook that may fail stricter SLAs or heavier scenarios. A real benchmark needs production-representative measurements.

## Attribution and license

The original Ghost-Traffic-Twin application is licensed under the [Apache License 2.0](LICENSE), copyright 2026 MuazMHafidz. See [NOTICE](NOTICE) for project attribution. The browser runtime derives from [Cognizant AI Lab agentic-web](https://github.com/cognizant-ai-labs/agentic-web) and [nsdeploy](https://github.com/cognizant-ai-lab/nsdeploy), using the Neuro SAN network data model and bundled runtime libraries. See [runtime documentation](runtime/README.md) and [upstream Apache 2.0 license](runtime/LICENSE.txt) for attribution and modification notes.
