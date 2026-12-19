import { PRICING_FIELDS, PROFILE_BOUNDS, RESOURCE_KEYS } from "./sizing.js";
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
    this.servicesForm = this.find("#service-allocation");
    this.hostForm = this.find("#vps-overrides");
    fields(this.vpsForm, "#vps-fields", VPS_FIELDS);
    fields(this.form, ".sizing-fields", PRICING_FIELDS);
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
      const hostOverrides = {};
      for (const host of page.sim.sizing().placement.hosts) {
        if (this.hostForm.elements[`${host.id}-override`].checked) {
          hostOverrides[host.id] = Object.fromEntries(hostSpecFields.map(([key]) =>
            [key, Number(this.hostForm.elements[`${host.id}-${key}`].value)]));
        }
      }
      this.applyPricing({ hostOverrides });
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

  applyPricing(changes) {
    const sim = this.page.sim;
    const before = this.page.sizingSnapshot("Before planning change");
    before.previousDeploymentPricing = sim.pricing;
    if (sim.setPricing({ ...sim.pricing, ...changes })) {
      this.page.sizingBefore = before;
      this.page.syncDom();
      this.render();
      this.find("#vps-feedback").textContent = "Settings saved. Check the updated server placement and traffic test.";
    } else {
      this.find("#vps-feedback").textContent = "Settings could not be applied. Check the values and try again.";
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
    }
    const controlsDisabled = sim.locked || !!this.page.editor?.draft || !!this.page.autoFixRunning || !!this.vpsPending;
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
      const hostKey = JSON.stringify([sim.pricing.vps, sim.pricing.hostOverrides]);
      if (hostKey !== this.lastHostKey) {
        this.lastHostKey = hostKey;
        this.renderHostOverrides(placement);
      }
    }
    for (const fieldset of this.root.querySelectorAll("fieldset")) fieldset.disabled = controlsDisabled;
    for (const button of this.find("#vps-hosts").querySelectorAll("button")) button.disabled = controlsDisabled;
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

  renderHostOverrides(placement) {
    const overrides = this.page.sim.pricing.hostOverrides || {};
    tableRows(this.find("#vps-override-rows"), placement.hosts.map(host => {
      const checkbox = document.createElement("input");
      Object.assign(checkbox, { type: "checkbox", name: `${host.id}-override`, checked: !!overrides[host.id] });
      checkbox.setAttribute("aria-label", `Override ${host.id}`);
      const spec = { ...this.page.sim.pricing.vps, ...overrides[host.id] };
      const inputs = hostSpecFields.map(([key, , min, max, step]) => inputNumber(`${host.id}-${key}`, spec[key], min, max, step));
      const toggle = () => { for (const input of inputs) input.disabled = !checkbox.checked; };
      checkbox.addEventListener("change", toggle);
      toggle();
      return [host.id, checkbox, ...inputs];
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
        detail.textContent = number(host.used[key]) + " used, " + number(host.reserved[key]) + " system";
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
      button.className = host.up ? "danger" : "primary";
      button.textContent = host.up ? "Simulate VPS failure" : "Restore VPS";
      button.setAttribute("aria-label", (host.up ? "Fail VPS " : "Restore VPS ") + host.id);
      button.addEventListener("click", () => this.page.runUiAction(() => this.page.injectChaos({ kind: host.up ? "kill_host" : "restore_host", target: host.id }), host.up ? "VPS failure simulated." : "VPS restored."));
      card.append(serviceHeading, list, button);
      return card;
    }));
    this.find("#vps-unplaced").textContent = unplaced.length
      ? `Unplaced: ${unplaced.map(copy => `${copy.label} #${copy.copy}`).join(", ")}. These copies provide no simulated capacity.` : "";
  }
}
