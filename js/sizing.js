import { DEFAULT_VPS, planPlacement, systemReserve, validateVps } from "./placement.js";
import { TECHNOLOGIES } from "./topology.js";

export const DEFAULT_PRICING = Object.freeze({
  vps: DEFAULT_VPS, hours: 730, averageRps: 10, payloadKB: 2, budget: 30,
});

// Illustrative reservations per running copy for a lightweight self-hosted stack.
// Reservations constrain placement and the illustrative workload capacity model.
export const PROFILES = Object.freeze({
  gateway: [0.15, 0.25, 1],
  auth: [0.25, 0.5, 2],
  service: [0.25, 0.5, 2],
  backend: [0.5, 0.75, 4],
  worker: [0.25, 0.5, 2],
  db: [0.65, 1.5, 15],
  cache: [0.15, 0.5, 1],
  queue: [0.25, 0.5, 4],
});
export const RESOURCE_KEYS = ["vcpu", "ramGiB", "storageGiB"];
// Illustrative CPU milliseconds per operation, resident RAM GiB, and KiB per
// in-flight operation. Lightweight proxy/cache/queue operations assume small
// messages and efficient processing; these are model parameters, not benchmarks.
export const WORKLOAD_PROFILES = Object.freeze({
  gateway: [0.025, 0.05, 32],
  auth: [0.06, 0.125, 128],
  service: [0.1, 0.125, 128],
  backend: [0.2, 0.125, 128],
  worker: [0.3, 0.125, 256],
  db: [0.05, 0.25, 128],
  cache: [0.0075, 0.125, 4],
  queue: [0.01, 0.125, 8],
});

// Hypothetical relative CPU work and resident memory for small operations.
// These scenario assumptions are deliberately editable in code, not measured rankings.
const STACK_FACTORS = Object.freeze({
  "NGINX": [1, 1], "HAProxy": [0.8, 1], "Envoy": [1.15, 1.2],
  "Kong": [1.5, 1.5], "Traefik": [1.2, 1.2],
  "Node.js / Express": [1, 1], "Node.js / NestJS": [1, 1.2],
  "Node.js / SQLite": [1.5, 1], "Node.js / BullMQ": [1, 1.2],
  "Python / FastAPI": [1.25, 1], "Python / Django": [1.6, 1.5],
  "Python / Celery": [1.25, 1], "Python / RQ": [1.25, 1],
  "Go / Gin": [0.75, 0.8], "Go": [0.75, 0.8],
  "Rust / Axum": [0.65, 0.8], "Rust / Tokio": [0.65, 0.8],
  "Java / Spring Boot": [1.25, 2], "Keycloak": [1.5, 2],
  "C# / ASP.NET Core": [0.9, 1.5], "C# / .NET Worker": [0.9, 1.5],
  "PHP / Laravel": [1.5, 1.5], "PHP / Laravel Queue": [1.5, 1.5],
  "Ory": [0.9, 1], "Auth.js": [1.1, 1],
  "PostgreSQL": [1, 1], "MySQL": [1, 1], "MariaDB": [1, 1],
  "MongoDB": [1.2, 1.25], "CockroachDB": [1.5, 1.5],
  "ClickHouse": [0.9, 1.5], "TimescaleDB": [1, 1],
  "Redis": [1, 1], "Valkey": [1, 1], "Memcached": [0.85, 0.8],
  "Apache Kafka": [1, 1.5], "RabbitMQ": [1.2, 1],
  "NATS JetStream": [0.8, 0.8], "Redis Streams": [1, 1], "Apache Pulsar": [1.3, 1.5],
});

export function capacityEstimate(kind, requestedRps, perCopy, baseMs = 10, technology = "Generic") {
  const [roleCpuMs, roleResidentGiB, inflightKiB] = WORKLOAD_PROFILES[kind];
  const knownStack = Object.hasOwn(STACK_FACTORS, technology)
    && (TECHNOLOGIES[kind].includes(technology) || (kind === "backend" && technology === "Node.js / SQLite"));
  const [cpuFactor, memoryFactor] = knownStack ? STACK_FACTORS[technology] : [1, 1];
  const cpuMs = Number((roleCpuMs * cpuFactor).toFixed(6));
  const residentGiB = Number((roleResidentGiB * memoryFactor).toFixed(6));
  // Allow at least 50 ms of active request buffering, including I/O.
  const residenceMs = Math.max(50, baseMs);
  const cpuRps = Math.floor(perCopy.vcpu * 1000 / cpuMs);
  const memoryRps = Math.floor(Math.max(0, perCopy.ramGiB - residentGiB) * 1048576 / inflightKiB * 1000 / residenceMs);
  const resourceLimitRps = Math.min(cpuRps, memoryRps);
  const ceiling = requestedRps ?? Infinity;
  return { requestedRps: requestedRps ?? null, mode: requestedRps == null ? "automatic" : "ceiling",
    workloadProfile: knownStack ? technology : "Generic role", cpuRps, memoryRps, resourceLimitRps,
    modeledRps: Math.min(ceiling, resourceLimitRps),
    limitingFactor: ceiling < resourceLimitRps ? "target" : cpuRps <= memoryRps ? "CPU" : "RAM",
    cpuMs, residentGiB, inflightKiB, residenceMs };
}
export const PROFILE_BOUNDS = [[0.01, 256], [0.01, 4096], [0, 1000000]];
export const PRICING_FIELDS = [
  ["averageRps", "Average external RPS (monthly)", 0, 200000, 0.1],
  ["payloadKB", "Outbound KB / request", 0.01, 10000, 0.01],
  ["hours", "Hours / month", 1, 744, 1],
  ["budget", "Monthly budget (USD)", 0, 1e12, 1],
];

export const ASSUMPTIONS = [
  "Automatic per-copy RPS is the minimum of CPU and working-memory ceilings. An optional configured throughput ceiling can reduce this further. Role and stack profiles assume illustrative CPU work and resident memory, with generic role fallback for unknown stacks.",
  "CPU, RAM and disk reservations constrain placement. Model throughput uses CPU and RAM; disk I/O, dataset size, technology-specific performance and network limits require real workload measurements.",
  "The fixed bill sums all rented VPS prices, including idle and offline hosts. Each host reserves the greater of the chosen OS percentage and 0.1 vCPU, 0.2 GiB RAM and 1 GiB disk respectively.",
  "Network bandwidth uses scenario offered RPS × outbound KB per external request × 8 / 1000. Monthly transfer uses average external RPS × payload KB × 3600 × hours / 1000000 (decimal GB).",
  "Outbound estimates assume one response per external request; internal transfers, replication, ingress, bandwidth overages, taxes, backups and AI inference are excluded.",
  "Whole copies must fit CPU, RAM and storage reservations. Auto placement spreads replicas where possible; pinned copies stay on their selected host. Host outages do not repack or promote database replicas.",
  "Requested RPS can be based on a benchmark. The illustrative resource ceiling still applies; passing simulated SLA does not establish measured hardware performance.",
];

export function validatePricing(pricing) {
  return validateVps(pricing.vps)
    && PRICING_FIELDS.every(([key, , min, max]) => Number.isFinite(pricing[key]) && pricing[key] >= min && pricing[key] <= max)
    && Object.values(pricing.allocations || {}).every(profile => Array.isArray(profile) && profile.length === 3
      && PROFILE_BOUNDS.every(([min, max], i) => Number.isFinite(profile[i]) && profile[i] >= min && profile[i] <= max))
    && Object.values(pricing.assignments || {}).every(id => /^vps-([1-9]|[1-5][0-9]|6[0-4])$/.test(id))
    && Object.entries(pricing.hostOverrides || {}).every(([id, spec]) =>
      /^vps-([1-9]|[1-5][0-9]|6[0-4])$/.test(id) && spec && Object.keys(spec).every(key => ["vcpu", "ramGiB", "storageGiB", "reservePct", "monthlyUsd"].includes(key))
      && validateVps({ ...pricing.vps, ...spec }));
}

export function estimateSizing(nodes, pricing, failedHosts = [], offeredRps = 0) {
  const services = nodes.filter(n => n.kind !== "source").map(n => {
    const allocation = Object.hasOwn(pricing.allocations || {}, n.id) ? pricing.allocations[n.id] : PROFILES[n.kind];
    const copies = n.inst + (n.replicas || 0);
    const perCopy = Object.fromEntries(RESOURCE_KEYS.map((key, i) => [key, allocation[i]]));
    const capacityModel = capacityEstimate(n.kind, n.cap, perCopy, n.base, n.technology);
    return { id: n.id, label: n.label, kind: n.kind, technology: n.technology ?? "Generic",
      requestedRpsPerInstance: capacityModel.requestedRps, capacityRpsPerInstance: capacityModel.modeledRps, capacityModel,
      instances: n.inst, readReplicas: n.replicas || 0, perCopy,
      ...Object.fromEntries(RESOURCE_KEYS.map(key => [key, perCopy[key] * copies])) };
  });
  const placement = planPlacement(services, pricing.vps, failedHosts, pricing.assignments, pricing.hostOverrides);
  const totals = Object.fromEntries(RESOURCE_KEYS.map(key => [key, services.reduce((sum, row) => sum + row[key], 0)]));
  totals.networkMbps = offeredRps * pricing.payloadKB * 8 / 1000;
  totals.networkGB = pricing.averageRps * pricing.payloadKB * 3600 * pricing.hours / 1000000;
  totals.monthlyUsd = placement.monthlyUsd;
  totals.hourlyUsd = totals.monthlyUsd / pricing.hours;
  totals.costs = { hosting: totals.monthlyUsd };
  return { pricing, assumptions: ASSUMPTIONS, services, totals, placement,
    workload: { scenarioOfferedRps: offeredRps, averageExternalRps: pricing.averageRps, outboundKBPerRequest: pricing.payloadKB },
    budget: { targetUsd: pricing.budget, withinBudget: totals.monthlyUsd <= pricing.budget,
      remainingUsd: pricing.budget - totals.monthlyUsd } };
}

// AWS Lightsail Linux public IPv4 bundle list prices, checked December 2026.
// Treat advertised memory/disk sizes as simulator reservation units for planning.
const VPS_BUNDLES = [
  [2, 1, 40, 7], [2, 2, 60, 12], [2, 4, 80, 24], [2, 8, 160, 44],
  [4, 16, 320, 84], [8, 32, 640, 164], [16, 64, 1280, 384],
  [32, 128, 1280, 884], [48, 192, 1280, 1324], [64, 256, 1280, 1764],
  [2, 16, 160, 74], [4, 32, 320, 144], [8, 64, 640, 294],
  [16, 128, 1280, 584], [32, 256, 1280, 1174],
];

export function recommendVps(estimate) {
  const { services, totals, pricing } = estimate;
  const reservePct = pricing.vps.reservePct;
  const pins = pricing.assignments || {};
  const minHosts = Math.max(1, ...Object.entries(pins).filter(([key]) => {
    const [id, copy] = key.split(":");
    const service = services.find(row => row.id === id);
    return service && Number(copy) <= service.instances + service.readReplicas;
  }).map(([, host]) => Number(host.slice(4))));
  let best = null;
  for (const [vcpu, ramGiB, storageGiB, monthlyUsd] of VPS_BUNDLES) {
    const spec = { vcpu, ramGiB, storageGiB, monthlyUsd, reservePct };
    const reserved = systemReserve(spec);
    const usable = Object.fromEntries(RESOURCE_KEYS.map(key => [key, spec[key] - reserved[key]]));
    if (services.some(service => RESOURCE_KEYS.some(key => service.perCopy[key] > usable[key] + 1e-9))) continue;
    const lowerBound = Math.max(minHosts, ...RESOURCE_KEYS.map(key => Math.ceil(totals[key] / usable[key] - 1e-9)));
    for (let count = lowerBound; count <= 64 && (!best || count * monthlyUsd < best.totalUsd); count++) {
      const vps = { ...spec, count };
      if (!planPlacement(services, vps, [], pins).allPlaced) continue;
      best = { vps, totalUsd: count * monthlyUsd };
      break;
    }
  }
  return best;
}
