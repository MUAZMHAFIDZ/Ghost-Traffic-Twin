import { KINDS } from "./topology.js";

// Drafts can be incomplete. Only Apply replaces the running, validated simulation.
export class TopologyEditor {
  constructor(page) {
    this.page = page;
    this.root = document.querySelector("#topology-editor");
    this.form = this.root.querySelector("form");
    this.fields = this.form.elements;
    this.status = this.root.querySelector("[role=status]");
    this.canvas = page.dom.canvas;
    for (const kind of KINDS) this.fields.kind.add(new Option(kind, kind));
    const on = (id, fn) => document.querySelector(id).addEventListener("click", fn);
    on("#edit-topology", () => this.open(false));
    on("#empty-topology", () => this.open(true));
    on("#editor-cancel", () => this.close());
    on("#editor-add", () => { this.placing = true; this.message("Click the canvas to place a node."); });
    on("#editor-delete", () => {
      if (!this.selected) return;
      this.draft.nodes = this.draft.nodes.filter(n => n.id !== this.selected);
      this.draft.edges = this.draft.edges.filter(e => e.from !== this.selected && e.to !== this.selected);
      this.selected = null;
      this.refresh();
    });
    on("#editor-connect", () => {
      const from = this.fields.from.value, to = this.fields.to.value, w = this.fields.weight.valueAsNumber;
      if (!from || !to || from === to || !Number.isFinite(w) || w < 0.01 || w > 1) return this.message("Choose distinct endpoints and a weight from 0.01 to 1.");
      const edge = this.draft.edges.find(e => e.from === from && e.to === to);
      if (edge) edge.w = w;
      else this.draft.edges.push({ from, to, w });
      this.refresh();
    });
    on("#editor-disconnect", () => {
      this.draft.edges = this.draft.edges.filter(e => e.from !== this.fields.from.value || e.to !== this.fields.to.value);
      this.refresh();
    });
    this.fields.edge.addEventListener("change", () => {
      const e = this.draft.edges[Number(this.fields.edge.value)];
      if (!e) return;
      this.fields.from.value = e.from;
      this.fields.to.value = e.to;
      this.fields.weight.value = e.w;
    });
    this.fields.node.addEventListener("change", () => this.select(this.fields.node.value));
    this.fields.kind.addEventListener("change", () => this.toggleCapacity());
    on("#editor-update", () => this.updateNode());
    this.form.addEventListener("submit", e => {
      e.preventDefault();
      if (this.selected && !this.updateNode()) return;
      Object.assign(this.draft, { name: this.fields.name.value, baseRps: this.fields.baseline.valueAsNumber, flashRps: this.fields.peak.valueAsNumber });
      const result = this.page.replaceTopology({ expectedVersion: this.version, topology: this.draft }, true);
      if (!result.ok) return this.message(result.reason);
      this.close();
    });
    this.canvas.addEventListener("pointerdown", e => this.down(e));
    this.canvas.addEventListener("pointermove", e => this.move(e));
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) this.canvas.addEventListener(event, () => { this.drag = null; });
  }

  message(text) { this.status.textContent = text; }
  open(blank) {
    if (this.page.sim.locked) return;
    if (this.draft && !confirm("Discard the current topology draft?")) return;
    this.version = this.page.sim.version;
    this.draft = blank ? { name: "Custom topology", baseRps: 2500, flashRps: 24000, nodes: [], edges: [] } : this.page.sim.topology();
    this.fields.name.value = this.draft.name;
    this.fields.baseline.value = this.draft.baseRps;
    this.fields.peak.value = this.draft.flashRps;
    this.selected = null;
    this.placing = false;
    this.root.hidden = false;
    this.canvas.classList.add("editing");
    this.refresh();
    this.page.syncDom();
    this.message("Add or select nodes on the canvas. Apply to start the new simulation and reset test results. Metrics show the running simulation until Apply.");
  }
  close() {
    this.draft = null;
    this.drag = null;
    this.root.hidden = true;
    this.canvas.classList.remove("editing");
    this.page.syncDom();
  }
  refresh() {
    const options = this.draft.nodes.map(n => [n.id, n.label + " (" + n.id + ")"]);
    for (const field of ["node", "from", "to"]) {
      const select = this.fields[field], value = select.value;
      select.replaceChildren(new Option("Select node", ""), ...options.map(([id, label]) => new Option(label, id)));
      select.value = options.some(([id]) => id === value) ? value : "";
    }
    this.fields.edge.replaceChildren(new Option("Select connection", ""), ...this.draft.edges.map((e, i) => new Option(e.from + " → " + e.to + " (" + e.w + ")", i)));
    this.select(this.selected);
  }
  select(id) {
    const n = this.draft.nodes.find(n => n.id === id);
    this.selected = n?.id ?? null;
    this.fields.node.value = this.selected ?? "";
    this.fields.label.value = n?.label ?? "";
    this.fields.kind.value = n?.kind ?? "service";
    this.fields.cap.value = n?.cap ?? 2000;
    this.fields.inst.value = n?.inst ?? 1;
    this.fields.x.value = n?.x ?? 0.5;
    this.fields.y.value = n?.y ?? 0.5;
    this.toggleCapacity();
  }
  toggleCapacity() {
    const source = this.fields.kind.value === "source";
    this.fields.cap.disabled = source;
    this.fields.inst.disabled = source;
  }
  updateNode() {
    const n = this.draft.nodes.find(n => n.id === this.selected);
    if (!n) return false;
    const { label, kind, cap, inst, x, y } = this.fields;
    if (!label.value.trim() || ![x, y].every(f => f.checkValidity()) || (kind.value !== "source" && ![cap, inst].every(f => f.checkValidity()))) {
      this.message("Enter a name, valid position, capacity and instance count.");
      return false;
    }
    const changedKind = n.kind !== kind.value;
    Object.assign(n, { label: label.value.trim(), kind: kind.value, x: x.valueAsNumber, y: y.valueAsNumber });
    if (n.kind !== "source") {
      Object.assign(n, { cap: cap.valueAsNumber, inst: inst.valueAsNumber, max: n.kind === "db" ? inst.valueAsNumber : Math.max(n.max || 24, inst.valueAsNumber), base: n.base ?? 10 });
      if (changedKind) { n.async = n.kind === "worker"; n.hit = n.kind === "cache" ? 0.85 : 0; }
    }
    this.refresh();
    return true;
  }
  point(e) {
    const r = this.canvas.getBoundingClientRect();
    const clamp = v => Math.max(0, Math.min(1, v));
    const margin = Math.min(72, r.width / 3);
    return { x: clamp((e.clientX - r.left - margin) / Math.max(1, r.width - 2 * margin)), y: clamp((e.clientY - r.top - 40) / Math.max(1, r.height - 80)) };
  }
  down(e) {
    if (!this.draft) return;
    const point = this.point(e);
    if (this.placing) {
      if (this.draft.nodes.length >= 40) return this.message("Maximum 40 nodes.");
      let i = 1;
      while (this.draft.nodes.some(n => n.id === "node_" + i)) i++;
      const source = !this.draft.nodes.some(n => n.kind === "source");
      const n = { id: "node_" + i, label: source ? "Users" : "Service " + i, kind: source ? "source" : "service", cap: 2000, inst: 1, base: 10, ...point };
      this.draft.nodes.push(n);
      this.selected = n.id;
      this.placing = false;
      this.refresh();
      this.message("Edit the selected node or add another.");
      return;
    }
    const r = this.canvas.getBoundingClientRect();
    const n = [...this.draft.nodes].reverse().find(n => {
      const p = this.page.pos(n);
      return Math.abs(p.x - (e.clientX - r.left)) <= 69 && Math.abs(p.y - (e.clientY - r.top)) <= 27;
    });
    if (!n) return;
    this.select(n.id);
    this.drag = n;
    this.canvas.setPointerCapture(e.pointerId);
  }
  move(e) {
    if (!this.drag) return;
    Object.assign(this.drag, this.point(e));
    this.fields.x.value = this.drag.x;
    this.fields.y.value = this.drag.y;
  }
  render(g) {
    const page = this.page;
    for (const e of this.draft.edges) {
      const a = page.pos(this.draft.nodes.find(n => n.id === e.from));
      const b = page.pos(this.draft.nodes.find(n => n.id === e.to));
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const end = { x: b.x - Math.cos(angle) * Math.min(72, length / 2), y: b.y - Math.sin(angle) * Math.min(30, length / 2) };
      g.strokeStyle = "#8193b8"; g.fillStyle = "#8193b8"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(end.x, end.y); g.stroke();
      g.beginPath(); g.moveTo(end.x, end.y); g.lineTo(end.x - 10 * Math.cos(angle - 0.4), end.y - 10 * Math.sin(angle - 0.4)); g.lineTo(end.x - 10 * Math.cos(angle + 0.4), end.y - 10 * Math.sin(angle + 0.4)); g.fill();
    }
    for (const n of this.draft.nodes) {
      const { x, y } = page.pos(n);
      g.fillStyle = "#0d1020"; g.strokeStyle = n.id === this.selected ? "#fbbf24" : "#22d3ee";
      g.lineWidth = 2; page.rr(g, x - 69, y - 27, 138, 54, 12); g.fill(); g.stroke();
      g.textAlign = "center"; g.fillStyle = "#e6edf7"; g.font = "600 12px system-ui"; g.fillText(n.label, x, y - 4, 126);
      g.fillStyle = "#9cacc5"; g.font = "11px system-ui"; g.fillText(n.kind + (n.kind === "source" ? "" : " · " + n.inst + "x"), x, y + 13, 126);
    }
  }
}
