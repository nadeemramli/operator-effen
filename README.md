# Operator EFFEN

Operator EFFEN is an authenticated operations test workspace. The workflow previews use fictional data; individual staff authentication is a later rollout step.

## Production readiness planning

The [production readiness plan](docs/production-readiness-plan.md) and [execution backlog / continuation guide](docs/production-readiness-backlog.md) cover speed, concurrent staff, transactional inventory, security, uptime, recovery and three-hour offline operation. Track implementation in [epic #7](https://github.com/nadeemramli/operator-effen/issues/7) and its seven workstream issues.

The [order volume plan](docs/order-volume-plan-2026-10.md) (2026-10-12) proposes moving uploads, orders, stock issues and audit entries out of the per-site workspace document into tables, in four work packages, so that days of 2,000 AWBs and PDFs of 1,000 labels can be handled. It lists the owner decisions it waits on.

Confirmed sizing: 7–10 packers on phones, up to 2 production users and 2 supervisors on laptops (11–14 concurrent users). Architecture and release targets are proposals; publishing this plan does not establish live factory readiness. See the dated baseline and decision register before continuing on another computer.

## Floor improvements (October 2026)

The [floor improvements plan](docs/floor-improvements-plan-2026-10.md) covers the owner's
October request list: capsule QC count, Adypocide factory/warehouse stage split, stock
returns, driver assistants and drop-offs, daily tally inventory, admin screen access, PDF
intake changes, packer self-declared counts, the shared-records conflict bug and error
visibility. It is a plan; nothing in it is live until its PRs merge and the owner applies the
migrations it lists.

## Stack

- Node.js 24 (see `.nvmrc`), pnpm 11.16.0
- Next.js 16.3.5, React 19.2.4, TypeScript
- Tailwind CSS 4, shadcn-compatible theme, Geist typography
- Supabase for the operational database and planned authentication; CLI pinned to 2.117.0
- Vercel for hosting

The workspace layout (`apps/web`), framework family and theme align with Fullkit. Next.js and its ESLint config use 16.3.5 to address dependency advisories affecting the original 16.2.11 baseline. The theme was copied from Fullkit commit `c56d0b4b311a8bff13582238f5ce566b6e272c57`; Geist uses its bundled font package so builds do not need Google Fonts access.

## Local setup

```sh
nvm install
nvm use
corepack enable
corepack prepare pnpm@11.16.0 --activate
pnpm install --frozen-lockfile
```

Link the checkout to the agreed Operator Supabase project and Vercel project. Get the Supabase project reference from the private environment setup record or its dashboard. Authenticate the CLIs with your own access if needed.

```sh
pnpm exec supabase link --project-ref <operator-project-ref>
pnpm dlx vercel@59.23.2 link --yes --project operator-effen --scope nadeemramlis-projects
pnpm dlx vercel@59.23.2 env pull apps/web/.env.local --environment=development --yes --scope nadeemramlis-projects
pnpm check:env
pnpm check:connection
```

Environment values are ignored by Git. `check:connection` verifies that the app URL matches the locally linked Supabase project and checks the Auth health endpoint. It does not verify login flows, RLS or application tables.

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm dev
```

The placeholder can build without a database connection. A successful build alone does not imply database or authentication readiness.

## Environments

The new Operator Supabase project is the development backend during the foundation phase. It is separate from Fullkit's database and currently contains no application tables or business records.

Vercel's **Development** and **Preview** environments receive the public Supabase URL and publishable key. Production database variables are deliberately unset. Establish database separation before introducing live operational data.

The committed `supabase/config.toml` is generated local CLI configuration, with seeding disabled until reviewed seed data exists. It has not been pushed to the hosted project's service settings. Do not run a database reset or configuration push against a hosted project as a setup shortcut.

### Clearing keyed-in records

`supabase/maintenance/purge-operational-data.sql` empties every site workspace (batches, cartons, AWBs and imports, trips, counts, receipts, events, closed days, older records) and its commit log while keeping user accounts, memberships, roles, staff PINs, and the staff profile and machine configuration. Run it in the hosted project's SQL editor after confirming the selected project; it cannot be undone without a backup. Uploaded PDFs and trip photos stay in their storage buckets until those are emptied from the dashboard. The preview sandbox rows are a separate, commented-out step.

## Hosting

Vercel is linked to this repository with root directory `apps/web`, framework Next.js, Node.js 24.x and a frozen pnpm install. Git pushes can trigger deployments. Custom domain setup is deferred.

Never put service-role or secret keys in variables beginning with `NEXT_PUBLIC_`. The app currently needs only the publishable key.

No database migrations, catalog imports, production records or user accounts are included. Authentication/access rules and the reporting connection to Fullkit are separate implementation steps.

## Repository boundary

Keep credentials, AWB/customer documents, staff rosters and private business documentation outside this repository. The requirements remain in the private Operator knowledge folder.

## Team UI draft

The deployed workspace is a shared, fictional test sandbox with an authenticated
role preview for production, stock in, stock out, office admin, packing and management.
Its English/Malay interface uses Fullkit's theme tokens and Geist fonts.

- Supabase Auth checks the administrator-controlled `ui_draft_access` app metadata.
  The shared test credentials are distributed privately, never committed.
- The only persistence table is `ui_draft_workspaces`. RLS limits access to the
  approved authenticated account's row. State revisions reject concurrent overwrites.
- Role selection previews workflows; it is not separate employee authentication.
- The database is dedicated to this draft. Vercel's **Production hosting target**
  points to this test backend so the stable Vercel URL is available to the team;
  that label does not mean live operational inventory.
- No live stock, messaging integrations or Fullkit writes are involved. Bulk AWB PDF intake is implemented; keep source documents and customer data private.

Run `pnpm test` for the stock conservation, traceability, role-action and correction
invariants. Run `pnpm lint`, `pnpm typecheck` and `pnpm build` before publishing.

The draft supports batch steps, factory transfers, carton receipt, explicit
Adypocide box-count stock-in, monthly carton counts and reasoned adjustments, manual
AWBs, stock issue, packer declarations, supervisor quantity corrections, separate
courier handover, trace lookup, management review notes, CSV export and shared feedback.
The test reset is destructive only to this sandbox and requires UI confirmation.

Known boundaries: sample packages and two sample packers in the fictional preview; one
product per AWB and one batch per
carton; aggregate workspace reports; embedded PDF text extraction and browser-local OCR;
no external order integrations. Process-record correction and real approval permissions
need the remaining operational decisions before live use. A recorded QC grouping
does not imply QC was performed or passed. Parcel declarations and allocation logs
are evidence of recorded work, not a physical guarantee of parcel contents.

### Adypocide production and stock-in

New sachet batches use the versioned five-stage route under one batch number: Mixer
machine (mixing), Sachet filling machine (filling), Inkjet printer (batching), Hologram
machine, and Shrink machine (plastic wrapping). Each stage records its actual PIC and
optionally the physical machine and actual time, with no sachet quantities. Since 9 October
2026 production records the two factory stages (mixing, filling) and sends the batch to the
warehouse once both have a PIC; stock-in records batching, hologram and wrapping on the
receipt, and the box count can be finalized only when all five stages have a PIC (migration
`20261009090001_operator_warehouse_stages.sql`). Completed four-stage batches
keep their historical route; unfinished ones need an explicit route review. Production
and Stock-in edit the same stage records. Since 19 October 2026 the Hologram stage is
optional: a batch that does not need it is marked **Not needed – skip** with a reason (no PIC
is recorded, and the stage can still be recorded later), and a skipped stage counts for the
box count. The Shrink machine is recorded together with the finished box count in one entry
(**Record completion + box count**) once batching and hologram are recorded or skipped; the
receipt's **Finalize box count** and **Enter total boxes** remain for a stage recorded on its
own (migration `20261022090000_operator_optional_stages.sql`). Stock-in no longer waits for
production's **Send to warehouse**: once mixing and filling have a PIC, the first warehouse
stage stock-in records or skips, the receipt, or the box count marks the batch as sent itself
(migration `20261023090000_operator_stock_in_sends.sql`). Since 20 October 2026 the box
count itself needs only the warehouse stages (migration
`20261024090000_operator_warehouse_count.sql`): a batch whose mixing or filling has no PIC
can still be counted and shows "Factory stages open" until production records them, and the
transfer is recorded by the next stock-in entry after that. **Recount total** (same day,
migration `20261025090000_operator_box_recount.sql`) replaces a batch's total with a fresh
count (350 counted, 550 on recount: the total is 550): the difference is a recount
adjustment on the batch's carton, the rack balance follows, and the Shrink machine row lists
every version of the total with who counted and why. A lower recount cannot go below the
boxes still on the racks. "Add boxes to the total" remains for a further delivery.
On the racks (2026-11-11, migration `20261028090000_operator_stock_add_recount.sql`) every
bottle and capsule carton has **Count stock**, which adds the counted stock to the carton's
balance (a further delivery counted onto the rack), and **Recount**, which resets the balance
to the recounted total and retires the carton's earlier entries from the **Stock counts**
list. Both are adjustments with who counted and why, so the balance, the daily inventory and
the audit log follow; nothing is rewritten. Physical counts recorded before that day are
still reviewed with an adjustment until a recount retires them. Each stage row shows one status
(Next, Completed, Skipped) and one main button; corrections and PIC history sit under
"Corrections & history". See
[role-based entry and the five-stage route](docs/sv-entry-and-sachet-route.md).
Historical free-form machine records keep their original labels and PICs; they
are not automatically mapped to the new stages. A factory handoff and warehouse receipt do not create stock.
After warehouse boxing, the stock-in supervisor finalizes the receipt with the
actual finished box count (one box is one inventory unit), stock carton reference,
and rack. The box carton retains its receipt and batch links for machine/PIC tracing.
Bottle production continues to use its existing quantity-based process.

Existing loose-sachet records remain historical data. Any remaining unboxed
contents appear as receipts awaiting a fresh finished-box count; old quantities
are never converted into box inventory. Previously counted boxes remain stock.

### Daily order fulfilment (test workspace)

- **Input orders:** Admin uploads and reviews bulk AWB PDFs. Admin or stock-out can
  manually enter an AWB, including keyboard-style barcode input, without a PDF.
  Manual entries must be reviewed before joining demand; pending records can be edited.
  Scanning a barcode supplies only the reference, not the parcel contents.
  Since 11 October 2026 a mistaken AWB can be removed (admin or stock-out, with a reason)
  while nothing has been issued, packed or handed over for it; its PDF label is marked
  excluded so a later upload of the same label is not a duplicate. Admin can delete a whole
  PDF upload the same way, which removes every AWB it released, as long as none of them
  has stock, packing or handover records. The audit log lists what was removed and why;
  source PDFs stay in storage.
  One upload takes up to 10 PDFs, 600 pages and 300 labels (raised from 200 pages and 200
  labels on 12 October 2026); oversized uploads are refused before any page is read, and a
  day's labels can go in as several uploads. A site workspace holds up to 1,000 AWBs and
  3,000 audit entries within its 2 MB document.
  Since 9 October 2026 PDF intake reads text first and runs OCR automatically on any page
  whose text has no AWB and no order reference ("Force OCR on every page" remains as a slow,
  unticked fallback). Pages with no tracking number, order reference or known SKU (cover,
  title or separator pages, on any page number) produce no label and are counted as
  skipped in the review summary; **Add missed label** can still point at one. A label read
  by OCR is marked "compare with the PDF" but does not block confirmation. Only labels with
  a real problem need the "I checked" box, and only excluding a label needs a note.
- **Order management:** Filter by Malaysia fulfilment day, product/brand, package,
  or AWB/order/channel text. Package summaries show AWBs and required bottle/box units.
- **Incoming orders:** Record already-printed labels, then save the supervisor's
  independent unit count by product. Differences and recounts require a note.
  Issue stock from a rack carton to selected AWBs, then assign them to a packer.
  Each issue retains carton/batch traceability. Bulk issues fill remaining AWB demand
  in displayed order; they cannot overdraw stock or silently allocate excess units.
- **Packing station:** On the shared packer sign-in, each packer taps their name, enters
  their own PIN and records the actual packed count for the AWBs assigned to them. The
  stock-out supervisor sets up packer profiles and PINs, can also record for a packer (a
  different actual packer needs a reason), and corrects saved counts. Unassigned AWBs are
  rejected. See [shared packer sign-in](docs/sv-entry-and-sachet-route.md#shared-packer-sign-in-and-pins).
- **Daily tally:** Compare required units, supervisor count, issued stock and actual
  packed units per product and per assigned packer. Missing entries and mismatched
  AWBs remain visible even if opposite errors cancel in the aggregate. Each count
  preserves the demand snapshot, PIC, timestamp and reason. New/changed orders mark
  the earlier count stale and require a fresh count before more allocation/assignment.
  Since 9 October 2026 "Tally by assigned packer" shows who keyed each count (packer with PIN
  or supervisor), and a parcel's record shows "Count entered by".
- **Inventory for the day** (Daily tally, since 9 October 2026): per product, the balance
  on the racks before the day, what was received, issued, returned and adjusted that
  Malaysia day, and the balance after deduction ("On rack now" for today, "Closing" for past
  days). Derived from stock movements only; no new records. Δ compares stock that left the
  racks with the tally's issued-to-orders figure, which should match. **Export inventory**
  downloads the same figures; the parcel CSV is unchanged.
- The day changes at midnight in Asia/Kuala_Lumpur. Supervisors can manually carry
  unpacked AWBs forward; stock allocations and assignments follow the AWB, and the
  old day's checkpoint is flagged because its order set changed.

TikTok printing does not sync orders into Operator. No TikTok API, printer listener,
camera scanner or automatic ingestion integration has been added. Other users'
changes load automatically (see "Shared records and conflicts" below); a save never
overwrites a change it did not see.

#### Staff accounts

Individual sign-in uses workspace memberships (`operator_memberships`, migrations
`20261004090000` and `20261005090000`). The server derives role, site and capabilities
from the membership; office admin, HR and management can hold all-sites memberships.
Operational saves are server-validated, signed and re-checked by the database; source PDFs
are shared per site. See [role-based entry](docs/sv-entry-and-sachet-route.md) for the
trust boundary, membership administration, deployment prerequisites and rollback. The
paragraph below describes the earlier preview boundary.

#### Prepared boundary for staff accounts (preview)

Assignments have a separate `assignedPacker` reference and assignment timestamp;
`packer` remains the person who declared the actual contents. Optional staff profiles
separate a stable profile ID from display name and role. The test UI supports those
IDs without depending on display-name matching. No real roster is committed.

Before activating individual logins: create workspace memberships with protected
roles, link stable staff IDs to Auth users, derive role/PIC from the authenticated
server session, and apply assignment restrictions to API responses and database RLS
(including PDF sources). The current JSON workspace and role/profile selectors are
still a shared demo and do not provide private employee access. Keep staff login
rollout separate until the owner supplies the roster and access administrator.

### Driver trips

Driver and assistant driver are one role. Drivers share one sign-in and log each trip with
the driver's and assistant driver's names, pickup time, arrival time and a photo; the
arrival and photo can be added later. Since 9 October 2026 a trip can list up to five assistant
drivers, and **+ Drop-off** records each drop-off along the way with its own time and photo
(before or after arrival; migration `20261009090003_operator_trip_dropoffs.sql`). Stock-out
supervisors and management review every trip at the site. See
[driver trips](docs/sv-entry-and-sachet-route.md#driver-trips).

### Production PIC planning and changes

Each batch plan can assign a PIC to every fixed process. These are planned
assignments: they do not complete work, create stock or enable handoff. Process
completion keeps the planned PIC and all change history.

The production log offers **Edit PIC** for a mistaken selection. **More → Shift
handover** records a real change of performer, including the takeover date/time
in Malaysia time and a reason. Both preserve the previous PIC and an audit event.
A handover must have an existing PIC, cannot precede the batch date or previous
handover, and cannot be recorded after factory transfer. Historical misclicks can
still be corrected with a reason. Process output totals are not split between PICs.

Capsule (bottle) batches since 9 October 2026: the three machine steps (filling machine,
capsule counter & silica gel, bottle cap & capping) record their PIC only, with optional
start/end time. The last step, Batching, Sticker & QC, records the QC count of finished
bottles and the QC result; that count is the batch's finished quantity and the limit for
sending to fulfilment. Older batches whose machine steps carry an output keep and show it.

Previous batches → View record → Open production log selects that batch's work
date. A prominent date banner and date picker control the daily production list.

### Team profiles for PICs (12 October 2026)

Operational workspaces no longer offer the fictional "Sample PIC" names. Every person
responsible (PIC) field offers the signed-in supervisor's **team profiles**: the preset
names of the production, stock-in or stock-out team at that site. A supervisor adds a
teammate once, from the **Team** button in the page heading or by choosing **Someone else**
in a record and typing the name; the name is then a preset for everyone at the site. HR can
manage every team's list. Records store the name itself, so renaming or deactivating a
profile never rewrites history; an inactive teammate is simply no longer offered. Packer
profiles (PIN sign-in, referenced by ID) stay a separate list on the packing station. No
screen falls back to sample people any more: a site without profiles offers no PIC names and
no packers until a supervisor adds them, and the fictional preview starts with only the two
sample packers its sample orders are assigned to. Commands:
`staff-profile-create` and `staff-profile-update` with a `role` (no database change; the
same `members.manage` capability and `{staffProfiles,events}` scope).

### Batch and carton reference

The batch number is the carton reference throughout stock-in, stock issue and
traceability. Users never enter a separate carton number. Bottle receipts can use
separate racks/receipt records under the same batch number; internal IDs preserve
balances and allocations. Sachet intake allows one pending boxing receipt per
batch; further deliveries can be recorded after that receipt is finalized.

Older saved references are retained as `legacyRef` when normalized for display
and subsequent saves. Record IDs, quantities, movement links and historical event
text are unchanged. The factory batch picker shows product name before batch code.

Sachet intake labels are generic. The catalog's factory type controls the route,
so additional sachet products use the same process and stock-in rules when added
to the catalog. This change does not invent additional product entries.

### Stock returns by batch (9 October 2026)

Stock-in → **Record a return**: choose the batch (newest first, with its racks and what is
available), then the carton if the batch has more than one, the quantity, the reason, an
optional AWB of the returned parcel and the PIC. The quantity goes back into that existing
stock carton on its rack and is available again. A return is its own append-only movement:
the original stock issue stays as recorded, and returns are never edited or removed. "On the
racks", the stock tables on Overview and Reports, and a carton's record show what was
returned. Requires migration `20261009090002_operator_stock_returns.sql`.

### Outbound packages (25 September 2026)

Order management is the combined daily outbound workspace; old `view=outbound`
links resolve to it. Each product has its own package table with parcel count,
units per parcel, total bottles/boxes, packer shares and recorded progress.
Search selects matching package groups, while a group's assignment always covers
its full daily workload. Individual AWB review and manual carry-over are below
in Parcel records & review. Daily tally remains the reconciliation view.

Record count captures the independent supervisor total. Printing is external to
Operator and does not block counts, stock issue or assignment; existing print
history remains intact. Stock issue works across the displayed product packages.
Assign packers sets quantities per packer for the group's remaining unpacked
parcels. The server retains current assignments where possible and automatically
allocates parcel IDs to meet the quantities. Reassignments require a reason;
completed records stay unchanged. Packers see their product/package totals and
can open the assigned parcels to enter actual contents.

That paragraph's rule for mixed brands was replaced on 19 November 2026; see Mixed
parcels below.

### Mixed parcels (19 November 2026)

One AWB may carry more than one product (owner decision 2026-11-19: marketplace buyers
check out two brands in one order and it ships as one parcel, daily). This replaces the
25 September rule that each brand is its own parcel.

- **Input orders.** A label whose packing list has two brands is one label row with one
  line per SKU and releases as one order with a line per product. It no longer blocks
  the upload.
- **Order management.** Each product's section still covers everything that product
  needs that day: its count, rack stock and packed units include its share of the mixed
  parcels, shown as an "In mixed parcels" row. Mixed parcels are assigned to packers in
  their own **Mixed parcels** section, grouped by contents, package and courier. A mixed
  group can be assigned once every product in it has a current supervisor count.
- **Stock and packing.** Stock is taken per product from that product's cartons. One
  packer packs the parcel and records the packed count of each product; a difference on
  one product is never cancelled by another.
- **Separate parcels** stays in Parcel records for the case where the products really
  ship as separate parcels with their own AWBs, before any stock or packing activity.

`syn06` (Shopee's SKU for Synovil 4 + 2) is a built-in package SKU: six bottles, the
same package as `syn04`.

### Office admin on stock screens (9 October 2026)

Office admin can open **Stock in & inventory**, **Packing station** and **Daily tally** in
addition to Input orders and Order management, and still opens on Input orders. Access is
view only (owner decision 2026-10-09): no stock or fulfilment capability was added, so the
record buttons on those screens are hidden and the server and database refuse those
commands as before.

### Landing screen and return after sign-in (9 October 2026)

The screen comes from `?view=` when the signed-in role may open it; otherwise the
role's home screen (`apps/web/src/lib/landing.ts`). Management's home is Overview,
even though Driver trips is its first sidebar entry; every other role opens on its
working screen. No screen is chosen until the server has said who is signed in, so a
refresh never passes through another role's screens. Management's "view as" lens lasts
for the browser tab, refreshes included, and ends with it. Signing in again after a
refresh or an expired session returns to the screen that was open; only paths on this
site are accepted as the return address.

### Shared records and conflicts (9 October 2026)

All of a site's records are still one document with one revision. A save no longer fails
just because someone else saved first: the server loads the latest records, re-applies the
change on top (re-running every check against them) and commits, up to three attempts. Only
a real conflict on the same record (for example a stage edit based on a version someone else
already changed) is refused; the screen then loads the latest version, keeps the open form
with its values and offers **Try again**. Screens refresh on their own when the tab becomes
visible again and every minute while no form is open. Errors appear next to the button that
caused them, in a high-contrast box, and page-level errors also appear at the bottom of the
screen.

### Record storage and older records (29 December 2026)

A site's records in use are one document, and a save is refused when it would pass 3.6 MB
("This site's records are full"). There are no per-list ceilings any more. Finished records
leave the document on their own: a batch with no stock left on any rack (with its cartons,
receipts, counts, adjustments and returns), driver trips and supervisor sort counts move to
**older records** after 30 days without activity, sooner (14, then 7 days) while the
document is above 1.5 MB. A batch with stock on a rack never moves; issue or recount
leftover stock to zero to let it go.

Older records stay readable: a screen showing an old work date, a batch-number search of at
least three characters (Production → Previous batches, Trace) or a link to an old batch
loads them. Recording against one (a late return, a recount, a correction) puts the whole
batch back in use automatically; its batch number stays taken either way. **Reports →
Record storage** shows how full the site is, what fills it and how many records are in
older records; a notice appears above every screen from 60% (supervisors, office admin,
management) and from 85% for everyone. Background, rollout steps and the check queries are
in [docs/record-archive-2026-12.md](docs/record-archive-2026-12.md).

### Feature usage by role (16 November 2026)

**Reports & people → Feature usage by role** (Management and HR) compares what each role is
meant to use with what was used in the last 7, 30 or 90 days at the site: the screens the
role can open, and every action its capabilities permit (`apps/web/src/lib/capabilities.ts`).
Per role it shows people active, screens opened, actions used, refused saves, the unused
screens and actions, and each person's active days and last activity. It is a usage
statistic, not a performance ranking; corrections and cancellations are rightly rare.

- Saved actions come from the existing commit log (`operator_commits`); nothing new is
  recorded for them.
- Screen views and refused saves are counted in `operator_usage_daily`, one row per site,
  Malaysia day, user, role, packer profile and screen/command with a counter. No record
  contents, reasons or free text are kept. Members cannot read or write the table; they
  count through `operator_log_usage`, which takes the role from the membership.
- Packers share one sign-in: their screen views count under the profile their PIN unlocked.
  Their saved counts stay under the shared sign-in here; "Tally by assigned packer" shows who
  keyed each count.
- Management's "view as" lens and the fictional preview are not counted.
- Nothing is sent to a third party (no GA4 or similar).

Requires migration `20261116090000_operator_usage.sql`. Until it is applied the screens work
as before and the panel says usage tracking is not set up. The purge script clears the
counters together with the commit log.
