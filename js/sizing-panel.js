import { PRICING_FIELDS, PROFILE_BOUNDS, RESOURCE_KEYS, capacityEstimate, recommendVps } from "./sizing.js";
import { VPS_FIELDS } from "./placement.js";

const number = value => value.toLocaleString("en-US", { maximumFractionDigits: 3 });
const usd = value => value.toLocaleString("en-US", { style: "currency", currency: "USD" });
const hostSpecFields = VPS_FIELDS.filter(([key]) => key !== "count");

function inputNumber(name, value, min, max, step = "any") {
  const input = document.createElement("input");
  Object.assign(input, { type: "number", name, value, min, max, step, required: true });
  input.setAttribute("aria-label", name);
  return input;
}

function tableRows(table, rows) {
  table.replaceChildren(...rows.map(values => {
    const row = document.createElement("tr");
    for (const value of values) {
      const cell = document.createElement("td");
      cell.append(value);
      row.append(cell);
    }
    return row;
  }));
}

function fields(form, container, definitions) {
  for (const [key, label, min, max, step] of definitions) {
    const wrapper = document.createElement("label");
    wrapper.append(label, inputNumber(key, "", min, max, step));
    form.querySelector(container).append(wrapper);
  }
}

export class SizingPanel {
  constructor(page) {
    this.page = page;
    this.root = document.querySelector("#sizing");
    this.find = id => this.root.querySelector(id);
    this.vpsForm = this.find("#vps-form");
    this.form = this.find("#sizing-pricing");
    this.budgetForm = document.querySelector("#quick-budget");
    this.exampleBudget = this.budgetForm.querySelector("#use-example-budget");
    this.budgetForm.addEventListener("submit", event => {
      event.preventDefault();
      const budget = Number(this.budgetForm.elements.budget.value);
      if (this.applyPricing({ budget })) {
        this.page.manualBudget = budget;
        this.render();
      }
    });
    this.exampleBudget.addEventListener("click", () => {
      const suggested = this.page.exampleBudget();
      if (suggested == null) return;
      this.applyPricing({ budget: suggested });
      this.page.manualBudget = null;
      this.render();
    });
    this.servicesForm = this.find("#service-allocation");
    this.hostForm = this.find("#vps-overrides");
    this.hostDialog = this.find("#host-edit-dialog");
    this.serviceDialog = this.find("#service-edit-dialog");
    this.serviceEditor = this.find("#service-edit-form");
    this.serviceEditor.addEventListener("input", () => this.previewServiceCapacity());
    this.find("#service-edit-cancel").addEventListener("click", () => this.serviceDialog.close());
    this.find("#recommendation-settings").addEventListener("click", () => this.find("#edit-fleet").click());
    this.serviceEditor.addEventListener("submit", event => {
      event.preventDefault();
      const sim = page.sim;
      const before = page.sizingSnapshot("Before service change");
      before.previousDeploymentPricing = sim.pricing;
      const form = this.serviceEditor.elements;
      const result = page.editor?.draft || page.autoFixRunning || this.vpsPending || page.uiActionPending
        ? { ok: false, reason: "Finish the current simulation action first." }
        : sim.configureService({ expectedVersion: this.editingService.version, target: this.editingService.id,
          cap: form.capacityMode.value === "ceiling" ? Number(form.cap.value) : undefined, instances: Number(form.inst.value),
          resources: RESOURCE_KEYS.map(key => Number(form[key].value)) });
      if (!result.ok) {
        this.find("#service-edit-feedback").textContent = result.reason;
        return;
      }
      page.sizingBefore = before;
      this.serviceDialog.close();
      page.runUiAction(async () => {
        await page.settle(14);
        return result;
      }, "Service settings saved. Check placement and performance at the current load.");
      page.syncDom();
    });
    fields(this.vpsForm, "#vps-fields", VPS_FIELDS);
    fields(this.form, ".sizing-fields", PRICING_FIELDS);
    fields(this.hostForm, "#host-edit-fields", hostSpecFields);
    this.vpsForm.addEventListener("submit", event => {
      event.preventDefault();
      const vps = Object.fromEntries(VPS_FIELDS.map(([key]) => [key, Number(this.vpsForm.elements[key].value)]));
      this.applyVps({ expectedVersion: page.sim.version, vps });
    });
    this.form.addEventListener("submit", event => {
      event.preventDefault();
      this.applyPricing(Object.fromEntries(PRICING_FIELDS.map(([key]) => [key, Number(this.form.elements[key].value)])));
    });
    this.servicesForm.addEventListener("submit", event => {
      event.preventDefault();
      const allocations = {}, assignments = {};
      for (const service of page.sim.sizing().services) {
        allocations[service.id] = RESOURCE_KEYS.map(key => Number(this.servicesForm.elements[`${service.id}-${key}`].value));
        for (let copy = 1; copy <= service.instances + service.readReplicas; copy++) {
          const key = `${service.id}:${copy}`;
          const host = this.servicesForm.elements[key].value;
          if (host) assignments[key] = host;
        }
      }
      this.applyPricing({ allocations, assignments });
    });
    this.hostForm.addEventListener("submit", event => {
      event.preventDefault();
      const spec = Object.fromEntries(hostSpecFields.map(([key]) => [key, Number(this.hostForm.elements[key].value)]));
      this.saveHost(spec);
    });
    this.find("#host-use-default").addEventListener("click", () => this.saveHost());
    this.find("#host-edit-cancel").addEventListener("click", () => this.hostDialog.close());
    this.find("#edit-fleet").addEventListener("click", () => {
      const settings = this.find("#deployment-settings");
      settings.open = true;
      settings.scrollIntoView({ block: "start" });
      this.vpsForm.elements.count.focus({ preventScroll: true });
    });
    this.find("#sizing-defaults").addEventListener("click", () => {
      this.lastServiceKey = null;
      this.applyPricing({ allocations: {}, assignments: {} });
    });
    this.find("#sizing-test").addEventListener("click", () => {
      this.trials = page.sim.savingsTrials();
      this.render();
    });
    this.find("#vps-reduction-apply").addEventListener("click", () => {
      if (this.trials?.vpsReduction?.qualifies) {
        this.applyVps({ expectedVersion: this.trials.version, vps: this.trials.vpsReduction.vps, requireSavings: true });
      }
    });
  }

  editService(id) {
    const sim = this.page.sim;
    const service = sim.sizing().services.find(row => row.id === id);
    if (!service || sim.locked || this.page.editor?.draft || this.page.autoFixRunning || this.page.uiActionPending || this.vpsPending) return;
    this.editingService = { id, version: sim.version };
    this.find("#service-edit-title").textContent = `Edit ${service.label} · ${service.technology}`;
    this.find("#service-edit-feedback").textContent = "";
    const form = this.serviceEditor.elements;
    form.capacityMode.value = service.capacityModel.mode;
    form.cap.value = service.requestedRpsPerInstance ?? (service.capacityRpsPerInstance || "");
    form.inst.value = service.instances;
    for (const key of RESOURCE_KEYS) form[key].value = service.perCopy[key];
    this.previewServiceCapacity();
    this.serviceDialog.showModal();
  }

  previewServiceCapacity() {
    const node = this.page.sim.node(this.editingService?.id);
    const output = this.find("#service-capacity-preview");
    const form = this.serviceEditor.elements;
    const limited = form.capacityMode.value === "ceiling";
    this.find("#service-cap-limit").hidden = !limited;
    form.cap.disabled = !limited;
    form.cap.required = limited;
    if (!node || !this.serviceEditor.checkValidity()) {
      output.classList.remove("capacity-warning");
      output.textContent = "Enter valid capacity and resource values to preview throughput.";
      return;
    }
    const resources = Object.fromEntries(RESOURCE_KEYS.map(key => [key, Number(form[key].value)]));
    const model = capacityEstimate(node.kind, limited ? Number(form.cap.value) : undefined, resources, node.base, node.technology);
    output.classList.toggle("capacity-warning", !model.modeledRps || (limited && model.requestedRps > model.resourceLimitRps));
    output.textContent = `Modeled capacity: ${number(model.modeledRps)} RPS/copy × ${form.inst.value} copies = ${number(model.modeledRps * Number(form.inst.value))} RPS before placement. CPU limit: ${number(model.cpuRps)}; RAM limit: ${number(model.memoryRps)} RPS/copy. Limiting factor: ${model.limitingFactor}. `;
    output.textContent += `Profile: ${model.workloadProfile}. Assumes ${model.cpuMs} ms CPU/operation, ${model.residentGiB} GiB resident memory, ${model.inflightKiB} KiB per active operation for at least ${model.residenceMs} ms.`;
    if (limited && model.requestedRps > model.resourceLimitRps) output.textContent += " Configured ceiling exceeds resources; only the modeled capacity is simulated.";
    if (!model.modeledRps) output.textContent += " Insufficient resources to run this service.";
  }

  renderServiceCards(services) {
    const sim = this.page.sim;
    this.find("#service-cards").replaceChildren(...services.map(service => {
      const node = sim.node(service.id);
      const running = sim.availableCopies(node);
      const card = document.createElement("article");
      const title = document.createElement("strong");
      title.textContent = service.label;
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";
      edit.setAttribute("aria-label", `Edit service ${service.label}`);
      edit.addEventListener("click", () => this.editService(service.id));
      const throughput = document.createElement("p");
      throughput.textContent = `${number(service.capacityRpsPerInstance)} RPS/copy · ${service.instances} ${service.instances === 1 ? "copy" : "copies"}${service.readReplicas ? ` + ${service.readReplicas} read replica${service.readReplicas === 1 ? "" : "s"}` : ""}`;
      const model = service.capacityModel;
      const profile = document.createElement("small");
      profile.textContent = `${service.technology} · ${model.mode === "automatic" ? "Automatic" : `Ceiling ${number(model.requestedRps)} RPS/copy`} · ${model.limitingFactor === "target" ? "Workload-limited" : `${model.limitingFactor}-limited`}`;
      if (model.mode === "ceiling" && model.requestedRps > model.resourceLimitRps) {
        profile.textContent += " (ceiling exceeds resources)";
        profile.classList.add("capacity-warning");
      }
      const capacity = document.createElement("p");
      capacity.textContent = `Theoretical: ${number(sim.theoreticalCapacity(node))} RPS · Effective: ${number(sim.capacity(node))} RPS`;
      const availability = document.createElement("small");
      availability.textContent = `${running.instances}/${service.instances} instances running${service.readReplicas ? ` · ${running.readReplicas}/${service.readReplicas} read replicas running (simulated read boost)` : ""}${node.slow > 1 ? ` · ${node.slow}× slower` : ""}`;
      const resources = document.createElement("small");
      resources.textContent = `${number(service.perCopy.vcpu)} vCPU · ${number(service.perCopy.ramGiB)} GiB RAM · ${number(service.perCopy.storageGiB)} GiB storage / copy`;
      card.append(title, edit, profile, throughput, capacity, availability, resources);
      return card;
    }));
  }

  editHost(id) {
    const sim = this.page.sim;
    this.editingHost = { id, version: sim.version };
    this.find("#host-edit-title").textContent = `Edit ${id.toUpperCase()}`;
    const spec = { ...sim.pricing.vps, ...sim.pricing.hostOverrides?.[id] };
    for (const [key] of hostSpecFields) this.hostForm.elements[key].value = spec[key];
    this.find("#host-use-default").disabled = !sim.pricing.hostOverrides?.[id];
    this.hostDialog.showModal();
  }

  saveHost(spec) {
    this.hostDialog.close();
    const sim = this.page.sim;
    const { id, version } = this.editingHost;
    if (sim.version !== version || sim.locked) {
      this.find("#vps-feedback").textContent = "The deployment changed. Reopen the server editor and try again.";
      return;
    }
    const hostOverrides = { ...sim.pricing.hostOverrides };
    if (spec) hostOverrides[id] = spec;
    else delete hostOverrides[id];
    this.applyPricing({ hostOverrides });
  }

  applyPricing(changes) {
    const sim = this.page.sim;
    const before = this.page.sizingSnapshot("Before planning change");
    before.previousDeploymentPricing = sim.pricing;
    if (sim.setPricing({ ...sim.pricing, ...changes })) {
      if (changes.budget != null && changes.budget !== before.previousDeploymentPricing.budget) this.page.manualBudget = changes.budget;
      this.page.sizingBefore = before;
      this.page.syncDom();
      this.render();
      this.find("#vps-feedback").textContent = "Settings saved. Check the updated server placement and traffic test.";
      return true;
    } else {
      this.find("#vps-feedback").textContent = "Settings could not be applied. Check the values and try again.";
      return false;
    }
  }

  async applyVps(args) {
    const feedback = this.find("#vps-feedback");
    this.vpsPending = true;
    feedback.textContent = "Settling simulation with the requested deployment...";
    this.render();
    try {
      const result = await this.page.configureVps(args);
      feedback.textContent = result.ok ? `Deployment updated. p99 ${result.after.endToEnd.p99Ms} ms, errors ${result.after.endToEnd.errorPct}%.` : result.reason;
    } catch (error) {
      feedback.textContent = "Deployment could not be updated: " + error.message;
    } finally {
      this.vpsPending = false;
      this.render();
    }
  }

  render() {
    const { sim } = this.page;
    const estimate = sim.sizing();
    const { totals, budget, services, placement } = estimate;
    const vpsKey = JSON.stringify(sim.pricing.vps);
    if (vpsKey !== this.lastVpsKey) {
      this.lastVpsKey = vpsKey;
      for (const [key] of VPS_FIELDS) this.vpsForm.elements[key].value = sim.pricing.vps[key];
    }
    const priceKey = JSON.stringify(PRICING_FIELDS.map(([key]) => sim.pricing[key]));
    if (priceKey !== this.lastPriceKey) {
      this.lastPriceKey = priceKey;
      for (const [key] of PRICING_FIELDS) this.form.elements[key].value = sim.pricing[key];
      this.budgetForm.elements.budget.value = sim.pricing.budget;
    }
    const controlsDisabled = sim.locked || !!this.page.editor?.draft || !!this.page.autoFixRunning || !!this.vpsPending || !!this.page.uiActionPending;
    for (const control of this.budgetForm.elements) control.disabled = controlsDisabled;
    this.exampleBudget.hidden = this.page.manualBudget == null || this.page.exampleBudget() == null;
    if (estimate !== this.lastEstimate) {
      this.lastEstimate = estimate;
      this.find("#sizing-monthly").textContent = usd(totals.monthlyUsd) + "/mo";
      this.find("#sizing-resources").textContent = `${number(totals.vcpu)} vCPU / ${number(totals.ramGiB)} GiB RAM / ${number(totals.storageGiB)} GiB disk`;
      const indicator = this.find("#sizing-budget");
      indicator.textContent = `${budget.withinBudget ? "Within budget" : "Over budget"} · ${usd(Math.abs(budget.remainingUsd))} ${budget.withinBudget ? "remaining" : "over"}`;
      indicator.classList.toggle("over", !budget.withinBudget);
      this.find("#sizing-breakdown").textContent = `${number(totals.networkMbps)} Mbps outbound at ${number(estimate.workload.scenarioOfferedRps)} RPS; ${number(totals.networkGB)} GB/month at ${number(sim.pricing.averageRps)} average RPS. Bandwidth overages excluded.`;
      this.find("#sizing-assumptions").replaceChildren(...estimate.assumptions.map(text => {
        const li = document.createElement("li"); li.textContent = text; return li;
      }));
      this.renderPlacement(placement);
      const serviceKey = JSON.stringify([services, placement.count, sim.pricing.assignments]);
      if (serviceKey !== this.lastServiceKey) {
        this.lastServiceKey = serviceKey;
        this.renderServices(services, placement);
      }
      const capacityKey = JSON.stringify([serviceKey, services.map(service => {
        const node = sim.node(service.id);
        return [sim.availableCopies(node), sim.capacity(node), sim.theoreticalCapacity(node), node.slow];
      })]);
      if (capacityKey !== this.lastCapacityKey) {
        this.lastCapacityKey = capacityKey;
        this.renderServiceCards(services);
      }
    }
    const proposed = this.page.capacityRecommendation?.version === sim.version
      ? this.page.capacityRecommendation.estimate
      : this.page.scalePreview?.version === sim.version ? this.page.scalePreview.estimate : null;
    const recommendationEstimate = !placement.allPlaced ? estimate : proposed;
    const recommendation = this.find("#vps-recommendation");
    recommendation.hidden = !recommendationEstimate;
    if (recommendationEstimate && this.lastRecommendationEstimate !== recommendationEstimate) {
      this.lastRecommendationEstimate = recommendationEstimate;
      const plan = recommendVps(recommendationEstimate);
      const changed = recommendationEstimate.services.filter(service => {
        const current = services.find(row => row.id === service.id);
        return !current || current.instances !== service.instances || current.readReplicas !== service.readReplicas;
      });
      const proposedText = proposed && placement.allPlaced
        ? "For proposed capacity (" + changed.map(service => `${service.label}: ${service.instances} ${service.instances === 1 ? "copy" : "copies"}${service.readReplicas ? ` + ${service.readReplicas} read replica${service.readReplicas === 1 ? "" : "s"}` : ""}`).join(", ") + "): " : "";
      this.find("#vps-recommendation-text").textContent = plan
        ? `${proposedText}${plan.vps.count} × ${plan.vps.vcpu} vCPU / ${plan.vps.ramGiB} GiB RAM / ${plan.vps.storageGiB} GiB storage, ${usd(plan.vps.monthlyUsd)} per VPS, ${usd(plan.totalUsd)}/mo total. ${plan.totalUsd > budget.targetUsd ? "Over" : "Within"} budget. All requested copies fit with ${plan.vps.reservePct}% system reserve in this placement trial. Use these fleet specs (including any custom server overrides), then retest traffic.`
        : "No listed uniform fleet fits these reservations and pinned copies. Review pins, per-copy resource requirements or custom VPS sizes.";
    }
    this.find("#recommendation-settings").disabled = controlsDisabled;
    for (const fieldset of this.root.querySelectorAll("fieldset")) fieldset.disabled = controlsDisabled;
    this.find("#edit-fleet").disabled = controlsDisabled;
    for (const button of this.find("#vps-hosts").querySelectorAll("button")) button.disabled = controlsDisabled;
    for (const button of this.find("#service-cards").querySelectorAll("button")) button.disabled = controlsDisabled;
    const comparison = this.page.sizingComparison();
    const box = this.find("#sizing-comparison");
    box.hidden = !comparison;
    if (comparison) {
      const { before, after } = comparison;
      const rows = [
        ["Monthly bill", usd(before.totals.monthlyUsd), usd(after.totals.monthlyUsd)],
        ...[["vCPU", "vcpu"], ["RAM GiB", "ramGiB"], ["Disk GiB", "storageGiB"]].map(([label, key]) => [label, number(before.totals[key]), number(after.totals[key])]),
        ["Offered RPS", number(before.metrics.offeredRps), number(after.metrics.offeredRps)],
        ["p99 (ms)", String(before.metrics.p99Ms), String(after.metrics.p99Ms)],
        ["Errors (%)", String(before.metrics.errorPct), String(after.metrics.errorPct)],
        ["SLA", before.metrics.slaMet ? "Met" : "Breached", after.metrics.slaMet ? "Met" : "Breached"],
      ];
      const key = JSON.stringify(rows);
      if (key !== this.lastComparison) {
        this.lastComparison = key;
        tableRows(box.querySelector("tbody"), rows);
      }
      box.querySelector("summary").textContent = `${comparison.label} · monthly change ${usd(after.totals.monthlyUsd - before.totals.monthlyUsd)}`;
    }
    if (this.trials?.version !== sim.version) this.trials = null;
    this.find("#sizing-trials").hidden = !this.trials;
    const trial = this.trials?.vpsReduction;
    const apply = this.find("#vps-reduction-apply");
    apply.hidden = !trial?.qualifies;
    apply.disabled = controlsDisabled || !trial?.qualifies;
    if (this.trials) this.find("#vps-reduction").textContent = trial
      ? `${trial.vps.count} VPS: ${usd(trial.result.monthlyUsd)}/mo, savings ${usd(trial.savingsUsd)}, p99 ${trial.result.p99Ms} ms, errors ${trial.result.errorPct}%, placement ${trial.result.allPlaced ? "fits" : "incomplete"}, ${trial.qualifies ? "qualifies" : "unqualified"}. VPS-1 outage errors ${trial.outageBefore.errorPct}% → ${trial.outageAfter.errorPct}%.`
      : "One VPS is already the minimum, or a VPS is offline. Reducing service copies alone does not reduce the bill.";
    this.find("#sizing-test").disabled = controlsDisabled;
  }

  renderServices(services, placement) {
    const assignments = this.page.sim.pricing.assignments || {};
    tableRows(this.find("#sizing-services"), services.map(service => {
      const copies = service.instances + service.readReplicas;
      const inputs = RESOURCE_KEYS.map((key, i) => inputNumber(`${service.id}-${key}`, service.perCopy[key], ...PROFILE_BOUNDS[i]));
      const selectors = document.createElement("div");
      selectors.className = "copy-placement";
      for (let copy = 1; copy <= copies; copy++) {
        const key = `${service.id}:${copy}`;
        const select = document.createElement("select");
        select.name = key;
        select.setAttribute("aria-label", `${service.label} copy ${copy} host`);
        select.add(new Option("Auto", ""));
        for (const host of placement.hosts) select.add(new Option(host.id, host.id));
        const pinned = assignments[key];
        if (pinned && !placement.hosts.some(host => host.id === pinned)) select.add(new Option(`${pinned} (removed)`, pinned));
        select.value = pinned || "";
        const label = document.createElement("label");
        label.append(`#${copy}${copy > service.instances ? " read" : ""} `, select);
        selectors.append(label);
      }
      return [service.label, String(copies), ...inputs, selectors];
    }));
  }

  renderPlacement(placement) {
    const { hosts, unplaced } = placement;
    const summary = this.find("#vps-summary");
    summary.textContent = `${hosts.filter(host => host.up).length}/${hosts.length} VPS online · ${unplaced.length ? `${unplaced.length} copies cannot fit` : "All copies fit"}`;
    summary.classList.toggle("placement-warning", !!unplaced.length || hosts.some(host => !host.up));
    const order = new Map(this.page.sim.nodes.map((node, index) => [node.id, index]));
    this.find("#vps-hosts").replaceChildren(...hosts.map(host => {
      const card = document.createElement("article");
      card.className = "host-card";
      card.classList.toggle("offline", !host.up);
      const heading = document.createElement("div");
      heading.className = "host-heading";
      const name = document.createElement("strong");
      name.textContent = host.id.toUpperCase();
      const state = document.createElement("span");
      state.className = "host-state";
      state.textContent = host.up ? "Online" : "Offline";
      const price = document.createElement("span");
      price.className = "host-price";
      price.textContent = usd(host.monthlyUsd) + "/mo";
      heading.append(name, state, price);
      card.append(heading);
      const labels = ["CPU (vCPU)", "RAM (GiB)", "Storage (GiB)"];
      for (const [i, key] of RESOURCE_KEYS.entries()) {
        const resource = document.createElement("div");
        resource.className = "host-resource";
        const title = document.createElement("div");
        title.className = "resource-title";
        const label = document.createElement("span");
        label.textContent = labels[i] + " / " + number(host.capacity[key]) + " total";
        const remaining = document.createElement("strong");
        remaining.textContent = number(host.remaining[key]) + " free";
        title.append(label, remaining);
        const bar = document.createElement("div");
        bar.className = "resource-bar";
        bar.setAttribute("role", "img");
        bar.setAttribute("aria-label", number(host.used[key]) + " used, " + number(host.reserved[key]) + " system reserve, " + number(host.remaining[key]) + " available");
        for (const [className, value] of [["allocated", host.used[key]], ["reserved", host.reserved[key]]]) {
          const segment = document.createElement("span");
          segment.className = className;
          segment.style.width = (value / host.capacity[key] * 100) + "%";
          bar.append(segment);
        }
        const detail = document.createElement("small");
        detail.textContent = number(host.used[key]) + " reserved for services, " + number(host.reserved[key]) + " system";
        resource.append(title, bar, detail);
        card.append(resource);
      }
      const serviceHeading = document.createElement("h4");
      serviceHeading.textContent = "Services on this VPS";
      const list = document.createElement("ul");
      list.className = "host-services";
      const groups = new Map();
      const copies = [...host.allocations].sort((a, b) => order.get(a.serviceId) - order.get(b.serviceId) || a.copy - b.copy);
      for (const copy of copies) {
        if (!groups.has(copy.serviceId)) groups.set(copy.serviceId, []);
        groups.get(copy.serviceId).push(copy);
      }
      for (const group of groups.values()) {
        const copy = group[0];
        const count = group.length;
        const replicas = group.filter(item => item.replica).length;
        const item = document.createElement("li");
        const label = document.createElement("strong");
        label.textContent = copy.label + " (" + count + (count === 1 ? " copy" : " copies") + (replicas ? ", " + replicas + " read" : "") + ")";
        label.title = group.map(entry => "#" + entry.copy + (entry.replica ? " (read)" : "")).join(", ");
        const resources = document.createElement("small");
        resources.textContent = number(count * copy.demand.vcpu) + " vCPU / " + number(count * copy.demand.ramGiB) + " GiB RAM / " + number(count * copy.demand.storageGiB) + " GiB disk";
        item.append(label, resources);
        list.append(item);
      }
      if (!host.allocations.length) {
        const item = document.createElement("li");
        item.textContent = "No services placed";
        list.append(item);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = host.up ? "" : "primary";
      button.textContent = host.up ? "Test server outage" : "Restore server";
      button.setAttribute("aria-label", (host.up ? "Fail VPS " : "Restore VPS ") + host.id);
      button.addEventListener("click", () => this.page.runUiAction(() => this.page.injectChaos({ kind: host.up ? "kill_host" : "restore_host", target: host.id }), host.up ? "VPS failure simulated." : "VPS restored."));
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit server";
      edit.setAttribute("aria-label", `Edit server ${host.id}`);
      edit.addEventListener("click", () => this.editHost(host.id));
      const actions = document.createElement("div");
      actions.className = "btns";
      heading.append(edit);
      actions.append(button);
      card.append(serviceHeading, list, actions);
      return card;
    }));
    this.find("#vps-unplaced").textContent = unplaced.length
      ? `Unplaced: ${unplaced.map(copy => `${copy.label} #${copy.copy}`).join(", ")}. These copies provide no simulated capacity.` : "";
  }
}
