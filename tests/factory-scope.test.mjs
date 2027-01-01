// Production supervisors limited to one factory (20261007090000_operator_factory_scope).
// The API server refuses before the domain rules run (factoryDenial) and re-checks the
// resulting state (outOfFactory) the same way the database does on the signed state.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyCommand,
  createDraft,
  isSachet,
  products,
} from "@operator/web/src/lib/draft.ts";
import {
  asFactory,
  effectiveCapabilities,
  factoryDenial,
  outOfFactory,
} from "@operator/web/src/lib/access.ts";
import { commandRules } from "@operator/web/src/lib/capabilities.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf-8");
const sql = read(
  "../supabase/migrations/20261007090000_operator_factory_scope.sql"
);
// Products added later redefine operator_private.product_factory; the newest wins.
const factoryMap = read(
  "../supabase/migrations/20261209090000_operator_luminosyl_cissupetide_sachet.sql"
);
// The source with calls on one line, however the formatter wraps them.
const route = read("../apps/web/src/app/api/draft/route.ts")
  .replaceAll(/\s+/gu, " ")
  .replaceAll("( ", "(")
  .replaceAll(/,?\s+\)/gu, ")");

const member = (role) => ({
  kind: "member",
  role,
  name: role,
  userId: `u-${role}`,
  siteId: "site-a",
});
const apply = (s, type, input) =>
  applyCommand(s, {
    type,
    role: "production",
    input,
    actor: member("production"),
    capabilities: effectiveCapabilities("production"),
  });
// The API command path for a member with a factory scope: pre-check, domain rules, re-check.
const save = (s, factory, type, input) => {
  const denied = factoryDenial(factory, type, input, s.batches);
  if (denied) {
    return { denied };
  }
  const next = apply(s, type, input);
  const outside = outOfFactory(factory, s, next);
  return outside.length ? { denied: outside.join(", ") } : { state: next };
};
const bottleId = (s) => s.batches.find((b) => !isSachet(b.product)).id;
const sachetId = (s) => s.batches.find((b) => isSachet(b.product)).id;

test("the database maps products to the same factories as the app", () => {
  const body = factoryMap.slice(
    factoryMap.indexOf(
      "create or replace function operator_private.product_factory"
    ),
    factoryMap.indexOf(
      "$$;",
      factoryMap.indexOf(
        "create or replace function operator_private.product_factory"
      )
    )
  );
  const ids = (factory) =>
    body
      .match(
        new RegExp(`when p_product in \\(([^)]+)\\) then '${factory}'`, "u")
      )[1]
      .match(/'([a-z]+)'/gu)
      .map((x) => x.slice(1, -1));
  const sachet = ids("sachet");
  const bottle = ids("bottle");
  assert.deepEqual(
    sachet.toSorted(),
    products
      .filter((p) => p.factory === "sachet")
      .map((p) => p.id)
      .toSorted()
  );
  assert.deepEqual(
    bottle.toSorted(),
    products
      .filter((p) => p.factory === "bottle")
      .map((p) => p.id)
      .toSorted()
  );
});

test("only production memberships carry a bottle or sachet scope", () => {
  assert.match(sql, /check \(factory in \('bottle', 'sachet'\)\)/u);
  assert.match(sql, /check \(factory is null or role = 'production'\)/u);
  assert.equal(asFactory("sachet"), "sachet");
  assert.equal(asFactory("bottle"), "bottle");
  assert.equal(asFactory("capsule"), undefined);
  assert.equal(asFactory(null), undefined);
});

test("a sachet supervisor cannot change a bottle batch with any production command", () => {
  const s = createDraft();
  const id = bottleId(s);
  const attempts = [
    ["batch", { product: "cav", code: "X-1", date: "2026-10-07", target: 5 }],
    ["step", { id, step: 0, pic: "P", qty: 1, qc: "not-recorded" }],
    ["transfer", { id, qty: 1, pic: "P" }],
    ["machine", { id, stage: "mixing", pic: "P" }],
    ["stage-rework", { id, stage: "mixing", pic: "P", reason: "x" }],
    ["stage-correct", { id, stage: "mixing", field: "machine", reason: "x" }],
    [
      "change-step-pic",
      { id, step: 0, kind: "correction", pic: "Q", reason: "x" },
    ],
    ["route-review", { id, decision: "upgrade", reason: "x" }],
    ["batch-cancel", { id, reason: "x", pic: "P" }],
    [
      "batch-correct",
      { id, field: "date", date: "2026-10-06", reason: "x", pic: "P" },
    ],
    ["stage-skip", { id, stage: "hologram", reason: "x" }],
    [
      "wrapping-count",
      { id, stage: "wrapping", pic: "P", boxes: 1, rack: "R" },
    ],
    ["receive-ady", { batchId: id, pic: "P" }],
    ["stock-in-ady", { batchId: id, boxes: 1, rack: "R", pic: "P" }],
  ];
  for (const [type, input] of attempts) {
    const result = save(s, "sachet", type, input);
    assert.match(result.denied ?? "", /sachet factory only/u, type);
  }
  // Every production command that writes batches is covered by the list above.
  const batchCommands = Object.entries(commandRules)
    .filter(([, rule]) => rule.stateKeys.includes("batches"))
    .map(([type]) => type);
  assert.deepEqual(
    batchCommands.toSorted(),
    attempts.map(([type]) => type).toSorted()
  );
});

test("a bottle supervisor cannot change a sachet batch or the machine register", () => {
  const s = createDraft();
  const id = sachetId(s);
  for (const [type, input] of [
    [
      "batch",
      { product: "ady", code: "X-2", date: "2026-10-07", route: "sachet-v2" },
    ],
    ["machine", { id, stage: "mixing", pic: "P" }],
    ["transfer", { id, pic: "P" }],
    ["batch-cancel", { id, reason: "x", pic: "P" }],
    ["machine-create", { stage: "mixing", name: "Mixer 9" }],
  ]) {
    assert.match(
      save(s, "bottle", type, input).denied ?? "",
      /factory only/u,
      type
    );
  }
});

test("scoped supervisors keep their own factory; unscoped supervisors keep both", () => {
  let s = createDraft();
  let r = save(s, "sachet", "batch", {
    product: "ady",
    code: "OWN-ADY",
    date: "2026-10-07",
    route: "sachet-v2",
  });
  assert.ok(r.state, r.denied);
  s = r.state;
  r = save(s, "sachet", "machine", {
    id: s.batches[0].id,
    stage: "mixing",
    pic: "P",
  });
  assert.ok(r.state, r.denied);
  r = save(r.state, "sachet", "machine-create", {
    stage: "mixing",
    name: "Mixer 9",
  });
  assert.ok(r.state, r.denied);
  s = r.state;
  r = save(s, "bottle", "batch", {
    product: "gly",
    code: "OWN-GLY",
    date: "2026-10-07",
    target: 4,
  });
  assert.ok(r.state, r.denied);
  s = r.state;
  r = save(s, "bottle", "step", {
    id: s.batches[0].id,
    step: 0,
    pic: "P",
    qty: 4,
    qc: "pass",
  });
  assert.ok(r.state, r.denied);
  // Site-wide records are not factory records.
  r = save(r.state, "bottle", "close", { date: "2026-10-07", note: "Done" });
  assert.ok(r.state, r.denied);
  for (const [type, input] of [
    ["step", { id: bottleId(s), step: 0, pic: "P", qty: 1, qc: "pass" }],
    ["machine", { id: sachetId(s), stage: "filling", pic: "P" }],
  ]) {
    assert.equal(factoryDenial(undefined, type, input, s.batches), null);
    assert.deepEqual(outOfFactory(undefined, s, apply(s, type, input)), []);
  }
});

test("the state re-check catches what the pre-check cannot see, failing closed", () => {
  const s = createDraft();
  const forged = structuredClone(s);
  forged.batches.find((b) => !isSachet(b.product)).target += 1;
  assert.deepEqual(outOfFactory("sachet", s, forged), [
    s.batches.find((b) => !isSachet(b.product)).code,
  ]);
  const unknown = structuredClone(s);
  unknown.batches.unshift({
    ...s.batches[0],
    id: "u",
    code: "UNKNOWN",
    product: "xyz",
  });
  assert.deepEqual(outOfFactory("sachet", s, unknown), ["UNKNOWN"]);
  assert.deepEqual(outOfFactory("bottle", s, unknown), ["UNKNOWN"]);
  assert.match(
    factoryDenial("sachet", "batch", { product: "xyz" }, s.batches) ?? "",
    /factory only/u
  );
  // Reordering batches is not a change.
  const reordered = structuredClone(s);
  reordered.batches.reverse();
  assert.deepEqual(outOfFactory("sachet", s, reordered), []);
});

test("the API command path applies both checks for every operational save", () => {
  const pre = route.indexOf("factoryDenial(membership.factory");
  // The operational path follows the fictional sandbox in the same handler.
  const apply = route.lastIndexOf("applyCommand(current");
  const post = route.indexOf("outOfFactory(membership.factory");
  const commit = route.indexOf('db.rpc("operator_commit_workspace"');
  assert.ok(pre > 0 && pre < apply && apply < post && post < commit);
  // The database check runs inside the commit function, before the transition checks.
  assert.match(
    sql,
    /perform operator_private\.assert_factory_scope\(v_current\.state, v_new, v_factory\);/u
  );
});

test("Nurokids is a bottle product: the bottle supervisor plans it, the sachet one cannot", () => {
  const s = createDraft();
  const input = {
    product: "nur",
    code: "NK-1",
    date: "2026-10-16",
    target: 100,
  };
  const planned = save(s, "bottle", "batch", input);
  assert.ok(planned.state, planned.denied);
  const batch = planned.state.batches.find((b) => b.code === "NK-1");
  assert.equal(isSachet(batch.product), false);
  assert.equal(
    batch.steps.length,
    s.batches.find((b) => b.product === "cav").steps.length
  );
  assert.match(
    save(s, "sachet", "batch", input).denied ?? "",
    /sachet factory only/u
  );
});

test("Luminosyl and Cissupetide are sachet products at the sachet factory", () => {
  const s = createDraft();
  for (const [product, code] of [
    ["lum", "LUM-1"],
    ["cis", "CIS-1"],
  ]) {
    const input = { product, code, date: "2026-12-09", route: "sachet-v2" };
    const planned = save(s, "sachet", "batch", input);
    assert.ok(planned.state, planned.denied);
    const batch = planned.state.batches.find((b) => b.code === code);
    assert.equal(isSachet(batch.product), true);
    assert.deepEqual(
      batch.steps.map((step) => step.sachetStage),
      s.batches.find((b) => b.product === "ady").route.stages
    );
    assert.match(
      save(s, "bottle", "batch", input).denied ?? "",
      /bottle \(capsule\) factory only/u
    );
  }
});
