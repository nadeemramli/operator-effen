// 2026-12-29: "This site's records are full" refused saves at the live site. The fixed
// per-list ceilings are gone, sort counts keep a digest instead of the day's order list,
// and finished records move to an archive (20261229100000_operator_archive.sql).
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  applyCommand,
  archivedRefs,
  archiveHolds,
  createDraft,
  dailyTally,
  demandFingerprint,
  emptyHistory,
  mergeHistory,
  sameDemand,
  withHistory,
  workspaceUsage,
  WORKSPACE_BYTES,
  WORKSPACE_FULL,
} from "@operator/web/src/lib/draft.ts";
import { sha256Hex } from "@operator/web/src/lib/sha256.ts";
import {
  archiveDue,
  archivedBatchCode,
  archiveRecords,
  loadHistory,
  restoreRecords,
  restoreSortCounts,
} from "@operator/web/src/lib/workspace-store.ts";
import { effectiveCapabilities } from "@operator/web/src/lib/capabilities.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf-8");
// The source with calls on one line, however the formatter wraps them.
const route = read("../apps/web/src/app/api/draft/route.ts")
  .replaceAll(/\s+/gu, " ")
  .replaceAll("( ", "(")
  .replaceAll(/,?\s+\)/gu, ")");
const member = (role) => ({
  kind: "member",
  role,
  name: `Synthetic ${role}`,
  userId: `u-${role}`,
  siteId: "site-a",
});
const run = (s, type, input, role = "production") =>
  applyCommand(s, {
    type,
    role,
    input,
    actor: member(role),
    capabilities: effectiveCapabilities(role),
  });

test("sha256Hex matches the platform digest, as the database migration computes it", () => {
  const big = JSON.stringify(
    Array.from({ length: 3000 }, (_, i) => [
      `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      2,
    ])
  );
  for (const text of [
    "",
    "abc",
    "a".repeat(55),
    "a".repeat(56),
    "a".repeat(64),
    "a".repeat(119),
    "Penyelia 🌿 é",
    '[["o1",2]]',
    big,
  ]) {
    assert.equal(
      sha256Hex(text),
      createHash("sha256").update(text, "utf-8").digest("hex")
    );
  }
});

test("a sort count keeps a fixed-size digest of the day's demand, not the order list", () => {
  let s = createDraft();
  s.orders = [];
  s.issues = [];
  s.sortCounts = [];
  const date = "2026-09-24";
  for (let i = 0; i < 40; i += 1) {
    s = run(
      s,
      "order",
      {
        awb: `TEST-${i}`,
        product: "cav",
        channel: "TikTok",
        package: "PK50",
        expected: 50,
        date,
      },
      "outbound"
    );
    s = run(
      s,
      "review-order",
      { id: s.orders[0].id, pic: "Reviewer" },
      "outbound"
    );
  }
  const print = demandFingerprint(s, date, "cav");
  assert.match(print, /^sha256:[0-9a-f]{64}$/u);
  s = run(
    s,
    "sort-count",
    { date, product: "cav", counted: 2000, pic: "Supervisor" },
    "outbound"
  );
  assert.equal(s.sortCounts[0].fingerprint, print);
  assert.ok(
    JSON.stringify(s.sortCounts[0]).length < 400,
    "a count stays small whatever the AWB volume"
  );
  assert.equal(
    dailyTally(s, date).find((t) => t.product === "cav").stale,
    false
  );
  // A late order changes the demand: the count is stale, as before.
  s = run(
    s,
    "order",
    {
      awb: "TEST-LATE",
      product: "cav",
      channel: "TikTok",
      package: "PK50",
      expected: 50,
      date,
    },
    "outbound"
  );
  s = run(
    s,
    "review-order",
    { id: s.orders[0].id, pic: "Reviewer" },
    "outbound"
  );
  assert.equal(
    dailyTally(s, date).find((t) => t.product === "cav").stale,
    true
  );
});

test("counts recorded before the change (the stored list) still compare correctly", () => {
  const list = JSON.stringify([
    ["o1", 2],
    ["o2", 1],
  ]);
  const digest = `sha256:${sha256Hex(list)}`;
  assert.equal(
    sameDemand(list, digest),
    true,
    "an old count against unchanged demand"
  );
  assert.equal(sameDemand(digest, digest), true);
  assert.equal(
    sameDemand(JSON.stringify([["o1", 2]]), digest),
    false,
    "an old count, demand changed"
  );
  assert.equal(sameDemand(`sha256:${"0".repeat(64)}`, digest), false);
});

test("no list has a record ceiling any more: only the size of the document limits a site", () => {
  let s = createDraft();
  const [batch] = s.batches;
  const [carton] = s.cartons;
  // Well past the old ceilings of 200 batches and 500 cartons / sachet receipts.
  s.batches = Array.from({ length: 450 }, (_, i) => ({
    ...batch,
    id: `b${i}`,
    code: `OLD-${i}`,
  }));
  s.cartons = Array.from({ length: 900 }, (_, i) => ({
    ...carton,
    id: `c${i}`,
    batchId: `b${i % 450}`,
  }));
  s.adypocideReceipts = Array.from({ length: 700 }, (_, i) => ({
    id: `r${i}`,
    ref: `OLD-${i}`,
    batchId: `b${i % 450}`,
    pic: "P",
    at: "2026-01-01T00:00:00.000Z",
    stockedAt: "2026-01-01T00:00:00.000Z",
  }));
  s.returns = Array.from({ length: 2100 }, (_, i) => ({
    id: `ret${i}`,
    cartonId: "c0",
    qty: 1,
    reason: "r",
    pic: "P",
    at: "t",
  }));
  s = run(s, "batch", {
    product: "ady",
    code: "NEW-ADY-1",
    date: "2026-12-28",
  });
  s = run(s, "batch", {
    product: "cav",
    code: "NEW-CAV-1",
    date: "2026-12-28",
    target: 100,
  });
  assert.equal(s.batches.length, 452);
  s = run(
    s,
    "return",
    { cartonId: "c0", qty: 1, reason: "Courier return", pic: "Nurul" },
    "intake"
  );
  assert.equal(s.returns.length, 2101);
  const draft = read("../apps/web/src/lib/draft.ts");
  assert.doesNotMatch(
    draft,
    /batches\.length > 200|cartons\.length > 500|returns\?*\.length >= 2000/u
  );
});

test("the API still refuses a save that does not fit, after trying to archive first", () => {
  assert.equal(WORKSPACE_BYTES, 3_600_000);
  assert.match(WORKSPACE_FULL, /records are full/u);
  // Refused only after a forced archive run freed nothing; then logged with its sizes.
  const full = route.indexOf("bytes > WORKSPACE_BYTES");
  assert.ok(full > 0);
  const block = route.slice(full, full + 900);
  assert.match(block, /archiveRecords\(db, membership\.workspaceId, true\)/u);
  assert.match(block, /return \{ stale: true \}/u);
  assert.match(
    block,
    /console\.error\("operator: save refused, workspace document full"/u
  );
  assert.match(block, /throw new Error\(WORKSPACE_FULL\)/u);
});

test("usage reports how full the document is and what fills it", () => {
  const s = createDraft();
  const usage = workspaceUsage(s);
  assert.equal(usage.limit, WORKSPACE_BYTES);
  assert.equal(usage.level, "ok");
  assert.ok(usage.lists[0].bytes >= usage.lists[1].bytes, "largest list first");
  assert.equal(
    usage.lists.find((l) => l.key === "batches").count,
    s.batches.length
  );
  assert.equal(workspaceUsage(s, WORKSPACE_BYTES * 0.6).level, "watch");
  assert.equal(workspaceUsage(s, WORKSPACE_BYTES * 0.85).level, "high");
  assert.equal(workspaceUsage(s, WORKSPACE_BYTES * 0.59).level, "ok");
  assert.equal(workspaceUsage({}).bytes, 0);
});

const bundle = (id, extra = {}) => ({
  batch: {
    id,
    code: id.toUpperCase(),
    product: "ady",
    date: "2026-10-01",
    target: 0,
    actual: 0,
    sent: 0,
    steps: [],
  },
  cartons: [
    {
      id: `${id}-c`,
      ref: id.toUpperCase(),
      batchId: id,
      product: "ady",
      unit: "box",
      qty: 5,
      rack: "A",
      pic: "P",
      at: "t",
    },
  ],
  receipts: [
    {
      id: `${id}-r`,
      ref: id.toUpperCase(),
      batchId: id,
      pic: "P",
      at: "t",
      stockedAt: "t",
    },
  ],
  adjustments: [
    { id: `${id}-a`, cartonId: `${id}-c`, delta: -5, reason: "r", at: "t" },
  ],
  counts: [],
  boxing: [],
  returns: [],
  ...extra,
});

test("older records join what a screen reads; a record in the document always stands", () => {
  const s = createDraft();
  assert.equal(
    withHistory(s, emptyHistory()),
    s,
    "nothing to add leaves the state as it is"
  );
  const liveId = s.batches[0].id;
  const history = {
    batches: [bundle("old-1"), bundle(liveId)],
    trips: [{ id: "t-old", date: "2026-10-01", driver: "D" }],
    sortCounts: [{ id: "s-old", date: "2026-10-01", product: "ady" }],
  };
  const view = withHistory(s, history);
  assert.equal(view.batches.length, s.batches.length + 1);
  assert.equal(
    view.batches.at(-1).id,
    "old-1",
    "older records come after the live ones"
  );
  assert.equal(view.batches.filter((b) => b.id === liveId).length, 1);
  assert.ok(view.cartons.some((c) => c.id === "old-1-c"));
  assert.ok(
    view.cartons.every((c) => c.id !== `${liveId}-c`),
    "a batch back in the document is not read from its archived copy"
  );
  assert.ok(view.adypocideReceipts.some((r) => r.id === "old-1-r"));
  assert.ok(view.adjustments.some((a) => a.id === "old-1-a"));
  assert.ok(view.trips.some((t) => t.id === "t-old"));
  assert.ok(view.sortCounts.some((c) => c.id === "s-old"));
  assert.equal(
    s.batches.some((b) => b.id === "old-1"),
    false,
    "the live state is not changed"
  );
  // Adding the same records twice changes nothing.
  assert.equal(withHistory(view, history).cartons.length, view.cartons.length);
  const merged = mergeHistory(history, {
    batches: [bundle("old-1"), bundle("old-2")],
    trips: [{ id: "t-old" }],
    sortCounts: [],
  });
  assert.deepEqual(
    merged.batches.map((b) => b.batch.id),
    ["old-1", liveId, "old-2"]
  );
  assert.equal(merged.trips.length, 1);
});

test("a command naming a record the document does not hold is looked up in the archive", () => {
  const s = createDraft();
  const input = {
    id: "gone-batch",
    cartonId: s.cartons[0].id,
    receiptId: "gone-receipt",
    pic: "Nurul",
    qty: 2,
  };
  assert.deepEqual(
    archivedRefs(s, input),
    [],
    "no archive, nothing to look up"
  );
  assert.equal(archiveHolds(s), false);
  s.archive = { checkedOn: "2026-12-29", batches: 3, trips: 0, sortCounts: 0 };
  assert.equal(archiveHolds(s), true);
  assert.deepEqual(archivedRefs(s, input), ["gone-batch", "gone-receipt"]);
  assert.deepEqual(
    archivedRefs(s, { id: s.batches[0].id, batchId: s.batches[0].id }),
    []
  );
  assert.deepEqual(
    archivedRefs(s, { id: 7, profileId: "p1", orderId: "o1" }),
    [],
    "only record fields the archive can hold"
  );
  // The API restores before the command runs, and keeps batch numbers unique.
  assert.match(route, /archivedRefs\(current, input\)/u);
  assert.match(route, /restoreRecords\(db, membership\.workspaceId, refs\)/u);
  assert.match(
    route,
    /archivedBatchCode\(db, membership\.workspaceId, input\.code\.trim\(\)\)/u
  );
});

/**
 * A stand-in for the Data API over `operator_archive` and the two archive functions.
 */
const archiveDb = ({ rows = [], functions = true } = {}) => {
  const calls = [];
  return {
    calls,
    rpc(name, args) {
      calls.push({ rpc: name, args });
      if (!functions) {
        return Promise.resolve({ data: null, error: { code: "PGRST202" } });
      }
      return Promise.resolve({
        data: name === "operator_archive_records" ? 3 : 1,
        error: null,
      });
    },
    from(table) {
      const filters = [];
      const query = {
        select: () => query,
        eq: (k, v) => {
          filters.push((r) => r[k] === v);
          return query;
        },
        in: (k, v) => {
          filters.push((r) => v.includes(r[k]));
          return query;
        },
        overlaps: (k, v) => {
          filters.push((r) => r[k].some((x) => v.includes(x)));
          return query;
        },
        ilike: (k, v) => {
          const pattern = new RegExp(
            `^${v
              .split(/([%_])/u)
              .map(
                (part) => ({ "%": ".*", _: "." })[part] ?? RegExp.escape(part)
              )
              .join("")}$`,
            "iu"
          );
          filters.push((r) => pattern.test(r[k]));
          return query;
        },
        order: () => query,
        limit: () => query,
        then(resolve, reject) {
          calls.push({ from: table });
          const result = functions
            ? {
                data: rows.filter((r) => filters.every((f) => f(r))),
                error: null,
              }
            : { data: null, error: { code: "PGRST205" } };
          return Promise.resolve(result).catch(reject).then(resolve);
        },
      };
      return query;
    },
  };
};
const row = (kind, id, extra) => ({
  workspace_id: "w",
  kind,
  id,
  ref: id.toUpperCase(),
  day: "2026-10-01",
  ids: [id],
  ...extra,
});

test("the archive is asked once a day, and not at all before its migration is applied", async () => {
  const doc = createDraft();
  delete doc.awbImports;
  const noon = new Date("2026-12-29T04:00:00Z");
  assert.equal(archiveDue(doc, noon), true);
  assert.equal(
    archiveDue({ ...doc, archive: { checkedOn: "2026-12-29" } }, noon),
    false
  );
  assert.equal(
    archiveDue({ ...doc, archive: { checkedOn: "2026-12-28" } }, noon),
    true
  );
  // 00:30 in Malaysia on the 30th is still the 29th in UTC.
  assert.equal(
    archiveDue(
      { ...doc, archive: { checkedOn: "2026-12-29" } },
      new Date("2026-12-29T16:30:00Z")
    ),
    true
  );
  assert.equal(
    archiveDue({ ...doc, awbImports: [] }, noon),
    false,
    "a document before the table migrations is left alone"
  );
  const ready = archiveDb();
  assert.equal(await archiveRecords(ready, "w"), 3);
  assert.deepEqual(ready.calls[0], {
    rpc: "operator_archive_records",
    args: { p_workspace: "w", p_force: false },
  });
  assert.equal(await archiveRecords(ready, "w", true), 3);
  assert.equal(ready.calls[1].args.p_force, true);
  // Without the migration the function is missing: no error, and no asking on every load.
  assert.equal(
    await archiveRecords(archiveDb({ functions: false }), "w"),
    null
  );
  assert.equal(archiveDue(doc, new Date()), false);
});

test("restore asks the database only when an identifier is really archived", async () => {
  const db = archiveDb({
    rows: [
      row("batch", "b-old", { ids: ["b-old", "c-old"] }),
      row("sortCount", "s1", { day: "2026-10-02" }),
    ],
  });
  assert.equal(await restoreRecords(db, "w", ["c-live"]), 0);
  assert.equal(
    db.calls.some((c) => c.rpc),
    false,
    "no restore call (and no row lock) for a record that is not archived"
  );
  assert.equal(await restoreRecords(db, "w", ["c-old", "c-live"]), 1);
  assert.deepEqual(db.calls.at(-1), {
    rpc: "operator_restore_records",
    args: { p_workspace: "w", p_ids: ["c-old", "c-live"] },
  });
  assert.equal(await restoreRecords(db, "w", []), 0);
  // An old work date's sort counts are found by day, then restored by identifier.
  assert.equal(await restoreSortCounts(db, "w", ["2026-10-03"]), 0);
  assert.equal(await restoreSortCounts(db, "w", ["2026-10-02"]), 1);
  assert.deepEqual(db.calls.at(-1).args.p_ids, ["s1"]);
  assert.equal(
    await restoreRecords(archiveDb({ functions: false }), "w", ["x"]),
    0
  );
});

test("a batch number in the archive is still taken", async () => {
  const db = archiveDb({
    rows: [
      row("batch", "b1", { ref: "ADY-2610-01" }),
      row("trip", "t1", { ref: "ADY-2610-02" }),
    ],
  });
  assert.equal(await archivedBatchCode(db, "w", "ady-2610-01"), true);
  assert.equal(await archivedBatchCode(db, "w", "ADY-2610-0"), false);
  assert.equal(
    await archivedBatchCode(db, "w", "ADY_2610-01"),
    false,
    "wildcards in a number match nothing else"
  );
  assert.equal(
    await archivedBatchCode(db, "w", "ADY-2610-02"),
    false,
    "a driver's name is not a batch number"
  );
  assert.equal(
    await archivedBatchCode(
      archiveDb({ functions: false }),
      "w",
      "ADY-2610-01"
    ),
    false
  );
});

test("screens read archived batches whole, under one batch number", async () => {
  const doc = bundle("b-old");
  doc.cartons[0].ref = "LEGACY-REF";
  const db = archiveDb({
    rows: [
      row("batch", "b-old", { doc, ids: ["b-old", "b-old-c"] }),
      row("trip", "t-old", { doc: { id: "t-old", date: "2026-10-01" } }),
      row("sortCount", "s-old", {
        doc: { id: "s-old", date: "2026-10-01" },
        day: "2026-10-05",
      }),
    ],
  });
  const byDay = await loadHistory(db, "w", { days: ["2026-10-01"], ids: [] });
  assert.deepEqual(
    [byDay.batches.length, byDay.trips.length, byDay.sortCounts.length],
    [1, 1, 0]
  );
  assert.equal(byDay.batches[0].cartons[0].ref, "B-OLD");
  assert.equal(byDay.batches[0].cartons[0].legacyRef, "LEGACY-REF");
  assert.deepEqual(byDay.batches[0].returns, []);
  const byId = await loadHistory(db, "w", {
    days: ["2026-10-01"],
    ids: ["b-old-c"],
    q: "b-ol",
  });
  assert.equal(
    byId.batches.length,
    1,
    "a record found three ways is returned once"
  );
  assert.deepEqual(
    await loadHistory(archiveDb({ functions: false }), "w", {
      days: ["2026-10-01"],
      ids: [],
    }),
    emptyHistory()
  );
  assert.deepEqual(
    await loadHistory(db, "w", { days: [], ids: [] }),
    emptyHistory()
  );
});

test("the migrations keep what the application relies on", () => {
  const archive = read(
    "../supabase/migrations/20261229100000_operator_archive.sql"
  );
  // Open stock, receipts awaiting their count and unsent output never leave the document.
  assert.match(archive, /\+ coalesce\(m\.qty, 0\) = 0/u);
  assert.match(archive, /coalesce\(r\.awaiting, false\) is false/u);
  assert.match(archive, /array\[30, 14, 7\]/u);
  assert.match(archive, /<= 1500000/u);
  // Additive: the commit function and its rules are not replaced here.
  assert.doesNotMatch(
    archive,
    /create or replace function public\.operator_commit_workspace/u
  );
  const digest = read(
    "../supabase/migrations/20261229090000_operator_sort_count_digest.sql"
  );
  assert.match(
    digest,
    /'sha256:' \|\| encode\(\s*extensions\.digest\(convert_to\(/u
  );
  for (const name of [
    "20261229090000_operator_sort_count_digest",
    "20261229100000_operator_archive",
  ]) {
    assert.ok(read(`../supabase/rollback/${name}.down.sql`).length > 100);
  }
});
