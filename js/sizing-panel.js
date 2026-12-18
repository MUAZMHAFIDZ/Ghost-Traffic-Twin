import { ASSUMPTIONS, PRICING_FIELDS, PROFILES, PROFILE_BOUNDS, DEFAULT_PRICING } from "./sizing.js";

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
      if (page.sim.setPricing(pricing)) this.render();
    });
    find("#sizing-defaults").addEventListener("click", () => {
      if (page.sim.setPricing(DEFAULT_PRICING)) {
        for (const [key] of PRICING_FIELDS) this.form.elements[key].value = DEFAULT_PRICING[key];
        for (const [kind, profile] of Object.entries(PROFILES)) {
          profile.forEach((value, i) => { this.form.elements[`profile-${kind}-${i}`].value = value; });
        }
        this.render();
      }
    });
    find("#sizing-assumptions").replaceChildren(...ASSUMPTIONS.map(text => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
    const profileLabels = ["RPS per vCPU", "Minimum vCPU", "RAM GiB per vCPU", "Minimum storage GiB", "Storage GiB per vCPU"];
    tableRows(find("#sizing-profiles"), Object.entries(PROFILES).map(([kind]) => [kind, "", "", "", "", ""]));
    Object.entries(page.sim.pricing.profiles || PROFILES).forEach(([kind, profile], row) => {
      profile.forEach((value, i) => {
        const input = document.createElement("input");
        input.type = "number";
        input.name = `profile-${kind}-${i}`;
        input.setAttribute("aria-label", `${kind}: ${profileLabels[i]}`);
        [input.min, input.max] = PROFILE_BOUNDS[i];
        input.step = i === 1 ? "1" : "any";
        input.value = value;
        input.required = true;
        find("#sizing-profiles").rows[row].cells[i + 1].append(input);
      });
    });
    this.results = find("#sizing-trials");
    this.planApply = find("#budget-plan-apply");
    this.planFeedback = find("#budget-plan-feedback");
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
    const { totals, budget, services } = estimate;
    if (estimate !== this.lastEstimate) {
      this.lastEstimate = estimate;
      this.root.querySelector("#sizing-monthly").textContent = usd(totals.monthlyUsd) + "/mo";
      this.root.querySelector("#sizing-hourly").textContent = usd(totals.hourlyUsd) + "/h";
      this.root.querySelector("#sizing-resources").textContent =
        `${number(totals.vcpu)} vCPU · ${number(totals.ramGiB)} GiB RAM · ${number(totals.storageGiB)} GiB storage · ${number(totals.networkMbps)} Mbps`;
      const indicator = this.root.querySelector("#sizing-budget");
      indicator.textContent = `${budget.withinBudget ? "Within budget" : "Over budget"} · ${usd(Math.abs(budget.remainingUsd))} ${budget.withinBudget ? "remaining" : "over"} of ${usd(budget.targetUsd)}/mo`;
      indicator.classList.toggle("over", !budget.withinBudget);
      this.root.querySelector("#sizing-breakdown").textContent =
        `Monthly: CPU ${usd(totals.costs.cpu)} · RAM ${usd(totals.costs.ram)} · storage ${usd(totals.costs.storage)} · network ${usd(totals.costs.network)} (${number(totals.networkGB)} GB)`;
      tableRows(this.root.querySelector("#sizing-services"), services.map(row => [
        row.label, row.technology, row.instances + (row.readReplicas ? ` + ${row.readReplicas} read` : ""),
        number(row.vcpu), number(row.ramGiB), number(row.storageGiB), number(row.networkMbps), number(row.networkGB),
        usd(row.costs.cpu), usd(row.costs.ram), usd(row.costs.storage), usd(row.costs.network),
        usd(row.hourlyUsd), usd(row.monthlyUsd),
      ]));
    }
    this.form.querySelector("fieldset").disabled = sim.locked;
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
        tableRows(this.results.querySelector("tbody"), trials.map(row => [
          row.label, `${row.previousInstances} → ${row.change.value}`, usd(row.savingsUsd),
          row.p99Ms + " ms", row.errorPct + "%", row.stableSla ? "Met (3s stable)" : "Unproven",
          row.withinBudget ? "Within" : "Over",
        ]));
        this.results.querySelector(".sizing-empty").hidden = trials.length > 0;
        const summary = this.root.querySelector("#budget-plan-summary");
        const details = this.root.querySelector("#budget-plan-details");
        details.hidden = !combined.changes.length;
        if (!baseline.stableSla) summary.textContent = "The reference SLA needs a repair before budget reductions can qualify.";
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
  }
}
