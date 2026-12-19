// Fixed-price VPS planning with hard resource reservations and deterministic placement.
export const DEFAULT_VPS = Object.freeze({ count: 1, vcpu: 4, ramGiB: 8, storageGiB: 80, reservePct: 10, monthlyUsd: 20 });

export const VPS_FIELDS = [
  ["count", "VPS count", 1, 64, 1],
  ["vcpu", "vCPU per VPS", 1, 256, 1],
  ["ramGiB", "RAM GiB per VPS", 1, 4096, 0.25],
  ["storageGiB", "Storage GiB per VPS", 1, 1000000, 1],
  ["reservePct", "Resource reserve (%)", 0, 50, 1],
  ["monthlyUsd", "USD per VPS / month", 0, 1000000, 0.01],
];

export function validateVps(vps) {
  return !!vps && VPS_FIELDS.every(([key, , min, max]) => Number.isFinite(vps[key]) && vps[key] >= min && vps[key] <= max)
    && Number.isInteger(vps.count) && Number.isInteger(vps.vcpu);
}

const resources = ["vcpu", "ramGiB", "storageGiB"];

export function planPlacement(services, vps, failedHosts = []) {
  const usable = Object.fromEntries(resources.map(key => [key, vps[key] * (1 - vps.reservePct / 100)]));
  const hosts = Array.from({ length: vps.count }, (_, i) => ({
    id: `vps-${i + 1}`, up: !failedHosts.includes(`vps-${i + 1}`),
    used: { vcpu: 0, ramGiB: 0, storageGiB: 0 }, allocations: [],
  }));
  const copies = services.flatMap(service => {
    const total = service.instances + service.readReplicas;
    const demand = Object.fromEntries(resources.map(key => [key, service[key] / total]));
    return Array.from({ length: total }, (_, i) => ({ serviceId: service.id, label: service.label,
      kind: service.kind, replica: i >= service.instances, copy: i + 1, demand }));
  });
  // Place database primaries first, then larger allocations first. Spread copies of
  // a service across distinct hosts when capacity permits. Outages never repack.
  const size = copy => Math.max(...resources.map(key => copy.demand[key] / usable[key]));
  const priority = copy => copy.kind === "db" && !copy.replica ? 0 : 1;
  copies.sort((a, b) => priority(a) - priority(b) || size(b) - size(a));
  const unplaced = [];
  for (const copy of copies) {
    const eligible = hosts.filter(host => resources.every(key => host.used[key] + copy.demand[key] <= usable[key] + 1e-9));
    const sameService = host => host.allocations.filter(row => row.serviceId === copy.serviceId).length;
    const utilization = host => resources.reduce((sum, key) => sum + host.used[key] / usable[key], 0);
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
  return { ...vps, usable, hosts, unplaced, availability, allPlaced: unplaced.length === 0,
    monthlyUsd: vps.count * vps.monthlyUsd };
}
