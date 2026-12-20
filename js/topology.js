export const KINDS = ["source", "gateway", "auth", "backend", "service", "db", "cache", "queue", "worker"];
const APPLICATION_STACKS = ["Node.js / Express", "Node.js / NestJS", "Python / FastAPI", "Python / Django", "Go / Gin", "Java / Spring Boot", "C# / ASP.NET Core", "PHP / Laravel", "Rust / Axum"];
const WORKER_STACKS = ["Python / Celery", "Python / RQ", "Node.js / BullMQ", "Go", "Java / Spring Boot", "C# / .NET Worker", "Rust / Tokio", "PHP / Laravel Queue"];
export const TECHNOLOGIES = {
  source: [],
  gateway: ["NGINX", "Envoy", "Kong", "Traefik", "HAProxy"],
  auth: ["Keycloak", "Ory", "Auth.js", ...APPLICATION_STACKS],
  backend: APPLICATION_STACKS,
  service: [...new Set([...APPLICATION_STACKS, ...WORKER_STACKS])],
  db: ["PostgreSQL", "MySQL", "MariaDB", "MongoDB", "CockroachDB", "ClickHouse", "TimescaleDB"],
  cache: ["Redis", "Valkey", "Memcached"],
  queue: ["Apache Kafka", "RabbitMQ", "NATS JetStream", "Redis Streams", "Apache Pulsar"],
  worker: WORKER_STACKS,
};
const number = (minimum, maximum, type = "number") => ({ type, minimum, maximum });
const text = (maxLength) => ({ type: "string", minLength: 1, maxLength });
export const topologySchema = {
  type: "object", additionalProperties: false,
  required: ["name", "baseRps", "flashRps", "nodes", "edges"],
  properties: {
    name: text(80), baseRps: number(100, 66666, "integer"), flashRps: number(100, 200000, "integer"),
    nodes: { type: "array", minItems: 2, maxItems: 40, items: {
      type: "object", additionalProperties: false, required: ["id", "label", "kind", "x", "y"],
      properties: {
        id: { ...text(40), description: "Unique id beginning with a letter, followed by letters, digits, underscores or hyphens." }, label: text(80),
        kind: { type: "string", enum: KINDS }, x: number(0, 1), y: number(0, 1),
        technology: { ...text(60), description: "Optional technology, language or framework for a service (e.g. Redis, PostgreSQL, Node.js / NestJS, Python / Celery). Defaults to Generic. Metadata for planning, not a benchmark; capacity and sizing assumptions remain explicit." },
        cap: { ...number(1, 200000), description: "Required for services: requested throughput in requests per second per instance, capped by the role-based CPU and RAM model." },
        inst: { ...number(1, 24, "integer"), description: "Required for services: running instance count." },
        max: { ...number(1, 24, "integer"), description: "Optional maximum instances; defaults to 24 (database defaults to its instance count)." },
        base: { ...number(0.1, 1000), description: "Optional unloaded processing latency in milliseconds; omit for default 10 ms. Typical simulated values 1-60 ms." },
        hit: { ...number(0, 0.99), description: "Optional cache hit ratio, default 0.85." },
        async: { type: "boolean", description: "Optional asynchronous service; defaults to true for worker, false otherwise." },
      },
    } },
    edges: { type: "array", minItems: 1, maxItems: 120, items: {
      type: "object", additionalProperties: false, required: ["from", "to", "w"],
      properties: { from: text(40), to: text(40), w: { ...number(0.01, 1), description: "Fraction of upstream calls routed to this dependency; independent fan-out weights need not sum to 1." } },
    } },
  },
};

export function validateTopology(p) {
  const bad = reason => ({ ok: false, reason });
  const validText = value => typeof value === "string" && value.trim().length > 0 && value.length <= 80 && !/[\x00-\x1f\x7f]/.test(value);
  const range = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
  const integer = (v, min, max) => Number.isInteger(v) && range(v, min, max);
  if (!p || !validText(p.name) || !integer(p.baseRps, 100, 66666) || !integer(p.flashRps, p.baseRps, 200000)) return bad("Use a name, baseline 100–66,666 rps and peak between baseline and 200,000 rps.");
  if (!Array.isArray(p.nodes) || p.nodes.length < 2 || p.nodes.length > 40 || !Array.isArray(p.edges) || p.edges.length < 1 || p.edges.length > 120) return bad("Use 2–40 nodes and 1–120 connections.");
  const ids = new Set();
  const nodes = [];
  for (const n of p.nodes) {
    if (!n || typeof n.id !== "string" || !/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(n.id) || ids.has(n.id)) return bad("Every node needs a unique alphanumeric id (letters, digits, _ or -).");
    if (!validText(n.label) || !KINDS.includes(n.kind) || !range(n.x, 0, 1) || !range(n.y, 0, 1)) return bad("Invalid name, type or position for " + n.id);
    ids.add(n.id);
    const node = { id: n.id, label: n.label, kind: n.kind, x: n.x, y: n.y };
    if (n.kind !== "source") {
      const technology = n.technology ?? "Generic";
      if (!validText(technology) || technology.length > 60) return bad("Invalid technology for " + n.id);
      const { cap, inst, base = 10, max = n.kind === "db" ? inst : 24, hit = 0.85, async = n.kind === "worker" } = n;
      if (!range(cap, 1, 200000) || !integer(inst, 1, 24) || !integer(max, inst, 24) || !range(base, 0.1, 1000) || !range(hit, 0, 0.99) || typeof async !== "boolean") return bad("Invalid capacity, instance count, latency or cache settings for " + n.id);
      Object.assign(node, { technology, cap, inst, base, max, async, hit: n.kind === "cache" ? hit : 0 });
    }
    nodes.push(node);
  }
  const sources = nodes.filter(n => n.kind === "source");
  if (sources.length !== 1) return bad("Exactly one traffic source is required.");
  const incoming = new Map(nodes.map(n => [n.id, 0]));
  const outgoing = new Map(nodes.map(n => [n.id, []]));
  const seen = new Set();
  const edges = [];
  for (const e of p.edges) {
    if (!e || !ids.has(e.from) || !ids.has(e.to) || e.from === e.to || e.to === sources[0].id || !range(e.w, 0.01, 1)) return bad("Connections need valid distinct endpoints, weight 0.01–1 and no incoming source edge.");
    const key = e.from + ">" + e.to;
    if (seen.has(key)) return bad("Duplicate connection: " + key);
    seen.add(key);
    incoming.set(e.to, incoming.get(e.to) + 1);
    outgoing.get(e.from).push(e.to);
    edges.push({ from: e.from, to: e.to, w: e.w });
  }
  const pending = [sources[0].id];
  let visited = 0;
  while (pending.length) {
    const id = pending.pop();
    visited++;
    for (const to of outgoing.get(id)) {
      incoming.set(to, incoming.get(to) - 1);
      if (incoming.get(to) === 0) pending.push(to);
    }
  }
  if (visited !== nodes.length) return bad("Every service must be reachable from the source and connections must be acyclic.");
  return { ok: true, topology: { name: p.name, baseRps: p.baseRps, flashRps: p.flashRps, nodes, edges } };
}
