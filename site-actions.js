// Registers Ghost-Traffic-Twin's operations as agent actions. Each wraps App.page, the
// same methods the page's buttons call, so the agents and the visitor share one rulebook.
import { App } from "./script.js";

import { topologySchema } from "./js/topology.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.inspect());
    actions.register(SiteActions.replaceTopology());
    actions.register(SiteActions.readSla());
    actions.register(SiteActions.chaos());
    actions.register(SiteActions.deploy());
    actions.register(SiteActions.applyBudgetPlan());
    actions.register(SiteActions.rebalance());
    actions.register(SiteActions.lock());
  }

  static replaceTopology() {
    return {
      name: "replace_topology",
      description: "Replace the local simulation with a complete architecture. Inspect first and pass the current version. Include exactly one source, 2-40 nodes with unique ids, normalized x/y, capacities and instances for services, optional technology/language/framework metadata, and weighted directed connections forming a connected acyclic graph. Resets simulation history and resilience state, retains SLA targets. Browser approval required.",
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
      description: "Read live node saturation, queues, arrival/capacity rps, errors, latency, scaling and resilience state, plus end-to-end metrics, offered load and bottleneck. Set includeArchitecture true for the full editable architecture. Set includeSizing true for per-service resources, illustrative pricing, budget and last architecture comparison. Set evaluateSavings true to test independent lower-cost options and a bounded combined budget plan on local copies at target load, with a cache outage comparison when applicable. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { nodes: { type: "array", items: { type: "string" }, description: "Optional node ids to limit the queue metrics; omit for all nodes." }, includeArchitecture: { type: "boolean", description: "Include full architecture for construction or editing." },
          includeSizing: { type: "boolean", description: "Include resource estimates, pricing, budget and before/current comparison." },
          evaluateSavings: { type: "boolean", description: "Run 20-second independent and cumulative scaling trials, including a tested budget plan and cache outage comparison when applicable. Includes sizing; no live mutation." } },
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
        }
        if (args?.evaluateSavings) s.savings = App.page.sim.savingsTrials();
        return s;
      },
    };
  }

  static readSla() {
    return {
      name: "read_sla_targets",
      description: "Read the visitor's SLA: the p99 latency target in ms, the error budget in percent, whether the SLA is met right now, and the highest load the design has survived so far. Call it before deciding whether a design is good enough. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.sim.readSla(),
    };
  }

  static chaos() {
    return {
      name: "inject_chaos_spike",
      description: "Simulate traffic_spike (omit rps for preset flash-sale peak), steady (baseline), kill_node, slow_node or restore_node (set target). Only call when the visitor requests a test. A successful result.after contains settled node and end-to-end metrics for diagnosis.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["kind"],
        properties: {
          kind: { type: "string", enum: ["traffic_spike", "steady", "kill_node", "slow_node", "restore_node"], description: "The chaos to inject." },
          rps: { type: "integer", minimum: 100, maximum: 200000, description: "Requests per second for traffic_spike." },
          target: { type: "string", description: "Node id for kill_node, slow_node or restore_node, from inspect_node_queue_depth." },
        },
      },
      execute: (args) => App.page.injectChaos(args),
    };
  }

  static deploy() {
    return {
      name: "deploy_resilience_pattern",
      description: "Apply one reversible resilience pattern: redis_cache (target database to insert an 85% hit cache on an incoming path, or target a dead cache to restart it), rate_limiter (target, max rps), circuit_breaker (target, stale fallback), read_replica (1–3 replicas), autoscale (target, desired instances capped at maxInstances), retry_backoff (damps retries). On success, result.after contains settled node and end-to-end metrics. Size limits and scaling from current arrivalRps and capacityRps; check result.ok.",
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

  static applyBudgetPlan() {
    return {
      name: "apply_budget_plan",
      description: "Apply the version-checked combined scaling changes returned by inspect with evaluateSavings true. Re-tests the full combination for stable SLA at target load and positive savings before changing the local simulation. Preserves at least two instances per reduced non-database service and all database replicas. Only call when the visitor explicitly asks to apply savings; browser approval is required.",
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
      description: "Freeze the tested topology and download a blueprint file with a Mermaid diagram and declarative infrastructure config. The site refuses unless the SLA holds right now and the design survived at least 3x the baseline load. Cannot be undone: the twin stops accepting changes until reset. In the turn you call it, first call inspect_node_queue_depth and wait for its result, and pass its version as expectedVersion. The browser asks the visitor to confirm.",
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
