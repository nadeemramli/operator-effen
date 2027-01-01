// Integration scenarios for OPER-2/4/5 against real Supabase components (GoTrue, PostgREST,
// Storage API, Postgres) and the production Next.js build, driven through Chromium.
// Synthetic users, sites and PDFs only. Usage (see run-real-stack.sh):
//   node scenario.mjs <appUrl> <supabaseUrl> <anonKey> <serviceKey> <pgPort> <playwrightModule>
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { parsePages } from "@operator/web/src/lib/awb-import.ts";

const [, , app, supabase, anonKey, serviceKey, pgPort, pwPath] = process.argv;
const { chromium } = createRequire(import.meta.url)(pwPath);
const sql = (q) =>
  execFileSync("psql", [
    "-h",
    "127.0.0.1",
    "-p",
    pgPort,
    "-U",
    "postgres",
    "-At",
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    q,
  ])
    .toString()
    .trim();
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(["PASS", name]);
    console.log("PASS", name);
  } catch (error) {
    results.push(["FAIL", name]);
    console.log(
      "FAIL",
      name,
      "\n   ",
      String(error.message).split("\n").slice(0, 8).join("\n    ")
    );
  }
};
const W = {
  a: "10000000-0000-4000-8000-0000000000aa",
  b: "10000000-0000-4000-8000-0000000000bb",
};
const password = "synthetic-only-password-1";
const people = {
  prodA: { role: "production", ws: W.a, name: "Synthetic Production SV A" },
  intakeA: { role: "intake", ws: W.a, name: "Synthetic Stock-in SV A" },
  outA: { role: "outbound", ws: W.a, name: "Synthetic Stock-out SV A" },
  packerA: { role: "packer", ws: W.a, name: "Synthetic Packer A" },
  driverA: { role: "driver", ws: W.a, name: "Synthetic Drivers A" },
  prodB: { role: "production", ws: W.b, name: "Synthetic Production SV B" },
  outB: { role: "outbound", ws: W.b, name: "Synthetic Stock-out SV B" },
  mgmt: { role: "management", scope: "all-sites", name: "Synthetic Manager" },
  admin: { role: "admin", scope: "all-sites", name: "Synthetic Office Admin" },
  hr: { role: "hr", scope: "all-sites", name: "Synthetic HR" },
  newHire: { name: "Synthetic New Hire" },
  outsider: { name: "Synthetic Outsider" },
  preview: { preview: true, name: "Preview tester" },
};
const email = (key) => `${key.toLowerCase()}@synthetic.test`;

// --- Seed: real GoTrue users (admin API), sites and memberships (administrator SQL). ---
for (const [key, p] of Object.entries(people)) {
  const res = await fetch(`${supabase}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email: email(key),
      password,
      email_confirm: true,
      app_metadata: p.preview ? { ui_draft_access: true } : {},
    }),
  });
  const body = await res.json();
  assert.ok(res.ok, JSON.stringify(body));
  p.id = body.id;
}
sql(
  `insert into public.operator_workspaces (id, site_id, name) values ('${W.a}','site-a','Synthetic Site A'),('${W.b}','site-b','Synthetic Site B')`
);
for (const p of Object.values(people)) {
  if (p.role) {
    sql(
      `insert into public.operator_memberships (workspace_id, user_id, role, display_name, scope) values (${p.ws ? `'${p.ws}'` : "null"}, '${p.id}', '${p.role}', '${p.name}', '${p.scope ?? "site"}')`
    );
  }
}

// PW_CHROMIUM points at a system Chromium (the cloud container keeps one at
// /opt/pw-browsers/chromium); otherwise Playwright's own installed browser is used.
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}
);
const session = async (key) => {
  const context = await browser.newContext({
    baseURL: app,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  page error:", e.message));
  await login(page, key);
  return { context, page, key };
};
async function login(page, key) {
  await page.goto("/login");
  await page.locator("#username").fill(email(key));
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: /Enter workspace/u }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page
    .getByText(/Workspace|Ruang kerja/u)
    .first()
    .waitFor();
}
const api = (s, method, body, query = "") =>
  s.page.evaluate(
    async ([method, body, query]) => {
      const res = await fetch(`/api/draft${query}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    [method, body, query]
  );
const load = async (s, ws) =>
  (await api(s, "GET", null, ws ? `?workspace=${ws}` : "")).body;
const post = async (s, type, input, extra = {}) => {
  const current = await load(s, extra.ws);
  return api(s, "POST", {
    command: { type, role: extra.role ?? "production", input },
    revision: extra.revision ?? current.revision,
    operationId: extra.operationId ?? randomUUID(),
    workspaceId: extra.ws ?? current.actor?.workspaceId,
  });
};
const stored = (ws) =>
  JSON.parse(
    sql(`select state::text from public.operator_workspaces where id='${ws}'`)
  );
// Orders live in public.operator_orders (20261017090000), one row per AWB.
const storedOrders = (ws) =>
  JSON.parse(
    sql(
      `select coalesce(json_agg(doc order by order_date desc, id), '[]')::text from public.operator_orders where workspace_id='${ws}'`
    )
  );
const revision = (ws) =>
  Number(
    sql(`select revision from public.operator_workspaces where id='${ws}'`)
  );
const token = async (key) => {
  const res = await fetch(`${supabase}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "content-type": "application/json" },
    body: JSON.stringify({ email: email(key), password }),
  });
  return (await res.json()).access_token;
};
const rest = (path, jwt, init = {}) =>
  fetch(`${supabase}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      authorization: `Bearer ${jwt}`,
      "content-type": "application/json",
      ...init.headers,
    },
  });
const files = (s, method, query, body) =>
  s.page.evaluate(
    async ([method, query, body]) => {
      const res = await fetch(`/api/awb-files${query}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    [method, query, body]
  );

const prod = await session("prodA");
const intake = await session("intakeA");
let batchId;

// ===================== Objective A: authoritative write boundary =====================
await check(
  "A: member identity, role and site come from the server; no preview switcher",
  async () => {
    const data = await load(prod);
    assert.equal(data.actor.kind, "member");
    assert.equal(data.actor.role, "production");
    assert.equal(data.actor.siteId, "site-a");
    assert.ok(data.actor.capabilities.includes("production.plan"));
    assert.equal(await prod.page.locator("#role-switch").count(), 0);
  }
);

await check(
  "A: plan a five-stage batch in the UI; route order shows Hologram 4th",
  async () => {
    await prod.page.goto("/?view=production&production=plan&factory=sachet");
    await prod.page.locator("#plan-product").selectOption("ady");
    await prod.page.locator("#plan-code").fill("INT-ADY-001");
    await prod.page.locator("#plan-date").fill("2026-10-03");
    await prod.page.getByRole("button", { name: /Save batch plan/u }).click();
    await prod.page.getByText("INT-ADY-001").first().waitFor();
    const batch = stored(W.a).batches.find((b) => b.code === "INT-ADY-001");
    batchId = batch.id;
    assert.deepEqual(batch.route.stages, [
      "mixing",
      "filling",
      "batching",
      "hologram",
      "wrapping",
    ]);
    // Production records the two factory stages; the other three are listed, in route order, as recorded at stock-in.
    const card = prod.page.locator("section.batch-card", {
      hasText: "INT-ADY-001",
    });
    const rows = await card
      .locator("table.machine-records tbody tr td:first-child")
      .allInnerTexts();
    assert.match(rows.join("|"), /^1\. Mixer.*\|2\. Sachet filling[^|]*$/su);
    const later = await card
      .locator(".warehouse-stage-list li > span:first-child")
      .allInnerTexts();
    assert.deepEqual(
      later.map((x) => x.split(" ", 1)[0]),
      ["Inkjet", "Hologram", "Shrink"]
    );
  }
);

await check(
  "A: supervisor's direct RPC with a replacement state is refused by the database",
  async () => {
    const jwt = await token("prodA");
    const before = revision(W.a);
    const forged = stored(W.a);
    forged.batches.find((b) => b.id === batchId).transferredAt =
      "2026-10-04T00:00:00Z";
    forged.events = [
      {
        id: "x",
        actor: "Someone else",
        detail: "rewritten",
        recorder: { userId: "forged" },
      },
    ];
    const unsigned = await rest("rpc/operator_commit_workspace", jwt, {
      method: "POST",
      body: JSON.stringify({
        p_workspace: W.a,
        p_expected_revision: before,
        p_command: "transfer",
        p_operation: randomUUID(),
        p_fingerprint: "a".repeat(64),
        p_state: JSON.stringify(forged),
        p_attestation: "b".repeat(64),
      }),
    });
    assert.equal(unsigned.status, 403, await unsigned.text());
    const legacy = await rest("rpc/operator_commit_workspace", jwt, {
      method: "POST",
      body: JSON.stringify({
        p_workspace: W.a,
        p_expected_revision: before,
        p_state: forged,
      }),
    });
    assert.equal(
      legacy.status,
      404,
      "old replacement-state signature must not exist"
    );
    for (const [path, init] of [
      [
        `operator_workspaces?id=eq.${W.a}`,
        { method: "PATCH", body: JSON.stringify({ revision: 999 }) },
      ],
      [
        "operator_commits",
        {
          method: "POST",
          body: JSON.stringify({
            workspace_id: W.a,
            operation_id: randomUUID(),
            user_id: people.prodA.id,
            role: "production",
            command: "batch",
            fingerprint: "a".repeat(64),
            result_revision: 9,
          }),
        },
      ],
      [
        `operator_memberships?user_id=eq.${people.prodA.id}`,
        { method: "PATCH", body: JSON.stringify({ role: "hr" }) },
      ],
      [
        "operator_membership_audit",
        {
          method: "POST",
          body: JSON.stringify({
            action: "grant",
            actor_user: people.prodA.id,
            actor_role: "hr",
            reason: "forged",
          }),
        },
      ],
    ]) {
      const res = await rest(path, jwt, init);
      assert.ok(
        !res.ok || (await res.text()) === "[]",
        `${init.method} ${path} -> ${res.status}`
      );
    }
    assert.equal(revision(W.a), before);
    assert.equal(
      sql(
        `select role from public.operator_memberships where user_id='${people.prodA.id}'`
      ),
      "production"
    );
    assert.equal(
      stored(W.a).batches.find((b) => b.id === batchId).transferredAt,
      undefined
    );
  }
);

await check("A: PIC presets are team profiles, not sample names", async () => {
  // An operational site offers no sample people: the person picker is empty until a supervisor adds a teammate, through the Team sheet or on the spot in a record.
  const fresh = await load(prod);
  assert.equal((fresh.state.staffProfiles ?? []).length, 0);
  const presets = {
    production: ["Sample PIC A", "Sample PIC B"],
    intake: ["Sample PIC C", "Sample PIC D"],
  };
  for (const [role, names] of Object.entries(presets)) {
    for (const name of names) {
      const r = await post(
        role === "intake" ? intake : prod,
        "staff-profile-create",
        { profileId: randomUUID(), name, role },
        { role }
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  }
  // The stock-in supervisor cannot add to the production team; HR could.
  const wrong = await post(
    intake,
    "staff-profile-create",
    { profileId: randomUUID(), name: "Sample PIC E", role: "production" },
    { role: "intake" }
  );
  assert.equal(wrong.status, 400, JSON.stringify(wrong.body));
  assert.match(wrong.body.error, /responsible supervisor/u);
  const profiles = stored(W.a).staffProfiles;
  assert.deepEqual(profiles.map((p) => `${p.role}:${p.name}`).toSorted(), [
    "intake:Sample PIC C",
    "intake:Sample PIC D",
    "production:Sample PIC A",
    "production:Sample PIC B",
  ]);
  // Each supervisor's picker offers their own team's names only.
  await prod.page.goto("/?view=production&production=log&date=2026-10-03");
  await prod.page
    .getByRole("button", { name: /^Team$|Production supervisor team/u })
    .first()
    .click();
  const sheet = prod.page.getByRole("dialog");
  await sheet.getByText("Sample PIC A").waitFor();
  assert.equal(await sheet.getByText("Sample PIC C").count(), 0);
  await prod.page.keyboard.press("Escape");
});

await check(
  "A: machines added by production are shared with stock-in",
  async () => {
    for (const [stage, name] of [
      ["hologram", "INT Holo Alpha"],
      ["hologram", "INT Holo Beta"],
      ["mixing", "INT Mixer"],
    ]) {
      const r = await post(prod, "machine-create", { stage, name });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    await intake.page.goto("/?view=warehouse");
    // The machine list sits behind the gear button on the Stock-in page.
    await intake.page.getByRole("button", { name: "Sachet machines" }).click();
    await intake.page.getByText("INT Holo Alpha").first().waitFor();
  }
);

await check(
  "A: invalid stock, route and correction operations are rejected without side effects",
  async () => {
    const { machines } = stored(W.a);
    // Transfer needs the factory stages (mixing, filling); with only mixing it is refused.
    for (const stage of ["mixing"]) {
      const r = await post(prod, "machine", {
        id: batchId,
        stage,
        pic: "Sample PIC A",
        expectedVersion: 0,
        ...(stage === "mixing" && {
          machineId: machines.find((m) => m.name === "INT Mixer").id,
        }),
      });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    const before = revision(W.a);
    const cases = [
      [
        prod,
        "transfer",
        { id: batchId, pic: "Sample PIC B" },
        /mixing and filling stages/u,
        "production",
      ],
      [
        prod,
        "machine",
        { id: batchId, stage: "laminating", pic: "X" },
        /Unknown production stage/u,
        "production",
      ],
      [
        prod,
        "stage-correct",
        {
          id: batchId,
          stage: "mixing",
          field: "machine",
          machineId: machines[0].id,
          reason: "x",
        },
        /Reopen/u,
        "production",
      ],
      [
        prod,
        "change-step-pic",
        {
          id: batchId,
          stage: "mixing",
          kind: "correction",
          pic: "Sample PIC B",
        },
        /reason/u,
        "production",
      ],
      [
        intake,
        "adjust",
        { id: "missing-count", reason: "x" },
        /could not be found/u,
        "intake",
      ],
    ];
    for (const [s, type, input, message, role] of cases) {
      const r = await post(s, type, input, { role });
      assert.equal(r.status, 400, `${type} ${JSON.stringify(r.body)}`);
      assert.match(r.body.error, message);
    }
    assert.equal(revision(W.a), before);
    const card = prod.page.locator("section.batch-card", {
      hasText: "INT-ADY-001",
    });
    await prod.page.goto("/?view=production&production=log&date=2026-10-03");
    assert.equal(
      await card
        .getByRole("button", { name: /Send to warehouse/u })
        .isDisabled(),
      true
    );
    for (const stage of ["filling", "batching", "wrapping"]) {
      const r = await post(prod, "machine", {
        id: batchId,
        stage,
        pic: "Sample PIC A",
        expectedVersion: 0,
      });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    // The production card shows the factory stages; the rest are listed as recorded at stock-in.
    await prod.page.reload();
    await card.getByText("Recorded at stock-in").waitFor();
    assert.equal(
      await card
        .getByRole("button", { name: /Send to warehouse/u })
        .isDisabled(),
      false
    );
  }
);

await check(
  "A: stock-in records Hologram through the UI person picker (visible card click)",
  async () => {
    await intake.page.goto("/?view=warehouse");
    const record = intake.page.locator("details.sachet-record", {
      hasText: "INT-ADY-001",
    });
    await record.locator("summary").first().click();
    await record
      .locator("tr", { hasText: "Hologram machine" })
      .getByRole("button", { name: /Record completion/u })
      .click();
    const dialog = intake.page.getByRole("dialog");
    await dialog
      .locator('select[name="machineId"]')
      .selectOption({ label: "INT Holo Alpha" });
    await dialog.locator('input[name="occurredAt"]').fill("2026-10-03T10:30");
    // The stock-in team's presets only; a plain click on the visible card, then the accessible radio itself.
    assert.equal(
      await dialog.getByRole("radio", { name: /Sample PIC A/u }).count(),
      0
    );
    await dialog
      .locator("label.pic-option", { hasText: "Sample PIC D" })
      .click();
    assert.equal(
      await dialog.getByRole("radio", { name: /Sample PIC D/u }).isChecked(),
      true
    );
    const person = dialog.getByRole("radio", { name: /Sample PIC C/u });
    await person.check();
    assert.equal(await person.isChecked(), true);
    assert.equal(
      await dialog.getByRole("radio", { name: /Sample PIC D/u }).isChecked(),
      false
    );
    await dialog.getByRole("button", { name: /Save completion/u }).click();
    await dialog.waitFor({ state: "hidden" });
    const holo = stored(W.a)
      .batches.find((b) => b.id === batchId)
      .steps.find((s) => s.sachetStage === "hologram");
    assert.equal(holo.pic, "Sample PIC C");
    assert.equal(holo.machineName, "INT Holo Alpha");
    assert.equal(holo.recordedBy.userId, people.intakeA.id);
    assert.equal(holo.occurredAt, "2026-10-03T02:30:00.000Z");
    const commit = sql(
      `select role || ':' || command from public.operator_commits where user_id='${people.intakeA.id}' order by committed_at desc limit 1`
    );
    assert.equal(commit, "intake:machine");
    await prod.page.reload();
    const card = prod.page.locator("section.batch-card", {
      hasText: "INT-ADY-001",
    });
    await card
      .locator(".warehouse-stage-list")
      .getByText("Sample PIC C")
      .waitFor();
    // Stock-in's first warehouse stage marks the batch as sent itself (20261023090000).
    assert.ok(stored(W.a).batches.find((b) => b.id === batchId).transferredAt);
  }
);

await check(
  "A: a batch stock-in already sent cannot be transferred a second time",
  async () => {
    const sentAt = stored(W.a).batches.find(
      (b) => b.id === batchId
    ).transferredAt;
    const t = await post(prod, "transfer", {
      id: batchId,
      pic: "Sample PIC B",
    });
    assert.equal(t.status, 400, JSON.stringify(t.body));
    assert.match(t.body.error, /already been sent to the warehouse/u);
    assert.equal(
      stored(W.a).batches.find((b) => b.id === batchId).transferredAt,
      sentAt
    );
  }
);

await check(
  "A: response-loss retry applies once; reused ID with different input is rejected",
  async () => {
    const operationId = randomUUID();
    const before = await load(intake);
    const input = { batchId, pic: "Sample PIC C" };
    const send = (inp, rev) =>
      api(intake, "POST", {
        command: { type: "receive-ady", role: "intake", input: inp },
        revision: rev,
        operationId,
        workspaceId: W.a,
      });
    const first = await send(input, before.revision);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const retry = await send(input, before.revision);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.replayed, true);
    assert.equal(
      stored(W.a).adypocideReceipts.filter((r) => r.batchId === batchId).length,
      1
    );
    assert.equal(
      sql(
        `select count(*) from public.operator_commits where operation_id='${operationId}'`
      ),
      "1"
    );
    const reused = await send({ ...input, pic: "Other" }, retry.body.revision);
    assert.equal(reused.status, 409);
    assert.equal(reused.body.code, "operation-mismatch");
  }
);

// Saves of different records no longer conflict (the server re-applies a save that lost the
// race); two edits of the same record still do.
await check(
  "A: concurrent edits of the same record — one wins, the other gets a reviewable conflict",
  async () => {
    const holo = stored(W.a)
      .batches.find((b) => b.id === batchId)
      .steps.find((s) => s.sachetStage === "hologram");
    const beta = stored(W.a).machines.find(
      (m) => m.name === "INT Holo Beta"
    ).id;
    const rev = revision(W.a);
    const [a, b] = await Promise.all([
      api(prod, "POST", {
        command: {
          type: "change-step-pic",
          role: "production",
          input: {
            id: batchId,
            stage: "hologram",
            kind: "correction",
            pic: "Sample PIC D",
            reason: "Wrong profile",
            expectedVersion: holo.version,
          },
        },
        revision: rev,
        operationId: randomUUID(),
        workspaceId: W.a,
      }),
      api(intake, "POST", {
        command: {
          type: "stage-correct",
          role: "intake",
          input: {
            id: batchId,
            stage: "hologram",
            field: "machine",
            machineId: beta,
            reason: "Line log",
            expectedVersion: holo.version,
          },
        },
        revision: rev,
        operationId: randomUUID(),
        workspaceId: W.a,
      }),
    ]);
    assert.deepEqual(
      [a.status, b.status].toSorted(),
      [200, 409],
      JSON.stringify([a.body, b.body])
    );
    assert.equal(revision(W.a), rev + 1);
    const loser = a.status === 409 ? intake : prod;
    const retry =
      loser === intake
        ? await post(
            intake,
            "stage-correct",
            {
              id: batchId,
              stage: "hologram",
              field: "machine",
              machineId: beta,
              reason: "Line log",
              expectedVersion: holo.version,
            },
            { role: "intake" }
          )
        : await post(prod, "change-step-pic", {
            id: batchId,
            stage: "hologram",
            kind: "correction",
            pic: "Sample PIC D",
            reason: "Wrong profile",
            expectedVersion: holo.version,
          });
    assert.equal(retry.status, 409);
    assert.equal(retry.body.code, "record");
    assert.equal(retry.body.conflict.currentVersion, holo.version + 1);
  }
);

await check(
  "A: an unrelated save after a teammate's save succeeds without a refresh",
  async () => {
    const seen = await load(intake);
    const a = await post(prod, "feedback", {
      text: "Saved first by production",
    });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    // Stock-in still holds the revision it loaded before production saved.
    const b = await api(intake, "POST", {
      command: {
        type: "feedback",
        role: "intake",
        input: { text: "Saved second without refreshing" },
      },
      revision: seen.revision,
      operationId: randomUUID(),
      workspaceId: W.a,
    });
    assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.equal(b.body.revision, seen.revision + 2);
    const texts = new Set(stored(W.a).notes.map((n) => n.text));
    assert.ok(
      texts.has("Saved first by production") &&
        texts.has("Saved second without refreshing")
    );
  }
);

// Factory-stage corrections after transfer are revisions; warehouse-stage records before the
// box count are the normal stock-in flow and are not (see the INT-ADY-002 case).
await check(
  "A: post-transfer correction of a factory stage keeps stock/custody facts and flags the revision",
  async () => {
    const before = stored(W.a);
    const mixing = before.batches
      .find((b) => b.id === batchId)
      .steps.find((s) => s.sachetStage === "mixing");
    // Mixing and filling are production's records; stock-in may not correct them.
    const refused = await post(
      intake,
      "stage-correct",
      {
        id: batchId,
        stage: "mixing",
        field: "occurredAt",
        occurredAt: "2026-10-03T09:00",
        reason: "x",
        expectedVersion: mixing.version,
      },
      { role: "intake" }
    );
    assert.notEqual(refused.status, 200, JSON.stringify(refused.body));
    const r = await post(prod, "stage-correct", {
      id: batchId,
      stage: "mixing",
      field: "occurredAt",
      occurredAt: "2026-10-03T09:00",
      reason: "Line log shows the actual mixing time",
      expectedVersion: mixing.version,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const after = stored(W.a);
    assert.deepEqual(
      [after.cartons, after.adypocideReceipts, after.issues, after.adjustments],
      [
        before.cartons,
        before.adypocideReceipts,
        before.issues,
        before.adjustments,
      ]
    );
    const b0 = before.batches.find((b) => b.id === batchId);
    const b1 = after.batches.find((b) => b.id === batchId);
    assert.equal(b1.transferredAt, b0.transferredAt);
    assert.equal(b1.revisions.at(-1).recordedBy.userId, people.prodA.id);
    await prod.page.goto(
      `/?view=production&production=history&batch=${batchId}`
    );
    await prod.page.reload();
    await prod.page
      .getByText(/Revised after transfer/u)
      .first()
      .waitFor();
  }
);

await check(
  "A: packer cannot write through the API or the database",
  async () => {
    const packer = await session("packerA");
    const before = revision(W.a);
    for (const type of ["pack", "machine", "batch", "adjust"]) {
      const r = await post(
        packer,
        type,
        { id: batchId, stage: "mixing", pic: "x" },
        { role: "outbound" }
      );
      assert.equal(r.status, 403, `${type} ${JSON.stringify(r.body)}`);
    }
    const jwt = await token("packerA");
    const rpc = await rest("rpc/operator_commit_workspace", jwt, {
      method: "POST",
      body: JSON.stringify({
        p_workspace: W.a,
        p_expected_revision: before,
        p_command: "machine",
        p_operation: randomUUID(),
        p_fingerprint: "a".repeat(64),
        p_state: "{}",
        p_attestation: "c".repeat(64),
      }),
    });
    assert.equal(rpc.status, 403);
    assert.equal(revision(W.a), before);
    await packer.page.goto("/?view=packing");
    await packer.page
      .getByText(/Who is packing\?/u)
      .first()
      .waitFor();
    await packer.context.close();
  }
);

await check(
  "A: another site's supervisor cannot read or write site A",
  async () => {
    const other = await session("prodB");
    const data = await load(other);
    assert.equal(data.actor.siteId, "site-b");
    assert.equal(
      data.state.batches.some((b) => b.id === batchId),
      false
    );
    assert.equal(
      (await api(other, "GET", null, `?workspace=${W.a}`)).status,
      403
    );
    const r = await api(other, "POST", {
      command: {
        type: "machine",
        role: "production",
        input: { id: batchId, stage: "mixing", pic: "x" },
      },
      revision: data.revision,
      workspaceId: W.a,
    });
    assert.equal(r.status, 403);
    await other.context.close();
  }
);

await check(
  "A: legacy four-stage batches — history readable, in-progress needs explicit review",
  async () => {
    const state = stored(W.a);
    const step = (stage, machine) => ({
      sachetStage: stage,
      machine,
      pic: "Legacy PIC",
      qty: null,
      start: "",
      end: "",
      done: true,
      qc: "not-recorded",
    });
    const steps = [
      ["mixing", "Mixer machine"],
      ["filling", "Sachet filling machine"],
      ["batching", "Inkjet printer"],
      ["wrapping", "Shrink machine"],
    ].map(([a, b]) => step(a, b));
    state.batches.push(
      {
        id: "legacy-sent",
        code: "LEGACY-SENT",
        product: "ady",
        date: "2026-09-20",
        target: 0,
        actual: 0,
        sent: 0,
        transferredAt: "2026-09-20T05:00:00Z",
        transferPic: "Old",
        steps,
      },
      {
        id: "legacy-open",
        code: "LEGACY-OPEN",
        product: "ady",
        date: "2026-10-03",
        target: 0,
        actual: 0,
        sent: 0,
        steps,
      }
    );
    // Administrator data load standing in for pre-existing records.
    sql(
      `update public.operator_workspaces set state = $j$${JSON.stringify(state)}$j$::jsonb, revision = revision + 1 where id='${W.a}'`
    );
    const t = await post(prod, "transfer", { id: "legacy-open", pic: "x" });
    assert.equal(t.status, 400);
    assert.match(t.body.error, /Review its route/u);
    await prod.page.goto("/?view=production&production=log&date=2026-10-03");
    const card = prod.page.locator("section.batch-card", {
      hasText: "LEGACY-OPEN",
    });
    await card.getByText("Route review needed").waitFor();
    await card.getByRole("button", { name: "Upgrade to five stages" }).click();
    const dialog = prod.page.getByRole("dialog");
    await dialog
      .locator('textarea[name="reason"]')
      .fill("Hologram machine in use for this batch");
    await dialog.getByRole("button", { name: /Save record/u }).click();
    await dialog.waitFor({ state: "hidden" });
    const open = stored(W.a).batches.find((b) => b.id === "legacy-open");
    assert.equal(open.route.id, "sachet-v2");
    assert.equal(
      open.steps.find((s) => s.sachetStage === "hologram").done,
      false
    );
    await prod.page.goto(
      "/?view=production&production=history&batch=legacy-sent"
    );
    await prod.page.getByText(/Four-stage sachet route/u).waitFor();
    assert.equal(
      stored(W.a).batches.find((b) => b.id === "legacy-sent").route,
      undefined
    );
  }
);

await check(
  "A: warehouse stages are recorded at stock-in after transfer and gate the box count",
  async () => {
    const planned = await post(prod, "batch", {
      product: "ady",
      code: "INT-ADY-002",
      date: "2026-10-03",
      route: "sachet-v2",
    });
    assert.equal(planned.status, 200, JSON.stringify(planned.body));
    const { id } = stored(W.a).batches.find((b) => b.code === "INT-ADY-002");
    for (const stage of ["mixing", "filling"]) {
      const r = await post(prod, "machine", {
        id,
        stage,
        pic: "Sample PIC A",
        expectedVersion: 0,
      });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    const sent = await post(prod, "transfer", { id, pic: "Sample PIC B" });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    const received = await post(
      intake,
      "receive-ady",
      { batchId: id, pic: "Sample PIC C" },
      { role: "intake" }
    );
    assert.equal(received.status, 200, JSON.stringify(received.body));
    const receiptId = stored(W.a).adypocideReceipts.find(
      (r) => r.batchId === id
    ).id;
    const early = await post(
      intake,
      "stock-in-ady",
      { receiptId, boxes: 5, rack: "R-1", pic: "Sample PIC C" },
      { role: "intake" }
    );
    assert.equal(early.status, 400, JSON.stringify(early.body));
    assert.match(early.body.error, /warehouse stages/u);
    // The stock-in receipt row shows the open warehouse stages and keeps the box count disabled.
    await intake.page.goto("/?view=warehouse");
    const row = intake.page
      .locator("table.ady-receipts tr", { hasText: "INT-ADY-002" })
      .first();
    await row.getByText(/0\/3 warehouse stages/u).waitFor();
    assert.equal(
      await row
        .getByRole("button", { name: /Finalize box count/u })
        .isDisabled(),
      true
    );
    for (const stage of ["batching", "hologram", "wrapping"]) {
      const r = await post(
        intake,
        "machine",
        { id, stage, pic: "Sample PIC C", expectedVersion: 0 },
        { role: "intake" }
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    const b = stored(W.a).batches.find((x) => x.id === id);
    assert.equal(
      b.revisions,
      undefined,
      "warehouse stages after transfer are not revisions"
    );
    await intake.page.reload();
    await row.getByText(/3\/3 warehouse stages/u).waitFor();
    assert.equal(
      await row
        .getByRole("button", { name: /Finalize box count/u })
        .isDisabled(),
      false
    );
  }
);

// ============ Objective B: memberships, cross-site roles, files and policy ============
await check(
  "B: management sees both sites, comments at site B, cannot adjust stock",
  async () => {
    const m = await session("mgmt");
    const data = await load(m);
    assert.deepEqual(data.workspaces.map((w) => w.name).toSorted(), [
      "Synthetic Site A",
      "Synthetic Site B",
    ]);
    await m.page
      .locator("#site-switch")
      .selectOption({ label: "Synthetic Site B" });
    await m.page
      .getByText(/Synthetic Manager · Management · Synthetic Site B/u)
      .first()
      .waitFor();
    const review = await post(
      m,
      "review",
      { text: "Please confirm Monday's counts" },
      { ws: W.b, role: "management" }
    );
    assert.equal(review.status, 200, JSON.stringify(review.body));
    const [note] = stored(W.b).notes;
    assert.equal(note.author.userId, people.mgmt.id);
    assert.equal(note.siteId, "site-b");
    const adjust = await post(
      m,
      "adjust",
      { id: "x", reason: "x" },
      { ws: W.a, role: "management" }
    );
    assert.equal(adjust.status, 403);
    const correction = await post(
      m,
      "stage-correct",
      {
        id: batchId,
        stage: "mixing",
        field: "occurredAt",
        occurredAt: "2026-10-03T08:00",
        reason: "x",
        expectedVersion: 1,
      },
      { ws: W.a, role: "management" }
    );
    assert.equal(correction.status, 403);
    await m.context.close();
  }
);

let sourceBytes;
let sourcePath;
await check(
  "B: office admin uploads a site source, imports and releases it",
  async () => {
    const a = await session("admin");
    sourceBytes = Buffer.from(
      `%PDF-1.4\n% synthetic Operator integration fixture ${randomUUID()}\n%%EOF\n`
    );
    const hash = createHash("sha256").update(sourceBytes).digest("hex");
    const prep = await files(a, "POST", "", {
      hash,
      size: sourceBytes.length,
      workspace: W.a,
    });
    assert.equal(prep.status, 200, JSON.stringify(prep.body));
    assert.equal(prep.body.path, `${W.a}/${hash}.pdf`);
    const put = await a.page.evaluate(
      async ([url, bytes]) => {
        const res = await fetch(url, {
          method: "PUT",
          headers: { "Content-Type": "application/pdf" },
          body: new Uint8Array(bytes),
        });
        return res.status;
      },
      [prep.body.url, [...sourceBytes]]
    );
    assert.equal(put, 200);
    sourcePath = prep.body.path;
    const again = await files(a, "POST", "", {
      hash,
      size: sourceBytes.length,
      workspace: W.a,
    });
    assert.equal(again.body.exists, true);
    const fileRef = {
      id: hash,
      name: "synthetic.pdf",
      path: sourcePath,
      pages: 1,
      size: sourceBytes.length,
    };
    const batch = {
      id: randomUUID(),
      name: "Synthetic integration",
      date: "2026-10-03",
      files: [fileRef],
      rows: parsePages(
        [
          {
            file: hash,
            page: 1,
            method: "text",
            text: "Ninja Van\nNVMYINT000001\nOrder: #INT-ORDER-1\nProducts:\n1x Cavernosil [cave04]",
          },
        ],
        "Luxana",
        "INT STORE"
      ),
      createdAt: "",
      updatedAt: "",
    };
    const saved = await post(
      a,
      "import-save",
      { batch },
      { ws: W.a, role: "admin" }
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const released = await post(
      a,
      "import-release",
      { id: batch.id },
      { ws: W.a, role: "admin" }
    );
    assert.equal(released.status, 200, JSON.stringify(released.body));
    const imported = storedOrders(W.a).find((o) => o.awb === "NVMYINT000001");
    assert.ok(imported);
    // Uploads and audit entries live in their own tables (20261015090000), not the document.
    assert.equal(
      sql(
        `select body -> 'recorder' ->> 'userId' from public.operator_events where workspace_id='${W.a}' and entity='${imported.id}'`
      ),
      people.admin.id
    );
    assert.equal(stored(W.a).awbImports, undefined);
    assert.deepEqual(stored(W.a).events, []);
    assert.equal(
      sql(
        `select jsonb_array_length(doc -> 'rows') from public.operator_imports where workspace_id='${W.a}' and id='${batch.id}'`
      ),
      "1"
    );
    const list = (await load(a, W.a)).state;
    const summary = list.awbImports.find((b) => b.id === batch.id);
    assert.deepEqual(
      [summary.rowCount, summary.releasedCount, summary.rows.length],
      [1, 1, 0]
    );
    assert.ok(list.events.some((e) => e.entity === imported.id));
    const opened = await api(
      a,
      "GET",
      null,
      `?workspace=${W.a}&import=${batch.id}`
    );
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    assert.equal(opened.body.import.rows[0].releasedOrderId, imported.id);
    const traced = await api(
      a,
      "GET",
      null,
      `?workspace=${W.a}&events=${imported.id}`
    );
    assert.equal(traced.body.events[0].entity, imported.id);
    const forged = await post(
      a,
      "import-save",
      {
        batch: {
          ...batch,
          id: randomUUID(),
          files: [{ ...fileRef, path: `${W.b}/${hash}.pdf` }],
        },
      },
      { ws: W.a, role: "admin" }
    );
    assert.equal(forged.status, 400);
    const notUploaded = "e".repeat(64);
    const missing = await post(
      a,
      "import-save",
      {
        batch: {
          ...batch,
          id: randomUUID(),
          files: [
            { ...fileRef, id: notUploaded, path: `${W.a}/${notUploaded}.pdf` },
          ],
          rows: parsePages(
            [
              {
                file: notUploaded,
                page: 1,
                method: "text",
                text: "Ninja Van\nNVMYINT000002\nOrder: #INT-ORDER-2\nProducts:\n1x Cavernosil [cave04]",
              },
            ],
            "Luxana",
            "INT STORE"
          ),
        },
      },
      { ws: W.a, role: "admin" }
    );
    assert.equal(missing.status, 400);
    assert.match(missing.body.error, /was not saved/u);
    const adminProd = await post(
      a,
      "batch",
      { product: "cav", code: "ADMIN-1", date: "2026-10-03", target: 1 },
      { ws: W.a, role: "admin" }
    );
    assert.equal(adminProd.status, 403);
    await a.context.close();
  }
);

await check(
  "B: authorized colleagues open the site source; others and guessed paths get nothing",
  async () => {
    const out = await session("outA");
    const opened = await files(
      out,
      "GET",
      `?path=${encodeURIComponent(sourcePath)}`
    );
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    assert.equal(opened.body.expiresIn, 60);
    const bytes = await out.page.evaluate(
      async (url) => [
        ...new Uint8Array(await (await fetch(url)).arrayBuffer()),
      ],
      opened.body.url
    );
    assert.deepEqual(Buffer.from(bytes), sourceBytes);
    const tampered = await out.page.evaluate(
      async (url) =>
        (await fetch(url.replace(/token=[^&]+/u, "token=forged"))).status,
      opened.body.url
    );
    assert.ok(tampered >= 400);
    const guessed = await files(
      out,
      "GET",
      `?path=${encodeURIComponent(`${W.a}/${"f".repeat(64)}.pdf`)}`
    );
    assert.equal(guessed.status, 404);
    for (const bad of ["../etc/passwd", `${W.a}/../x.pdf`, "not-a-path"]) {
      assert.equal(
        (await files(out, "GET", `?path=${encodeURIComponent(bad)}`)).status,
        404
      );
    }
    await out.context.close();
    for (const key of ["prodA", "outB", "packerA", "preview"]) {
      const s = await session(key);
      const denied = await files(
        s,
        "GET",
        `?path=${encodeURIComponent(sourcePath)}`
      );
      assert.equal(denied.status, 404, key);
      await s.context.close();
    }
    // Direct Storage API access with a real user JWT is governed by the same RLS.
    for (const [key, ok] of [
      ["prodA", false],
      ["outB", false],
      ["mgmt", true],
    ]) {
      const jwt = await token(key);
      const res = await fetch(
        `${supabase}/storage/v1/object/authenticated/operator-sources/${sourcePath}`,
        { headers: { apikey: anonKey, authorization: `Bearer ${jwt}` } }
      );
      assert.equal(res.ok, ok, `${key} ${res.status}`);
    }
    const prodJwt = await token("prodA");
    const upload = await fetch(
      `${supabase}/storage/v1/object/operator-sources/${W.a}/${"d".repeat(64)}.pdf`,
      {
        method: "POST",
        headers: {
          apikey: anonKey,
          authorization: `Bearer ${prodJwt}`,
          "content-type": "application/pdf",
        },
        body: sourceBytes,
      }
    );
    assert.ok(
      !upload.ok,
      `production SV must not upload sources: ${upload.status}`
    );
  }
);

await check(
  "B: membership administration — HR across sites, supervisors only for their site's staff",
  async () => {
    const hr = await token("hr");
    const sv = await token("prodA");
    const call = (jwt, fn, args) =>
      rest(`rpc/${fn}`, jwt, { method: "POST", body: JSON.stringify(args) });
    const svGrant = await call(sv, "operator_grant_membership", {
      p_workspace: W.a,
      p_user: people.newHire.id,
      p_role: "packer",
      p_display_name: "New Hire",
      p_staff_profile_id: "staff-new",
      p_reason: "Starts Monday",
    });
    assert.equal(svGrant.status, 200, await svGrant.text());
    for (const [label, args] of [
      [
        "promote to supervisor",
        {
          p_workspace: W.a,
          p_user: people.newHire.id,
          p_role: "intake",
          p_display_name: "x",
          p_staff_profile_id: null,
          p_reason: "x",
        },
      ],
      [
        "self-promotion",
        {
          p_workspace: W.a,
          p_user: people.prodA.id,
          p_role: "packer",
          p_display_name: "x",
          p_staff_profile_id: null,
          p_reason: "x",
        },
      ],
      [
        "other site",
        {
          p_workspace: W.b,
          p_user: people.newHire.id,
          p_role: "packer",
          p_display_name: "x",
          p_staff_profile_id: null,
          p_reason: "x",
        },
      ],
      [
        "all-sites",
        {
          p_workspace: null,
          p_user: people.newHire.id,
          p_role: "management",
          p_display_name: "x",
          p_staff_profile_id: null,
          p_reason: "x",
          p_scope: "all-sites",
        },
      ],
      [
        "change a peer supervisor",
        {
          p_workspace: W.a,
          p_user: people.intakeA.id,
          p_role: "packer",
          p_display_name: "x",
          p_staff_profile_id: null,
          p_reason: "x",
        },
      ],
    ]) {
      const res = await call(sv, "operator_grant_membership", args);
      assert.equal(res.status, 403, `${label} ${await res.text()}`);
    }
    assert.equal(
      (
        await call(sv, "operator_set_site_policy", {
          p_workspace: W.a,
          p_policy: {},
          p_reason: "x",
        })
      ).status,
      403
    );
    assert.equal(
      (
        await call(hr, "operator_grant_membership", {
          p_workspace: null,
          p_user: people.hr.id,
          p_role: "hr",
          p_display_name: "x",
          p_staff_profile_id: null,
          p_reason: "x",
          p_scope: "all-sites",
        })
      ).status,
      403
    );
    const hrGrant = await call(hr, "operator_grant_membership", {
      p_workspace: W.b,
      p_user: people.newHire.id,
      p_role: "outbound",
      p_display_name: "New Hire",
      p_staff_profile_id: null,
      p_reason: "Transfer to site B",
    });
    assert.equal(hrGrant.status, 200, await hrGrant.text());
    const audit = await (
      await rest(
        "operator_membership_audit?select=action,actor_role,reason&order=id",
        hr
      )
    ).json();
    assert.deepEqual(
      audit.map((r) => `${r.action}:${r.actor_role}`),
      ["grant:production", "grant:hr"]
    );
    const svAudit = await (
      await rest("operator_membership_audit?select=workspace_id", sv)
    ).json();
    assert.ok(
      svAudit.every((r) => r.workspace_id === W.a),
      "supervisor audit view is site-scoped"
    );
  }
);

await check(
  "B: HR revocation takes effect on the revoked member's next request",
  async () => {
    const hr = await token("hr");
    const membership = sql(
      `select id from public.operator_memberships where user_id='${people.intakeA.id}'`
    );
    const revoke = await rest("rpc/operator_revoke_membership", hr, {
      method: "POST",
      body: JSON.stringify({
        p_membership: membership,
        p_reason: "Left the company",
      }),
    });
    assert.equal(revoke.status, 204, await revoke.text());
    const r = await post(
      intake,
      "machine-create",
      { stage: "mixing", name: "After revoke" },
      { role: "intake", ws: W.a }
    );
    assert.ok([401, 403].includes(r.status), String(r.status));
    assert.equal((await api(intake, "GET")).status, 403);
    assert.equal(
      stored(W.a).machines.some((m) => m.name === "After revoke"),
      false
    );
  }
);

await check(
  "B: outsider, revoked and other-site users cannot revoke or grant access, even with the UUID",
  async () => {
    const snapshot = () =>
      sql(
        `select coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]')::text || '|' || (select count(*) from public.operator_membership_audit) from public.operator_memberships m`
      );
    const before = snapshot();
    const membershipOf = (key, scope = "site") =>
      sql(
        `select id from public.operator_memberships where user_id='${people[key].id}' and scope='${scope}' order by created_at limit 1`
      );
    const targets = [
      membershipOf("packerA"),
      membershipOf("prodA"),
      membershipOf("hr", "all-sites"),
      membershipOf("mgmt", "all-sites"),
      randomUUID(),
    ];
    // intakeA was revoked in the previous scenario; outsider never had a membership.
    for (const caller of ["outsider", "intakeA", "prodB", "mgmt"]) {
      const jwt = await token(caller);
      assert.ok(jwt, `${caller} has a real session`);
      for (const target of targets) {
        const res = await rest("rpc/operator_revoke_membership", jwt, {
          method: "POST",
          body: JSON.stringify({ p_membership: target, p_reason: "probe" }),
        });
        const body = await res.json().catch(() => ({}));
        assert.equal(
          res.status,
          403,
          `${caller} revoking ${target}: ${res.status} ${JSON.stringify(body)}`
        );
        assert.equal(body.code, "42501");
        assert.equal(body.message, "You cannot revoke this access.");
      }
      for (const [ws, scope, role] of [
        [W.a, "site", "driver"],
        [null, "all-sites", "hr"],
      ]) {
        const res = await rest("rpc/operator_grant_membership", jwt, {
          method: "POST",
          body: JSON.stringify({
            p_workspace: ws,
            p_user: people.newHire.id,
            p_role: role,
            p_display_name: "Probe",
            p_staff_profile_id: null,
            p_reason: "probe",
            p_scope: scope,
          }),
        });
        assert.equal(
          res.status,
          403,
          `${caller} granting ${scope}: ${res.status}`
        );
      }
    }
    assert.equal(
      snapshot(),
      before,
      "memberships and audit unchanged after denied calls"
    );
    // Authorized paths still work: the site supervisor revokes staff it granted; HR revokes elsewhere.
    const sv = await token("prodA");
    const hr = await token("hr");
    const siteA = sql(
      `select id from public.operator_memberships where user_id='${people.newHire.id}' and workspace_id='${W.a}'`
    );
    const siteB = sql(
      `select id from public.operator_memberships where user_id='${people.newHire.id}' and workspace_id='${W.b}'`
    );
    const svRevoke = await rest("rpc/operator_revoke_membership", sv, {
      method: "POST",
      body: JSON.stringify({ p_membership: siteA, p_reason: "Contract ended" }),
    });
    assert.equal(svRevoke.status, 204, await svRevoke.text());
    const svOther = await rest("rpc/operator_revoke_membership", sv, {
      method: "POST",
      body: JSON.stringify({ p_membership: siteB, p_reason: "x" }),
    });
    assert.equal(svOther.status, 403);
    const hrRevoke = await rest("rpc/operator_revoke_membership", hr, {
      method: "POST",
      body: JSON.stringify({ p_membership: siteB, p_reason: "Contract ended" }),
    });
    assert.equal(hrRevoke.status, 204, await hrRevoke.text());
    assert.equal(
      sql(
        `select string_agg(active::text, ',') from public.operator_memberships where user_id='${people.newHire.id}' and scope='site'`
      ),
      "false,false"
    );
    const audit = sql(
      `select string_agg(action || ':' || actor_role, ',' order by id) from public.operator_membership_audit where target_user='${people.newHire.id}' and action='revoke'`
    );
    assert.equal(audit, "revoke:production,revoke:hr");
  }
);

await check(
  "B: a view-only packer posts authored feedback through the UI; it persists",
  async () => {
    const p = await session("packerA");
    await p.page.goto("/?view=feedback");
    await p.page.getByRole("button", { name: /Leave feedback/u }).click();
    const dialog = p.page.getByRole("dialog");
    await dialog
      .locator('textarea[name="text"]')
      .fill("Label printer jammed twice this morning");
    await dialog.locator('input[name="entity"]').fill("NVMYINT000001");
    await dialog.getByRole("button", { name: /Save record/u }).click();
    await dialog.waitFor({ state: "hidden" });
    await p.page.reload();
    await p.page.getByText("Label printer jammed twice this morning").waitFor();
    const note = stored(W.a).notes.find((n) =>
      n.text.startsWith("Label printer")
    );
    assert.equal(note.author.userId, people.packerA.id);
    assert.equal(note.siteId, "site-a");
    assert.equal(note.entity, "NVMYINT000001");
    await p.page
      .getByText(/Synthetic Packer A · Packer · site-a · NVMYINT000001/u)
      .first()
      .waitFor();
    await p.context.close();
  }
);

await check(
  "B: shared preview account stays in the fictional sandbox",
  async () => {
    const p = await session("preview");
    const data = await load(p);
    assert.equal(data.actor.kind, "preview");
    assert.equal(await p.page.locator("#role-switch").count(), 1);
    const before = revision(W.a);
    const r = await api(p, "POST", {
      command: {
        type: "machine",
        role: "production",
        input: { id: batchId, stage: "mixing", pic: "x" },
      },
      revision: data.revision,
      workspaceId: W.a,
    });
    assert.equal(r.status, 400);
    assert.equal(revision(W.a), before);
    const sandboxWrite = await api(p, "POST", {
      command: {
        type: "feedback",
        role: "packer",
        input: { text: "Sandbox note" },
      },
      revision: data.revision,
    });
    assert.equal(sandboxWrite.status, 200);
    assert.equal(
      sql(
        `select count(*) from public.ui_draft_workspaces where user_id='${people.preview.id}'`
      ),
      "1"
    );
    await p.context.close();
  }
);

await check(
  "B: expired session keeps the unsaved entry and resubmits it once after sign-in",
  async () => {
    const s = await session("prodA");
    await s.page.goto("/?view=production&production=machines");
    await s.page.getByRole("button", { name: /Add machine/u }).waitFor();
    // End every GoTrue session for this user (as session expiry/revocation would).
    sql(`delete from auth.sessions where user_id='${people.prodA.id}'`);
    await s.page.getByRole("button", { name: /Add machine/u }).click();
    const dialog = s.page.getByRole("dialog");
    await dialog.locator('select[name="stage"]').selectOption("wrapping");
    await dialog.locator('input[name="name"]').fill("INT Shrink After Expiry");
    await dialog.getByRole("button", { name: /Save record/u }).click();
    await s.page.waitForURL(/\/login\?expired=1/u);
    await s.page.getByText(/Your session ended/u).waitFor();
    assert.match(
      await s.page.evaluate(() =>
        localStorage.getItem("operator-pending-save")
      ),
      /INT Shrink After Expiry/u
    );
    assert.equal(
      stored(W.a).machines.some((m) => m.name === "INT Shrink After Expiry"),
      false
    );
    await login(s.page, "prodA");
    await s.page.getByRole("button", { name: /Resubmit/u }).click();
    await s.page
      .getByText(/Saved to your site's records|already saved/u)
      .waitFor();
    await s.page
      .getByRole("button", { name: /Resubmit/u })
      .waitFor({ state: "detached" });
    assert.equal(
      stored(W.a).machines.filter((m) => m.name === "INT Shrink After Expiry")
        .length,
      1
    );
    await s.context.close();
  }
);

// ============ Objective C: shared packer and driver sign-ins (20261008) ============
const mytToday = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kuala_Lumpur",
}).format(new Date());
const pins = (s, method, body, query = "") =>
  s.page.evaluate(
    async ([path, method, body]) => {
      const res = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    [query, method, body]
  );
const outC = await session("outA");
const packers = await session("packerA");
let abu;
let abuAwb;
let ali;
let aliAwb;

await check(
  "C: stock-out SV adds packer profiles with PINs; PINs never reach the workspace state",
  async () => {
    await outC.page.goto("/?view=packing");
    for (const [name, pin] of [
      ["Synthetic Ali", "2468"],
      ["Synthetic Abu", "8642"],
    ]) {
      await outC.page.getByLabel("Packer name").fill(name);
      await outC.page.getByLabel(/PIN \(4–6 digits\)/u).fill(pin);
      await outC.page.getByRole("button", { name: /Add packer/u }).click();
      await outC.page.getByText(`${name} added with their PIN.`).waitFor();
    }
    const profiles = stored(W.a).staffProfiles;
    ali = profiles.find((p) => p.name === "Synthetic Ali").id;
    abu = profiles.find((p) => p.name === "Synthetic Abu").id;
    assert.equal(
      sql(
        `select count(*) from operator_private.staff_pins where workspace_id='${W.a}'`
      ),
      "2"
    );
    // PINs are digits. Hex identifiers (record UUIDs, file hashes) can contain any digit run
    // by chance, so they are stripped before the check; a PIN stored in a field survives it.
    const text = (
      JSON.stringify(stored(W.a)) +
      sql(
        `select coalesce(string_agg(body::text, ''), '') from public.operator_events where workspace_id='${W.a}'`
      )
    )
      .replaceAll(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu,
        ""
      )
      .replaceAll(/[0-9a-f]{8,}/giu, "");
    assert.ok(
      !text.includes("2468") && !text.includes("8642"),
      "PIN in workspace state"
    );
    assert.equal(
      (await pins(outC, "GET", null, `/api/staff-pins?workspace=${W.a}`)).body
        .pins.length,
      2
    );
  }
);

await check(
  "C: the supervisor assigns today's AWBs to Ali and Abu",
  async () => {
    const awbs = ["NVMYINTPK0001", "NVMYINTPK0002"];
    for (const awb of awbs) {
      const r = await post(
        outC,
        "order",
        {
          awb,
          product: "cav",
          channel: "TikTok",
          package: "INT pack",
          expected: 2,
          date: mytToday,
        },
        { role: "outbound" }
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const { id } = storedOrders(W.a).find((o) => o.awb === awb);
      assert.equal(
        (
          await post(
            outC,
            "review-order",
            { id, pic: "S" },
            { role: "outbound" }
          )
        ).status,
        200
      );
    }
    const counted = storedOrders(W.a)
      .filter((o) => o.date === mytToday && o.product === "cav")
      .reduce((n, o) => n + o.expected, 0);
    const count = await post(
      outC,
      "sort-count",
      { date: mytToday, product: "cav", counted, pic: "S", note: "INT count" },
      { role: "outbound" }
    );
    assert.equal(count.status, 200, JSON.stringify(count.body));
    aliAwb = storedOrders(W.a).find((o) => o.awb === awbs[0]).id;
    abuAwb = storedOrders(W.a).find((o) => o.awb === awbs[1]).id;
    for (const [id, packer] of [
      [aliAwb, ali],
      [abuAwb, abu],
    ]) {
      const r = await post(
        outC,
        "assign-orders",
        { ids: [id], packer, pic: "S" },
        { role: "outbound" }
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  }
);

await check(
  "C: on the shared packer sign-in, Ali taps his name, enters his PIN and records his own AWB",
  async () => {
    await packers.page.goto("/?view=packing");
    await packers.page.getByText("Who is packing?").waitFor();
    await packers.page
      .locator("label.pic-option", { hasText: "Synthetic Ali" })
      .click();
    await packers.page.locator('input[type="password"]').fill("1111");
    await packers.page.getByRole("button", { name: /Open my AWBs/u }).click();
    await packers.page.getByText("Wrong PIN. Try again.").waitFor();
    await packers.page.locator('input[type="password"]').fill("2468");
    await packers.page.getByRole("button", { name: /Open my AWBs/u }).click();
    await packers.page.getByText(/Recording as/u).waitFor();
    await packers.page.getByText("NVMYINTPK0001").waitFor();
    assert.equal(
      await packers.page.getByText("NVMYINTPK0002").count(),
      0,
      "Abu's AWB visible to Ali"
    );
    await packers.page
      .locator("section.packing-card", { hasText: "NVMYINTPK0001" })
      .getByRole("button", { name: /Record what I packed/u })
      .click();
    const dialog = packers.page.getByRole("dialog");
    await dialog.locator('input[name="actual"]').fill("2");
    await dialog.getByRole("button", { name: /Save my count/u }).click();
    await dialog.waitFor({ state: "hidden" });
    const o = storedOrders(W.a).find((x) => x.id === aliAwb);
    assert.equal(o.actual, 2);
    assert.equal(o.packer, ali);
    assert.equal(o.packRecordedBy.userId, people.packerA.id);
    assert.equal(
      sql(
        `select command from public.operator_commits where user_id='${people.packerA.id}' order by committed_at desc limit 1`
      ),
      "pack-own"
    );
  }
);

await check(
  "C: a packer cannot record another packer's AWB, re-record, or save without an unlocked PIN",
  async () => {
    const before = revision(W.a);
    const spoof = await post(
      packers,
      "pack-own",
      { id: abuAwb, actual: 2, packer: abu, pic: abu },
      { role: "packer" }
    );
    assert.equal(spoof.status, 400, JSON.stringify(spoof.body));
    assert.match(spoof.body.error, /assigned to another packer/u);
    const again = await post(
      packers,
      "pack-own",
      { id: aliAwb, actual: 1 },
      { role: "packer" }
    );
    assert.equal(again.status, 400, JSON.stringify(again.body));
    await packers.page.getByRole("button", { name: /^Done$/u }).click();
    await packers.page.getByText("Who is packing?").waitFor();
    const locked = await post(
      packers,
      "pack-own",
      { id: abuAwb, actual: 2 },
      { role: "packer" }
    );
    assert.equal(locked.status, 403);
    assert.equal(locked.body.code, "packer-locked");
    // A forged or copied cookie for another account does not unlock anything.
    const other = await session("packerA");
    await other.context.addCookies([
      { name: "operator-packer", value: "v1.x.y.z.1.ab", url: `${app}/api` },
    ]);
    assert.equal(
      (
        await post(
          other,
          "pack-own",
          { id: abuAwb, actual: 2 },
          { role: "packer" }
        )
      ).status,
      403
    );
    await other.context.close();
    for (const [path, method, body] of [
      [
        "/api/staff-pins",
        "POST",
        { workspaceId: W.a, profileId: abu, pin: "0000" },
      ],
      [`/api/staff-pins?workspace=${W.a}`, "GET", null],
    ]) {
      assert.equal(
        (await pins(packers, method, body, path)).status,
        403,
        `${method} ${path}`
      );
    }
    const jwt = await token("packerA");
    assert.equal(
      (
        await rest("rpc/operator_set_staff_pin", jwt, {
          method: "POST",
          body: JSON.stringify({
            p_workspace: W.a,
            p_profile: abu,
            p_pin: "0000",
          }),
        })
      ).status,
      403
    );
    assert.ok(
      !(await rest("staff_pins", jwt)).ok,
      "PIN table exposed through the Data API"
    );
    assert.equal(revision(W.a), before);
  }
);

await check(
  "C: five wrong PINs lock the profile until the supervisor sets a new PIN",
  async () => {
    const unlock = (pin) =>
      pins(
        packers,
        "POST",
        { workspaceId: W.a, profileId: abu, pin },
        "/api/packer-session"
      );
    for (let i = 0; i < 4; i += 1) {
      assert.equal((await unlock("0000")).status, 403);
    }
    assert.equal((await unlock("0000")).status, 423);
    assert.equal(
      (await unlock("8642")).status,
      423,
      "right PIN accepted while locked"
    );
    const status = (
      await pins(outC, "GET", null, `/api/staff-pins?workspace=${W.a}`)
    ).body.pins;
    assert.ok(status.find((p) => p.profileId === abu).lockedUntil);
    assert.equal(
      (
        await pins(
          outC,
          "POST",
          { workspaceId: W.a, profileId: abu, pin: "97531" },
          "/api/staff-pins"
        )
      ).status,
      200
    );
    assert.equal((await unlock("97531")).status, 200);
    const r = await post(
      packers,
      "pack-own",
      { id: abuAwb, actual: 2 },
      { role: "packer" }
    );
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(storedOrders(W.a).find((o) => o.id === abuAwb).packer, abu);
    // The supervisor still corrects a saved count, with a reason.
    const fix = await post(
      outC,
      "correct",
      { id: abuAwb, field: "actual", qty: 1, reason: "INT recount" },
      { role: "outbound" }
    );
    assert.equal(fix.status, 200, JSON.stringify(fix.body));
    await pins(packers, "DELETE", null, "/api/packer-session");
  }
);

await check(
  "C: drivers share one sign-in; each trip keeps the typed driver name",
  async () => {
    const d = await session("driverA");
    for (const name of ["Synthetic Driver Ali", "Synthetic Driver Abu"]) {
      await d.page.goto("/?view=trips");
      await d.page
        .getByRole("button", { name: /Log a trip/u })
        .first()
        .click();
      const dialog = d.page.getByRole("dialog");
      await dialog.locator('input[name="driver"]').fill(name);
      await dialog.getByRole("button", { name: /Save trip/u }).click();
      await dialog.waitFor({ state: "hidden" });
      await d.page.getByText(name).first().waitFor();
    }
    const { trips } = stored(W.a);
    assert.deepEqual(
      trips.slice(0, 2).map((t) => t.driver),
      ["Synthetic Driver Abu", "Synthetic Driver Ali"]
    );
    assert.ok(
      trips.slice(0, 2).every((t) => t.recordedBy.userId === people.driverA.id)
    );
    const unnamed = await post(
      d,
      "trip",
      { pickupAt: `${mytToday}T08:00` },
      { role: "driver" }
    );
    assert.equal(unnamed.status, 400);
    await d.context.close();
  }
);
await check(
  "C: a driver lists two assistants and logs a drop-off with its own time and photo",
  async () => {
    const d = await session("driverA");
    const myt = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 16);
    const now = Date.now();
    const trip = await post(
      d,
      "trip",
      {
        driver: "Synthetic Driver Ali",
        assistant_0: "Synthetic Helper A",
        assistant_1: "Synthetic Helper B",
        pickupAt: myt(now - 60 * 60e3),
      },
      { role: "driver" }
    );
    assert.equal(trip.status, 200, JSON.stringify(trip.body));
    const [logged] = stored(W.a).trips;
    assert.deepEqual(logged.assistants, [
      "Synthetic Helper A",
      "Synthetic Helper B",
    ]);
    assert.equal(logged.assistant, "Synthetic Helper A");
    // Upload a proof photo the way the browser does: sign, then PUT to the signed URL.
    const bytes = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.from(`synthetic drop-off ${randomUUID()}`),
      Buffer.alloc(200),
    ]);
    const hash = createHash("sha256").update(bytes).digest("hex");
    const uploaded = await d.page.evaluate(
      async ([hash, bytes, ws]) => {
        const res = await fetch("/api/trip-photos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hash, size: bytes.length, workspace: ws }),
        });
        const signed = await res.json();
        if (!res.ok) {
          return { status: res.status, signed };
        }
        if (!signed.exists) {
          const put = await fetch(signed.url, {
            method: "PUT",
            headers: { "Content-Type": "image/jpeg" },
            body: new Uint8Array(bytes),
          });
          if (!put.ok) {
            return { status: put.status, signed };
          }
        }
        return { status: 200, path: signed.path };
      },
      [hash, [...bytes], W.a]
    );
    assert.equal(uploaded.status, 200, JSON.stringify(uploaded));
    const noPhoto = await post(
      d,
      "trip-dropoff",
      { id: logged.id, at: myt(now - 30 * 60e3) },
      { role: "driver" }
    );
    assert.equal(noPhoto.status, 400);
    assert.match(noPhoto.body.error, /photo/u);
    const drop = await post(
      d,
      "trip-dropoff",
      {
        id: logged.id,
        at: myt(now - 30 * 60e3),
        photo: uploaded.path,
        note: "INT shop",
      },
      { role: "driver" }
    );
    assert.equal(drop.status, 200, JSON.stringify(drop.body));
    const after = stored(W.a).trips.find((t) => t.id === logged.id);
    assert.equal(after.dropoffs.length, 1);
    assert.equal(after.dropoffs[0].photo, uploaded.path);
    // Another sign-in cannot add to this trip.
    const other = await post(
      outC,
      "trip-dropoff",
      { id: logged.id, at: myt(now - 20 * 60e3), photo: uploaded.path },
      { role: "outbound" }
    );
    assert.equal(other.status, 403);
    await d.page.goto("/?view=trips");
    await d.page
      .getByText("Synthetic Helper A, Synthetic Helper B")
      .first()
      .waitFor();
    await d.page
      .locator(".dropoff-list", { hasText: "INT shop" })
      .first()
      .waitFor();
    await d.context.close();
  }
);
await check(
  "C: orders live in their own table; screens load by work date; AWBs stay unique; order saves keep the document revision",
  async () => {
    const awb = "NVMYINTOLD001";
    const old = {
      id: "int-old",
      awb,
      channel: "TikTok",
      product: "cav",
      package: "INT old",
      expected: 1,
      originalExpected: 1,
      actual: null,
      packer: "",
      labelPic: "",
      printed: false,
      dispatched: false,
      handoverRef: "",
      date: "2026-01-02",
      note: "",
      reviewState: "confirmed",
    };
    sql(
      `insert into public.operator_orders (workspace_id, id, doc) values ('${W.a}', '${old.id}', '${JSON.stringify(old)}'::jsonb)`
    );
    assert.equal(stored(W.a).orders, undefined);
    const today = await load(outC, W.a);
    assert.equal(
      today.state.orders.some((o) => o.id === old.id),
      false
    );
    assert.ok(
      today.state.orders.length > 0 &&
        today.state.orders.every((o) => o.date === mytToday)
    );
    const day = await api(
      outC,
      "GET",
      null,
      `?workspace=${W.a}&dates=2026-01-02`
    );
    assert.deepEqual(
      day.body.state.orders.map((o) => o.id),
      [old.id]
    );
    const found = await api(
      outC,
      "GET",
      null,
      `?workspace=${W.a}&archive=intold`
    );
    assert.equal(found.status, 200, JSON.stringify(found.body));
    assert.deepEqual(
      found.body.orders.map((o) => o.awb),
      [awb]
    );
    const again = await post(
      outC,
      "order",
      {
        awb,
        product: "cav",
        channel: "TikTok",
        package: "INT pack",
        expected: 1,
        date: mytToday,
      },
      { role: "outbound" }
    );
    assert.equal(again.status, 400, JSON.stringify(again.body));
    assert.match(again.body.error, /already recorded/u);
    const before = revision(W.a);
    const printed = await post(
      outC,
      "print",
      { id: old.id, pic: "INT PIC" },
      { role: "outbound" }
    );
    assert.equal(printed.status, 200, JSON.stringify(printed.body));
    assert.equal(revision(W.a), before);
    assert.deepEqual(
      printed.body.ordersDelta.put.map((o) => [o.id, o.printed]),
      [[old.id, true]]
    );
    assert.equal(
      sql(`select version from public.operator_orders where id='${old.id}'`),
      "2"
    );
    assert.equal(printed.body.state.orders.length, 0);
  }
);
await check(
  "C: stock issues live in their own table; balances count them; an AWB with stock stays",
  async () => {
    const carton = {
      id: "int-stock",
      ref: "INT-STOCK",
      batchId: null,
      product: "cav",
      unit: "bottle",
      qty: 3,
      rack: "A",
      pic: "R",
      at: new Date().toISOString(),
    };
    sql(
      `update public.operator_workspaces set state = jsonb_set(state, '{cartons}', (state -> 'cartons') || '${JSON.stringify(carton)}'::jsonb) where id = '${W.a}'`
    );
    const before = revision(W.a);
    const issued = await post(
      outC,
      "issue",
      { cartonId: carton.id, orderId: "int-old", qty: 2, pic: "INT S" },
      { role: "outbound" }
    );
    assert.equal(issued.status, 200, JSON.stringify(issued.body));
    assert.equal(revision(W.a), before);
    assert.deepEqual(stored(W.a).issues, []);
    assert.equal(
      sql(
        `select qty from public.operator_issues where workspace_id='${W.a}' and order_id='int-old'`
      ),
      "2"
    );
    const more = await post(
      outC,
      "issue",
      { cartonId: carton.id, orderId: "int-old", qty: 2, pic: "INT S" },
      { role: "outbound" }
    );
    assert.equal(more.status, 400, JSON.stringify(more.body));
    assert.match(more.body.error, /Not enough stock/u);
    // Today's screen holds the carton total; the order's own day holds the real issue.
    const today = (await load(outC, W.a)).state;
    const total = today.issues.find((i) => i.cartonId === carton.id);
    assert.deepEqual(
      [total.qty, total.orderId, total.id.startsWith("total:")],
      [2, "", true]
    );
    const day = (
      await api(outC, "GET", null, `?workspace=${W.a}&dates=2026-01-02`)
    ).body.state;
    assert.deepEqual(
      day.issues
        .filter((i) => i.cartonId === carton.id)
        .map((i) => [i.orderId, i.qty]),
      [["int-old", 2]]
    );
    const removed = await post(
      outC,
      "remove-order",
      { id: "int-old", reason: "INT" },
      { role: "outbound" }
    );
    assert.equal(removed.status, 400, JSON.stringify(removed.body));
    assert.match(removed.body.error, /stock, packing or handover/u);
  }
);

// ===================== Objective D: the document stays the size of the work in hand =====================
// 2026-12-28: the live site refused saves with "This site's records are full". Finished
// records now leave the document (20261229100000_operator_archive.sql).
// Site A's stock-in supervisor was revoked in objective B: a second one for these scenarios.
people.intakeD = { role: "intake", ws: W.a, name: "Synthetic Stock-in SV D" };
{
  const res = await fetch(`${supabase}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email: email("intakeD"),
      password,
      email_confirm: true,
      app_metadata: {},
    }),
  });
  const body = await res.json();
  assert.ok(res.ok, JSON.stringify(body));
  people.intakeD.id = body.id;
  sql(
    `insert into public.operator_memberships (workspace_id, user_id, role, display_name, scope) values ('${W.a}', '${body.id}', 'intake', '${people.intakeD.name}', 'site')`
  );
}
const inD = await session("intakeD");
await check(
  "D: finished records are archived on the first load of the day and stay readable",
  async () => {
    const old = "2026-01-02T03:00:00.000Z";
    const batch = (id) => ({
      id,
      code: id.toUpperCase(),
      product: "cav",
      date: "2026-01-02",
      target: 2,
      actual: 2,
      sent: 2,
      steps: [],
      transferredAt: old,
      transferPic: "INT",
    });
    const carton = (id) => ({
      id: `${id}-c`,
      ref: id.toUpperCase(),
      batchId: id,
      product: "cav",
      unit: "bottle",
      qty: 2,
      rack: "A",
      pic: "R",
      at: old,
    });
    const empty = (id) => ({
      id: `${id}-a`,
      cartonId: `${id}-c`,
      delta: -2,
      reason: "INT",
      at: old,
    });
    const add = (key, records) =>
      `jsonb_set(%s, '{${key}}', coalesce(state -> '${key}', '[]'::jsonb) || '${JSON.stringify(records)}'::jsonb)`;
    const set = [
      add("batches", [batch("int-arch"), batch("int-arch2")]),
      add("cartons", [carton("int-arch"), carton("int-arch2")]),
      add("adjustments", [empty("int-arch"), empty("int-arch2")]),
      add("trips", [
        {
          id: "int-trip-old",
          date: "2026-01-02",
          driver: "INT Driver",
          assistant: "",
          pickupAt: old,
          recordedAt: old,
        },
      ]),
      add("sortCounts", [
        {
          id: "int-sort-old",
          date: "2026-01-02",
          product: "cav",
          expected: 1,
          counted: 1,
          fingerprint: "sha256:x",
          pic: "P",
          note: "",
          at: old,
        },
      ]),
    ].reduce((inner, wrap) => wrap.replace("%s", inner), "state - 'archive'");
    sql(
      `update public.operator_workspaces set state = ${set} where id = '${W.a}'`
    );
    const first = await load(inD, W.a);
    const ids = (list) => list.map((r) => r.id);
    assert.equal(
      ids(first.state.batches).some((id) => id.startsWith("int-arch")),
      false
    );
    assert.equal(
      ids(first.state.cartons).some((id) => id.startsWith("int-arch")),
      false
    );
    assert.equal(ids(first.state.trips).includes("int-trip-old"), false);
    assert.equal(first.state.archive.checkedOn, mytToday);
    assert.ok(
      first.state.archive.batches >= 2 &&
        first.state.archive.trips >= 1 &&
        first.state.archive.sortCounts >= 1,
      JSON.stringify(first.state.archive)
    );
    assert.equal(first.capacity.limit, 3_600_000);
    assert.ok(
      first.capacity.bytes > 1000 && first.capacity.bytes < 3_600_000,
      JSON.stringify(first.capacity)
    );
    assert.equal(
      sql(
        `select string_agg(id, ',' order by id) from public.operator_archive where workspace_id='${W.a}' and id like 'int-%'`
      ),
      "int-arch,int-arch2,int-sort-old,int-trip-old"
    );
    // The same day's later loads do not ask again.
    const rev = revision(W.a);
    await load(inD, W.a);
    assert.equal(revision(W.a), rev);
    // By record, by number and by work date.
    const byId = await api(
      inD,
      "GET",
      null,
      `?workspace=${W.a}&history=1&ids=int-arch-c`
    );
    assert.equal(byId.status, 200, JSON.stringify(byId.body));
    assert.deepEqual(
      byId.body.history.batches.map((b) => [
        b.batch.id,
        b.cartons[0].id,
        b.adjustments[0].delta,
      ]),
      [["int-arch", "int-arch-c", -2]]
    );
    const byText = await api(
      inD,
      "GET",
      null,
      `?workspace=${W.a}&history=1&q=nt-arch`
    );
    assert.deepEqual(
      byText.body.history.batches.map((b) => b.batch.id).toSorted(),
      ["int-arch", "int-arch2"]
    );
    const byDay = await api(
      inD,
      "GET",
      null,
      `?workspace=${W.a}&history=1&days=2026-01-02`
    );
    assert.ok(
      byDay.body.history.trips.some((t) => t.id === "int-trip-old") &&
        byDay.body.history.sortCounts.some((c) => c.id === "int-sort-old"),
      JSON.stringify(byDay.body)
    );
    assert.equal(
      (await api(inD, "GET", null, `?workspace=${W.a}&history=1&q=ab`)).status,
      400
    );
    // Another site's member gets nothing, through the API or the Data API.
    const other = await session("prodB");
    assert.equal(
      (
        await api(
          other,
          "GET",
          null,
          `?workspace=${W.a}&history=1&ids=int-arch-c`
        )
      ).status,
      403
    );
    await other.context.close();
    const rows = await (
      await rest(
        `operator_archive?select=id&workspace_id=eq.${W.a}`,
        await token("prodB")
      )
    ).json();
    assert.deepEqual(rows, []);
    const forged = await rest("operator_archive", await token("intakeD"), {
      method: "POST",
      body: JSON.stringify({
        workspace_id: W.a,
        kind: "batch",
        id: "forged",
        doc: {},
      }),
    });
    assert.ok(forged.status >= 400, "writing the archive directly is refused");
  }
);
await check(
  "D: an archived batch number stays taken; a command naming an archived carton brings its batch back",
  async () => {
    const planner = await session("prodA");
    const taken = await post(planner, "batch", {
      product: "cav",
      code: "int-arch",
      date: mytToday,
      target: 10,
    });
    await planner.context.close();
    assert.equal(taken.status, 400, JSON.stringify(taken.body));
    assert.match(taken.body.error, /already exists/u);
    const back = await post(
      inD,
      "return",
      {
        cartonId: "int-arch-c",
        qty: 1,
        reason: "INT courier return",
        pic: "INT R",
      },
      { role: "intake" }
    );
    assert.equal(back.status, 200, JSON.stringify(back.body));
    const doc = stored(W.a);
    assert.ok(
      doc.batches.some((b) => b.id === "int-arch") &&
        doc.cartons.some((c) => c.id === "int-arch-c") &&
        doc.adjustments.some((a) => a.id === "int-arch-a")
    );
    assert.deepEqual(
      doc.returns.filter((r) => r.cartonId === "int-arch-c").map((r) => r.qty),
      [1]
    );
    assert.equal(
      doc.batches.some((b) => b.id === "int-arch2"),
      false,
      "only the batch named comes back"
    );
    assert.equal(
      sql(
        `select count(*) from public.operator_archive where workspace_id='${W.a}' and id='int-arch'`
      ),
      "0"
    );
    assert.equal(
      sql(
        `select count(*) from public.operator_events where workspace_id='${W.a}' and body->>'action' in ('Records archived', 'Records restored from the archive')`
      ),
      "2"
    );
    // With stock on its rack again the batch stays in use, also when the archive is forced.
    sql(
      `select set_config('request.jwt.claim.sub', '${people.intakeD.id}', true), public.operator_archive_records('${W.a}', true)`
    );
    assert.ok(stored(W.a).batches.some((b) => b.id === "int-arch"));
  }
);
await check(
  "D: screens find older records, and Reports shows what fills the site's records",
  async () => {
    await inD.page.goto("/?view=trace");
    await inD.page.getByPlaceholder(/Search batch number/u).fill("INT-ARCH2");
    await inD.page
      .locator(".trace-batch", { hasText: "INT-ARCH2" })
      .first()
      .waitFor();
    const m = await session("mgmt");
    await m.page.goto("/?view=reports");
    await m.page.getByRole("heading", { name: "Record storage" }).waitFor();
    await m.page.getByText(/Older records: \d+ batches/u).waitFor();
    await m.context.close();
  }
);
await check(
  "D: a save that does not fit archives finished records and then saves",
  async () => {
    // 41 old trips of 90 KB each: more than a save can hold (3.6 MB), within the table's 4 MB.
    sql(`update public.operator_workspaces set state = jsonb_set(state, '{trips}', coalesce(state -> 'trips', '[]'::jsonb) || (
    select jsonb_agg(jsonb_build_object('id', 'int-big-' || n, 'date', '2026-01-02', 'driver', 'INT Driver', 'assistant', '',
      'pickupAt', '2026-01-02T01:00:00.000Z', 'recordedAt', '2026-01-02T01:00:00.000Z', 'note', repeat('x', 90000)))
    from generate_series(1, 41) n)) where id = '${W.a}'`);
    const full = await load(inD, W.a);
    assert.ok(
      full.capacity.bytes > full.capacity.limit,
      JSON.stringify(full.capacity)
    );
    const saved = await post(
      inD,
      "return",
      {
        cartonId: "int-arch-c",
        qty: 1,
        reason: "INT second return",
        pic: "INT R",
      },
      { role: "intake" }
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body).slice(0, 300));
    assert.ok(
      saved.body.capacity.bytes < 1_000_000,
      JSON.stringify(saved.body.capacity)
    );
    const doc = stored(W.a);
    assert.equal(
      doc.trips.some((t) => t.id.startsWith("int-big-")),
      false
    );
    assert.equal(
      doc.returns.filter((r) => r.cartonId === "int-arch-c").length,
      2
    );
    assert.equal(
      sql(
        `select count(*) from public.operator_archive where workspace_id='${W.a}' and id like 'int-big-%'`
      ),
      "41"
    );
  }
);
await inD.context.close();
await outC.context.close();
await packers.context.close();

await browser.close();
const failed = results.filter((r) => r[0] === "FAIL");
console.log(
  `\n${results.length - failed.length}/${results.length} scenarios passed`
);
process.exit(failed.length ? 1 : 0);
