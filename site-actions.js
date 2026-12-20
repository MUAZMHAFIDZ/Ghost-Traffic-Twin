// Registers Ghost-Traffic-Twin's operations as agent actions. Each wraps App.page, the
// same methods the page's buttons call, so the agents and the visitor share one rulebook.
import { App } from "./script.js";

import { topologySchema } from "./js/topology.js";
import { VPS_FIELDS } from "./js/placement.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.inspect());
    actions.register(SiteActions.replaceTopology());
    actions.register(SiteActions.configureVps());
    actions.register(SiteActions.readSla());
    actions.register(SiteActions.chaos());
    actions.register(SiteActions.deploy());
    actions.register(SiteActions.verifiedRepair());
    actions.register(SiteActions.applyBudgetPlan());
    actions.register(SiteActions.rebalance());
    actions.register(SiteActions.lock());
  }

  static replaceTopology() {
    return {
      name: "replace_topology",
      description: "Replace the local simulation with a complete architecture. Inspect first and pass the current version. Include exactly one source, 2-40 nodes with unique ids, normalized x/y, instances for services, optional stack names and workload RPS ceilings (omit cap for automatic resource-based capacity), and weighted directed connections forming a connected acyclic graph. Resets simulation history and resilience state, retains SLA targets. Browser approval required.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["expectedVersion", "topology"],
        properties: { expectedVersion: { type: "integer", minimum: 0 }, topology: topologySchema },
      },
      execute: args => App.page.replaceTopology(args),
    };
  }

  static inspect() {
    return {
      name: "inspect_node_queue_depth",
      description: "Read simulated request saturation, queues, optional per-instance RPS ceiling, automatic stack and role CPU/RAM capacity and limiting factor, theoretical and effective capacity (capacityRps), running copies, errors, latency and end-to-end metrics. Set includeArchitecture for the full graph and includeSizing for resource reservations, VPS placement, costs, budget and an isolated 20-second scale-out trial when applicable. Set evaluateSavings to test lower-cost plans on local copies, including a one-fewer-VPS trial with outage comparison. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { nodes: { type: "array", items: { type: "string" }, description: "Optional node ids to limit the queue metrics; omit for all nodes." }, includeArchitecture: { type: "boolean", description: "Include full architecture for construction or editing." },
          includeSizing: { type: "boolean", description: "Include resource estimates, pricing, budget and before/current comparison." },
          evaluateSavings: { type: "boolean", description: "Run 20-second isolated savings trials and compare each online VPS and each whole worker service outage at the required peak. Includes sizing; no live mutation." } },
      },
      execute: (args) => {
        const s = App.page.getState();
        if (args && args.nodes && args.nodes.length) {
          s.nodes = s.nodes.filter((n) => args.nodes.includes(n.id));
        }
        if (args?.includeArchitecture) s.architecture = App.page.sim.topology();
        if (args?.includeSizing || args?.evaluateSavings) {
          s.sizing = App.page.sim.sizing();
          s.sizingComparison = App.page.sizingComparison();
          s.capacityTrial = App.page.sim.capacityTrial();
          const repair = App.page.sim.repairTrial();
          if (repair) {
            const { trial, ...evidence } = repair;
            s.repairTrial = evidence;
          }
        }
        if (args?.evaluateSavings) {
          s.savings = App.page.sim.savingsTrials();
          s.failureTrials = App.page.sim.failureTrials();
        }
        return s;
      },
    };
  }

  static configureVps() {
    return {
      name: "configure_vps",
      description: "Configure the default specifications and count of the local fixed-price VPS fleet. Individual host overrides are retained for remaining hosts. Services share CPU, memory and storage reservations and replicas are spread where possible. Inspect first and pass the current version. Set requireSavings true to re-test and apply the exact qualified smaller fleet from evaluateSavings. Browser approval required.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["expectedVersion", "vps"],
        properties: {
          expectedVersion: { type: "integer", minimum: 0 },
          requireSavings: { type: "boolean", description: "Re-test the exact qualifying one-fewer-VPS cost-saving plan before applying." },
          vps: { type: "object", additionalProperties: false, required: VPS_FIELDS.map(([key]) => key),
            properties: Object.fromEntries(VPS_FIELDS.map(([key, description, minimum, maximum]) => [key,
              { type: key === "count" || key === "vcpu" ? "integer" : "number", description, minimum, maximum }])) },
        },
      },
      execute: args => App.page.configureVps(args),
    };
  }

  static readSla() {
    return {
      name: "read_sla_targets",
      description: "Read p99 and error targets, current request SLA, backgroundOk, required peak RPS, verified peak evidence and blueprintReadiness. Check these before deciding whether a design is qualified. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.sim.readSla(),
    };
  }

  static chaos() {
    return {
      name: "inject_chaos_spike",
      description: "Simulate traffic_spike (omit rps for preset peak), steady, kill_node, slow_node, restore_node, kill_host or restore_host. Host chaos affects all allocated copies on a VPS. Only call when the visitor requests a test. A successful result.after contains settled node and end-to-end metrics.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["kind"],
        properties: {
          kind: { type: "string", enum: ["traffic_spike", "steady", "kill_node", "slow_node", "restore_node", "kill_host", "restore_host"], description: "The chaos to inject." },
          rps: { type: "integer", minimum: 100, maximum: 200000, description: "Requests per second for traffic_spike." },
          target: { type: "string", description: "Node id for node chaos or VPS id for host chaos, from inspect_node_queue_depth." },
        },
      },
      execute: (args) => App.page.injectChaos(args),
    };
  }

  static deploy() {
    return {
      name: "deploy_resilience_pattern",
      description: "Apply one reversible resilience pattern: redis_cache (target the exact existing failed cache id to restart it; target a database to insert an 85% hit cache only when it has no failed incoming cache), rate_limiter (target, max rps), circuit_breaker (target, stale fallback), read_replica (1–3 replicas), autoscale (target, desired instances capped at maxInstances), retry_backoff (damps retries). Repairs that increase unplaced copies are refused with projected placement and fleet estimate. On success, result.after contains settled metrics. Size scaling from arrivalRps and capacityRpsPerInstance after retry backoff; check result.ok, backgroundOk and interrupted.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["pattern"],
        properties: {
          pattern: { type: "string", enum: ["redis_cache", "rate_limiter", "circuit_breaker", "read_replica", "autoscale", "retry_backoff"], description: "The pattern to apply." },
          target: { type: "string", description: "Existing node id for rate_limiter, circuit_breaker, autoscale, database read_replica, or redis_cache (database insertion or cache restoration)." },
          value: { type: "number", description: "rate_limiter: req/s allowed. autoscale: instance count. read_replica: replicas to add." },
        },
      },
      execute: (args) => App.page.deploy(args),
    };
  }

  static rebalance() {
    return {
      name: "rebalance_routing_weights",
      description: "Shift the percentage of database reads routed to read replicas (0 to 100). Needs a replica from deploy_resilience_pattern first. Use it to relieve a saturated primary DB; the result shows the new state.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["replicaReadPct"],
        properties: { replicaReadPct: { type: "integer", minimum: 0, maximum: 100, description: "Percent of DB reads sent to replicas." } },
      },
      execute: (args) => App.page.rebalance(args),
    };
  }

  static verifiedRepair() {
    return {
      name: "apply_verified_repair_plan",
      description: "Apply the exact qualified repairTrial steps from a fresh inspection, after browser approval. Re-test the entire plan on a local copy at the current requested traffic. Apply atomically only when placement, hosting budget, request SLA and background work pass. Pass the expectedVersion and exact steps. Does not change the VPS fleet or traffic.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["expectedVersion", "steps"],
        properties: {
          expectedVersion: { type: "integer", minimum: 0 },
          steps: { type: "array", minItems: 1, maxItems: 40, items: {
            type: "object", additionalProperties: false, required: ["pattern"],
            properties: {
              pattern: { type: "string", enum: ["redis_cache", "rate_limiter", "circuit_breaker", "read_replica", "autoscale", "retry_backoff"] },
              target: { type: "string" }, value: { type: "number" },
            },
          } },
        },
      },
      execute: args => App.page.applyVerifiedRepair(args),
    };
  }

  static applyBudgetPlan() {
    return {
      name: "apply_budget_plan",
      description: "Compatibility action for prior scaling plans. A fixed VPS bill cannot be reduced by changing service counts alone. Use configure_vps with a qualified VPS reduction for savings. Browser approval is required.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["expectedVersion", "changes"],
        properties: {
          expectedVersion: { type: "integer", minimum: 0 },
          changes: { type: "array", minItems: 1, maxItems: 12, items: {
            type: "object", additionalProperties: false, required: ["target", "instances"],
            properties: { target: { type: "string", minLength: 1, maxLength: 40 },
              instances: { type: "integer", minimum: 2, maximum: 24 } },
          } },
        },
      },
      execute: args => App.page.applyBudgetPlan(args),
    };
  }

  static lock() {
    return {
      name: "lock_architecture_blueprint",
      description: "Freeze and export the tested topology with Mermaid, declarative config, peak evidence and isolated outage results. Requires hosting budget, full placement, healthy services, cleared background work, stable request SLA and a proven peak at least max(preset peak, 3x baseline), capped at 200000 RPS. Outage tolerance is reported as risk. Cannot be undone until reset. Inspect first and pass its version as expectedVersion. Browser confirmation required.",
      effect: "irreversible",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["expectedVersion"],
        properties: { expectedVersion: { type: "integer", minimum: 0, description: "The version from the latest inspect_node_queue_depth in this turn." } },
      },
      execute: (args) => App.page.lockBlueprint(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
