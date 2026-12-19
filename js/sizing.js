import { planPlacement, validateVps } from "./placement.js";

// Illustrative capacity planning model. All rates are editable USD assumptions.
export const DEFAULT_PRICING = Object.freeze({
  cpuHour: 0.035, ramGiBHour: 0.005, storageGiBMonth: 0.10,
  networkGB: 0.01, hours: 730, utilizationPct: 10, payloadKB: 2, budget: 5000,
});

// RPS per vCPU, minimum vCPU, GiB RAM per vCPU, minimum GiB storage,
// and GiB storage per vCPU. These are planning heuristics, not benchmarks.
export const PROFILES = {
  gateway: [2000, 1, 2, 10, 2],
  auth: [1000, 1, 2, 10, 2],
  service: [1000, 1, 2, 10, 2],
  backend: [1000, 1, 2, 10, 2],
  worker: [500, 1, 2, 10, 2],
  db: [1000, 2, 4, 100, 20],
  cache: [15000, 1, 4, 10, 2],
  queue: [10000, 2, 4, 50, 10],
};

// A deliberately modest example workload. Users should replace these estimates
// with their application's measured CPU, memory and persistent storage requirements.
export const SMALL_APP_PROFILES = {
  ...PROFILES,
  gateway: [4000, 0.25, 2, 5, 2],
  backend: [2000, 0.5, 3, 8, 2],
  db: [1000, 1, 2, 35, 20],
};

export const PRICING_FIELDS = [
  ["cpuHour", "USD / vCPU-hour", 0, 100, 0.001],
  ["ramGiBHour", "USD / GiB RAM-hour", 0, 100, 0.001],
  ["storageGiBMonth", "USD / GiB storage-month", 0, 10000, 0.01],
  ["networkGB", "USD / GB network", 0, 100, 0.001],
  ["hours", "Hours / month", 1, 744, 1],
  ["utilizationPct", "Average capacity used (%)", 0, 100, 1],
  ["payloadKB", "Outbound KB / request", 0.01, 10000, 0.01],
  ["budget", "Monthly budget (USD)", 0, 1e12, 1],
];

export const PROFILE_BOUNDS = [[1, 200000], [0.1, 256], [0.25, 128], [0, 1000000], [0, 10000]];

export const ASSUMPTIONS = [
  "Illustrative USD rates and engineering heuristics; no cloud provider quote or hardware benchmark.",
  "Technology, language and framework choices describe the planned stack. Resource heuristics depend on the service kind and configured capacity; tune profiles and RPS for each intended workload using benchmarks.",
  "Per-instance vCPU = max(minimum, ceil(capacity RPS / RPS per vCPU)); RAM = vCPU × profile ratio; storage = max(profile minimum, vCPU × storage ratio).",
  "All configured instances and database read replicas are provisioned continuously, even during simulated failures. The source is external and has no infrastructure charge.",
  "Network Mbps = capacity RPS × all provisioned copies × outbound KB × 8 / 1000. Monthly GB = Mbps / 8 × 3600 × monthly hours × average capacity utilization / 100 / 1000. Decimal KB/GB, binary GiB for RAM and storage.",
  "Network is a capacity-based outbound traffic proxy, including a full allocation per read replica. Actual traffic, replication, cache savings and transfer billing depend on workload and provider.",
  "Monthly cost = vCPU × CPU rate × hours + RAM × RAM rate × hours + storage × storage rate + network GB × network rate. Hourly cost = monthly / hours.",
  "Rate limiting, circuit breaking and retry backoff are included in the service allocation. Cache and read replicas add resources; software controls and routing affect simulated SLA.",
  "Excludes managed-service premiums, backups, IOPS, taxes, discounts, AI inference and other provider-specific charges. Storage retention and availability need separate validation.",
];

export function validatePricing(pricing) {
  return (pricing.vps == null || validateVps(pricing.vps)) && PRICING_FIELDS.every(([key, , min, max]) =>
    Number.isFinite(pricing[key]) && pricing[key] >= min && pricing[key] <= max)
    && Object.keys(PROFILES).every(kind => {
      const profile = (pricing.profiles || PROFILES)[kind];
      return Array.isArray(profile) && profile.length === PROFILE_BOUNDS.length
        && PROFILE_BOUNDS.every(([min, max], i) => Number.isFinite(profile[i]) && profile[i] >= min
          && profile[i] <= max);
    });
}

export function estimateSizing(nodes, pricing, failedHosts = []) {
  const { profiles = PROFILES, ...rates } = pricing;
  const services = nodes.filter(n => n.kind !== "source").map(n => {
    const [rpsPerCpu, minCpu, ramRatio, minStorage, storageRatio] = profiles[n.kind];
    const copies = n.inst + (n.replicas || 0);
    const perCpu = Math.max(minCpu, pricing.vps ? n.cap / rpsPerCpu : Math.ceil(n.cap / rpsPerCpu));
    const vcpu = perCpu * copies;
    const ramGiB = vcpu * ramRatio;
    const storageGiB = Math.max(minStorage, perCpu * storageRatio) * copies;
    const networkMbps = n.cap * copies * pricing.payloadKB * 8 / 1000;
    const networkGB = networkMbps / 8 * 3600 * pricing.hours * pricing.utilizationPct / 100 / 1000;
    const costs = {
      cpu: vcpu * pricing.cpuHour * pricing.hours,
      ram: ramGiB * pricing.ramGiBHour * pricing.hours,
      storage: storageGiB * pricing.storageGiBMonth,
      network: networkGB * pricing.networkGB,
    };
    const monthlyUsd = Object.values(costs).reduce((sum, value) => sum + value, 0);
    return { id: n.id, label: n.label, kind: n.kind, technology: n.technology ?? "Generic", capacityRpsPerInstance: n.cap,
      instances: n.inst, readReplicas: n.replicas || 0, vcpu, ramGiB, storageGiB, networkMbps, networkGB,
      costs, monthlyUsd, hourlyUsd: monthlyUsd / pricing.hours };
  });
  const totals = Object.fromEntries(["vcpu", "ramGiB", "storageGiB", "networkMbps", "networkGB", "monthlyUsd", "hourlyUsd"]
    .map(key => [key, services.reduce((sum, row) => sum + row[key], 0)]));
  totals.costs = Object.fromEntries(["cpu", "ram", "storage", "network"]
    .map(key => [key, services.reduce((sum, row) => sum + row.costs[key], 0)]));
  const placement = pricing.vps ? planPlacement(services, pricing.vps, failedHosts) : null;
  let assumptions = ASSUMPTIONS;
  if (placement) {
    // The VPS bill includes bundled resources; demand is still reported per service.
    for (const row of services) {
      row.costs = { cpu: 0, ram: 0, storage: 0, network: 0 };
      row.monthlyUsd = row.hourlyUsd = 0;
    }
    totals.costs = { cpu: 0, ram: 0, storage: 0, network: 0, hosting: placement.monthlyUsd };
    totals.monthlyUsd = placement.monthlyUsd;
    totals.hourlyUsd = placement.monthlyUsd / pricing.hours;
    assumptions = [...ASSUMPTIONS.filter(text => !text.startsWith("Monthly cost =") && !text.startsWith("Per-instance vCPU =")),
      "VPS per-copy vCPU = max(minimum, capacity RPS / RPS per vCPU), allowing fractional CPU reservations. RAM = vCPU × profile ratio; storage = max(profile minimum, vCPU × storage ratio).",
      "VPS mode charges the fixed monthly fleet price, including offline and idle hosts. Per-service resources are reservation demand. Service costs are bundled; network demand is informational and bandwidth overages are excluded.",
      "Each identical VPS reserves the configured percentage of CPU, RAM and storage. Whole copies must fit within all three remaining resources. Deterministic placement spreads replicas when possible; unplaced copies contribute no capacity. No CPU overcommit, paging, storage IOPS, dynamic rescheduling or automatic database promotion is modeled."];
  }
  return { pricing: rates, profileColumns: ["rpsPerVcpu", "minimumVcpu", "ramGiBPerVcpu", "minimumStorageGiB", "storageGiBPerVcpu"],
    profiles, assumptions, services, totals, placement,
    budget: { targetUsd: pricing.budget, withinBudget: totals.monthlyUsd <= pricing.budget,
      remainingUsd: pricing.budget - totals.monthlyUsd } };
}
