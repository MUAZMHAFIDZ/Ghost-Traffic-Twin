import { KINDS, TECHNOLOGIES, validateTopology } from "./topology.js";

const TYPES = {
  source: ["Users", "People or devices sending requests", "●", "#67e8f9"],
  gateway: ["Gateway", "Entry point for incoming requests", "⇥", "#93c5fd"],
  auth: ["Authentication", "Checks user identity", "◆", "#c4b5fd"],
  backend: ["Backend", "Runs application logic", "▣", "#a5b4fc"],
  service: ["Service", "Handles a specific task", "⬡", "#5eead4"],
  db: ["Database", "Stores persistent data", "▤", "#fcd34d"],
  cache: ["Cache", "Returns frequently used data quickly", "ϟ", "#fdba74"],
  queue: ["Queue", "Holds work for later processing", "≡", "#f9a8d4"],
  worker: ["Worker", "Processes background tasks", "⚙", "#86efac"],
};
const clamp = v => Math.max(0, Math.min(1, v));
const $ = id => document.getElementById(id);

// Drafts are independent of the running simulator until Run simulation.
export class TopologyEditor {
  constructor(page) {
    this.page = page;
    this.root = $("topology-editor");
    this.form = this.root.querySelector("form");
    this.fields = this.form.elements;
    this.canvas = page.dom.canvas;
    this.palette = $("editor-palette");
    for (const kind of KINDS) {
      const [name, description, icon, color] = TYPES[kind];
      this.fields.kind.add(new Option(name, kind));
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.kind = kind;
      button.title = description;
      button.setAttribute("aria-pressed", "false");
      const symbol = document.createElement("span");
      symbol.textContent = icon;
      symbol.style.color = color;
      symbol.setAttribute("aria-hidden", "true");
      button.append(symbol, document.createTextNode(name));
      button.addEventListener("click", () => {
        this.placing = kind;
        this.connecting = null;
        this.preview = null;
        this.updateTool();
        this.canvas.focus({ preventScroll: true });
      });
      this.palette.append(button);
    }
    const on = (id, fn) => $(id).addEventListener("click", fn);
    on("edit-topology", () => this.open(false));
    on("empty-topology", () => this.open(true));
    on("editor-cancel", () => this.close());
    on("editor-stop", () => this.stopTool());
    on("editor-delete", () => this.removeSelection());
    on("editor-disconnect", () => this.removeSelection());
    on("editor-connect", () => this.startConnect(this.selected));
    for (const [id, direction] of [["editor-pan-left", -1], ["editor-pan-right", 1]]) {
      on(id, () => this.canvas.parentElement.scrollBy({ left: direction * 220, behavior: "smooth" }));
    }
    this.fields.node.addEventListener("change", () => this.selectNode(this.fields.node.value));
    this.fields.edge.addEventListener("change", () => this.selectEdge(this.fields.edge.value === "" ? null : this.draft.edges[Number(this.fields.edge.value)]));
    this.fields.to.addEventListener("change", () => this.finishConnect(this.fields.to.value));
    this.form.addEventListener("input", e => this.editField(e.target));
    this.form.addEventListener("submit", e => {
      e.preventDefault();
      if (!this.validate()) return;
      const result = this.page.replaceTopology({ expectedVersion: this.version, topology: this.draft }, true);
      if (!result.ok) {
        $("editor-validation").textContent = result.reason;
        return;
      }
      this.close();
    });
    this.canvas.addEventListener("pointerdown", e => this.down(e));
    this.canvas.addEventListener("pointermove", e => this.move(e));
    this.canvas.addEventListener("pointerleave", () => { if (!this.drag) { this.preview = null; this.dirty = true; } });
    this.canvas.addEventListener("dblclick", () => { if (this.draft && this.selected && !this.connecting) this.fields.label.focus(); });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) this.canvas.addEventListener(event, () => { this.drag = null; });
    this.canvas.addEventListener("keydown", e => {
      if (!this.draft) return;
      if (e.key === "Enter" && this.placing) this.place(this.availablePosition());
      else if (e.key === "Delete" || e.key === "Backspace") this.removeSelection();
      else if (e.key === "Escape") this.stopTool();
      else return;
      e.preventDefault();
    });
    this.root.addEventListener("keydown", e => { if (e.key === "Escape" && this.draft) this.stopTool(); });
  }

  open(blank) {
    if (this.page.sim.locked) return;
    this.version = this.page.sim.version;
    this.draft = blank ? { name: "Custom topology", baseRps: 2500, flashRps: 24000, nodes: [], edges: [] } : this.page.sim.topology();
    this.fields.name.value = this.draft.name;
    this.fields.baseline.value = this.draft.baseRps;
    this.fields.peak.value = this.draft.flashRps;
    this.selected = this.selectedEdge = this.placing = this.connecting = this.preview = this.drag = null;
    this.root.hidden = $("editor-tools").hidden = $("draft-metrics").hidden = false;
    $("topology-start").hidden = true;
    this.canvas.classList.add("editing");
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("aria-label", "Topology draft. Choose a service type and click to place, or press Enter. Select services and arrows to edit.");
    this.canvas.closest(".stage").classList.add("drafting");
    $("topology-heading").textContent = "Build your topology";
    $("topology-hint").textContent = "Add services, connect them in the direction requests travel, then run the simulation.";
    this.refresh();
    this.page.syncDom();
    this.page.resize();
  }

  close() {
    if (!this.draft) return;
    this.draft = this.drag = this.preview = null;
    this.root.hidden = $("editor-tools").hidden = $("draft-metrics").hidden = true;
    $("topology-start").hidden = false;
    this.canvas.classList.remove("editing");
    this.canvas.removeAttribute("tabindex");
    this.canvas.setAttribute("aria-label", "Live traffic flowing through the service topology");
    this.canvas.closest(".stage").classList.remove("drafting");
    $("topology-heading").textContent = "Service architecture";
    $("topology-hint").textContent = "Follow requests through your services. Edit the diagram to change the design.";
    this.page.syncDom();
    this.page.resize();
  }

  get node() { return this.draft.nodes.find(n => n.id === this.selected); }
  get edge() { return this.selectedEdge; }

  refresh() {
    const nodes = this.draft.nodes;
    const options = nodes.map(n => new Option(n.label + " (" + n.id + ")", n.id));
    this.fields.node.replaceChildren(new Option("Select service", ""), ...options);
    this.fields.edge.replaceChildren(new Option("Select connection", ""), ...this.draft.edges.map((e, i) => new Option(this.edgeName(e), i)));
    this.fields.node.value = this.selected ?? "";
    this.fields.edge.value = this.edge ? String(this.draft.edges.indexOf(this.edge)) : "";
    $("editor-node").hidden = !this.node;
    $("editor-edge").hidden = !this.edge;
    $("editor-no-selection").hidden = !!(this.node || this.edge);
    if (this.node) {
      const n = this.node;
      for (const [key, value] of Object.entries({ label: n.label, kind: n.kind, cap: n.cap ?? "", inst: n.inst ?? 1, x: n.x, y: n.y })) this.fields[key].value = value;
      this.fields.capacityMode.value = n.cap === undefined ? "automatic" : "ceiling";
      this.describeNode();
    }
    if (this.edge) {
      $("editor-edge-title").textContent = this.edgeName(this.edge);
      this.fields.weight.value = this.edge.w;
    }
    this.updateTool();
    this.validate();
  }

  edgeName(e) {
    const label = id => this.draft.nodes.find(n => n.id === id)?.label || id;
    return label(e.from) + " → " + label(e.to);
  }

  describeNode() {
    const n = this.node;
    $("editor-node-title").textContent = TYPES[n.kind][0];
    $("editor-kind-description").textContent = TYPES[n.kind][1];
    $("editor-capacity").hidden = n.kind === "source";
    this.updateCapacityMode();
    $("editor-technology").hidden = n.kind === "source";
    const options = ["Generic", ...TECHNOLOGIES[n.kind]];
    const technology = n.technology ?? "Generic";
    const custom = !options.includes(technology);
    this.fields.technology.replaceChildren(...options.map(value => new Option(value, value)), new Option("Other / custom", "__custom__"));
    this.fields.technology.value = custom ? "__custom__" : technology;
    $("editor-custom-tech").hidden = !custom || n.kind === "source";
    this.fields.customTechnology.value = custom ? technology : "";
  }

  updateCapacityMode() {
    const limited = this.fields.capacityMode.value === "ceiling";
    $("editor-cap-limit").hidden = !limited;
    this.fields.cap.disabled = !limited;
    this.fields.cap.required = limited;
  }

  selectNode(id) {
    this.selected = id || null;
    this.selectedEdge = this.placing = this.connecting = this.preview = null;
    this.refresh();
  }

  selectEdge(edge) {
    this.selectedEdge = edge;
    this.selected = this.placing = this.connecting = this.preview = null;
    this.refresh();
  }

  editField(field) {
    const key = field.name;
    if (["name", "baseline", "peak"].includes(key)) {
      this.draft[{ name: "name", baseline: "baseRps", peak: "flashRps" }[key]] = key === "name" ? field.value : field.valueAsNumber;
    } else if (this.node && ["label", "kind", "technology", "customTechnology", "capacityMode", "cap", "inst", "x", "y"].includes(key)) {
      const n = this.node;
      if (key === "kind" && n.kind !== field.value) {
        n.kind = field.value;
        n.technology = "Generic";
        delete n.cap;
        if (n.kind !== "source") {
          Object.assign(n, { inst: n.inst ?? 1, base: n.base ?? 10, max: n.kind === "db" ? n.inst ?? 1 : n.max ?? 24, async: n.kind === "worker", hit: n.kind === "cache" ? 0.85 : 0 });
        }
        this.refresh();
      } else if (key === "technology") {
        const custom = field.value === "__custom__";
        n.technology = custom ? "" : field.value;
        delete n.cap;
        this.fields.capacityMode.value = "automatic";
        this.fields.cap.value = "";
        this.updateCapacityMode();
        $("editor-custom-tech").hidden = !custom;
        this.fields.customTechnology.value = "";
      } else if (key === "customTechnology") {
        n.technology = field.value;
        delete n.cap;
        this.fields.capacityMode.value = "automatic";
        this.fields.cap.value = "";
        this.updateCapacityMode();
      } else if (key === "capacityMode") {
        if (field.value === "automatic") delete n.cap;
        else n.cap = this.fields.cap.valueAsNumber;
        this.updateCapacityMode();
      } else if (key === "label") {
        n.label = field.value;
        this.updateTool();
        this.fields.node.selectedOptions[0].textContent = n.label + " (" + n.id + ")";
        [...this.fields.edge.options].slice(1).forEach((option, i) => { option.textContent = this.edgeName(this.draft.edges[i]); });
      } else {
        n[key] = field.valueAsNumber;
        if (key === "inst") n.max = n.kind === "db" ? n.inst : Math.max(n.max || 24, n.inst);
      }
    } else if (this.edge && key === "weight") this.edge.w = field.valueAsNumber;
    this.validate();
  }

  validate() {
    const d = this.draft;
    let result = validateTopology(d);
    if (!d.nodes.some(n => n.kind === "source")) result = { ok: false, reason: "Add Users to define where traffic starts." };
    else if (d.nodes.length < 2) result = { ok: false, reason: "Add at least one service for Users to call." };
    else if (!d.edges.length) result = { ok: false, reason: "Connect Users to a service to create a traffic path." };
    const status = $("editor-validation");
    status.textContent = result.ok ? "✓ Ready to run — all services are connected." : result.reason;
    status.classList.toggle("valid", result.ok);
    this.form.querySelector("[type=submit]").disabled = !result.ok;
    $("editor-count").textContent = d.nodes.length + " services · " + d.edges.length + " links";
    this.dirty = true;
    return result.ok;
  }

  updateTool(error = "") {
    const placing = this.placing;
    const connecting = this.connecting;
    for (const button of this.palette.children) {
      button.setAttribute("aria-pressed", String(button.dataset.kind === placing));
      button.disabled = this.draft.nodes.length >= 40 || (button.dataset.kind === "source" && this.draft.nodes.some(n => n.kind === "source"));
    }
    $("editor-stop").hidden = !placing && !connecting;
    $("editor-target").hidden = !connecting;
    if (connecting) {
      this.fields.to.replaceChildren(new Option("Choose destination", ""), ...this.draft.nodes.filter(n => n.id !== connecting && n.kind !== "source").map(n => new Option(n.label, n.id)));
    }
    $("editor-instruction").textContent = error || (placing ? TYPES[placing][0] + " ? " + TYPES[placing][1] + ". Click the diagram to place (Enter for automatic placement)." : connecting ? "Select the destination for " + this.node.label + ". The arrow shows request direction." : this.node ? "Selected: " + this.node.label + ". Drag to move, click + to connect, or edit in Properties." : this.edge ? "Selected arrow: " + this.edgeName(this.edge) + ". Edit or delete it in Properties." : "Select or drag a service. Click its + port to connect, or select an arrow to edit.");
    this.canvas.dataset.tool = placing ? "place" : connecting ? "connect" : "select";
    this.dirty = true;
  }

  stopTool() {
    this.placing = this.connecting = this.preview = null;
    this.updateTool();
  }

  startConnect(id) {
    this.selected = id;
    this.selectedEdge = this.placing = this.preview = null;
    this.connecting = id;
    this.refresh();
    this.canvas.focus({ preventScroll: true });
  }

  connectionError(from, to) {
    if (!to || from === to) return "Choose a different destination.";
    if (this.draft.nodes.find(n => n.id === to)?.kind === "source") return "Users only send requests; choose a service instead.";
    if (this.draft.edges.some(e => e.from === from && e.to === to)) return "These services are already connected.";
    if (this.draft.edges.length >= 120) return "Maximum 120 connections.";
    const seen = new Set(), pending = [to];
    while (pending.length) {
      const id = pending.pop();
      if (id === from) return "That connection would create a cycle. Choose another destination.";
      if (seen.has(id)) continue;
      seen.add(id);
      for (const e of this.draft.edges) if (e.from === id) pending.push(e.to);
    }
    return "";
  }

  finishConnect(to) {
    if (!this.connecting || !to) return;
    const error = this.connectionError(this.connecting, to);
    if (error) { this.updateTool(error); return; }
    const edge = { from: this.connecting, to, w: 1 };
    this.draft.edges.push(edge);
    this.selectEdge(edge);
  }

  removeSelection() {
    if (this.node) {
      this.draft.nodes = this.draft.nodes.filter(n => n.id !== this.selected);
      this.draft.edges = this.draft.edges.filter(e => e.from !== this.selected && e.to !== this.selected);
    } else if (this.edge) this.draft.edges = this.draft.edges.filter(e => e !== this.edge);
    this.selectNode(null);
    this.canvas.focus({ preventScroll: true });
  }

  availablePosition() {
    for (let y = 0.15; y <= 0.9; y += 0.25) {
      for (let x = 0.05; x <= 1; x += 0.24) {
        if (!this.draft.nodes.some(n => Math.abs(n.x - x) < 0.2 && Math.abs(n.y - y) < 0.16)) return { x, y };
      }
    }
    return { x: 0.5, y: 0.5 };
  }

  place(point) {
    const kind = this.placing;
    if (!kind || this.draft.nodes.length >= 40 || (kind === "source" && this.draft.nodes.some(n => n.kind === "source"))) return;
    let i = 1;
    while (this.draft.nodes.some(n => n.id === "node_" + i)) i++;
    const n = { id: "node_" + i, label: TYPES[kind][0], kind, technology: "Generic", inst: 1, base: 10, ...point };
    this.draft.nodes.push(n);
    this.selectNode(n.id);
  }

  pixel(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  point(p) {
    const { W, H } = this.page;
    const margin = Math.min(72, W / 3);
    return { x: clamp((p.x - margin) / Math.max(1, W - 2 * margin)), y: clamp((p.y - 40) / Math.max(1, H - 80)) };
  }

  width(n) { return n.kind === "source" ? 84 : 112; }
  pos(n) { return this.page.pos({ x: Number.isFinite(n.x) ? clamp(n.x) : 0.5, y: Number.isFinite(n.y) ? clamp(n.y) : 0.5 }); }
  hitNode(p) {
    const nodes = [...this.draft.nodes].reverse();
    return nodes.find(n => {
      const c = this.pos(n);
      return Math.abs(c.x - p.x) <= this.width(n) / 2 && Math.abs(c.y - p.y) <= 27;
    });
  }

  segment(e) {
    const from = this.draft.nodes.find(n => n.id === e.from), to = this.draft.nodes.find(n => n.id === e.to);
    const a = this.pos(from), b = this.pos(to);
    const dx = b.x - a.x, dy = b.y - a.y;
    const inset = n => Math.min(0.5, 1 / Math.max(Math.abs(dx) / (this.width(n) / 2), Math.abs(dy) / 27));
    const start = inset(from), end = inset(to);
    return [{ x: a.x + dx * start, y: a.y + dy * start }, { x: b.x - dx * end, y: b.y - dy * end }];
  }

  hitEdge(p) {
    let closest = null, distance = 12;
    for (const e of this.draft.edges) {
      const [a, b] = this.segment(e);
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1));
      const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
      if (d < distance) { closest = e; distance = d; }
    }
    return closest;
  }

  down(e) {
    if (!this.draft || e.button !== 0) return;
    const p = this.pixel(e);
    this.canvas.focus({ preventScroll: true });
    if (this.placing) { this.place(this.point(p)); return; }
    const n = this.hitNode(p);
    if (this.connecting) { if (n) this.finishConnect(n.id); else this.updateTool("Click a destination service, or cancel the connection."); return; }
    if (this.node) {
      const c = this.pos(this.node);
      if (Math.hypot(p.x - c.x - this.width(this.node) / 2, p.y - c.y) <= 12) { this.startConnect(this.selected); return; }
    }
    if (n) {
      this.selectNode(n.id);
      const c = this.pos(n);
      this.drag = { node: n, dx: p.x - c.x, dy: p.y - c.y };
      this.canvas.setPointerCapture(e.pointerId);
    } else this.selectEdge(this.hitEdge(p));
  }

  move(e) {
    if (!this.draft) return;
    const p = this.pixel(e);
    if (this.drag) {
      const { node, dx, dy } = this.drag;
      Object.assign(node, this.point({ x: p.x - dx, y: p.y - dy }));
      this.fields.x.value = node.x;
      this.fields.y.value = node.y;
      this.validate();
    } else if (this.connecting || this.placing) {
      this.preview = p;
      this.dirty = true;
    }
  }

  arrow(g, a, b, color, dashed = false) {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = color === "#fbbf24" ? 3 : 2;
    g.setLineDash(dashed ? [6, 5] : []);
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.moveTo(b.x, b.y);
    g.lineTo(b.x - 10 * Math.cos(angle - 0.45), b.y - 10 * Math.sin(angle - 0.45));
    g.lineTo(b.x - 10 * Math.cos(angle + 0.45), b.y - 10 * Math.sin(angle + 0.45));
    g.fill();
  }

  render(g) {
    const page = this.page;
    this.dirty = false;
    for (const e of this.draft.edges) this.arrow(g, ...this.segment(e), e === this.edge ? "#fbbf24" : "#8193b8");
    const target = this.preview && this.hitNode(this.preview);
    if (this.connecting && this.preview) {
      const a = this.pos(this.node);
      const invalid = target && this.connectionError(this.connecting, target.id);
      const [start, end] = target && target !== this.node ? this.segment({ from: this.connecting, to: target.id }) : [a, this.preview];
      this.arrow(g, start, end, invalid ? "#fb7185" : "#22d3ee", true);
    }
    if (!this.draft.nodes.length && !this.preview) {
      g.textAlign = "center"; g.fillStyle = "#e6edf7"; g.font = "600 18px system-ui";
      g.fillText("Start with Users", page.W / 2, page.H / 2 - 8);
      g.fillStyle = "#9cacc5"; g.font = "13px system-ui";
      g.fillText("Choose Users above, then click here.", page.W / 2, page.H / 2 + 18);
    }
    for (const n of this.draft.nodes) {
      const { x, y } = this.pos(n), w = this.width(n);
      const [name, , icon, color] = TYPES[n.kind];
      const selected = n.id === this.selected;
      const highlight = this.connecting && target === n;
      g.fillStyle = "#10172b";
      g.strokeStyle = selected ? "#fbbf24" : highlight ? (this.connectionError(this.connecting, n.id) ? "#fb7185" : "#22d3ee") : color;
      g.lineWidth = selected || highlight ? 3 : 1.5;
      page.rr(g, x - w / 2, y - 27, w, 54, 9); g.fill(); g.stroke();
      g.textAlign = "center"; g.fillStyle = "#e6edf7"; g.font = "600 12px system-ui";
      g.fillText(n.label || "Unnamed", x, y - 4, w - 12);
      g.fillStyle = color; g.font = "11px system-ui";
      const technology = n.technology && n.technology !== "Generic" ? n.technology : name;
      g.fillText(icon + " " + technology + (n.kind === "source" ? "" : " · " + n.inst + "×"), x, y + 14, w - 12);
      if (selected && !this.connecting) {
        g.fillStyle = "#fbbf24";
        g.beginPath(); g.arc(x + w / 2, y, 10, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#10172b"; g.font = "bold 15px system-ui"; g.fillText("+", x + w / 2, y + 5);
      }
    }
    if (this.placing && this.preview) {
      const p = this.pos(this.point(this.preview)), w = this.width({ kind: this.placing });
      g.strokeStyle = TYPES[this.placing][3]; g.setLineDash([5, 4]); g.lineWidth = 2;
      page.rr(g, p.x - w / 2, p.y - 27, w, 54, 9); g.stroke(); g.setLineDash([]);
    }
  }
}
