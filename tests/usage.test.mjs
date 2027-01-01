// Feature usage per role: what a role is meant to use against the usage report rows, and
// the screen list the database accepts (20261116090000_operator_usage.sql).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  expectedUsage,
  isUsageView,
  summarizeRole,
  summarizeUsage,
  usagePeriod,
  usageSince,
  usageViews,
} from "@operator/web/src/lib/usage.ts";
import {
  commandRules,
  memberRoles,
  roleCapabilities,
} from "@operator/web/src/lib/capabilities.ts";
import { allowedViews } from "@operator/web/src/lib/landing.ts";

const sql = readFileSync(
  new URL(
    "../supabase/migrations/20261116090000_operator_usage.sql",
    import.meta.url
  ),
  "utf-8"
);
const row = (over) => ({
  role: "outbound",
  userId: "u1",
  name: "SO A",
  profileId: "",
  kind: "command",
  detail: "dispatch",
  uses: 1,
  activeDays: 1,
  lastAt: "2026-11-10T02:00:00Z",
  ...over,
});

test("the database accepts exactly the app's screens", () => {
  const body = sql.slice(
    sql.indexOf("create function operator_private.usage_view")
  );
  const list = body.slice(body.indexOf("p_view in ("), body.indexOf("$$;"));
  const inSql = [...list.matchAll(/'([a-z]+)'/gu)].map(([, v]) => v).toSorted();
  assert.deepEqual(inSql, [...usageViews].toSorted());
  assert.ok(isUsageView("reports"));
  assert.ok(!isUsageView("outbound"));
  assert.ok(!isUsageView(undefined));
});

test("only Management and HR read the report, and nobody reads the table", () => {
  assert.match(
    sql,
    /operator_active_role\(p_workspace\) in \('management', 'hr'\)\) is not true/u
  );
  assert.match(
    sql,
    /revoke all on public\.operator_usage_daily from public, anon, authenticated;/u
  );
  assert.doesNotMatch(
    sql,
    /grant (select|insert|update|delete|all)[^;]*operator_usage_daily/u
  );
  // The roles that read the report are the roles that can open the Reports screen.
  assert.deepEqual(
    memberRoles.filter((r) => allowedViews(r).includes("reports")).toSorted(),
    ["hr", "management"]
  );
});

test("a role is expected to use its screens and every command its capabilities permit", () => {
  for (const role of memberRoles) {
    const expected = expectedUsage(role);
    assert.deepEqual(expected.views, allowedViews(role), role);
    assert.deepEqual(
      expected.capabilities.map((c) => c.capability),
      roleCapabilities[role],
      role
    );
    for (const { capability, commands } of expected.capabilities) {
      for (const command of commands) {
        assert.equal(commandRules[command].capability, capability, command);
      }
    }
  }
  const packer = expectedUsage("packer").capabilities.flatMap(
    (c) => c.commands
  );
  assert.deepEqual(packer.toSorted(), ["feedback", "pack-own"]);
});

test("used and unused features are counted per role", () => {
  const usage = summarizeRole("outbound", [
    row({ kind: "member", detail: "", uses: 0, activeDays: 0, lastAt: null }),
    row({
      kind: "member",
      userId: "u2",
      name: "SO B",
      detail: "",
      uses: 0,
      activeDays: 0,
      lastAt: null,
    }),
    row({ uses: 4, activeDays: 3 }),
    row({ detail: "pack", uses: 2 }),
    row({ kind: "failed", detail: "pack", uses: 5 }),
    row({
      kind: "view",
      detail: "orders",
      uses: 9,
      lastAt: "2026-11-12T02:00:00Z",
    }),
    row({
      kind: "active",
      detail: "",
      uses: 0,
      activeDays: 6,
      lastAt: "2026-11-12T02:00:00Z",
    }),
    // Another role's activity never counts here.
    row({ role: "intake", userId: "u3", detail: "receive", uses: 50 }),
  ]);
  assert.equal(usage.people.length, 2);
  assert.equal(usage.activePeople, 1);
  assert.deepEqual(
    usage.people.map((p) => [
      p.name,
      p.activeDays,
      p.views,
      p.commands,
      p.failed,
      p.lastAt,
    ]),
    [
      ["SO A", 6, 9, 6, 5, "2026-11-12T02:00:00Z"],
      ["SO B", 0, 0, 0, 0, null],
    ]
  );
  assert.equal(usage.usedViews, 1);
  assert.equal(usage.views.find((v) => v.view === "orders").uses, 9);
  assert.equal(usage.usedCommands, 2);
  assert.ok(usage.totalCommands > 10);
  assert.equal(usage.failed, 5);
  const fulfil = usage.capabilities.find(
    (c) => c.capability === "outbound.fulfil"
  );
  assert.deepEqual(
    fulfil.commands.find((c) => c.command === "pack"),
    {
      command: "pack",
      uses: 2,
      people: 1,
      lastAt: "2026-11-10T02:00:00Z",
      failed: 5,
    }
  );
  assert.equal(fulfil.commands.find((c) => c.command === "dispatch").uses, 4);
  assert.equal(fulfil.commands.find((c) => c.command === "sort-count").uses, 0);
});

test("packer profiles on the shared sign-in count as separate people", () => {
  const packer = { role: "packer", userId: "shared", name: "Packers" };
  const usage = summarizeRole("packer", [
    row({
      ...packer,
      kind: "member",
      detail: "",
      uses: 0,
      activeDays: 0,
      lastAt: null,
    }),
    row({
      ...packer,
      kind: "view",
      detail: "packing",
      profileId: "p1",
      uses: 3,
    }),
    row({
      ...packer,
      kind: "view",
      detail: "packing",
      profileId: "p2",
      uses: 1,
    }),
    row({ ...packer, kind: "command", detail: "pack-own", uses: 7 }),
  ]);
  assert.deepEqual(usage.people.map((p) => p.profileId).toSorted(), [
    "",
    "p1",
    "p2",
  ]);
  assert.equal(usage.views.find((v) => v.view === "packing").people, 2);
  assert.equal(usage.usedCommands, 1);
});

test("only roles present at the site are listed, in the usual order", () => {
  const usage = summarizeUsage([
    row({ role: "management", kind: "view", detail: "reports" }),
    row({ role: "production", kind: "member", detail: "", lastAt: null }),
    row({ role: "assistant", kind: "view", detail: "trips" }),
  ]);
  assert.deepEqual(
    usage.map((u) => u.role),
    ["production", "management"]
  );
});

test("the period is one of the offered lengths and starts on a Malaysia day", () => {
  assert.equal(usagePeriod("7"), 7);
  assert.equal(usagePeriod("90"), 90);
  assert.equal(usagePeriod("3650"), 30);
  assert.equal(usagePeriod(null), 30);
  // 17:00 UTC on the 15th is already the 16th in Kuala Lumpur.
  assert.equal(usageSince(1, new Date("2026-11-15T17:00:00Z")), "2026-11-16");
  assert.equal(usageSince(7, new Date("2026-11-15T17:00:00Z")), "2026-11-10");
  assert.equal(usageSince(30, new Date("2026-11-15T15:00:00Z")), "2026-10-17");
});
