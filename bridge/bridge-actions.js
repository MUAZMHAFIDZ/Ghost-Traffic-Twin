// The action this site shares with other agent sites through its action bridge.
// The bridge frame has no page, so it can only share a read of facts that do not depend
// on one visitor's simulation: the default SLA targets and the preset topologies.
import { PRESETS } from "../js/sim.js";

class BridgeActions {
  /** Every site may read these public defaults. */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.readSlaAction());
  }

  static readSlaAction() {
    return {
      name: "read_sla_targets",
      description: "Read Ghost-Traffic-Twin's default SLA targets and the topologies it can chaos-test (service names, baseline and flash-sale load). It does not read any visitor's live simulation. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: BridgeActions.readSla,
    };
  }

  static readSla() {
    return {
      defaultP99LatencyTargetMs: 500,
      defaultErrorBudgetPct: 1,
      topologies: Object.entries(PRESETS).map(([id, p]) => ({
        id, name: p.name, baselineRps: p.baseRps, flashRps: p.flashRps,
        services: p.nodes.filter((n) => n.kind !== "source").map((n) => n.label),
      })),
      page: "To run a test, open the site and use its assistant.",
    };
  }
}

export const registerActions = BridgeActions.registerActions;
