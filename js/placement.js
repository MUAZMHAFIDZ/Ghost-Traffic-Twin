// Fixed-price VPS planning with hard resource reservations and deterministic placement.
export const DEFAULT_VPS = Object.freeze({ count: 1, vcpu: 2, ramGiB: 4, storageGiB: 40, reservePct: 20, monthlyUsd: 10 });

export const VPS_FIELDS = [
  ["count", "VPS count", 1, 64, 1],
  ["vcpu", "vCPU per VPS", 1, 256, 1],
  ["ramGiB", "RAM GiB per VPS", 1, 4096, 0.25],
  ["storageGiB", "Storage GiB per VPS", 1, 1000000, 1],
  ["reservePct", "OS / system reserve (%)", 0, 50, 1],
  ["monthlyUsd", "USD per VPS / month", 0, 1000000, 0.01],
];

export function validateVps(vps) {
  return !!vps && VPS_FIELDS.every(([key, , min, max]) => Number.isFinite(vps[key]) && vps[key] >= min && vps[key] <= max)
    && Number.isInteger(vps.count) && Number.isInteger(vps.vcpu);
}

const resources = ["vcpu", "ramGiB", "storageGiB"];

// Illustrative minimum for a lightweight OS and essential system processes.
export const SYSTEM_MINIMUM = Object.freeze({ vcpu: 0.1, ramGiB: 0.2, storageGiB: 1 });

export function systemReserve(spec) {
  return Object.fromEntries(resources.map(key => [key, Math.max(SYSTEM_MINIMUM[key], spec[key] * spec.reservePct / 100)]));
}

export function planPlacement(services, vps, failedHosts = [], assignments = {}, overrides = {}) {
  const hosts = Array.from({ length: vps.count }, (_, i) => {
    const id = `vps-${i + 1}`;
    const spec = { ...vps, ...overrides[id] };
    const capacity = Object.fromEntries(resources.map(key => [key, spec[key]]));
    const reserved = systemReserve(spec);
    const usable = Object.fromEntries(resources.map(key => [key, capacity[key] - reserved[key]]));
    return { id, up: !failedHosts.includes(id), capacity, reserved, usable,
      monthlyUsd: spec.monthlyUsd, reservePct: spec.reservePct,
      used: { vcpu: 0, ramGiB: 0, storageGiB: 0 }, allocations: [] };
  });
  const copies = services.flatMap(service => {
    const total = service.instances + service.readReplicas;
    const demand = Object.fromEntries(resources.map(key => [key, service[key] / total]));
    return Array.from({ length: total }, (_, i) => ({ serviceId: service.id, label: service.label,
      kind: service.kind, replica: i >= service.instances, copy: i + 1, demand }));
  });
  // Place pinned copies first, then database primaries and larger allocations. Spread copies of
  // a service across distinct hosts when capacity permits. Outages never repack.
  const largest = Object.fromEntries(resources.map(key => [key, Math.max(...hosts.map(host => host.usable[key]))]));
  const size = copy => Math.max(...resources.map(key => copy.demand[key] / Math.max(largest[key], 1e-9)));
  const priority = copy => copy.kind === "db" && !copy.replica ? 0 : 1;
  const pinned = copy => assignments[`${copy.serviceId}:${copy.copy}`];
  copies.sort((a, b) => Number(!!pinned(b)) - Number(!!pinned(a)) || priority(a) - priority(b) || size(b) - size(a));
  const unplaced = [];
  for (const copy of copies) {
    const eligible = hosts.filter(host => (!pinned(copy) || host.id === pinned(copy)) && resources.every(key => host.used[key] + copy.demand[key] <= host.usable[key] + 1e-9));
    const sameService = host => host.allocations.filter(row => row.serviceId === copy.serviceId).length;
    const utilization = host => resources.reduce((sum, key) => sum + host.used[key] / Math.max(host.usable[key], 1e-9), 0);
    eligible.sort((a, b) => sameService(a) - sameService(b) || utilization(a) - utilization(b));
    const host = eligible[0];
    if (!host) { unplaced.push(copy); continue; }
    host.allocations.push(copy);
    for (const key of resources) host.used[key] += copy.demand[key];
  }
  const availability = Object.fromEntries(services.map(service => [service.id, { instances: 0, readReplicas: 0 }]));
  for (const host of hosts.filter(host => host.up)) {
    for (const copy of host.allocations) availability[copy.serviceId][copy.replica ? "readReplicas" : "instances"]++;
  }
  for (const host of hosts) {
    host.remaining = Object.fromEntries(resources.map(key => [key, Math.max(0, host.usable[key] - host.used[key])]));
  }
  return { ...vps, hosts, unplaced, availability, allPlaced: unplaced.length === 0,
    monthlyUsd: hosts.reduce((sum, host) => sum + host.monthlyUsd, 0) };
}
