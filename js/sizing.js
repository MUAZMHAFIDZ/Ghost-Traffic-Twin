import { DEFAULT_VPS, planPlacement, validateVps } from "./placement.js";

export const DEFAULT_PRICING = Object.freeze({
  vps: DEFAULT_VPS, hours: 730, averageRps: 10, payloadKB: 2, budget: 30,
});

// Illustrative reservations per running copy for a lightweight self-hosted stack.
// Capacity and latency in the queue simulator are independent workload inputs.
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
export const PROFILE_BOUNDS = [[0.01, 256], [0.01, 4096], [0, 1000000]];
export const PRICING_FIELDS = [
  ["averageRps", "Average external RPS (monthly)", 0, 200000, 0.1],
  ["payloadKB", "Outbound KB / request", 0.01, 10000, 0.01],
  ["hours", "Hours / month", 1, 744, 1],
  ["budget", "Monthly budget (USD)", 0, 1e12, 1],
];

export const ASSUMPTIONS = [
  "CPU, RAM and disk are editable per-copy reservations for an illustrative lightweight stack, independent of simulated RPS. Replace them with measurements for your actual application, data and technology.",
  "The queue simulator uses independently configured throughput and latency. Passing its SLA does not establish real hardware performance.",
  "The fixed bill sums all rented VPS prices, including idle and offline hosts. OS reserve is deducted from each host before placement.",
  "Network bandwidth uses scenario offered RPS × outbound KB per external request × 8 / 1000. Monthly transfer uses average external RPS × payload KB × 3600 × hours / 1000000 (decimal GB).",
  "Outbound estimates assume one response per external request; internal transfers, replication, ingress, bandwidth overages, taxes, backups and AI inference are excluded.",
  "Whole copies must fit CPU, RAM and storage reservations. Auto placement spreads replicas where possible; pinned copies stay on their selected host. Host outages do not repack or promote database replicas.",
  "RPS per instance is an editable benchmark or load-test assumption. Built-in values are illustrative. Hardware reservations determine placement; CPU utilization, memory pressure and disk I/O are not measured.",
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
    return { id: n.id, label: n.label, kind: n.kind, technology: n.technology ?? "Generic",
      capacityRpsPerInstance: n.cap, instances: n.inst, readReplicas: n.replicas || 0, perCopy,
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
  const usable = 1 - reservePct / 100;
  const pins = pricing.assignments || {};
  const minHosts = Math.max(1, ...Object.entries(pins).filter(([key]) => {
    const [id, copy] = key.split(":");
    const service = services.find(row => row.id === id);
    return service && Number(copy) <= service.instances + service.readReplicas;
  }).map(([, host]) => Number(host.slice(4))));
  let best = null;
  for (const [vcpu, ramGiB, storageGiB, monthlyUsd] of VPS_BUNDLES) {
    const spec = { vcpu, ramGiB, storageGiB, monthlyUsd, reservePct };
    if (services.some(service => RESOURCE_KEYS.some(key => service.perCopy[key] > spec[key] * usable + 1e-9))) continue;
    const lowerBound = Math.max(minHosts, ...RESOURCE_KEYS.map(key => Math.ceil(totals[key] / (spec[key] * usable) - 1e-9)));
    for (let count = lowerBound; count <= 64 && (!best || count * monthlyUsd < best.totalUsd); count++) {
      const vps = { ...spec, count };
      if (!planPlacement(services, vps, [], pins).allPlaced) continue;
      best = { vps, totalUsd: count * monthlyUsd };
      break;
    }
  }
  return best;
}
