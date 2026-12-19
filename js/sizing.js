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
