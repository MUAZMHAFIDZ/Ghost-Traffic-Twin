import { validateTopology } from "./topology.js";
import { DEFAULT_PRICING, SMALL_APP_PROFILES, estimateSizing, validatePricing } from "./sizing.js";
import { DEFAULT_VPS, VPS_FIELDS, validateVps } from "./placement.js";

// Ghost-Traffic-Twin: deterministic fluid queueing simulation of a microservice topology.
// Pure logic, no DOM, so Node tests and the page share one set of rules.

export const PRESETS = {
  small: {
    name: "Small web app (single VPS)", baseRps: 200, flashRps: 650,
    nodes: [
      { id: "users", label: "Users", kind: "source", x: 0.05, y: 0.5 },
      { id: "gateway", label: "Reverse proxy", kind: "gateway", technology: "NGINX", cap: 1000, inst: 1, base: 3, max: 4, x: 0.28, y: 0.5 },
      { id: "app", label: "Web app", kind: "backend", technology: "Node.js / Express", cap: 1000, inst: 1, base: 10, max: 4, x: 0.53, y: 0.5 },
      { id: "db", label: "Database", kind: "db", technology: "PostgreSQL", cap: 800, inst: 1, base: 6, max: 1, x: 0.83, y: 0.5 },
    ], edges: [["users", "gateway", 1], ["gateway", "app", 1], ["app", "db", 0.5]],
  },
  ecommerce: {
    name: "E-commerce (flash sale)",
    baseRps: 2500,
    flashRps: 24000,
    nodes: [
      { id: "users", label: "Users", kind: "source", x: 0.035, y: 0.5 },
      { id: "gateway", label: "API Gateway", kind: "gateway", technology: "NGINX", cap: 4000, inst: 3, base: 4, max: 24, x: 0.21, y: 0.5 },
      { id: "auth", label: "Auth Service", kind: "service", technology: "Java / Spring Boot", cap: 3000, inst: 3, base: 8, max: 24, x: 0.42, y: 0.14 },
      { id: "catalog", label: "Catalog Service", kind: "service", technology: "Go / Gin", cap: 2000, inst: 4, base: 15, max: 24, x: 0.42, y: 0.42 },
      { id: "checkout", label: "Checkout Service", kind: "service", technology: "Node.js / NestJS", cap: 400, inst: 4, base: 40, max: 24, x: 0.42, y: 0.74 },
      { id: "queue", label: "Order Queue (Kafka)", kind: "queue", technology: "Apache Kafka", cap: 40000, inst: 1, base: 3, max: 4, x: 0.58, y: 0.9 },
      { id: "worker", label: "Order Worker", kind: "service", technology: "Python / Celery", cap: 600, inst: 3, base: 60, max: 12, x: 0.82, y: 0.9, async: true },
      { id: "db", label: "Primary DB", kind: "db", technology: "PostgreSQL", cap: 5000, inst: 1, base: 6, max: 1, x: 0.88, y: 0.44 },
    ],
    edges: [
      ["users", "gateway", 1], ["gateway", "auth", 1], ["gateway", "catalog", 0.65], ["gateway", "checkout", 0.12],
      ["catalog", "db", 0.9], ["checkout", "queue", 1], ["queue", "worker", 1], ["worker", "db", 1],
    ],
  },
  ingest: {
    name: "Telemetry ingest pipeline",
    baseRps: 4000,
    flashRps: 30000,
    nodes: [
      { id: "users", label: "Devices", kind: "source", x: 0.05, y: 0.5 },
      { id: "gateway", label: "Ingest Gateway", kind: "gateway", technology: "Envoy", cap: 5000, inst: 3, base: 3, max: 24, x: 0.22, y: 0.5 },
      { id: "auth", label: "Device Auth", kind: "service", technology: "Go / Gin", cap: 4000, inst: 3, base: 6, max: 24, x: 0.44, y: 0.18 },
      { id: "catalog", label: "Config Service", kind: "service", technology: "Node.js / NestJS", cap: 2500, inst: 3, base: 12, max: 24, x: 0.44, y: 0.5 },
      { id: "checkout", label: "Ingest API", kind: "service", technology: "Go / Gin", cap: 900, inst: 4, base: 25, max: 24, x: 0.44, y: 0.82 },
      { id: "queue", label: "Event Stream", kind: "queue", technology: "Apache Kafka", cap: 60000, inst: 1, base: 3, max: 4, x: 0.59, y: 0.82 },
      { id: "worker", label: "Stream Processor", kind: "service", technology: "Go", cap: 700, inst: 3, base: 50, max: 12, x: 0.82, y: 0.82, async: true },
      { id: "db", label: "Timeseries DB", kind: "db", technology: "TimescaleDB", cap: 5000, inst: 1, base: 8, max: 1, x: 0.88, y: 0.42 },
    ],
    edges: [
      ["users", "gateway", 1], ["gateway", "auth", 1], ["gateway", "catalog", 0.4], ["gateway", "checkout", 0.5],
      ["catalog", "db", 0.9], ["checkout", "queue", 1], ["queue", "worker", 1], ["worker", "db", 1],
    ],
  },
};

const DT = 0.1;
const BUDGET_TRIAL_LIMIT = 12;

export class Sim {
  constructor(preset = "ecommerce") {
    this.pricing = preset === "small" ? { ...DEFAULT_PRICING, budget: 30, profiles: SMALL_APP_PROFILES, vps: DEFAULT_VPS } : DEFAULT_PRICING;
    this.load(preset);
  }

  sizing() {
    if (this.sizingVersion !== this.version || this.sizingPricing !== this.pricing) {
      this.sizingCache = estimateSizing(this.nodes, this.pricing, this.failedHosts);
      this.sizingVersion = this.version;
      this.sizingPricing = this.pricing;
    }
    return this.sizingCache;
  }

  setPricing(pricing) {
    if (this.locked || !validatePricing(pricing)) return false;
    const capacityChanged = JSON.stringify(this.pricing.vps ?? null) !== JSON.stringify(pricing.vps ?? null)
      || !!pricing.vps && JSON.stringify(this.pricing.profiles ?? null) !== JSON.stringify(pricing.profiles ?? null);
    this.pricing = structuredClone(pricing);
    this.failedHosts = this.failedHosts.filter(id => pricing.vps && Number(id.slice(4)) <= pricing.vps.count);
    if (capacityChanged) this.bump();
    else this.version++;
    this.kpi.cost = this.sizing().totals.hourlyUsd;
    return true;
  }

  configureVps({ expectedVersion, vps, requireSavings = false }) {
    if (this.locked || expectedVersion !== this.version || !validateVps(vps)) {
      return { ok: false, reason: "The VPS configuration is invalid, stale, or the blueprint is locked." };
    }
    if (requireSavings) {
      const trial = this.savingsTrials().vpsReduction;
      if (!trial?.qualifies || !VPS_FIELDS.every(([key]) => trial.vps[key] === vps[key])) {
        return { ok: false, reason: "The fresh VPS reduction trial did not qualify for these specifications." };
      }
    }
    this.setPricing({ ...this.pricing, vps });
    this.log(`VPS placement: ${vps.count} host(s), ${vps.vcpu} vCPU / ${vps.ramGiB} GiB RAM each`);
    return { ok: true, version: this.version };
  }

  // Each probe starts from the same live state and runs at the configured target load.
  scalingProbe(changes = [], failedCacheId, vps, failedHostId) {
    const trial = Object.assign(Object.create(Sim.prototype), structuredClone(this));
    trial.locked = false;
    for (const { target, instances } of changes) trial.deploy({ pattern: "autoscale", target, value: instances });
    if (vps) trial.setPricing({ ...trial.pricing, vps });
    if (failedCacheId) trial.chaos({ kind: "kill_node", target: failedCacheId });
    if (failedHostId) trial.chaos({ kind: "kill_host", target: failedHostId });
    trial.warm(20);
    return { p99Ms: trial.kpi.p99, errorPct: trial.kpi.err, slaMet: trial.slaOk(),
      stableSla: trial.stableOkStreak >= 3, monthlyUsd: trial.sizing().totals.monthlyUsd,
      allPlaced: trial.sizing().placement?.allPlaced ?? true };
  }

  // Search bounded, cumulative reductions in descending per-instance cost.
  // Retain only combinations that meet the steady target-load SLA.
  budgetPlan(baseline, candidates) {
    const changes = new Map(), rejected = new Set();
    let result = baseline, attempts = 0;
    const targetUsd = this.pricing.budget;
    while (baseline.stableSla && result.monthlyUsd > targetUsd && attempts < BUDGET_TRIAL_LIMIT) {
      const row = candidates.find(row => !rejected.has(row.id) && (changes.get(row.id) ?? row.instances) > 2);
      if (!row) break;
      const proposed = new Map(changes);
      proposed.set(row.id, (changes.get(row.id) ?? row.instances) - 1);
      const trial = this.scalingProbe([...proposed].map(([target, instances]) => ({ target, instances })));
      attempts++;
      if (trial.stableSla && trial.monthlyUsd < result.monthlyUsd) {
        changes.set(row.id, proposed.get(row.id));
        result = trial;
      } else rejected.add(row.id);
    }
    const reductions = [...changes].map(([target, instances]) => ({ target, instances }));
    const cache = this.nodes.find(n => n.kind === "cache" && n.up);
    const cacheOutage = reductions.length && cache ? {
      target: cache.id, label: cache.label,
      before: this.scalingProbe([], cache.id),
      after: this.scalingProbe(reductions, cache.id),
    } : null;
    return { expectedVersion: this.version, changes: reductions, attempts, trialLimit: BUDGET_TRIAL_LIMIT,
      result, savingsUsd: baseline.monthlyUsd - result.monthlyUsd, targetUsd,
      withinBudget: result.monthlyUsd <= targetUsd, cacheOutage };
  }

  savingsTrials() {
    const plan = this.sizing();
    const baseline = this.scalingProbe();
    const candidates = plan.services.filter(row => !plan.placement && row.kind !== "db" && row.instances > 2 && this.node(row.id).up)
      .sort((a, b) => b.monthlyUsd / b.instances - a.monthlyUsd / a.instances);
    let vpsReduction = null;
    if (plan.placement && this.pricing.vps.count > 1 && !this.failedHosts.length) {
      const vps = { ...this.pricing.vps, count: this.pricing.vps.count - 1 };
      const result = this.scalingProbe([], undefined, vps);
      vpsReduction = { vps, result, savingsUsd: baseline.monthlyUsd - result.monthlyUsd,
        qualifies: baseline.stableSla && baseline.allPlaced && result.stableSla && result.allPlaced && result.monthlyUsd < baseline.monthlyUsd,
        outageBefore: this.scalingProbe([], undefined, undefined, "vps-1"),
        outageAfter: this.scalingProbe([], undefined, vps, "vps-1") };
    }
    return { version: this.version, targetRps: this.targetRps, simulatedSeconds: 20,
      slaTargets: { ...this.sla }, degradedNodes: this.nodes.filter(n => !this.isUp(n) || n.slow > 1).map(n => n.id), baseline, vpsReduction,
      trials: candidates.slice(0, 3).map(row => {
        const change = { pattern: "autoscale", target: row.id, value: row.instances - 1 };
        const result = this.scalingProbe([{ target: row.id, instances: row.instances - 1 }]);
        return { ...result, change, label: row.label, previousInstances: row.instances,
          savingsUsd: baseline.monthlyUsd - result.monthlyUsd,
          withinBudget: result.monthlyUsd <= this.pricing.budget };
      }), combined: this.budgetPlan(baseline, candidates) };
  }

  applyBudgetPlan({ expectedVersion, changes }) {
    if (this.locked) return { ok: false, reason: "The architecture is locked." };
    if (expectedVersion !== this.version) return { ok: false, reason: "The plan is stale. Run the savings trials again." };
    if (!Array.isArray(changes) || !changes.length || changes.length > BUDGET_TRIAL_LIMIT) {
      return { ok: false, reason: "Provide one to twelve distinct service reductions." };
    }
    const seen = new Set();
    for (const change of changes) {
      const n = change && this.node(change.target);
      if (!n || !n.up || n.kind === "source" || n.kind === "db" || seen.has(n.id)
        || !Number.isInteger(change.instances) || change.instances < 2 || change.instances >= n.inst) {
        return { ok: false, reason: "Each reduction must target a distinct running non-database service and retain at least two instances." };
      }
      seen.add(n.id);
    }
    const baseline = this.scalingProbe();
    const tested = this.scalingProbe(changes);
    if (!baseline.stableSla || !tested.stableSla || tested.monthlyUsd >= baseline.monthlyUsd) {
      return { ok: false, reason: "The fresh combined test did not demonstrate stable SLA and positive savings.", tested };
    }
    // All constraints are validated before updating any instance count.
    for (const { target, instances } of changes) this.deploy({ pattern: "autoscale", target, value: instances });
    return { ok: true, version: this.version, tested, baseline };
  }

  load(preset) {
    const p = preset === "custom" ? this.custom : PRESETS[preset];
    if (!p) {
      throw new Error(`Unknown preset ${preset}`);
    }
    this.preset = preset;
    this.failedHosts = [];
    this.presetName = p.name;
    this.baseRps = p.baseRps;
    this.flashRps = p.flashRps;
    this.nodes = p.nodes.map((n) => ({
      ...n, technology: n.technology ?? "Generic", up: true, slow: 1, q: 0, lam: 0, served: 0, shed: 0, dropped: 0, own: 0, util: 0, lat: n.base || 0,
      p99: n.base || 0, S: 1, P: 0, limit: null, replicas: 0, hit: n.hit ?? 0,
      cb: null, cbTimer: 0, cbUntil: 0, cbFrac: 0, inflow: 0, inflowRaw: 0, bad: 0,
    }));
    this.edges = p.edges.map(e => Array.isArray(e) ? { from: e[0], to: e[1], w: e[2], flow: 0 } : { ...e, flow: 0 });
    this.t = 0;
    this.targetRps = this.baseRps;
    this.rps = this.baseRps;
    this.scenario = "steady";
    this.retries = 2;
    this.clientFail = 0;
    this.replicaPct = 0;
    this.version = (this.version ?? -1) + 1;
    this.locked = false;
    this.sla = { p99Ms: 500, errorBudgetPct: 1 };
    this.history = [];
    this.events = [];
    this.peakSurvived = 0;
    this.okStreak = 0;
    this.stableOkStreak = 0;
    this.kpi = { p99: 0, err: 0, rps: 0, good: 0, cost: 0 };
    this.sampleAt = 0;
    this.log(`Loaded topology: ${p.name}`);
    this.warm(8);
  }

  topology() {
    return {
      name: this.presetName, baseRps: this.baseRps, flashRps: this.flashRps,
      nodes: this.nodes.map(({ id, label, kind, technology, x, y, cap, inst, base, max, hit, async }) =>
        kind === "source" ? { id, label, kind, x, y } : { id, label, kind, technology, x, y, cap, inst, base, max, hit, async: !!async }),
      edges: this.edges.map(({ from, to, w }) => ({ from, to, w })),
    };
  }

  replaceTopology({ expectedVersion, topology }) {
    if (this.locked) return { ok: false, reason: "Reset the locked architecture before editing." };
    if (expectedVersion !== this.version) return { ok: false, reason: "Topology version changed. Inspect again before replacing it." };
    const validated = validateTopology(topology);
    if (!validated.ok) return validated;
    const sla = { ...this.sla };
    this.custom = validated.topology;
    this.load("custom");
    this.sla = sla;
    this.peakSurvived = 0;
    this.okStreak = this.stableOkStreak = 0;
    return { ok: true, version: this.version };
  }

  log(msg, level = "info") {
    this.events.push({ t: +this.t.toFixed(1), msg, level });
    if (this.events.length > 60) {
      this.events.shift();
    }
  }

  node(id) {
    return this.nodes.find((n) => n.id === id);
  }

  bump(invalidatePeak = true) {
    this.version += 1;
    this.okStreak = 0;
    this.stableOkStreak = 0;
    if (invalidatePeak) this.peakSurvived = 0;
  }

  // ---- capacity ------------------------------------------------------------------
  availableCopies(n) {
    return (this.pricing.vps && this.sizing().placement.availability[n.id]) || { instances: n.inst, readReplicas: n.replicas };
  }

  isUp(n) {
    return n.up && (n.kind === "source" || this.availableCopies(n).instances > 0);
  }

  capacity(n) {
    if (!this.isUp(n)) {
      return 0;
    }
    const { instances, readReplicas } = this.availableCopies(n);
    let cap = (n.cap * instances) / n.slow;
    if (n.kind === "db" && readReplicas > 0) {
      cap *= 1 + readReplicas * 0.9 * Math.min(1, this.replicaPct / 70);
    }
    return cap;
  }

  effHit(n) {
    return n.kind === "cache" && this.isUp(n) ? n.hit : 0;
  }

  edgeWeight(e) {
    const from = this.node(e.from);
    return from.kind === "cache" ? e.w * (1 - this.effHit(from)) : e.w;
  }

  order() {
    const seen = new Set();
    const out = [];
    const visit = (id) => {
      if (seen.has(id)) {
        return;
      }
      seen.add(id);
      for (const e of this.edges.filter((x) => x.to === id)) {
        visit(e.from);
      }
      out.push(this.node(id));
    };
    this.nodes.forEach((n) => visit(n.id));
    return out;
  }

  // ---- one tick -----------------------------------------------------------------
  step(dt = DT) {
    this.t += dt;
    this.rps += (this.targetRps - this.rps) * Math.min(1, dt * 1.6);
    const offered = this.rps * (1 + Math.min(this.retries * this.clientFail, this.retries));
    const order = this.order();
    order.forEach((n) => { n.inflow = n.kind === "source" ? offered : 0; n.inflowRaw = 0; });
    this.edges.forEach((e) => { e.flow = 0; });

    for (const n of order) {
      const lam = n.inflow;
      n.lam = lam;
      if (n.kind === "source") {
        n.served = lam; n.own = 0; n.util = 0;
      } else {
        const mu = this.capacity(n);
        let admitted = lam;
        n.shed = 0; n.dropped = 0;
        if (n.limit != null && lam > n.limit) {
          n.shed = lam - n.limit;
          admitted = n.limit;
        }
        if (n.kind === "cache" && !this.isUp(n)) {
          // Fail-open: every request falls through to the database.
          n.served = admitted; n.q = 0; n.own = 0; n.util = 0;
          n.lat = 40; n.p99 = 120;
        } else if (!this.isUp(n)) {
          n.served = 0; n.q = 0; n.dropped = admitted; n.own = lam > 0 ? 1 : 0; n.util = lam > 0 ? 9 : 0;
          n.lat = 3000; n.p99 = 3000;
        } else {
          const avail = admitted + n.q / dt;
          n.served = Math.min(avail, mu);
          n.q = Math.max(0, n.q + (admitted - n.served) * dt);
          const qcap = n.async ? mu * 120 : mu * 2.5;
          if (n.q > qcap) {
            n.dropped = (n.q - qcap) / dt;
            n.q = qcap;
          }
          n.own = lam > 0 ? Math.min(1, (n.shed + n.dropped) / lam) : 0;
          const rho = mu > 0 ? Math.min(admitted / mu, 0.97) : 0.97;
          const wait = mu > 0 ? (n.q / mu) * 1000 : 3000;
          n.lat = Math.min(3000, (n.base * n.slow) / (1 - rho) + wait);
          n.p99 = Math.min(3000, n.base * 2 + 3 * (n.lat - n.base));
          n.util = mu > 0 ? lam / mu : 9;
        }
      }
      // route to children, through circuit breakers
      for (const e of this.edges.filter((x) => x.from === n.id)) {
        const child = this.node(e.to);
        let pass = 1;
        if (child.cb) {
          pass = child.cb === "open" ? 0 : child.cb === "half" ? 0.1 : 1;
        }
        child.cbFrac = 1 - pass;
        e.flow = n.served * this.edgeWeight(e) * pass;
        child.inflow += e.flow;
      }
    }

    // breaker state machines
    for (const n of this.nodes) {
      if (n.cb == null) {
        continue;
      }
      if (n.cb === "closed") {
        n.cbTimer = n.own > 0.5 ? n.cbTimer + dt : 0;
        if (n.cbTimer > 1) {
          n.cb = "open"; n.cbUntil = this.t + 4; n.cbTimer = 0;
          this.log(`Circuit breaker OPEN on ${n.label} (error rate ${(n.own * 100).toFixed(0)}%)`, "warn");
        }
      } else if (n.cb === "open" && this.t >= n.cbUntil) {
        n.cb = "half";
      } else if (n.cb === "half") {
        if (n.own < 0.2 && n.lam > 0) {
          n.cb = "closed";
          this.log(`Circuit breaker CLOSED on ${n.label} (recovered)`);
        } else if (n.own >= 0.2) {
          n.cb = "open"; n.cbUntil = this.t + 4;
        }
      }
    }

    // success probability and p99 along the call tree, children first
    for (const n of [...order].reverse()) {
      let S = 1 - n.own;
      let childP = 0;
      for (const e of this.edges.filter((x) => x.from === n.id)) {
        const child = this.node(e.to);
        const w = this.edgeWeight(e);
        if (child.async) {
          continue;
        }
        const rej = child.cbFrac;
        const failEdge = rej * (1 - 0.6) + (1 - rej) * (1 - child.S);
        S *= 1 - Math.min(1, w) * failEdge;
        if (w > 0.01) {
          childP = Math.max(childP, rej > 0.5 ? 5 : child.P);
        }
      }
      n.S = S;
      n.P = Math.min(6000, (n.p99 || 0) + childP);
    }
    const entry = this.nodes.find(n => n.kind === "source");
    const S = entry.S;
    this.clientFail += (1 - S - this.clientFail) * Math.min(1, dt * 2);
    this.kpi = {
      p99: Math.round(entry.P),
      err: +((1 - S) * 100).toFixed(2),
      rps: Math.round(this.rps),
      good: Math.round(this.rps * S),
      cost: this.sizing().totals.hourlyUsd,
    };
    const ok = this.slaOk();
    this.okStreak = ok ? this.okStreak + dt : 0;
    const stableLoad = Math.abs(this.rps - this.targetRps) < 0.5;
    this.stableOkStreak = ok && stableLoad ? this.stableOkStreak + dt : 0;
    if (this.stableOkStreak >= 3 && this.targetRps > this.peakSurvived) {
      this.peakSurvived = this.targetRps;
    }
    if (this.t >= this.sampleAt) {
      this.sampleAt = this.t + 0.5;
      this.history.push({ t: +this.t.toFixed(1), p99: this.kpi.p99, err: this.kpi.err, rps: this.kpi.rps });
      if (this.history.length > 160) {
        this.history.shift();
      }
    }
  }

  warm(seconds) {
    for (let i = 0; i < seconds / DT; i++) {
      this.step(DT);
    }
  }

  slaOk() {
    return this.kpi.p99 <= this.sla.p99Ms && this.kpi.err <= this.sla.errorBudgetPct;
  }

  status(n) {
    if (!this.isUp(n)) {
      return "down";
    }
    if (n.kind === "source") {
      return "ok";
    }
    if (n.own > 0.05 || n.util > 1.15 || n.p99 > 1500) {
      return "crit";
    }
    if (n.util > 0.8 || n.p99 > 600) {
      return "warn";
    }
    return "ok";
  }

  // ---- agent-facing views -------------------------------------------------------
  readQueueDepth(only) {
    const nodes = this.nodes.filter((n) => n.kind !== "source" && (!only || only.includes(n.id))).map((n) => ({
      id: n.id, label: n.label, kind: n.kind, technology: n.technology, status: this.status(n), up: this.isUp(n),
      ...(this.pricing.vps ? { availableCopies: this.availableCopies(n) } : {}),
      instances: n.inst, maxInstances: n.max, utilizationPct: Math.round(n.util * 100),
      queueDepth: Math.round(n.q), arrivalRps: Math.round(n.lam), capacityRps: Math.round(this.capacity(n)),
      errorPct: +(n.own * 100).toFixed(1), p99Ms: Math.round(n.p99),
      circuitBreaker: n.cb ? (n.cb === "closed" ? "armed" : n.cb) : "none", rateLimitRps: n.limit,
      replicas: n.replicas, cacheHitPct: n.kind === "cache" ? Math.round(n.hit * 100) : undefined,
    }));
    nodes.sort((a, b) => b.utilizationPct - a.utilizationPct);
    return {
      topology: this.presetName, simTimeSec: +this.t.toFixed(1), scenario: this.scenario, offeredRps: Math.round(this.rps),
      endToEnd: { p99Ms: this.kpi.p99, errorPct: this.kpi.err, goodRps: this.kpi.good, slaMet: this.slaOk() },
      bottleneck: nodes[0] ? nodes[0].id : null, nodes, version: this.version,
      ...(this.pricing.vps ? { hosts: this.sizing().placement.hosts.map(({ id, up }) => ({ id, up })), unplacedCopies: this.sizing().placement.unplaced.length } : {}),
      edges: this.edges.map((e) => `${e.from}->${e.to}`),
    };
  }

  readSla() {
    return {
      p99LatencyTargetMs: this.sla.p99Ms, errorBudgetPct: this.sla.errorBudgetPct,
      currentP99Ms: this.kpi.p99, currentErrorPct: this.kpi.err, slaMet: this.slaOk(),
      peakLoadSurvivedRps: Math.round(this.peakSurvived), baselineRps: this.baseRps, version: this.version,
    };
  }

  // ---- chaos ----------------------------------------------------------------------
  chaos({ kind, rps, target }) {
    if (this.locked) {
      return { ok: false, reason: "The architecture is locked. Reload the topology to test again." };
    }
    if (kind === "traffic_spike") {
      const load = rps ?? this.flashRps;
      if (!Number.isFinite(load) || load < 100 || load > 200000) {
        return { ok: false, reason: "The simulator supports 100 to 200,000 requests per second.", field: "rps" };
      }
      this.targetRps = load;
      this.scenario = load >= this.flashRps * 1.5 ? "ddos_surge" : "flash_sale";
      this.log(`CHAOS: traffic spike to ${Math.round(load).toLocaleString()} req/s`, "crit");
    } else if (kind === "steady") {
      this.targetRps = this.baseRps;
      this.scenario = "steady";
      this.log("Traffic back to baseline");
    } else if (kind === "kill_host" || kind === "restore_host") {
      if (!this.sizing().placement?.hosts.some(host => host.id === target)) return { ok: false, reason: "Unknown VPS id. Inspect the placement first." };
      this.failedHosts = this.failedHosts.filter(id => id !== target);
      if (kind === "kill_host") this.failedHosts.push(target);
      this.log(`${target} ${kind === "kill_host" ? "failed (all allocated copies offline)" : "restored"}`, kind === "kill_host" ? "crit" : "ok");
    } else {
      const n = target && this.node(target);
      if (!n || n.kind === "source") {
        return { ok: false, reason: `Unknown node "${target}". Use an id from the topology.`, field: "target" };
      }
      if (kind === "kill_node") {
        n.up = false;
        n.q = 0;
        this.log(`CHAOS: ${n.label} killed`, "crit");
      } else if (kind === "restore_node") {
        n.up = true; n.slow = 1;
        this.log(`${n.label} restored`);
      } else if (kind === "slow_node") {
        n.slow = 3;
        this.log(`CHAOS: ${n.label} degraded (3x slower)`, "warn");
      } else {
        return { ok: false, reason: `Unknown chaos kind "${kind}".`, field: "kind" };
      }
    }
    this.bump(kind !== "traffic_spike" && kind !== "steady");
    return { ok: true, version: this.version, scenario: this.scenario, offeredRps: Math.round(this.targetRps) };
  }

  // ---- resilience patterns -------------------------------------------------------
  deploy({ pattern, target, value }) {
    if (this.locked) {
      return { ok: false, reason: "The architecture is locked." };
    }
    const n = target ? this.node(target) : null;
    const need = () => {
      if (!n || n.kind === "source") {
        return { ok: false, reason: `Pattern "${pattern}" needs a target node id (got "${target}").`, field: "target" };
      }
      return null;
    };
    let res;
    if (pattern === "redis_cache") {
      const existing = target ? (n?.kind === "cache" ? n : null) : this.nodes.find(x => x.kind === "cache");
      if (existing) {
        if (!existing.up) { existing.up = true; existing.slow = 1; this.log(`${existing.label} restarted`); this.bump(); return { ok: true, note: "Cache node revived.", version: this.version }; }
        return { ok: false, reason: "A cache already exists; select a database to insert another." };
      }
      const into = ["ecommerce", "ingest"].includes(this.preset) && !target
        ? this.edges.find(e => e.to === "db" && e.from === "catalog")
        : this.edges.find(e => this.node(e.to).kind === "db" && (!target || e.to === target) && this.node(e.from).kind !== "cache");
      if (!into || this.nodes.length >= 40 || this.edges.length >= 120) return { ok: false, reason: "No eligible database path or topology size limit reached." };
      let id = "cache";
      for (let i = 2; this.node(id); i++) id = "cache_" + i;
      const from = this.node(into.from), to = this.node(into.to);
      const cache = {
        id, label: "Redis Cache", kind: "cache", technology: "Redis", cap: 60000, inst: 2, base: 1.5, max: 6,
        x: this.preset === "custom" ? (from.x + to.x) / 2 : 0.65,
        y: this.preset === "custom" ? (from.y + to.y) / 2 : 0.4,
        up: true, slow: 1, q: 0, lam: 0, served: 0, shed: 0, dropped: 0, own: 0, util: 0, lat: 1.5,
        p99: 3, S: 1, P: 0, limit: null, replicas: 0, hit: 0.85, cb: null, cbTimer: 0, cbUntil: 0, cbFrac: 0, inflow: 0, inflowRaw: 0, bad: 0,
      };
      this.nodes.push(cache);
      this.edges.splice(this.edges.indexOf(into), 1, { from: from.id, to: id, w: this.preset === "custom" ? into.w : 1, flow: 0 }, { from: id, to: to.id, w: this.preset === "custom" ? 1 : into.w, flow: 0 });
      this.log(`DEPLOY: Redis cache inserted between ${from.label} and ${to.label} (85% hit rate)`, "ok");
      res = { ok: true, note: "Cache inserted on the database path with an 85% hit rate." };
    } else if (pattern === "rate_limiter") {
      const bad = need() || (value == null || value < 100 ? { ok: false, reason: "value must be the allowed requests per second (at least 100).", field: "value" } : null);
      if (bad) { return bad; }
      n.limit = value;
      this.log(`DEPLOY: rate limiter ${Math.round(value).toLocaleString()} rps on ${n.label}`, "ok");
      res = { ok: true, note: `${n.label} now admits at most ${Math.round(value)} req/s and sheds the rest with 429.` };
    } else if (pattern === "circuit_breaker") {
      const bad = need();
      if (bad) { return bad; }
      n.cb = "closed";
      this.log(`DEPLOY: circuit breaker + stale fallback on calls to ${n.label}`, "ok");
      res = { ok: true, note: `Calls to ${n.label} are now wrapped: opens at >50% errors for 1s, serves a stale fallback to 60% of rejected calls, probes after 4s.` };
    } else if (pattern === "read_replica") {
      const db = target ? (n?.kind === "db" ? n : null) : this.nodes.find((x) => x.kind === "db");
      if (!db) return { ok: false, reason: "Select an existing database." };
      const count = Math.min(3, Math.max(1, Math.round(value || 1)));
      if (db.replicas >= 3) {
        return { ok: false, reason: "Already at the maximum of 3 read replicas." };
      }
      db.replicas = Math.min(3, db.replicas + count);
      if (this.replicaPct === 0) {
        this.replicaPct = 70;
      }
      this.log(`DEPLOY: ${db.replicas} read replica(s) on ${db.label}, ${this.replicaPct}% of reads routed there`, "ok");
      res = { ok: true, note: `${db.label} now has ${db.replicas} read replica(s).` };
    } else if (pattern === "autoscale") {
      const bad = need();
      if (bad) { return bad; }
      const want = Math.round(value || 0);
      if (want < 1) { return { ok: false, reason: "value must be the desired instance count.", field: "value" }; }
      if (n.kind === "db") { return { ok: false, reason: "The database does not autoscale; use read_replica." }; }
      const next = Math.min(n.max, want);
      this.log(`DEPLOY: ${n.label} scaled ${n.inst} -> ${next} instances`, "ok");
      n.inst = next;
      res = { ok: true, note: next < want ? `Capped at ${n.max} instances.` : `${n.label} runs ${next} instances.` };
    } else if (pattern === "retry_backoff") {
      this.retries = 0.4;
      this.log("DEPLOY: exponential backoff + jitter on client retries (retry storm damped)", "ok");
      res = { ok: true, note: "Clients now retry with backoff and jitter: retry amplification cut from 3x to 1.4x." };
    } else {
      return { ok: false, reason: `Unknown pattern "${pattern}".`, field: "pattern" };
    }
    this.bump();
    return { ...res, version: this.version };
  }

  rebalance({ replicaReadPct }) {
    if (this.locked) return { ok: false, reason: "The architecture is locked." };
    if (!this.nodes.some(n => n.kind === "db" && n.replicas)) {
      return { ok: false, reason: "No read replica exists yet. Deploy read_replica first." };
    }
    if (replicaReadPct < 0 || replicaReadPct > 100) {
      return { ok: false, reason: "replicaReadPct must be 0 to 100.", field: "replicaReadPct" };
    }
    this.replicaPct = replicaReadPct;
    this.log(`ROUTING: ${replicaReadPct}% of DB reads shifted to replicas`, "ok");
    this.bump();
    return { ok: true, replicaReadPct, version: this.version };
  }

  setSla({ p99Ms, errorBudgetPct }) {
    if (this.locked) return;
    if (Number.isFinite(p99Ms)) { this.sla.p99Ms = Math.min(5000, Math.max(20, p99Ms)); }
    if (Number.isFinite(errorBudgetPct)) { this.sla.errorBudgetPct = Math.min(20, Math.max(0.01, errorBudgetPct)); }
    this.bump();
  }

  // ---- lock ----------------------------------------------------------------------
  checkLock() {
    if (this.locked) { return { ok: false, reason: "The blueprint is already locked." }; }
    if (this.sizing().placement?.allPlaced === false) return { ok: false, reason: "Some service copies cannot fit on the VPS fleet. Resolve placement before locking." };
    if (!this.slaOk()) {
      return { ok: false, reason: `The SLA is not met right now (p99 ${this.kpi.p99} ms vs ${this.sla.p99Ms} ms, errors ${this.kpi.err}% vs ${this.sla.errorBudgetPct}%). Fix the bottleneck first.` };
    }
    if (this.okStreak < 3) {
      return { ok: false, reason: "The SLA has not held for 3 simulated seconds yet. Wait for the system to settle." };
    }
    if (this.peakSurvived < this.baseRps * 3) {
      return { ok: false, reason: `The design was never proven under load. Survive a spike of at least ${this.baseRps * 3} req/s first (best so far ${Math.round(this.peakSurvived)}).` };
    }
    return { ok: true };
  }

  lock() {
    const check = this.checkLock();
    if (!check.ok) { return check; }
    this.locked = true;
    this.bump(false);
    this.log("LOCKED: architecture blueprint generated", "ok");
    return { ok: true, ...this.blueprint() };
  }

  blueprint() {
    const real = this.nodes.filter((n) => n.kind !== "source");
    const id = (s) => "n" + this.nodes.findIndex(n => n.id === s);
    const safeLabel = s => s.replace(/[^a-zA-Z0-9 _.-]/gu, c => "#" + c.codePointAt(0) + ";");
    const mm = ["flowchart LR"];
    for (const n of this.nodes) {
      const extra = n.kind === "source" ? "" : (n.technology && n.technology !== "Generic" ? "<br/>" + safeLabel(n.technology) : "") + `<br/>${n.inst}x ${Math.round(n.cap)} rps` + (n.limit ? `<br/>limit ${Math.round(n.limit)}` : "") + (n.cb ? "<br/>circuit breaker" : "") + (n.replicas ? `<br/>${n.replicas} read replicas` : "");
      mm.push(`  ${id(n.id)}["${safeLabel(n.label)}${extra}"]`);
    }
    for (const e of this.edges) {
      mm.push(`  ${id(e.from)} ${this.node(e.to).async ? "-.->" : "-->"} ${id(e.to)}`);
    }
    const yaml = [
      "# Generated by Ghost-Traffic-Twin. Declarative description of the tested topology.",
      "apiVersion: ghost-twin/v1",
      "kind: ArchitectureBlueprint",
      `metadata:\n  topology: ${JSON.stringify(this.presetName)}\n  testedPeakRps: ${Math.round(this.peakSurvived)}`,
      `sla:\n  p99LatencyMs: ${this.sla.p99Ms}\n  errorBudgetPercent: ${this.sla.errorBudgetPct}`,
      `source: ${JSON.stringify(this.nodes.find(n => n.kind === "source").id)}`,
      "services:",
      ...real.map((n) => [
        `  - name: ${JSON.stringify(n.id)}`, `    label: ${JSON.stringify(n.label)}`, `    kind: ${n.kind}`, `    technology: ${JSON.stringify(n.technology ?? "Generic")}`, `    replicas: ${n.inst}`, `    capacityRpsPerReplica: ${Math.round(n.cap)}`,
        n.limit ? `    rateLimitRps: ${Math.round(n.limit)}` : null,
        n.cb ? "    circuitBreaker: { errorThreshold: 0.5, openSeconds: 4, fallback: stale }" : null,
        n.kind === "cache" ? `    expectedHitRatio: ${n.hit}` : null,
        n.replicas ? `    readReplicas: ${n.replicas}\n    replicaReadPercent: ${this.replicaPct}` : null,
      ].filter(Boolean).join("\n")),
      `clientPolicy:\n  retries: ${this.retries <= 0.5 ? "exponential-backoff-with-jitter" : "naive"}`,
      "routes:",
      ...this.edges.map((e) => `  - { from: ${JSON.stringify(e.from)}, to: ${JSON.stringify(e.to)}, weight: ${e.w}${this.node(e.to).async ? ", async: true" : ""} }`),
    ].join("\n");
    return {
      mermaid: mm.join("\n"), yaml, testedPeakRps: Math.round(this.peakSurvived),
      costPerHourUsd: this.sizing().totals.hourlyUsd, p99Ms: this.kpi.p99, errorPct: this.kpi.err,
      sizing: this.sizing(),
    };
  }
}
