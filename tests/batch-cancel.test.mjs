// Cancelling a mistaken batch and correcting its work date before it leaves the factory.
// Reported by a bottle supervisor: a batch was recorded with the wrong date and could not be
// fixed or removed before "Send to fulfilment".
import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCommand,
  batchLock,
  ConflictError,
  createDraft,
  isCalendarDate,
} from "@operator/web/src/lib/draft.ts";
import { effectiveCapabilities } from "@operator/web/src/lib/access.ts";

const member = (role) => ({
  kind: "member",
  role,
  name: `SV ${role}`,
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
const byCode = (s, code) => s.batches.find((b) => b.code === code);

/**
 * The reported case: a fully recorded bottle batch, nothing sent to fulfilment yet.
 */
const recordedBottle = () => {
  let s = run(createDraft(), "batch", {
    product: "cav",
    code: "CN0028",
    date: "2026-10-15",
    target: 887,
  });
  const { id } = byCode(s, "CN0028");
  for (let step = 0; step < 4; step += 1) {
    s = run(s, "step", {
      id,
      step,
      pic: `PIC ${step}`,
      ...(step === 3 && { qty: 887, qc: "pass" }),
    });
  }
  return { s, id };
};
const plannedSachet = () => {
  const s = run(createDraft(), "batch", {
    product: "ady",
    code: "ADY-MISTAKE",
    date: "2026-10-14",
  });
  return { s, id: byCode(s, "ADY-MISTAKE").id };
};

test("a recorded but unsent bottle batch is cancelled, never deleted, with reason, PIC and audit entry", () => {
  const { s, id } = recordedBottle();
  const before = byCode(s, "CN0028");
  assert.equal(before.actual, 887);
  assert.equal(before.sent, 0);
  assert.equal(batchLock(s, before), null);
  const next = run(s, "batch-cancel", {
    id,
    reason: "Recorded with the wrong date",
    pic: "Supervisor A",
    expectedVersion: before.version ?? 0,
  });
  const b = byCode(next, "CN0028");
  assert.equal(
    next.batches.length,
    s.batches.length,
    "the batch stays in the records"
  );
  assert.equal(b.cancelled.reason, "Recorded with the wrong date");
  assert.equal(b.cancelled.pic, "Supervisor A");
  assert.equal(b.cancelled.recordedBy.userId, "u-production");
  assert.ok(b.cancelled.at);
  assert.deepEqual(
    b.steps,
    before.steps,
    "recorded steps are kept for history"
  );
  assert.equal(b.version, (before.version ?? 0) + 1);
  assert.equal(next.events[0].action, "Batch cancelled");
  assert.equal(next.events[0].entity, id);
  assert.match(next.events[0].detail, /CN0028 .*Supervisor A .*wrong date/u);
  assert.equal(next.events[0].recorder.userId, "u-production");
  assert.equal(batchLock(next, b), "cancelled");
});

test("cancelling needs a reason and a PIC, the production supervisor, and happens once", () => {
  const { s, id } = recordedBottle();
  assert.throws(
    () => run(s, "batch-cancel", { id, pic: "Supervisor A" }),
    /reason/u
  );
  assert.throws(
    () => run(s, "batch-cancel", { id, reason: "Mistake" }),
    /pic/u
  );
  for (const role of ["intake", "outbound", "admin", "management"]) {
    assert.throws(
      () => run(s, "batch-cancel", { id, reason: "Mistake", pic: "X" }, role),
      /does not permit/u,
      role
    );
  }
  // The fictional preview names the responsible role instead.
  assert.throws(
    () =>
      applyCommand(s, {
        type: "batch-cancel",
        role: "intake",
        input: { id, reason: "Mistake", pic: "X" },
      }),
    /Production supervisor/u
  );
  const cancelled = run(s, "batch-cancel", { id, reason: "Mistake", pic: "X" });
  assert.throws(
    () => run(cancelled, "batch-cancel", { id, reason: "Again", pic: "X" }),
    /already cancelled/u
  );
  // A stale form (someone changed the batch after it was opened) is a record conflict.
  assert.throws(
    () =>
      run(s, "batch-cancel", {
        id,
        reason: "Mistake",
        pic: "X",
        expectedVersion: 7,
      }),
    ConflictError
  );
});

test("a batch that left the factory or has warehouse records cannot be cancelled", () => {
  const { s, id } = recordedBottle();
  const sent = run(s, "transfer", { id, qty: 100, pic: "F" });
  assert.throws(
    () => run(sent, "batch-cancel", { id, reason: "Mistake", pic: "X" }),
    /already been sent to fulfilment\. It can no longer be cancelled/u
  );
  // Sachet batches leave the factory when they are sent to the warehouse.
  let { s: sachet, id: sachetId } = plannedSachet();
  for (const stage of ["mixing", "filling"]) {
    sachet = run(sachet, "machine", { id: sachetId, stage, pic: "P" });
  }
  sachet = run(sachet, "transfer", { id: sachetId, pic: "F" });
  assert.throws(
    () =>
      run(sachet, "batch-cancel", {
        id: sachetId,
        reason: "Mistake",
        pic: "X",
      }),
    /sent to the warehouse/u
  );
  sachet = run(
    sachet,
    "receive-ady",
    { batchId: sachetId, pic: "R" },
    "intake"
  );
  assert.throws(
    () =>
      run(sachet, "batch-correct", {
        id: sachetId,
        field: "date",
        date: "2026-10-13",
        reason: "x",
        pic: "X",
      }),
    /sent to the warehouse\. Its work date can no longer be corrected/u
  );
  // Any stock carton recorded against the batch (for example older data) also blocks it.
  const carton = structuredClone(s);
  carton.cartons.unshift({
    id: "c-legacy",
    ref: "CN0028",
    batchId: id,
    product: "cav",
    unit: "bottle",
    qty: 5,
    rack: "A",
    pic: "R",
    at: "2026-10-15T08:00:00.000Z",
  });
  assert.throws(
    () => run(carton, "batch-cancel", { id, reason: "Mistake", pic: "X" }),
    /warehouse receipts or stock cartons/u
  );
});

test("a cancelled batch is refused by every command that records against it", () => {
  const { s, id } = recordedBottle();
  const open = run(s, "batch", {
    product: "gly",
    code: "GLY-OPEN",
    date: "2026-10-15",
    target: 5,
  });
  const openId = byCode(open, "GLY-OPEN").id;
  let c = run(open, "batch-cancel", { id, reason: "Mistake", pic: "X" });
  c = run(c, "batch-cancel", { id: openId, reason: "Planned twice", pic: "X" });
  const refused = /was cancelled/u;
  assert.throws(() => run(c, "transfer", { id, qty: 1, pic: "F" }), refused);
  assert.throws(
    () => run(c, "step", { id: openId, step: 0, pic: "P" }),
    refused
  );
  assert.throws(
    () =>
      run(c, "change-step-pic", {
        id,
        step: 0,
        kind: "correction",
        pic: "Q",
        reason: "x",
      }),
    refused
  );
  assert.throws(
    () =>
      run(c, "batch-correct", {
        id,
        field: "date",
        date: "2026-10-14",
        reason: "x",
        pic: "X",
      }),
    /cancelled\. Its record can no longer be changed/u
  );
  assert.throws(
    () =>
      run(c, "receive", { batchId: id, qty: 1, rack: "A", pic: "R" }, "intake"),
    refused
  );
  let { s: sachet, id: sachetId } = plannedSachet();
  sachet = run(sachet, "batch-cancel", {
    id: sachetId,
    reason: "Mistake",
    pic: "X",
  });
  assert.throws(
    () => run(sachet, "machine", { id: sachetId, stage: "mixing", pic: "P" }),
    refused
  );
  assert.throws(
    () => run(sachet, "transfer", { id: sachetId, pic: "F" }),
    refused
  );
  assert.throws(
    () =>
      run(sachet, "stage-rework", {
        id: sachetId,
        stage: "mixing",
        pic: "P",
        reason: "x",
      }),
    refused
  );
  assert.throws(
    () => run(sachet, "receive-ady", { batchId: sachetId, pic: "R" }, "intake"),
    refused
  );
});

test("the batch number of a cancelled batch stays reserved", () => {
  const { s, id } = recordedBottle();
  const c = run(s, "batch-cancel", { id, reason: "Mistake", pic: "X" });
  assert.throws(
    () =>
      run(c, "batch", {
        product: "cav",
        code: "cn0028",
        date: "2026-10-16",
        target: 887,
      }),
    /cancelled batch and stays reserved/u
  );
  const next = run(c, "batch", {
    product: "cav",
    code: "CN0028-R",
    date: "2026-10-16",
    target: 887,
  });
  assert.equal(byCode(next, "CN0028-R").cancelled, undefined);
});

test("the work date is corrected with a reason and PIC, keeping every recorded step", () => {
  const { s, id } = recordedBottle();
  const before = byCode(s, "CN0028");
  const next = run(s, "batch-correct", {
    id,
    field: "date",
    date: "2026-10-16",
    reason: "Forgot to change the date when planning",
    pic: "Supervisor A",
    expectedVersion: before.version ?? 0,
  });
  const b = byCode(next, "CN0028");
  assert.equal(b.date, "2026-10-16");
  assert.deepEqual(b.steps, before.steps);
  assert.equal(b.actual, 887);
  assert.equal(b.corrections.length, 1);
  const [{ id: correctionId, at, recordedBy, ...correction }] = b.corrections;
  assert.ok(correctionId && at);
  assert.deepEqual(correction, {
    field: "date",
    from: "2026-10-15",
    to: "2026-10-16",
    reason: "Forgot to change the date when planning",
    pic: "Supervisor A",
  });
  assert.equal(recordedBy.userId, "u-production");
  assert.equal(b.revisions, undefined, "not a revision after transfer");
  assert.equal(next.events[0].action, "Batch date corrected");
  assert.match(next.events[0].detail, /2026-10-15 → 2026-10-16/u);
  // A second correction is appended, never replacing the first.
  const again = run(next, "batch-correct", {
    id,
    field: "date",
    date: "2026-10-15",
    reason: "Back to the planning date",
    pic: "Supervisor A",
  });
  assert.deepEqual(
    byCode(again, "CN0028").corrections.map((c) => c.to),
    ["2026-10-16", "2026-10-15"]
  );
  // Still in the factory: it can be sent afterwards as usual.
  const sent = run(next, "transfer", { id, qty: 887, pic: "F" });
  assert.equal(byCode(sent, "CN0028").sent, 887);
  assert.throws(
    () =>
      run(sent, "batch-correct", {
        id,
        field: "date",
        date: "2026-10-15",
        reason: "x",
        pic: "X",
      }),
    /already been sent to fulfilment\. Its work date can no longer be corrected/u
  );
});

test("date corrections are validated", () => {
  const { s, id } = recordedBottle();
  const input = { id, field: "date", reason: "Wrong date", pic: "X" };
  for (const date of [
    "2026-02-30",
    "16/10/2026",
    "2026-10-16T08:00",
    "tomorrow",
  ]) {
    assert.throws(
      () => run(s, "batch-correct", { ...input, date }),
      /calendar date/u,
      date
    );
  }
  assert.throws(() => run(s, "batch-correct", { ...input, date: "" }), /date/u);
  assert.throws(
    () => run(s, "batch-correct", { ...input, date: "2026-10-15" }),
    /different work date/u
  );
  assert.throws(
    () =>
      run(s, "batch-correct", { ...input, field: "code", date: "2026-10-16" }),
    /work date/u
  );
  assert.throws(
    () => run(s, "batch-correct", { ...input, date: "2026-10-16", reason: "" }),
    /reason/u
  );
  assert.throws(
    () => run(s, "batch-correct", { ...input, date: "2026-10-16", pic: "" }),
    /pic/u
  );
  assert.throws(
    () => run(s, "batch-correct", { ...input, date: "2026-10-16" }, "intake"),
    /does not permit/u
  );
  // Recorded actual times stay on or after the work date.
  let { s: sachet, id: sachetId } = plannedSachet();
  sachet = run(sachet, "machine", {
    id: sachetId,
    stage: "mixing",
    pic: "P",
    occurredAt: "2026-10-14T09:00",
  });
  const sachetInput = { id: sachetId, field: "date", reason: "x", pic: "X" };
  assert.throws(
    () => run(sachet, "batch-correct", { ...sachetInput, date: "2026-10-15" }),
    /cannot be after work already recorded on 2026-10-14/u
  );
  const earlier = run(sachet, "batch-correct", {
    ...sachetInput,
    date: "2026-10-13",
  });
  assert.equal(byCode(earlier, "ADY-MISTAKE").date, "2026-10-13");
  assert.equal(isCalendarDate("2028-02-29"), true);
  assert.equal(isCalendarDate("2027-02-29"), false);
});

test("a supervisor of another site cannot cancel or correct this site's batch", () => {
  const { s, id } = recordedBottle();
  s.batches.find((x) => x.id === id).siteId = "site-b";
  assert.throws(
    () => run(s, "batch-cancel", { id, reason: "Mistake", pic: "X" }),
    /another site/u
  );
  assert.throws(
    () =>
      run(s, "batch-correct", {
        id,
        field: "date",
        date: "2026-10-16",
        reason: "x",
        pic: "X",
      }),
    /another site/u
  );
});
