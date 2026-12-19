import { PRICING_FIELDS, PROFILES, PROFILE_BOUNDS, DEFAULT_PRICING, SMALL_APP_PROFILES } from "./sizing.js";
import { DEFAULT_VPS, VPS_FIELDS } from "./placement.js";

const number = value => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
const usd = value => value.toLocaleString("en-US", { style: "currency", currency: "USD" });

function tableRows(table, rows) {
  table.replaceChildren(...rows.map(values => {
    const row = document.createElement("tr");
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  }));
}

export class SizingPanel {
  constructor(page) {
    this.page = page;
    this.root = document.querySelector("#sizing");
    const find = id => this.root.querySelector(id);
    this.form = find("#sizing-pricing");
    this.vpsForm = find("#vps-form");
    const vpsFields = find("#vps-fields");
    for (const [key, label, min, max, step] of VPS_FIELDS) {
      const wrapper = document.createElement("label"), input = document.createElement("input");
      input.type = "number";
      input.name = key;
      input.min = min;
      input.max = max;
      input.step = step;
      input.required = true;
      input.value = DEFAULT_VPS[key];
      wrapper.append(label, input);
      vpsFields.append(wrapper);
    }
    const updateMode = () => { vpsFields.hidden = this.vpsForm.elements.mode.value !== "vps"; };
    this.vpsForm.elements.mode.addEventListener("change", updateMode);
    this.updateVpsMode = updateMode;
    this.vpsForm.addEventListener("submit", async event => {
      event.preventDefault();
      const vps = this.vpsForm.elements.mode.value === "vps"
        ? Object.fromEntries(VPS_FIELDS.map(([key]) => [key, Number(this.vpsForm.elements[key].value)])) : null;
      await this.applyVps({ expectedVersion: page.sim.version, vps });
    });
    for (const [key, label, min, max, step] of PRICING_FIELDS) {
      const wrapper = document.createElement("label");
      const input = document.createElement("input");
      input.type = "number";
      input.name = key;
      input.min = min;
      input.max = max;
      input.step = step;
      input.required = true;
      input.value = page.sim.pricing[key];
      wrapper.append(label, input);
      this.form.querySelector(".sizing-fields").append(wrapper);
    }
    this.form.addEventListener("submit", event => {
      event.preventDefault();
      const pricing = Object.fromEntries(PRICING_FIELDS.map(([key]) => [key, Number(this.form.elements[key].value)]));
      pricing.profiles = Object.fromEntries(Object.keys(PROFILES).map(kind => [kind,
        PROFILE_BOUNDS.map((_, i) => Number(this.form.elements[`profile-${kind}-${i}`].value))]));
      if (page.sim.setPricing({ ...pricing, vps: page.sim.pricing.vps })) this.render();
    });
    find("#sizing-defaults").addEventListener("click", () => {
      const small = page.sim.preset === "small" && page.sim.pricing.vps;
      const profiles = small ? SMALL_APP_PROFILES : PROFILES;
      const pricing = { ...DEFAULT_PRICING, budget: small ? 30 : DEFAULT_PRICING.budget, profiles, vps: page.sim.pricing.vps };
      if (page.sim.setPricing(pricing)) {
        for (const [key] of PRICING_FIELDS) this.form.elements[key].value = pricing[key];
        for (const [kind, profile] of Object.entries(profiles)) {
          profile.forEach((value, i) => { this.form.elements[`profile-${kind}-${i}`].value = value; });
        }
        this.render();
      }
    });
    const profileLabels = ["RPS per vCPU", "Minimum vCPU", "RAM GiB per vCPU", "Minimum storage GiB", "Storage GiB per vCPU"];
    tableRows(find("#sizing-profiles"), Object.entries(PROFILES).map(([kind]) => [kind, "", "", "", "", ""]));
    Object.entries(page.sim.pricing.profiles || PROFILES).forEach(([kind, profile], row) => {
      profile.forEach((value, i) => {
        const input = document.createElement("input");
        input.type = "number";
        input.name = `profile-${kind}-${i}`;
        input.setAttribute("aria-label", `${kind}: ${profileLabels[i]}`);
        [input.min, input.max] = PROFILE_BOUNDS[i];
        input.step = "any";
        input.value = value;
        input.required = true;
        find("#sizing-profiles").rows[row].cells[i + 1].append(input);
      });
    });
    this.results = find("#sizing-trials");
    this.planApply = find("#budget-plan-apply");
    this.planFeedback = find("#budget-plan-feedback");
    this.vpsApply = find("#vps-reduction-apply");
    this.vpsApply.addEventListener("click", async () => {
      if (!this.trials?.vpsReduction?.qualifies) return;
      await this.applyVps({ expectedVersion: this.trials.version, vps: this.trials.vpsReduction.vps, requireSavings: true });
    });
    find("#sizing-test").addEventListener("click", () => {
      this.planFeedback.hidden = true;
      this.trials = page.sim.savingsTrials();
      this.render();
    });
    this.planApply.addEventListener("click", async () => {
      if (!this.trials?.combined.changes.length) return;
      const { expectedVersion, changes } = this.trials.combined;
      this.planApply.disabled = true;
      this.planFeedback.hidden = false;
      this.planFeedback.textContent = "Re-testing the combined plan and settling the live simulation…";
      const result = await page.applyBudgetPlan({ expectedVersion, changes });
      this.planFeedback.textContent = !result.ok ? result.reason : result.interrupted
        ? "The plan was applied, then the simulation changed again. Check the current measurements."
        : `Applied: ${usd(result.sizing.totals.monthlyUsd)}/mo · p99 ${result.after.endToEnd.p99Ms} ms · errors ${result.after.endToEnd.errorPct}% · SLA ${result.after.endToEnd.slaMet ? "met" : "breached"}.`;
      this.render();
    });
  }

  render() {
    const { sim } = this.page;
    const estimate = sim.sizing();
    const { totals, budget, services, placement } = estimate;
    const priceKey = JSON.stringify(PRICING_FIELDS.map(([key]) => sim.pricing[key]));
    if (priceKey !== this.lastPriceKey) {
      this.lastPriceKey = priceKey;
      for (const [key] of PRICING_FIELDS) this.form.elements[key].value = sim.pricing[key];
    }
    const profileKey = JSON.stringify(estimate.profiles);
    if (profileKey !== this.lastProfileKey) {
      this.lastProfileKey = profileKey;
      for (const [kind, profile] of Object.entries(estimate.profiles)) {
        profile.forEach((value, i) => { this.form.elements[`profile-${kind}-${i}`].value = value; });
      }
    }
    const vpsKey = JSON.stringify(sim.pricing.vps ?? null);
    if (vpsKey !== this.lastVpsKey) {
      this.lastVpsKey = vpsKey;
      this.vpsForm.elements.mode.value = placement ? "vps" : "resources";
      for (const [key] of VPS_FIELDS) this.vpsForm.elements[key].value = (sim.pricing.vps || DEFAULT_VPS)[key];
      this.updateVpsMode();
    }
    const controlsDisabled = sim.locked || !!this.page.editor?.draft || !!this.page.autoFixRunning || !!this.vpsPending;
    this.vpsForm.querySelector("fieldset").disabled = controlsDisabled;
    if (estimate !== this.lastEstimate) {
      this.lastEstimate = estimate;
      this.root.querySelector("#sizing-monthly").textContent = usd(totals.monthlyUsd) + "/mo";
      this.root.querySelector("#sizing-hourly").textContent = usd(totals.hourlyUsd) + "/h";
      this.root.querySelector("#sizing-resources").textContent =
        `${number(totals.vcpu)} vCPU · ${number(totals.ramGiB)} GiB RAM · ${number(totals.storageGiB)} GiB storage · ${number(totals.networkMbps)} Mbps`;
      const indicator = this.root.querySelector("#sizing-budget");
      indicator.textContent = `${budget.withinBudget ? "Within budget" : "Over budget"} · ${usd(Math.abs(budget.remainingUsd))} ${budget.withinBudget ? "remaining" : "over"} of ${usd(budget.targetUsd)}/mo`;
      indicator.classList.toggle("over", !budget.withinBudget);
      this.root.querySelector("#sizing-breakdown").textContent = placement
        ? `${placement.count} VPS × ${usd(placement.monthlyUsd / placement.count)}/mo · bundled CPU, RAM and storage · network demand ${number(totals.networkGB)} GB/mo (informational)`
        : `Monthly: CPU ${usd(totals.costs.cpu)} · RAM ${usd(totals.costs.ram)} · storage ${usd(totals.costs.storage)} · network ${usd(totals.costs.network)} (${number(totals.networkGB)} GB)`;
      const assumptions = this.root.querySelector("#sizing-assumptions");
      assumptions.replaceChildren(...estimate.assumptions.map(text => {
        const li = document.createElement("li"); li.textContent = text; return li;
      }));
      tableRows(this.root.querySelector("#sizing-services"), services.map(row => [
        row.label, row.technology, row.instances + (row.readReplicas ? ` + ${row.readReplicas} read` : ""),
        number(row.vcpu), number(row.ramGiB), number(row.storageGiB), number(row.networkMbps), number(row.networkGB),
        ...(placement ? ["Bundled", "Bundled", "Bundled", "Proxy only", "—", "—"] :
          [usd(row.costs.cpu), usd(row.costs.ram), usd(row.costs.storage), usd(row.costs.network), usd(row.hourlyUsd), usd(row.monthlyUsd)]),
      ]));
      this.renderPlacement(placement);
      this.root.querySelector("#sizing-tradeoff-heading").textContent = placement ? "Explore lower-cost VPS deployment" : "Explore lower-cost scaling";
      this.root.querySelector("#sizing-tradeoff-note").textContent = placement
        ? "Test a fleet with one fewer VPS at peak load. Compare placement, SLA, the fixed bill and the effect of a single-host outage before applying the reduction."
        : "Test up to three independent reductions and search for a combined budget plan at the current target load. Keep at least two instances in reduced services and preserve database replicas. A separate cache outage trial compares failure behavior when available.";
    }
    for (const button of this.root.querySelectorAll("#vps-hosts button")) button.disabled = controlsDisabled;
    this.form.querySelector("fieldset").disabled = controlsDisabled;
    const comparison = this.page.sizingComparison();
    const box = this.root.querySelector("#sizing-comparison");
    box.hidden = !comparison;
    if (comparison) {
      const { before, after } = comparison;
      const rows = [
        ["Monthly cost", usd(before.totals.monthlyUsd), usd(after.totals.monthlyUsd)],
        ["Hourly cost", usd(before.totals.hourlyUsd), usd(after.totals.hourlyUsd)],
        ...[["vCPU", "vcpu"], ["RAM (GiB)", "ramGiB"], ["Storage (GiB)", "storageGiB"],
          ["Network (Mbps)", "networkMbps"], ["Network (GB/mo)", "networkGB"]].map(([label, key]) =>
          [label, number(before.totals[key]), number(after.totals[key])]),
        ["Offered RPS", number(before.metrics.offeredRps), number(after.metrics.offeredRps)],
        ["p99 (ms)", before.metrics.p99Ms, after.metrics.p99Ms],
        ["Errors (%)", before.metrics.errorPct, after.metrics.errorPct],
        ["SLA targets", `${before.metrics.p99TargetMs} ms / ${before.metrics.errorBudgetPct}%`, `${after.metrics.p99TargetMs} ms / ${after.metrics.errorBudgetPct}%`],
        ["SLA", before.metrics.slaMet ? "Met" : "Breached", after.metrics.slaMet ? "Met" : "Breached"],
      ];
      const key = JSON.stringify(rows);
      if (key !== this.lastComparison) {
        this.lastComparison = key;
        tableRows(box.querySelector("tbody"), rows);
      }
      box.querySelector("summary").textContent = `${comparison.label} · monthly change ${usd(after.totals.monthlyUsd - before.totals.monthlyUsd)}`;
    }
    if (this.trials && this.trials.version !== sim.version) this.trials = null;
    if (this.trials !== this.lastTrials) {
      this.lastTrials = this.trials;
      this.results.hidden = !this.trials;
      if (this.trials) {
        const { baseline, trials, targetRps, combined } = this.trials;
        this.results.querySelector("p").textContent = `20s simulated at target ${number(targetRps)} RPS · reference p99 ${baseline.p99Ms} ms, errors ${baseline.errorPct}%. Each option is independent; live architecture is untouched.`;
        this.results.querySelector(".sizing-scroll").hidden = !!placement;
        this.results.querySelector(".budget-plan").hidden = !!placement;
        tableRows(this.results.querySelector("tbody"), trials.map(row => [
          row.label, `${row.previousInstances} → ${row.change.value}`, usd(row.savingsUsd),
          row.p99Ms + " ms", row.errorPct + "%", row.stableSla ? "Met (3s stable)" : "Unproven",
          row.withinBudget ? "Within" : "Over",
        ]));
        this.results.querySelector(".sizing-empty").hidden = trials.length > 0 || !!placement;
        const reduction = this.root.querySelector("#vps-reduction");
        reduction.hidden = !placement;
        const hostTrial = this.trials.vpsReduction;
        this.vpsApply.hidden = !hostTrial?.qualifies;
        if (placement) reduction.textContent = hostTrial
          ? `One fewer VPS (${hostTrial.vps.count}): ${usd(hostTrial.result.monthlyUsd)}/mo, savings ${usd(hostTrial.savingsUsd)}/mo, p99 ${hostTrial.result.p99Ms} ms, errors ${hostTrial.result.errorPct}%, placement ${hostTrial.result.allPlaced ? "fits" : "incomplete"}, ${hostTrial.qualifies ? "qualifies" : "unqualified"}. VPS-1 outage p99 ${hostTrial.outageBefore.p99Ms} → ${hostTrial.outageAfter.p99Ms} ms, errors ${hostTrial.outageBefore.errorPct}% → ${hostTrial.outageAfter.errorPct}%. ${hostTrial.qualifies ? "Review this trade-off, then apply the tested reduction if acceptable." : "Review capacity and resilience before changing the fleet."}`
          : "The fleet has a single VPS or a host is offline. Restore hosts before testing a reduction. Instance reductions alone do not change a fixed VPS bill.";
        const summary = this.root.querySelector("#budget-plan-summary");
        const details = this.root.querySelector("#budget-plan-details");
        details.hidden = !combined.changes.length;
        if (placement) summary.textContent = "Fixed VPS pricing: savings require a less expensive fleet. The host-count trial below checks placement and SLA.";
        else if (!baseline.stableSla) summary.textContent = "The reference SLA needs a repair before budget reductions can qualify.";
        else if (!combined.changes.length) summary.textContent = combined.withinBudget
          ? "The reference already meets the budget at the tested load. Review independent savings above."
          : `No stable cost reduction found after ${combined.attempts} combined trials.`;
        else {
          summary.textContent = `${usd(baseline.monthlyUsd)} → ${usd(combined.result.monthlyUsd)}/mo · savings ${usd(combined.savingsUsd)}/mo · p99 ${baseline.p99Ms} → ${combined.result.p99Ms} ms · errors ${combined.result.errorPct}% · ${combined.withinBudget ? "Within budget" : "Budget gap remains"} · SLA stable (3s). Tested together in ${combined.attempts} bounded search trials.`;
          this.root.querySelector("#budget-plan-changes").replaceChildren(...combined.changes.map(({ target, instances }) => {
            const li = document.createElement("li"), node = sim.node(target);
            li.textContent = `${node.label}: ${node.inst} → ${instances} instances`;
            return li;
          }));
          const outage = this.root.querySelector("#budget-plan-outage");
          outage.hidden = !combined.cacheOutage;
          if (combined.cacheOutage) {
            const { label, before, after } = combined.cacheOutage;
            outage.textContent = `Separate ${label} outage trial: p99 ${before.p99Ms} → ${after.p99Ms} ms, errors ${before.errorPct}% → ${after.errorPct}%, SLA ${before.stableSla ? "stable" : "unproven"} → ${after.stableSla ? "stable" : "unproven"}. Re-test other failure scenarios before relying on this plan.`;
          }
        }
      }
    }
    this.planApply.disabled = sim.locked || !!this.page.editor?.draft || !!this.page.autoFixRunning || !this.trials?.combined.changes.length;
    this.vpsApply.disabled = controlsDisabled || !this.trials?.vpsReduction?.qualifies;
  }

  async applyVps(args) {
    const feedback = this.root.querySelector("#vps-feedback");
    this.vpsPending = true;
    feedback.textContent = "Settling simulation with the requested deployment…";
    this.render();
    try {
      const result = await this.page.configureVps(args);
      feedback.textContent = result.ok ? `Deployment updated · p99 ${result.after.endToEnd.p99Ms} ms · errors ${result.after.endToEnd.errorPct}% · SLA ${result.after.endToEnd.slaMet ? "met" : "breached"}.` : (result.reason || "The deployment could not be updated.");
    } finally {
      this.vpsPending = false;
      this.render();
    }
  }

  renderPlacement(placement) {
    const box = this.root.querySelector("#vps-placement");
    box.hidden = !placement;
    if (!placement) return;
    const { hosts, usable, unplaced } = placement;
    const summary = box.querySelector("#vps-summary");
    summary.textContent = `${hosts.filter(host => host.up).length}/${hosts.length} VPS online · ${placement.reservePct}% reserved · ${unplaced.length ? `${unplaced.length} copies cannot fit` : "All copies fit"}`;
    summary.classList.toggle("placement-warning", !!unplaced.length || hosts.some(host => !host.up));
    tableRows(box.querySelector("tbody"), hosts.map(host => {
      const byService = new Map();
      for (const copy of host.allocations) {
        const name = copy.label + (copy.replica ? " (read replica)" : "");
        byService.set(name, (byService.get(name) || 0) + 1);
      }
      return [`${host.id} · ${host.up ? "Online" : "Offline"}`, ...["vcpu", "ramGiB", "storageGiB"].map(key => `${number(host.used[key])} / ${number(usable[key])}`),
        [...byService].map(([name, count]) => `${name} ×${count}`).join(", ") || "Empty", ""];
    }));
    hosts.forEach((host, i) => {
      const row = box.querySelector("tbody").rows[i];
      ["vcpu", "ramGiB", "storageGiB"].forEach((key, j) => {
        const meter = document.createElement("progress");
        meter.max = usable[key];
        meter.value = host.used[key];
        meter.setAttribute("aria-label", `${host.id} ${key} reservation`);
        row.cells[j + 1].append(meter);
      });
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = host.up ? "Fail VPS" : "Restore VPS";
      button.setAttribute("aria-label", `${button.textContent} ${host.id}`);
      button.addEventListener("click", () => this.page.injectChaos({ kind: host.up ? "kill_host" : "restore_host", target: host.id }));
      row.cells[5].append(button);
    });
    box.querySelector("#vps-unplaced").textContent = unplaced.length
      ? `Unplaced: ${unplaced.map(copy => `${copy.label} #${copy.copy}${copy.replica ? " (read replica)" : ""}`).join(", ")}. These copies provide no capacity.` : "";
  }
}
