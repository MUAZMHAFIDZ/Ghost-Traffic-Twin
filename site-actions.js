// Registers Ghost-Traffic-Twin's operations as agent actions. Each wraps App.page, the
// same methods the page's buttons call, so the agents and the visitor share one rulebook.
import { App } from "./script.js";

const NODE_IDS = ["gateway", "auth", "catalog", "checkout", "queue", "worker", "db", "cache"];

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.inspect());
    actions.register(SiteActions.readSla());
    actions.register(SiteActions.chaos());
    actions.register(SiteActions.deploy());
    actions.register(SiteActions.rebalance());
    actions.register(SiteActions.lock());
  }

  static inspect() {
    return {
      name: "inspect_node_queue_depth",
      description: "Read live saturation for every node: utilization %, queue depth, arrival vs capacity rps, error %, p99 ms, instance count, breaker and limiter state, plus the end-to-end p99 and error rate, the current offered load and the worst bottleneck. Call it before diagnosing or fixing anything, and again after each change: the visitor can also press buttons on the page. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { nodes: { type: "array", items: { type: "string" }, description: "Optional node ids to limit the answer; omit for all nodes." } },
      },
      execute: (args) => {
        const s = App.page.getState();
        if (args && args.nodes && args.nodes.length) {
          s.nodes = s.nodes.filter((n) => args.nodes.includes(n.id));
        }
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
      description: "Inject a failure into the digital twin: traffic_spike (set rps; omit it for the preset's flash-sale peak), steady (back to baseline traffic), kill_node, slow_node or restore_node (set target). It is simulated in the browser, so it is safe, and the visitor sees it live. It waits about a second while the simulation settles, then returns the new state. Only call it when the visitor asks for a test.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["kind"],
        properties: {
          kind: { type: "string", enum: ["traffic_spike", "steady", "kill_node", "slow_node", "restore_node"], description: "The chaos to inject." },
          rps: { type: "integer", minimum: 100, maximum: 200000, description: "Requests per second for traffic_spike." },
          target: { type: "string", enum: NODE_IDS, description: "Node id for kill_node, slow_node or restore_node, from inspect_node_queue_depth." },
        },
      },
      execute: (args) => App.page.injectChaos(args),
    };
  }

  static deploy() {
    return {
      name: "deploy_resilience_pattern",
      description: "Apply one resilience pattern to the live topology. redis_cache (inserts an 85% hit cache before the DB; if one exists but is dead it restarts it), rate_limiter (target node, value = max requests per second), circuit_breaker (target node: wraps calls to it, with stale fallback), read_replica (value = 1 to 3 replicas), autoscale (target node, value = desired instance count, capped by the node's maxInstances), retry_backoff (damps client retry storms). Reversible in the simulator; check each result's ok flag and read the state it returns. Size autoscale and limiters from arrivalRps and capacityRps in inspect_node_queue_depth.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["pattern"],
        properties: {
          pattern: { type: "string", enum: ["redis_cache", "rate_limiter", "circuit_breaker", "read_replica", "autoscale", "retry_backoff"], description: "The pattern to apply." },
          target: { type: "string", enum: NODE_IDS, description: "Node id for rate_limiter, circuit_breaker and autoscale." },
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
