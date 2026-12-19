// Page script: owns the simulation, draws the live topology canvas, and exposes App.page,
// which both the page's buttons and the agents' website_* actions call.
import { Sim, PRESETS } from "./js/sim.js";
import { TopologyEditor } from "./js/topology-editor.js";
import { estimateSizing } from "./js/sizing.js";
import { SizingPanel } from "./js/sizing-panel.js";

const COLORS = { ok: "#22d3ee", warn: "#fbbf24", crit: "#fb7185", down: "#64748b", ink: "#e6edf7", mute: "#9cacc5", panel: "#0d1020" };

class Page {
  constructor() {
    this.sim = new Sim();
    this.particles = [];
    this.spawnAcc = {};
    this.speed = 1;
    this.ff = 0;
    this.ffResolvers = [];
    this.dom = null;
    this.lastFrame = 0;
    this.lastRender = 0;
    this.lastMetricsRender = 0;
    this.canvasVisible = true;
    this.blueprintText = "";
  }

  // ---------- state for agents ----------
  getState() {
    return this.sim.readQueueDepth();
  }

  fastForward(seconds) {
    this.sim.warm(seconds);
  }

  /** Let the simulation run `seconds` of simulated time (about 10x real time on screen). */
  settle(seconds) {
    if (typeof document === "undefined" || document.hidden || !this.dom) {
      this.sim.warm(seconds);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.ff += seconds;
      const finish = () => { clearTimeout(timer); resolve(); };
      this.ffResolvers.push(finish);
      const timer = setTimeout(() => {
        if (this.ff > 0) {
          this.sim.warm(this.ff);
          this.ff = 0;
          this.ffResolvers.splice(0).forEach((r) => r());
        }
      }, 6000);
    });
  }

  metricsAfter() {
    const s = this.sim;
    return { p99Ms: s.kpi.p99, errorPct: s.kpi.err, goodRps: s.kpi.good, offeredRps: Math.round(s.rps), slaMet: s.slaOk(), costPerHourUsd: s.sizing().totals.hourlyUsd, version: s.version,
      p99TargetMs: s.sla.p99Ms, errorBudgetPct: s.sla.errorBudgetPct };
  }

  sizingSnapshot(label) {
    return { label, nodes: this.sim.nodes.map(({ id, label, kind, technology, cap, inst, replicas }) =>
      ({ id, label, kind, technology, cap, inst, replicas })), metrics: this.metricsAfter() };
  }

  sizingComparison() {
    const baseline = this.sizingBefore;
    if (!baseline) return null;
    if (baseline.pricing !== this.sim.pricing) {
      baseline.pricing = this.sim.pricing;
      const pricing = baseline.previousDeploymentPricing || baseline.pricing;
      baseline.totals = estimateSizing(baseline.nodes, pricing, [], baseline.metrics.offeredRps).totals;
    }
    return { label: baseline.label, before: { totals: baseline.totals, metrics: { ...baseline.metrics, costPerHourUsd: baseline.totals.hourlyUsd } },
      after: { totals: this.sim.sizing().totals, metrics: this.metricsAfter() } };
  }

  async injectChaos(args) {
    if (this.editor?.draft) return { ok: false, reason: "Apply or cancel the topology draft first." };
    const r = this.sim.chaos(args);
    if (!r.ok) { return r; }
    this.syncDom();
    await this.settle(args.kind === "traffic_spike" ? 8 : 5);
    this.render();
    return { ...r, after: this.getState() };
  }

  async configureVps(args) {
    if (this.editor?.draft || this.autoFixRunning) return { ok: false, reason: "Finish the draft or Auto-fix first." };
    const before = this.sizingSnapshot("Before deployment change");
    before.previousDeploymentPricing = this.sim.pricing;
    const result = this.sim.configureVps(args);
    if (!result.ok) return result;
    this.sizingBefore = before;
    this.syncDom();
    await this.settle(14);
    this.render();
    return { ...result, after: this.getState(), sizing: this.sim.sizing(), interrupted: this.sim.version !== result.version };
  }

  async deploy(args) {
    if (this.editor?.draft) return { ok: false, reason: "Apply or cancel the topology draft first." };
    const before = this.sizingSnapshot("Before " + args.pattern.replaceAll("_", " "));
    const r = this.sim.deploy(args);
    if (!r.ok) { return r; }
    this.sizingBefore = before;
    this.particles = []; this.spawnAcc = {};
    this.syncDom();
    await this.settle(14);
    this.render();
    return { ...r, after: this.getState() };
  }

  async applyBudgetPlan(args) {
    if (this.editor?.draft || this.autoFixRunning) return { ok: false, reason: "Finish the draft or Auto-fix before applying the plan." };
    const before = this.sizingSnapshot("Before budget optimization");
    const result = this.sim.applyBudgetPlan(args);
    if (!result.ok) return result;
    this.sizingBefore = before;
    this.particles = []; this.spawnAcc = {};
    this.syncDom();
    await this.settle(20);
    this.render();
    return { ...result, after: this.getState(), sizing: this.sim.sizing(),
      interrupted: this.sim.version !== result.version };
  }

  async rebalance(args) {
    if (this.editor?.draft) return { ok: false, reason: "Apply or cancel the topology draft first." };
    const before = this.sizingSnapshot("Before routing change");
    const r = this.sim.rebalance(args);
    if (!r.ok) { return r; }
    this.sizingBefore = before;
    await this.settle(10);
    this.render();
    return { ...r, after: this.metricsAfter() };
  }

  checkLock() {
    if (this.editor?.draft) return { ok: false, reason: "Apply or cancel the topology draft first." };
    return this.sim.checkLock();
  }

  lockBlueprint(args) {
    if (this.editor?.draft) return { ok: false, reason: "Apply or cancel the topology draft first." };
    if (args && args.expectedVersion != null && args.expectedVersion !== this.sim.version) {
      return { ok: false, reason: `The topology changed (version ${this.sim.version}, you had ${args.expectedVersion}). Read it again.` };
    }
    const r = this.sim.lock();
    if (!r.ok) { return r; }
    const md = `# Ghost-Traffic-Twin blueprint\n\nTested peak: **${r.testedPeakRps.toLocaleString()} req/s** · p99 **${r.p99Ms} ms** · errors **${r.errorPct}%** · estimated **$${r.costPerHourUsd.toFixed(2)}/h** · **$${r.sizing.totals.monthlyUsd.toFixed(2)}/mo**\n\n## Diagram\n\n\`\`\`mermaid\n${r.mermaid}\n\`\`\`\n\n## Declarative config\n\n\`\`\`yaml\n${r.yaml}\n\`\`\`\n`;
    this.blueprintText = md + "\n## Infrastructure sizing and cost (illustrative USD)\n\n"
      + "The VPS specifications, service reservations, traffic assumptions and budget are included below.\n\n"
      + "```json\n" + JSON.stringify(r.sizing, null, 2) + "\n```\n";
    this.download("ghost-twin-blueprint.md", this.blueprintText);
    this.syncDom();
    return { ok: true, testedPeakRps: r.testedPeakRps, p99Ms: r.p99Ms, errorPct: r.errorPct, costPerHourUsd: r.costPerHourUsd,
      costPerMonthUsd: r.sizing.totals.monthlyUsd, resources: r.sizing.totals, budget: r.sizing.budget,
      downloaded: "ghost-twin-blueprint.md", mermaid: r.mermaid };
  }

  download(name, text) {
    if (typeof document === "undefined") { return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  }

  replaceTopology(args, manual = false) {
    if (this.editor?.draft && !manual) return { ok: false, reason: "Finish or cancel the manual topology draft first." };
    const before = this.sizingSnapshot("Before topology replacement");
    const r = this.sim.replaceTopology(args);
    if (!r.ok) return r;
    this.sizingBefore = before;
    this.clearVisualState();
    this.syncDom();
    this.render();
    return { ...r, after: this.getState(), architecture: this.sim.topology() };
  }

  clearVisualState() {
    this.ff = 0;
    this.ffResolvers.splice(0).forEach(resolve => resolve());
    this.particles = [];
    this.spawnAcc = {};
    this.sp = [];
    this.blueprintText = "";
    this.latestUiAction = null;
    this.uiActionPending = false;
    if (this.dom) {
      document.querySelector("#twin-comparison").hidden = true;
      document.querySelector("#action-feedback").hidden = true;
    }
  }

  loadPreset(id) {
    this.sizingBefore = this.sizingSnapshot("Before template / reset");
    this.editor?.close();
    this.sim.load(id);
    this.clearVisualState();
    this.syncDom();
    this.render();
  }

  // ---------- UI ----------
  async runUiAction(action, successMessage) {
    const feedback = document.querySelector("#action-feedback");
    const request = Symbol();
    this.latestUiAction = request;
    this.uiActionPending = true;
    feedback.hidden = false;
    document.querySelector("#b-lock").disabled = true;
    feedback.textContent = "Running local simulation...";
    feedback.classList.remove("error");
    try {
      const result = await action();
      if (this.latestUiAction !== request) return;
      feedback.textContent = result.ok ? successMessage : result.reason;
      feedback.classList.toggle("error", !result.ok);
    } catch (error) {
      if (this.latestUiAction !== request) return;
      feedback.textContent = "Action could not complete: " + error.message;
      feedback.classList.add("error");
    } finally {
      if (this.latestUiAction === request) this.uiActionPending = false;
    }
  }

  mount() {
    const $ = (s) => document.querySelector(s);
    this.dom = { canvas: $("#twin-canvas"), spark: $("#twin-spark"), log: $("#twin-log"), kpis: $("#twin-kpis"), preset: $("#twin-preset") };
    this.ctx = this.dom.canvas.getContext("2d");
    this.sctx = this.dom.spark.getContext("2d");
    const on = (sel, fn) => $(sel).addEventListener("click", fn);
    on("#b-flash", () => this.runUiAction(() => this.injectChaos({ kind: "traffic_spike" }), "Peak traffic test applied."));
    on("#b-ddos", () => this.runUiAction(() => this.injectChaos({ kind: "traffic_spike", rps: Math.min(200000, this.sim.flashRps * 2) }), "Double-peak test applied."));
    on("#b-steady", () => this.runUiAction(() => this.injectChaos({ kind: "steady" }), "Normal traffic restored."));
    on("#b-killcache", () => {
      const node = this.sim.nodes.find(n => n.kind === "cache") || this.sim.nodes.find(n => n.kind === "db");
      if (node) this.runUiAction(() => this.injectChaos({ kind: node.up ? "kill_node" : "restore_node", target: node.id }), node.up ? node.label + " failure simulated." : node.label + " restored.");
    });
    on("#b-fix", () => this.autoFix());
    on("#b-lock", () => {
      const r = this.lockBlueprint();
      if (r.ok) document.querySelector("#twin-lock").scrollIntoView({ block: "start" });
      if (!r.ok) { document.querySelector("#action-feedback").hidden = false; document.querySelector("#action-feedback").textContent = r.reason; this.sim.log(`Lock refused: ${r.reason}`, "warn"); }
    });
    on("#b-reset", () => this.loadPreset(this.sim.preset));
    on("#b-download", () => this.download("ghost-twin-blueprint.md", this.blueprintText));
    this.dom.preset.innerHTML = Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join("");
    this.editor = new TopologyEditor(this);
    this.sizingPanel = new SizingPanel(this);
    this.dom.preset.addEventListener("change", (e) => this.loadPreset(e.target.value));
    for (const [selector, key] of [["#sla-p99", "p99Ms"], ["#sla-err", "errorBudgetPct"]]) {
      $(selector).addEventListener("change", event => {
        if (event.target.reportValidity()) this.sim.setSla({ [key]: Number(event.target.value) });
      });
    }
    $("#load-rps").addEventListener("change", (e) => {
      if (e.target.reportValidity()) this.runUiAction(() => this.injectChaos({ kind: "traffic_spike", rps: +e.target.value }), "Custom traffic applied.");
    });
    window.addEventListener("resize", () => this.resize());
    this.canvasObserver = new IntersectionObserver(([entry]) => {
      this.canvasVisible = entry.isIntersecting;
      if (!this.canvasVisible) {
        this.particles = [];
        this.sp = [];
        this.spawnAcc = {};
      }
    });
    this.canvasObserver.observe(this.dom.canvas);
    this.resize();
    this.syncDom();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** A fixed playbook, for visitors without an LLM key: the same methods the agents call. */
  async autoFix() {
    const s = this.sim;
    if (s.locked || this.editor?.draft || this.autoFixRunning) return;
    this.autoFixRunning = true;
    const before = this.metricsAfter();
    this.sizingBefore = this.sizingSnapshot("Before Auto-fix");
    const result = document.querySelector("#twin-comparison");
    result.hidden = false;
    result.textContent = "Running the deterministic resilience playbook…";
    let steps = ["custom", "small"].includes(s.preset) ? [
      { pattern: "retry_backoff" },
    ] : [
      { pattern: "redis_cache" }, { pattern: "retry_backoff" },
      { pattern: "rate_limiter", target: "gateway", value: Math.round(s.targetRps * 1.3) },
      { pattern: "autoscale", target: "gateway", value: 9 }, { pattern: "autoscale", target: "auth", value: 10 },
      { pattern: "autoscale", target: "catalog", value: 10 }, { pattern: "autoscale", target: "checkout", value: 10 },
      { pattern: "autoscale", target: "worker", value: 12 },
      { pattern: "circuit_breaker", target: "db" }, { pattern: "read_replica", value: 1 },
    ];
    if (s.slaOk() && s.sizing().placement.allPlaced) steps = [];
    const probe = Object.assign(Object.create(Sim.prototype), structuredClone(s));
    for (const step of steps) probe.deploy(step);
    if (!probe.sizing().placement.allPlaced) steps = [{ pattern: "retry_backoff" }];
    try {
      let version = s.version;
      for (const st of steps) {
        if (s.version !== version || s.locked || this.editor?.draft) { result.textContent = "Auto-fix stopped because the topology changed."; return; }
        s.deploy(st);
        version = s.version;
        this.syncDom();
        await this.settle(2);
      }
      // On a fixed VPS fleet, only increase a service if the new reservations fit
      // and the isolated trial improves the measured SLA. No unbounded scale-out.
      if (s.pricing.vps) {
        for (let attempt = 0; attempt < 4 && !s.slaOk(); attempt++) {
          if (s.version !== version || s.locked || this.editor?.draft) break;
          const baseline = s.scalingProbe();
          const candidate = s.nodes.filter(n => n.kind !== "source" && n.kind !== "db" && s.isUp(n) && n.inst < n.max)
            .sort((a, b) => b.util - a.util)[0];
          if (!candidate) break;
          const trial = s.scalingProbe([{ target: candidate.id, instances: candidate.inst + 1 }]);
          if (!trial.allPlaced || !(trial.stableSla || trial.errorPct < baseline.errorPct || trial.errorPct === baseline.errorPct && trial.p99Ms < baseline.p99Ms)) break;
          s.deploy({ pattern: "autoscale", target: candidate.id, value: candidate.inst + 1 });
          version = s.version;
          await this.settle(14);
        }
      }
      await this.settle(14);
      if (s.version !== version || this.editor?.draft) { result.textContent = "Auto-fix stopped because the topology changed."; return; }
      const after = this.metricsAfter();
      result.textContent = `Auto-fix: p99 ${before.p99Ms} → ${after.p99Ms} ms · errors ${before.errorPct}% → ${after.errorPct}% · SLA ${after.slaMet ? "met" : "breached"}.`;
    } finally {
      this.autoFixRunning = false;
    }
  }

  syncDom() {
    if (!this.dom) return;
    const s = this.sim;
    if (s.custom && !this.dom.preset.querySelector('option[value="custom"]')) this.dom.preset.add(new Option("Custom topology", "custom"));
    this.dom.preset.value = s.preset;
    const small = String(s.preset === "small");
    if (this.dom.canvas.dataset.small !== small) {
      this.dom.canvas.dataset.small = small;
      this.resize();
    }
    const drafting = !!this.editor?.draft;
    this.dom.preset.disabled = drafting;
    document.querySelector("#b-reset").disabled = drafting;
    document.querySelector("#topology-mode").textContent = drafting ? "Draft (not running)" : s.locked ? "Blueprint locked" : "Simulation running";
    document.querySelector("#edit-topology").disabled = s.locked;
    document.querySelector("#empty-topology").disabled = s.locked;
    const chaosNode = s.nodes.find(n => n.kind === "cache") || s.nodes.find(n => n.kind === "db");
    document.querySelector("#b-killcache").textContent = chaosNode ? `${chaosNode.up ? "Fail" : "Restore"} ${chaosNode.label}` : "Fail service";
    document.querySelector("#b-killcache").disabled = s.locked || !s.nodes.some(n => n.kind === "db" || n.kind === "cache");
    document.querySelector("#peak-load").textContent = s.flashRps.toLocaleString() + " requests/sec";
    document.querySelector("#surge-load").textContent = Math.min(200000, s.flashRps * 2).toLocaleString() + " requests/sec";
    document.querySelector("#b-steady").textContent = "Normal / " + s.baseRps.toLocaleString() + "/s";
    if (!drafting) document.querySelector("#topology-heading").textContent = s.presetName;
    document.querySelector("#load-rps").value = s.targetRps;
    document.querySelector("#sla-p99").value = s.sla.p99Ms;
    document.querySelector("#sla-err").value = s.sla.errorBudgetPct;
    document.querySelector("#sla-p99").disabled = s.locked;
    document.querySelector("#sla-err").disabled = s.locked;
    for (const id of ["b-flash", "b-ddos", "b-steady", "b-fix", "load-rps", "sla-p99", "sla-err"]) document.getElementById(id).disabled = s.locked || !!this.editor?.draft;
    document.querySelector("#b-lock").disabled = !this.checkLock().ok || this.ff > 0 || !!this.autoFixRunning || !!this.uiActionPending;
    if (this.editor?.draft) document.querySelector("#b-killcache").disabled = true;
    document.querySelector("#twin-lock").hidden = !s.locked;
    if (s.locked) {
      document.querySelector("#twin-lock pre").textContent = this.blueprintText;
    }
  }

  resize() {
    const c = this.dom.canvas;
    const r = c.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.round(r.width * d), height = Math.round(r.height * d);
    if (c.width !== width || c.height !== height || this.W !== r.width || this.H !== r.height) {
      c.width = width;
      c.height = height;
      this.ctx.setTransform(d, 0, 0, d, 0, 0);
      this.W = r.width;
      this.H = r.height;
      if (this.editor?.draft) this.editor.dirty = true;
    }
    document.querySelector(".canvas-pan").hidden = r.width <= c.parentElement.clientWidth;
    const sp = this.dom.spark;
    const sr = sp.getBoundingClientRect();
    const sparkWidth = Math.round(sr.width * d), sparkHeight = Math.round(sr.height * d);
    if (sp.width !== sparkWidth || sp.height !== sparkHeight || this.SW !== sr.width || this.SH !== sr.height) {
      sp.width = sparkWidth;
      sp.height = sparkHeight;
      this.sctx.setTransform(d, 0, 0, d, 0, 0);
      this.SW = sr.width;
      this.SH = sr.height;
      this.lastSparkSample = null;
    }
  }

  pos(n) {
    const margin = this.editor?.draft || this.sim.preset === "custom" ? Math.min(72, this.W / 3) : 40;
    return { x: margin + n.x * (this.W - 2 * margin), y: 40 + n.y * (this.H - 80) };
  }

  frame(ts) {
    const dtReal = Math.min(0.1, (ts - this.lastFrame) / 1000 || 0.016);
    this.lastFrame = ts;
    let simDt = dtReal * this.speed;
    if (this.ff > 0) {
      simDt = Math.min(this.ff, dtReal * 12);
      this.ff -= simDt;
      if (this.ff <= 0.001) {
        this.ff = 0;
        this.ffResolvers.splice(0).forEach((r) => r());
      }
    }
    if (!this.sim.locked || this.ff > 0) {
      for (let a = simDt; a > 0; a -= 0.1) { this.sim.step(Math.min(0.1, a)); }
    }
    if (this.canvasVisible && (!this.editor?.draft || this.editor.dirty) && ts - this.lastRender >= 1000 / 30 - 1) {
      if (!this.editor?.draft) this.stepParticles(Math.min(0.1, (ts - this.lastRender) / 1000), this.ff > 0 ? 6 : 1);
      this.renderTopology();
      this.lastRender = ts;
    }
    if (ts - this.lastMetricsRender >= 200) {
      this.renderKpis();
      this.renderSpark();
      this.sizingPanel.render();
      this.lastMetricsRender = ts;
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  edgePoint(e, u) {
    const a = this.pos(this.sim.node(e.from)), b = this.pos(this.sim.node(e.to));
    const dx = Math.max(40, (b.x - a.x) * 0.5);
    const c1 = { x: a.x + dx, y: a.y }, c2 = { x: b.x - dx, y: b.y };
    const k = 1 - u;
    return {
      x: k * k * k * a.x + 3 * k * k * u * c1.x + 3 * k * u * u * c2.x + u * u * u * b.x,
      y: k * k * k * a.y + 3 * k * k * u * c1.y + 3 * k * u * u * c2.y + u * u * u * b.y,
    };
  }

  stepParticles(dt, mult) {
    const s = this.sim;
    for (const e of s.edges) {
      const key = `${e.from}>${e.to}`;
      const child = s.node(e.to);
      const rate = Math.min(24, 3 + Math.log10(1 + e.flow) * 5) * mult;
      this.spawnAcc[key] = Math.min(2, (this.spawnAcc[key] || 0) + rate * dt);
      while (this.spawnAcc[key] >= 1 && this.particles.length < 400) {
        this.spawnAcc[key] -= 1;
        const bad = child.own > 0.05 && Math.random() < Math.min(1, child.own * 1.2);
        const crawl = Math.min(1, Math.max(0.25, 1.2 - child.util * 0.6));
        this.particles.push({ e, u: 0, v: (0.35 + Math.random() * 0.25) * crawl, bad });
      }
    }
    this.particles = this.particles.filter((p) => {
      p.u += p.v * dt * Math.min(mult, 3);
      if (p.u >= 1) {
        if (p.bad) { this.sparks(p); }
        return false;
      }
      if (p.bad && p.u > 0.82 + (p.v * 0.1)) { this.sparks(p); return false; }
      return true;
    });
    this.sp = (this.sp || []).filter((q) => (q.life -= dt) > 0);
    this.sp.forEach((q) => { q.x += q.vx * dt; q.y += q.vy * dt; });
  }

  sparks(p) {
    this.sp = this.sp || [];
    const pt = this.edgePoint(p.e, Math.min(0.95, p.u));
    for (let i = 0; i < 2 && this.sp.length < 300; i++) {
      this.sp.push({ x: pt.x, y: pt.y, vx: (Math.random() - 0.5) * 60, vy: -Math.random() * 50, life: 0.5 });
    }
  }

  render() {
    if (!this.ctx) return;
    if (this.canvasVisible) this.renderTopology();
    this.renderKpis();
    this.renderSpark();
  }

  renderTopology() {
    const g = this.ctx, s = this.sim;
    if (!g) { return; }
    g.clearRect(0, 0, this.W, this.H);
    if (this.editor?.draft) { this.editor.render(g); return; }
    // edges
    for (const e of s.edges) {
      const child = s.node(e.to);
      const hot = child.own > 0.05;
      g.beginPath();
      const a = this.pos(s.node(e.from)), b = this.pos(child);
      const dx = Math.max(40, (b.x - a.x) * 0.5);
      g.moveTo(a.x, a.y);
      g.bezierCurveTo(a.x + dx, a.y, b.x - dx, b.y, b.x, b.y);
      g.strokeStyle = hot ? "rgba(244,63,94,.45)" : "rgba(130,160,220,.22)";
      g.lineWidth = 1.4;
      g.setLineDash(child.async ? [5, 5] : []);
      g.stroke();
      g.setLineDash([]);
    }
    // particles
    for (const color of [COLORS.crit, COLORS.ok, COLORS.mute]) {
      g.beginPath();
      g.fillStyle = color;
      for (const p of this.particles) {
        if ((p.bad ? COLORS.crit : p.e.flow > 0 ? COLORS.ok : COLORS.mute) !== color) continue;
        const pt = this.edgePoint(p.e, p.u), radius = p.bad ? 2.6 : 2.2;
        g.moveTo(pt.x + radius, pt.y);
        g.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      }
      g.fill();
    }
    (this.sp || []).forEach((q) => { g.fillStyle = `rgba(244,63,94,${Math.max(0, q.life * 2)})`; g.fillRect(q.x, q.y, 2, 2); });
    // nodes
    for (const n of s.nodes) {
      const { x, y } = this.pos(n);
      const w = n.kind === "source" ? 76 : 138, h = 54;
      const st = s.status(n);
      const col = COLORS[st];
      g.save();
      g.fillStyle = COLORS.panel; g.strokeStyle = col; g.lineWidth = st === "ok" ? 1.2 : 2;
      this.rr(g, x - w / 2, y - h / 2, w, h, 12); g.fill(); g.stroke();
      g.restore();
      g.fillStyle = COLORS.ink; g.font = "600 12px system-ui"; g.textAlign = "center";
      const showTechnology = n.kind !== "source" && n.technology && n.technology !== "Generic";
      g.fillText(n.label, x, y - (showTechnology ? 13 : 9), w - 12);
      g.fillStyle = COLORS.mute; g.font = "10px ui-monospace, monospace";
      if (n.kind === "source") {
        g.fillText(`${Math.round(s.rps).toLocaleString()} rps`, x, y + 8);
      } else {
        if (showTechnology) {
          g.font = "10px system-ui";
          g.fillText(n.technology, x, y - 1, w - 12);
          g.font = "10px ui-monospace, monospace";
        }
        const copies = this.sim.pricing.vps ? `${this.sim.availableCopies(n).instances}/${n.inst}` : n.inst;
        const tag = !this.sim.isUp(n) ? "DOWN" : `${copies} / ${Math.round(Math.min(n.util, 9.99) * 100)}% · ${Math.round(n.p99)}ms`;
        g.fillText(tag, x, y + (showTechnology ? 11 : 6), w - 12);
        const barY = y + (showTechnology ? 18 : 15);
        g.fillStyle = "rgba(255,255,255,.08)"; g.fillRect(x - w / 2 + 12, barY, w - 24, 4);
        g.fillStyle = col; g.fillRect(x - w / 2 + 12, barY, (w - 24) * Math.min(1, n.util), 4);
        const badges = [n.cb ? (n.cb === "open" ? "⚡OPEN" : n.cb === "half" ? "⚡HALF" : "⚡CB") : "", n.limit ? "⛨RL" : "", n.replicas ? `⎘${n.replicas}` : ""].filter(Boolean).join(" ");
        if (badges) { g.fillStyle = n.cb === "open" ? COLORS.crit : "#a78bfa"; g.fillText(badges, x, y - h / 2 - 5); }
        const dots = Math.min(14, Math.round(Math.log10(1 + n.q) * 3.4));
        for (let i = 0; i < dots; i++) {
          g.fillStyle = COLORS.crit; g.beginPath(); g.arc(x - w / 2 + 6 + (i % 7) * 5, y + h / 2 + 8 + Math.floor(i / 7) * 5, 1.8, 0, 7); g.fill();
        }
      }
    }
  }

  rr(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  renderKpis() {
    const k = this.sim.kpi, sla = this.sim.sla, ok = this.sim.slaOk();
    const cell = (label, val, bad, detail = "") => `<div class="kpi ${bad ? "bad" : ""}"><span>${label}</span><b>${val}</b><small>${detail}</small></div>`;
    const kpis =
      cell("Incoming traffic", k.rps.toLocaleString() + "/s", false, "Requests per second") +
      cell("Successful traffic", k.good.toLocaleString() + "/s", false, "Requests served") +
      cell("Response time (p99)", k.p99 + " ms", k.p99 > sla.p99Ms, "Target: " + sla.p99Ms + " ms") +
      cell("Failed requests", k.err + "%", k.err > sla.errorBudgetPct, "Limit: " + sla.errorBudgetPct + "%");
    const status = document.querySelector("#test-status");
    const statusText = this.editor?.draft ? "Draft open" : this.sim.locked ? "Locked" : this.autoFixRunning ? "Repairing..." : (this.ff > 0 || this.uiActionPending) ? "Settling..." : ok ? "Targets met" : "Targets breached";
    if (status.textContent !== statusText) status.textContent = statusText;
    status.classList.toggle("negative", !ok);
    if (this.lastKpis !== kpis) {
      this.dom.kpis.innerHTML = kpis;
      this.lastKpis = kpis;
    }
    const scenario = this.sim.targetRps === this.sim.baseRps && this.sim.scenario === "steady" ? "Normal traffic"
      : this.sim.targetRps === this.sim.flashRps ? "Peak traffic"
      : this.sim.targetRps === Math.min(200000, this.sim.flashRps * 2) ? "Double peak" : "Custom traffic";
    const scenarioText = document.querySelector("#scenario-state");
    const description = scenario + " / " + this.sim.targetRps.toLocaleString() + " requests per second";
    if (scenarioText.textContent !== description) scenarioText.textContent = description;
    const nodes = this.sim.nodes.filter(n => n.kind !== "source");
    const offline = nodes.filter(n => !this.sim.isUp(n));
    const busiest = nodes.reduce((a, b) => !a || b.util > a.util ? b : a, null);
    const placement = this.sim.sizing().placement;
    let insight = "Services are handling the current load. Run a peak or failure test to find limits.";
    if (!placement.allPlaced) insight = placement.unplaced.length + " service copies cannot fit. Adjust VPS capacity or service reservations in Deployment.";
    else if (offline.length) insight = offline.map(n => n.label).join(", ") + " unavailable. Restore the failed server or service to recover.";
    else if (busiest && (!ok || busiest.util > 0.8)) insight = busiest.label + " is the busiest service at " + Math.round(busiest.util * 100) + "% of simulated request capacity. " + (ok ? "Performance targets still hold." : "Try Auto-fix or ask the AI architect for a fitting repair.");
    const insightText = document.querySelector("#bottleneck-text");
    if (insightText.textContent !== insight) insightText.textContent = insight;
    document.querySelector("#bottleneck-panel").classList.toggle("negative", !ok || !placement.allPlaced);
    const lockCheck = this.checkLock();
    let exportStatus = lockCheck.reason;
    if (this.sim.locked) exportStatus = "Blueprint exported. Reset to make changes.";
    else if (this.ff > 0 || this.autoFixRunning || this.uiActionPending) exportStatus = "Wait for the current test to finish.";
    else if (lockCheck.ok) exportStatus = "Passed the required load test. Lock the design and download Markdown.";
    else if (lockCheck.reason.startsWith("The design was never proven")) exportStatus = "Pass a load test of at least " + (this.sim.baseRps * 3).toLocaleString() + " requests/sec to export.";
    else if (lockCheck.reason.startsWith("The SLA is not met")) exportStatus = "Meet both performance targets before exporting.";
    else if (lockCheck.reason.startsWith("The SLA has not held")) exportStatus = "Wait for three simulated seconds of stable performance.";
    const exportText = document.querySelector("#export-status");
    if (exportText.textContent !== exportStatus) exportText.textContent = exportStatus;
    document.querySelector("#b-lock").disabled = !lockCheck.ok || this.ff > 0 || !!this.autoFixRunning || !!this.uiActionPending;
    const events = this.sim.events.slice(-9).reverse();
    const key = JSON.stringify(events);
    if (this.lastLog !== key) {
      this.dom.log.replaceChildren(...events.map(e => {
        const li = document.createElement("li");
        li.className = e.level;
        const time = document.createElement("i");
        time.textContent = e.t + "s";
        li.append(time, document.createTextNode(e.msg));
        return li;
      }));
      document.querySelector("#activity-latest").textContent = events[0]?.msg || "No changes yet";
      this.lastLog = key;
    }
  }

  renderSpark() {
    const g = this.sctx, h = this.sim.history, W = this.SW, H = this.SH;
    const sample = h.at(-1), sla = this.sim.sla.p99Ms;
    if (sample === this.lastSparkSample && sla === this.lastSparkSla) return;
    this.lastSparkSample = sample;
    this.lastSparkSla = sla;
    g.clearRect(0, 0, W, H);
    if (h.length < 2) { return; }
    const max = Math.max(this.sim.sla.p99Ms * 3, ...h.map((p) => p.p99));
    const y = (v) => H - 6 - (Math.min(v, max) / max) * (H - 12);
    g.strokeStyle = "rgba(251,191,36,.6)"; g.setLineDash([4, 4]); g.beginPath();
    g.moveTo(0, y(this.sim.sla.p99Ms)); g.lineTo(W, y(this.sim.sla.p99Ms)); g.stroke(); g.setLineDash([]);
    const grad = g.createLinearGradient(0, 0, W, 0); grad.addColorStop(0, "#22d3ee"); grad.addColorStop(1, "#e879f9");
    g.strokeStyle = grad; g.lineWidth = 2; g.beginPath();
    h.forEach((p, i) => { const px = (i / (h.length - 1)) * W; i ? g.lineTo(px, y(p.p99)) : g.moveTo(px, y(p.p99)); });
    g.stroke();
    g.fillStyle = COLORS.mute; g.font = "10px ui-monospace, monospace"; g.fillText(`p99 (ms) · SLA ${this.sim.sla.p99Ms}`, 6, 11);
  }
}

export class App {
  static page = new Page();
}

if (typeof window !== "undefined") {
  App.page.mount();
}
