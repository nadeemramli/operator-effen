import { commandRules, effectiveCapabilities } from "./capabilities.ts";
import {
  applyImportCommand,
  applySkuAliasCommand,
  channels,
  normalizeAwb,
} from "./awb-import.ts";
import { sha256Hex } from "./sha256.ts";
import type { Capability } from "./capabilities.ts";
import type { AwbImport, SkuAlias } from "./awb-import.ts";

export type Lang = "en" | "ms";
export const tr = (lang: Lang, en: string, ms: string) =>
  lang === "ms" ? ms : en;
export type Role =
  | "production"
  | "intake"
  | "outbound"
  | "admin"
  | "hr"
  | "packer"
  | "driver"
  | "management";
export const roles: { id: Role; en: string; ms: string }[] = [
  { id: "production", en: "Production supervisor", ms: "Penyelia pengeluaran" },
  { id: "intake", en: "Stock-in supervisor", ms: "Penyelia stok masuk" },
  { id: "outbound", en: "Stock-out supervisor", ms: "Penyelia stok keluar" },
  { id: "admin", en: "Office admin", ms: "Admin pejabat" },
  { id: "hr", en: "HR", ms: "Sumber manusia" },
  { id: "packer", en: "Packer", ms: "Pembungkus" },
  { id: "driver", en: "Driver", ms: "Pemandu" },
  { id: "management", en: "Management", ms: "Pengurusan" },
];
export type Unit = "bottle" | "sachet" | "box";
export const products = [
  {
    id: "cav",
    name: "Cavernosil",
    short: "CAV",
    unit: "bottle" as Unit,
    factory: "bottle" as const,
    color: "var(--info)",
  },
  {
    id: "gly",
    name: "Glycoxil",
    short: "GLY",
    unit: "bottle" as Unit,
    factory: "bottle" as const,
    color: "var(--success)",
  },
  {
    id: "lip",
    name: "Lipidri",
    short: "LIP",
    unit: "bottle" as Unit,
    factory: "bottle" as const,
    color: "var(--warning)",
  },
  {
    id: "syn",
    name: "Synovil",
    short: "SYN",
    unit: "bottle" as Unit,
    factory: "bottle" as const,
    color: "var(--ai)",
  },
  {
    id: "nur",
    name: "Nurokids",
    short: "NUR",
    unit: "bottle" as Unit,
    factory: "bottle" as const,
    color: "var(--chart-2)",
  },
  {
    id: "lum",
    name: "Luminosyl",
    short: "LUM",
    unit: "box" as Unit,
    factory: "sachet" as const,
    color: "var(--chart-4)",
  },
  {
    id: "cis",
    name: "Cissupetide",
    short: "CIS",
    unit: "box" as Unit,
    factory: "sachet" as const,
    color: "var(--chart-3)",
  },
  {
    id: "ady",
    name: "Adypocide",
    short: "ADY",
    unit: "box" as Unit,
    factory: "sachet" as const,
    color: "var(--chart-5)",
  },
];
/**
 * Fictional names for the preview sandbox and its sample records only. Operational
 * workspaces offer the site's own staff profiles (see teamProfiles) and never these.
 */
export const people = [
  "Sample PIC A",
  "Sample PIC B",
  "Sample PIC C",
  "Sample PIC D",
  "Sample Packer A",
  "Sample Packer B",
];
export const product = (id: string) => products.find((p) => p.id === id)!;
export const isSachet = (productId: string) =>
  product(productId)?.factory === "sachet";
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(
    new Date()
  );
export const bottleSteps = [
  ["Filling Machine", "Mesin pengisian"],
  ["Capsule Counter & Silica Gel", "Pengiraan kapsul & gel silika"],
  ["Bottle Cap & Capping Machine", "Penutup botol & mesin penutup"],
  ["Batching, Sticker & QC", "Nombor kelompok, pelekat & QC"],
];
// Stable stage keys. Labels are display text; records store keys plus label snapshots.
export const sachetProcesses = [
  {
    id: "mixing",
    machine: "Mixer machine",
    en: "Mixer machine (mixing)",
    ms: "Mesin pengadun (mengadun)",
  },
  {
    id: "filling",
    machine: "Sachet filling machine",
    en: "Sachet filling machine (filling)",
    ms: "Mesin pengisian sachet (mengisi)",
  },
  {
    id: "batching",
    machine: "Inkjet printer",
    en: "Inkjet printer (batching)",
    ms: "Pencetak inkjet (nombor kelompok)",
  },
  {
    id: "hologram",
    machine: "Hologram machine",
    en: "Hologram machine",
    ms: "Mesin hologram",
  },
  {
    id: "wrapping",
    machine: "Shrink machine",
    en: "Shrink machine (plastic wrapping)",
    ms: "Mesin shrink (balutan plastik)",
  },
];
export type SachetStage = (typeof sachetProcesses)[number];
export const sachetStage = (key: string) =>
  sachetProcesses.find((stage) => stage.id === key);
// Versioned routes. A batch keeps the route it was planned (or explicitly reviewed) under.
export const sachetRoutes: Record<
  string,
  { id: string; stages: string[]; en: string; ms: string }
> = {
  "sachet-v1": {
    id: "sachet-v1",
    stages: ["mixing", "filling", "batching", "wrapping"],
    en: "Four-stage sachet route (before Hologram)",
    ms: "Laluan sachet empat peringkat (sebelum Hologram)",
  },
  "sachet-v2": {
    id: "sachet-v2",
    stages: ["mixing", "filling", "batching", "hologram", "wrapping"],
    en: "Five-stage sachet route (with Hologram)",
    ms: "Laluan sachet lima peringkat (dengan Hologram)",
  },
};
export const currentSachetRoute = "sachet-v2";
/**
 * Factory stages are recorded by production and gate the transfer to the warehouse; every later stage of a route is a warehouse stage, recorded by stock-in before the box count.
 * Mirrored in SQL by operator_private.factory_stage(text) (a test keeps them identical).
 */
export const factoryStages = ["mixing", "filling"];
export const isFactoryStage = (key: string) => factoryStages.includes(key);
/**
 * Optional stages: not every sachet batch needs them (owner decision 2026-10-19: hologram).
 * The supervisor may skip one with a reason instead of recording a PIC; a skipped stage
 * satisfies the box-count gate. Mirrored in SQL by operator_private.optional_stage(text)
 * (a test keeps them identical).
 */
export const optionalStages = ["hologram"];
export const isOptionalStage = (key: string) => optionalStages.includes(key);
// Labels for historical records created before the fixed sachet route.
export const sachetSteps = [
  ["Filling & sealing", "Pengisian & pengedapan"],
  ["Batch marking & checks", "Penandaan kelompok & semakan"],
  ["Count & bag", "Pengiraan & pembungkusan beg"],
];
// Who entered a record. Derived on the server; never accepted from the client.
export interface Recorder {
  kind: "member" | "preview";
  role: Role;
  name: string;
  userId?: string;
  staffProfileId?: string;
  siteId?: string;
}
/**
 * The fictional preview grants a role's default capabilities inside the sandbox only.
 */
export const previewCapabilities = (role: Role) => effectiveCapabilities(role);
export interface PicChange {
  kind: "assignment" | "reassignment" | "correction" | "handover";
  from: string;
  to: string;
  at: string;
  effectiveAt?: string;
  reason: string;
  recordedBy?: Recorder;
}
export interface StageCorrection {
  id: string;
  field: "machine" | "occurredAt";
  from: string;
  to: string;
  reason: string;
  at: string;
  recordedBy?: Recorder;
}
export interface StageOccurrence {
  id: string;
  kind: "rework";
  pic: string;
  machineId?: string;
  machineName?: string;
  occurredAt: string;
  recordedAt: string;
  recordedBy?: Recorder;
  reason: string;
}
/**
 * An optional stage the supervisor skipped for this batch, instead of recording a PIC.
 */
export interface StageSkip {
  at: string;
  reason: string;
  recordedBy?: Recorder;
}
export interface Step {
  picHistory?: PicChange[];
  sachetStage?: string;
  machine?: string;
  machineId?: string;
  machineName?: string;
  occurredAt?: string;
  recordedAt?: string;
  recordedBy?: Recorder;
  version?: number;
  corrections?: StageCorrection[];
  occurrences?: StageOccurrence[];
  /**
   * Set while an optional stage is skipped; cleared by a later completion record.
   */
  skipped?: StageSkip;
  pic: string;
  qty: number | null;
  start: string;
  end: string;
  done: boolean;
  qc: "not-recorded" | "pass" | "issue";
}
export interface RouteSnapshot {
  id: string;
  stages: string[];
  at: string;
  review?: {
    decision: "upgrade" | "keep-legacy";
    from: string;
    reason: string;
    at: string;
    recordedBy?: Recorder;
  };
}
export interface BatchRevision {
  id: string;
  stage: string;
  field: string;
  from: string;
  to: string;
  reason: string;
  at: string;
  recordedBy?: Recorder;
}
/**
 * A correction to a batch made while it is still in the factory (nothing sent, no warehouse
 * records). Changes after transfer are flagged as revisions instead.
 */
export interface BatchCorrection {
  id: string;
  field: "date";
  from: string;
  to: string;
  reason: string;
  pic: string;
  at: string;
  recordedBy?: Recorder;
}
/**
 * A batch planned or recorded by mistake, cancelled before it left the factory. It is never deleted: it stays in history with its steps, and its batch number stays reserved.
 */
export interface BatchCancellation {
  at: string;
  reason: string;
  pic: string;
  recordedBy?: Recorder;
}
export interface Machine {
  id: string;
  siteId?: string;
  stage: string;
  name: string;
  code?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
  history: {
    kind: "created" | "edited" | "deactivated" | "reactivated";
    at: string;
    changes: Record<string, [string, string]>;
    reason?: string;
    recordedBy?: Recorder;
  }[];
}
export interface OperationRecord {
  id: string;
  type: string;
  fingerprint: string;
  userId?: string;
  at: string;
}
export interface Batch {
  siteId?: string;
  version?: number;
  route?: RouteSnapshot;
  revisions?: BatchRevision[];
  corrections?: BatchCorrection[];
  cancelled?: BatchCancellation;
  transferredAt?: string;
  transferPic?: string;
  id: string;
  code: string;
  product: string;
  date: string;
  target: number;
  actual: number;
  sent: number;
  steps: Step[];
}
export interface Carton {
  id: string;
  ref: string;
  legacyRef?: string;
  batchId: string;
  product: string;
  unit: Unit;
  qty: number;
  rack: string;
  pic: string;
  at: string;
}
export interface AdypocideReceipt {
  id: string;
  ref: string;
  legacyRef?: string;
  batchId: string;
  pic: string;
  at: string;
  stockedAt?: string;
  stockCartonId?: string;
  legacySourceId?: string;
}
export interface Order {
  reviewState?: "pending" | "confirmed";
  reviewedBy?: string;
  assignedPacker?: string;
  assignedAt?: string;
  packedAt?: string;
  packRecordedAt?: string;
  packRecordedBy?: Recorder;
  lines?: OrderLine[];
  store?: string;
  orderRef?: string;
  courier?: string;
  importId?: string;
  importRowId?: string;
  id: string;
  awb: string;
  channel: string;
  product: string;
  package: string;
  expected: number;
  originalExpected: number;
  actual: number | null;
  packer: string;
  labelPic: string;
  printed: boolean;
  dispatched: boolean;
  handoverRef: string;
  date: string;
  note: string;
}
export interface OrderLine {
  product: string;
  expected: number;
  originalExpected: number;
  actual: number | null;
}
export interface Issue {
  id: string;
  cartonId: string;
  orderId: string;
  qty: number;
  pic: string;
  at: string;
}
export interface Boxing {
  id: string;
  sourceId: string;
  cartonId: string;
  ratio: number;
  boxes: number;
  loss: number;
  pic: string;
  at: string;
}
/**
 * A physical count of a stock carton against its book balance at the time (the `count`
 * command, retired on 2026-11-11: stock is now added with `stock-add` and reset with
 * `recount`, both recorded as adjustments). Counts already recorded stay reviewable with
 * `adjust` until a recount of the carton retires them. A recount of a count that was itself
 * recorded with the short-lived count-level recount carries `supersedes`/`supersededBy`.
 */
export interface Count {
  id: string;
  cartonId: string;
  book: number;
  actual: number;
  pic: string;
  at: string;
  adjusted: boolean;
  /**
   * A recount: the count this one replaces.
   */
  supersedes?: string;
  /**
   * A recount: why the carton was counted again.
   */
  reason?: string;
  /**
   * Set when a recount replaced this count; it is then history only.
   */
  supersededBy?: string;
  recordedBy?: Recorder;
}
/**
 * Stock that came back (for example a parcel returned by the courier) and was put back into
 * an existing stock carton of its batch, on that carton's rack. Append-only: never edited or
 * removed. It does not reverse the original stock issue, which stays as recorded.
 */
export interface Return {
  id: string;
  cartonId: string;
  qty: number;
  reason: string;
  pic: string;
  /**
   * Optional AWB of the returned parcel; not checked against orders (it may predate Operator).
   */
  awb?: string;
  at: string;
  recordedBy?: Recorder;
}
export interface Adjustment {
  id: string;
  cartonId: string;
  delta: number;
  reason: string;
  at: string;
  /**
   * A recount (`recount-ady` for a sachet batch, `recount` for a carton) resets the balance:
   * it moved from `from` to `to`. `add` (`stock-add`) tops a carton up by `delta`.
   */
  kind?: "recount" | "add";
  from?: number;
  to?: number;
  pic?: string;
  recordedBy?: Recorder;
}
export interface Event {
  id: string;
  entity: string;
  action: string;
  detail: string;
  actor: string;
  at: string;
  recorder?: Recorder;
  performer?: string;
  occurredAt?: string;
}
export interface Note {
  id: string;
  kind: "review" | "feedback";
  text: string;
  role: Role;
  at: string;
  /**
   * Authenticated author, site and optional record the note refers to.
   */
  author?: Recorder;
  siteId?: string;
  entity?: string;
}
export interface SortCount {
  id: string;
  date: string;
  product: string;
  expected: number;
  counted: number;
  fingerprint: string;
  pic: string;
  note: string;
  at: string;
}
// A driver's own trip log. The driver is the signed-in recorder; the assistant (if any) is recorded by name and does not sign in. Recorded values are fixed: a later entry by the same driver may only add the arrival time or the photo when they are still missing.
export interface Trip {
  id: string;
  siteId?: string;
  /**
   * Malaysia date of the pickup.
   */
  date: string;
  driver: string;
  /**
   * First assistant driver's name (kept for older readers); empty when driving alone.
   */
  assistant: string;
  /**
   * Every assistant driver on the trip (since 2026-10-09); absent on older trips.
   */
  assistants?: string[];
  /**
   * Drop-offs along the trip, each with its own time and photo; appended, never changed.
   */
  dropoffs?: Dropoff[];
  pickupAt: string;
  arriveAt?: string;
  /**
   * Storage path of the trip photo.
   */
  photo?: string;
  note?: string;
  recordedAt: string;
  recordedBy: Recorder;
  arrivalRecordedAt?: string;
  photoRecordedAt?: string;
}
export interface Dropoff {
  id: string;
  /**
   * Actual drop-off time.
   */
  at: string;
  /**
   * Storage path of the proof photo.
   */
  photo: string;
  note?: string;
  recordedAt: string;
}
export const MAX_ASSISTANTS = 5;
export const MAX_DROPOFFS = 20;
/**
 * Assistant names to show: the list on newer trips, the single name on older ones.
 */
export const tripAssistants = (trip: Pick<Trip, "assistant" | "assistants">) =>
  trip.assistants ?? (trip.assistant ? [trip.assistant] : []);
export const tripPhotoPath = /^([0-9a-f-]{36}\/){1,2}[a-f0-9]{64}\.jpg$/u;
// A performer profile. It never grants sign-in or write permission by itself: a packer
// profile records work only on the shared packer sign-in, after its PIN (kept outside the
// workspace state) unlocks it.
export interface StaffProfile {
  id: string;
  name: string;
  role: Role;
  /**
   * False once a supervisor deactivates it; absent means active.
   */
  active?: boolean;
  createdAt?: string;
  createdBy?: Recorder;
}
export const staffProfileId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
/**
 * Staff profiles come in two kinds. Packer profiles carry a PIN and are referenced by ID.
 * Team profiles (production, stock-in, stock-out) are the preset names offered wherever a
 * person responsible (PIC) is recorded; records keep the name itself, so a PIC typed once
 * becomes a preset for everyone at the site and old records never change when a profile is
 * renamed or deactivated.
 */
export const teamRoles = ["production", "intake", "outbound"] as const;
export type TeamRole = (typeof teamRoles)[number];
export type StaffRole = TeamRole | "packer";
export const isTeamRole = (role: string): role is TeamRole =>
  (teamRoles as readonly string[]).includes(role);
/**
 * Who manages profiles of a kind: that team's supervisor (stock-out for packers) and HR.
 */
export const profileManagers = (role: StaffRole): Role[] => [
  role === "packer" ? "outbound" : role,
  "hr",
];
/**
 * Active team profiles offered as PIC presets, optionally for one team. An operational workspace without profiles offers nothing until a supervisor adds a name.
 */
export const teamProfiles = (
  s: Pick<Draft, "staffProfiles">,
  team?: TeamRole
) =>
  (s.staffProfiles ?? [])
    .filter(
      (p) =>
        isTeamRole(p.role) && p.active !== false && (!team || p.role === team)
    )
    .map((p) => ({ id: p.id, name: p.name, role: p.role as TeamRole }));
/**
 * Packers who can be assigned or record work: the site's active packer profiles. A workspace without profiles has no packers until the stock-out supervisor adds them; the fictional preview starts with the two sample packers its sample orders are assigned to.
 */
export const packerProfiles = (s: Pick<Draft, "staffProfiles">) =>
  (s.staffProfiles ?? [])
    .filter((p) => p.role === "packer" && p.active !== false)
    .map((p) => ({ id: p.id, name: p.name }));
/**
 * Display name for a stored performer reference (profile ID or legacy name).
 */
export const staffName = (s: Pick<Draft, "staffProfiles">, ref?: string) =>
  (ref && s.staffProfiles?.find((p) => p.id === ref)?.name) || ref || "";
/**
 * Written only by the database's archive functions (20261229100000_operator_archive.sql):
 * the Malaysia day they last looked for finished records, and how many records the archive holds for this site. Commands carry it through unchanged.
 */
export interface ArchiveStamp {
  checkedOn?: string;
  batches?: number;
  trips?: number;
  sortCounts?: number;
}
export interface Draft {
  archive?: ArchiveStamp;
  staffProfiles?: StaffProfile[];
  trips?: Trip[];
  sortCounts?: SortCount[];
  adypocideReceipts?: AdypocideReceipt[];
  awbImports?: AwbImport[];
  /**
   * The package SKU catalogue's records: SKUs the office admin added, and overrides of
   * built-in SKUs (edited or retired). Read through `packageCatalog` (awb-import.ts).
   */
  skuAliases?: SkuAlias[];
  machines?: Machine[];
  operations?: OperationRecord[];
  version: 1;
  batches: Batch[];
  cartons: Carton[];
  orders: Order[];
  issues: Issue[];
  boxing: Boxing[];
  counts: Count[];
  adjustments: Adjustment[];
  returns?: Return[];
  events: Event[];
  notes: Note[];
  closedDays: string[];
}
// Preserve record IDs and original references while displaying one batch number throughout stock flows.
export const withBatchReferences = (current: Draft): Draft => {
  const state = structuredClone(current);
  for (const record of [...state.cartons, ...(state.adypocideReceipts ?? [])]) {
    const batch = state.batches.find((b) => b.id === record.batchId);
    if (!batch || record.ref === batch.code) {
      continue;
    }

    record.legacyRef ??= record.ref;
    record.ref = batch.code;
  }
  return state;
};
export const stepNames = (b: Batch) =>
  isSachet(b.product)
    ? b.steps.map((step, i) => {
        const stage = sachetStage(step.sachetStage ?? "");
        return stage
          ? [stage.en, stage.ms]
          : step.machine
            ? [step.machine, step.machine]
            : (sachetSteps[i] ?? ["Machine record", "Rekod mesin"]);
      })
    : bottleSteps;
export const batchFactory = (b: Batch) =>
  isSachet(b.product) ? "sachet" : "bottle";
export const batchUnit = (b: Batch): Unit => product(b.product).unit;
export const stageStep = (b: Batch, key: string) =>
  b.steps.find((step) => step.sachetStage === key);
export const stageDone = (b: Batch, key: string) => {
  const step = stageStep(b, key);
  return !!step?.done && !!step.pic;
};
/**
 * The route a sachet batch must satisfy. Planned batches carry a snapshot.
 * Transferred batches without one keep their actual historical route; an unsnapshotted batch still in production needs an explicit, reviewed decision.
 */
export const batchRoute = (
  b: Batch
): {
  id: string;
  stages: string[];
  status: "snapshot" | "historical" | "needs-review";
} => {
  if (b.route) {
    return { id: b.route.id, stages: b.route.stages, status: "snapshot" };
  }
  const fixed = b.steps.some((step) => step.sachetStage);
  if (batchTransferred(b)) {
    return fixed
      ? { ...sachetRoutes["sachet-v1"], status: "historical" }
      : { id: "legacy-freeform", stages: [], status: "historical" };
  }
  return { ...sachetRoutes["sachet-v1"], status: "needs-review" };
};
export const routeStages = (b: Batch) =>
  batchRoute(b).stages.map((key) => sachetStage(key)!);
/**
 * Bottle (capsule) batches record one QC count at the end: the last step's quantity is the
 * finished bottles. Earlier steps record their PIC only (older records may carry a quantity).
 */
export const isQcStep = (b: Pick<Batch, "product" | "steps">, index: number) =>
  !isSachet(b.product) && index === b.steps.length - 1;
/**
 * An optional stage the supervisor skipped for this batch (no completion recorded).
 */
export const stageSkipped = (b: Batch, key: string) => {
  const step = stageStep(b, key);
  return !step?.done && !!step?.skipped;
};
/**
 * The stage no longer blocks the batch: completed with a PIC, or skipped with a reason.
 */
export const stageSatisfied = (b: Batch, key: string) =>
  stageDone(b, key) || stageSkipped(b, key);
/**
 * The last stage of the route when it is a warehouse stage: the Shrink machine, whose completion carries the finished box count.
 */
export const lastWarehouseStage = (b: Batch) => {
  const last = batchRoute(b).stages.at(-1);
  return last && !isFactoryStage(last) ? last : undefined;
};
export const batchComplete = (b: Batch) => {
  if (!isSachet(b.product)) {
    return b.steps.every((step) => step.done);
  }
  const { stages } = batchRoute(b);
  return !!stages.length && stages.every((key) => stageSatisfied(b, key));
};
/**
 * The batch's route stages recorded in the factory (mixing, filling).
 */
export const factoryStagesOf = (b: Batch) =>
  batchRoute(b).stages.filter(isFactoryStage);
/**
 * The batch's route stages recorded at stock-in (batching, hologram, wrapping, …).
 */
export const warehouseStages = (b: Batch) =>
  batchRoute(b).stages.filter((key) => !isFactoryStage(key));
export const factoryStagesDone = (b: Batch) => {
  const stages = factoryStagesOf(b);
  return !!stages.length && stages.every((key) => stageDone(b, key));
};
/**
 * Every warehouse stage completed with a PIC or (optional stages only) skipped.
 */
export const warehouseStagesDone = (b: Batch) =>
  warehouseStages(b).every((key) => stageSatisfied(b, key));
export const batchRevised = (b: Batch) => !!b.revisions?.length;
export const batchTransferred = (b: Batch) => !!b.transferredAt || b.sent > 0;
/**
 * Why a batch can no longer be cancelled or have its work date corrected, or null while it is still only in the factory: not cancelled, nothing sent, and no warehouse receipt or stock carton recorded against it.
 */
export const batchLock = (
  s: Draft,
  b: Batch
): "cancelled" | "sent" | "warehouse" | null =>
  b.cancelled
    ? "cancelled"
    : batchTransferred(b)
      ? "sent"
      : s.cartons.some((c) => c.batchId === b.id) ||
          adypocideReceipts(s).some((r) => r.batchId === b.id)
        ? "warehouse"
        : null;
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/u;
/**
 * A real calendar date written as YYYY-MM-DD.
 */
export const isCalendarDate = (value: string) => {
  const time = Date.parse(`${value}T00:00:00Z`);
  return (
    CALENDAR_DATE.test(value) &&
    Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === value
  );
};
export const stockCartons = (s: Draft) =>
  s.cartons.filter((c) => c.unit === product(c.product).unit);
// Old sachet counts stay in history; their remaining contents require a fresh box count.
export const adypocideReceipts = (s: Draft): AdypocideReceipt[] => [
  ...(s.adypocideReceipts ?? []),
  ...s.cartons
    .filter(
      (c) =>
        isSachet(c.product) &&
        c.unit === "sachet" &&
        available(s, c) > 0 &&
        !s.adypocideReceipts?.some((r) => r.legacySourceId === c.id)
    )
    .map((c) => ({
      id: c.id,
      ref: c.ref,
      batchId: c.batchId,
      pic: c.pic,
      at: c.at,
      legacySourceId: c.id,
    })),
];
/**
 * The carton's current count: its newest count that no recount has replaced.
 */
export const latestCount = (s: Draft, c: Pick<Carton, "id">) =>
  s.counts.find((k) => k.cartonId === c.id && !k.supersededBy);
/**
 * One line of a carton's count log: a legacy physical count, stock added, or a recount.
 */
export interface CountEntry {
  id: string;
  kind: "count" | "add" | "recount";
  at: string;
  pic: string;
  /**
   * Balance before the entry (a legacy count: its book balance).
   */
  before: number;
  /**
   * Change to the balance; null for a legacy count, which moved nothing by itself.
   */
  change: number | null;
  /**
   * Balance after the entry (a legacy count: the figure counted).
   */
  after: number;
  reason?: string;
  recordedBy?: Recorder;
  /**
   * The legacy count record, when the entry is one.
   */
  count?: Count;
}
/**
 * A carton's count entries, oldest first: legacy counts not yet recounted, added stock, recounts.
 */
export const cartonCountEntries = (
  s: Draft,
  c: Pick<Carton, "id">
): CountEntry[] => {
  // Lists are newest first; entries recorded within the same millisecond keep that order.
  const seq = new Map<string, number>();
  for (const [i, k] of s.counts.entries()) {
    seq.set(k.id, s.counts.length - i);
  }
  for (const [i, a] of s.adjustments.entries()) {
    seq.set(a.id, s.adjustments.length - i);
  }
  return [
    ...s.counts
      .filter((k) => k.cartonId === c.id && !k.supersededBy)
      .map((k): CountEntry => ({
        id: k.id,
        kind: "count",
        at: k.at,
        pic: k.pic,
        before: k.book,
        change: null,
        after: k.actual,
        reason: k.reason,
        recordedBy: k.recordedBy,
        count: k,
      })),
    ...s.adjustments
      .filter(
        (a) => a.cartonId === c.id && (a.kind === "add" || a.kind === "recount")
      )
      .map((a): CountEntry => ({
        id: a.id,
        kind: a.kind as "add" | "recount",
        at: a.at,
        pic: a.pic ?? "",
        before: a.from ?? 0,
        change: a.delta,
        after: a.to ?? 0,
        reason: a.reason,
        recordedBy: a.recordedBy,
      })),
  ].toSorted(
    (x, y) =>
      x.at.localeCompare(y.at) || (seq.get(x.id) ?? 0) - (seq.get(y.id) ?? 0)
  );
};
/**
 * A carton's count log as the stock-in screen lists it: the entries since its last recount
 * (`current`, the recount first) and the ones that recount retired (`retired`). Retired
 * entries leave the list but stay in the document and the audit log.
 */
export const countLog = (s: Draft, c: Pick<Carton, "id">) => {
  const all = cartonCountEntries(s, c);
  let i = all.length - 1;
  while (i >= 0 && all[i].kind !== "recount") {
    i -= 1;
  }
  return i < 0
    ? { current: all, retired: [] as CountEntry[] }
    : { current: all.slice(i), retired: all.slice(0, i) };
};
/**
 * The versions of a count, oldest first: every count a recount replaced (a recount also
 * retires older duplicate counts of the carton), then this one.
 */
export const countVersions = (s: Draft, count: Count): Count[] => {
  const seen = new Set<string>();
  const before = (k: Count): Count[] =>
    s.counts
      .filter((x) => x.supersededBy === k.id && !seen.has(x.id))
      .flatMap((x) => {
        seen.add(x.id);
        return [...before(x), x];
      });
  return [...before(count).toSorted((x, y) => x.at.localeCompare(y.at)), count];
};
export const available = (s: Draft, c: Carton) =>
  c.qty -
  s.issues.filter((i) => i.cartonId === c.id).reduce((n, i) => n + i.qty, 0) -
  s.boxing
    .filter((i) => i.sourceId === c.id)
    .reduce((n, i) => n + i.boxes * i.ratio + i.loss, 0) +
  s.adjustments
    .filter((i) => i.cartonId === c.id)
    .reduce((n, i) => n + i.delta, 0) +
  cartonReturned(s, c);
/**
 * Units returned to this carton.
 */
export const cartonReturned = (s: Draft, c: Carton) =>
  (s.returns ?? [])
    .filter((r) => r.cartonId === c.id)
    .reduce((n, r) => n + r.qty, 0);
/**
 * Units returned to any stock carton of this batch.
 */
export const batchReturned = (s: Draft, b: Batch) =>
  s.cartons
    .filter((c) => c.batchId === b.id)
    .reduce((n, c) => n + cartonReturned(s, c), 0);
export const orderLines = (o: Order): OrderLine[] => o.lines ?? [o];
export const orderIssued = (s: Draft, o: Order, productId?: string) =>
  s.issues
    .filter(
      (i) =>
        i.orderId === o.id &&
        (!productId ||
          s.cartons.find((c) => c.id === i.cartonId)?.product === productId)
    )
    .reduce((n, i) => n + i.qty, 0);
// A mismatch on one product must not be cancelled by an excess on another.
export const variance = (o: Order) => {
  const lines = orderLines(o);
  return lines.some((l) => l.actual === null)
    ? null
    : (lines.map((l) => l.actual! - l.expected).find((n) => n !== 0) ?? 0);
};
export const singleProductOrder = (o: Order) =>
  new Set(orderLines(o).map((l) => l.product)).size === 1;
export const orderReady = (o: Order) => o.reviewState !== "pending";
/**
 * Stock, packing or handover has been recorded against this AWB. Such records stay for traceability: the AWB can no longer be removed, only corrected by a supervisor.
 */
export const orderHasActivity = (s: Pick<Draft, "issues">, o: Order) =>
  o.actual !== null ||
  o.dispatched ||
  !!o.packedAt ||
  s.issues.some((i) => i.orderId === o.id);
export const dailyOrders = (s: Draft, date: string) =>
  s.orders.filter((o) => o.date === date && orderReady(o));
/**
 * The courier an order travels with, for grouping: trimmed, and "" when none was recorded
 * (manually entered or older orders). Imports always record one (awb-import couriers).
 */
export const orderCourier = (o: Pick<Order, "courier">) =>
  (o.courier ?? "").trim();
/**
 * What one parcel of a packing group holds of one product.
 */
export interface PackageContent {
  product: string;
  expected: number;
}
export interface PackageGroup {
  key: string;
  /**
   * The group's product; for a mixed group, its products joined by "+".
   */
  product: string;
  /**
   * The products in each parcel, in product order (one, unless the group is mixed).
   */
  products: string[];
  /**
   * Units of each product in one parcel, in the same order as `products`.
   */
  contents: PackageContent[];
  /**
   * Each parcel holds more than one product under a single AWB.
   */
  mixed: boolean;
  package: string;
  /**
   * Units per parcel, all products together.
   */
  perParcel: number;
  /**
   * "" when the orders have no recorded courier.
   */
  courier: string;
  /**
   * Sales channels in the group, sorted.
   */
  channels: string[];
  orders: Order[];
}
/**
 * Units of one product an order needs (0 when the parcel does not hold it).
 */
export const orderNeed = (o: Order, productId: string) =>
  orderLines(o)
    .filter((l) => l.product === productId)
    .reduce((n, l) => n + l.expected, 0);
/**
 * Packing groups: one per product, package, units per parcel and courier. Couriers stay
 * apart because different teams pack them (for example Ninja Van and Shopee SPX), so each
 * lane can be assigned to its own packers. Orders without a recorded courier form their
 * own group (courier "") rather than being guessed from the sales channel. A parcel that
 * holds several products under one AWB joins a mixed group: one per combination of
 * products, units of each, package and courier, listed after the single-product groups.
 */
export const packageGroups = (orders: Order[]): PackageGroup[] => {
  const groups = new Map<string, PackageGroup>();
  const rank = (id: string) => {
    const i = products.findIndex((p) => p.id === id);
    return i === -1 ? products.length : i;
  };
  for (const o of orders.filter(orderReady)) {
    const totals = new Map<string, number>();
    for (const l of orderLines(o)) {
      totals.set(l.product, (totals.get(l.product) ?? 0) + l.expected);
    }
    const contents = [...totals]
      .map(([product, expected]) => ({ product, expected }))
      .toSorted(
        (a, b) =>
          rank(a.product) - rank(b.product) ||
          a.product.localeCompare(b.product)
      );
    const isMixed = contents.length > 1;
    const product = contents.map((c) => c.product).join("+");
    const perParcel = contents.reduce((n, c) => n + c.expected, 0);
    const courier = orderCourier(o);
    const key = JSON.stringify([
      product,
      o.package,
      isMixed ? contents.map((c) => c.expected) : perParcel,
      courier,
    ]);
    const group = groups.get(key) ?? {
      key,
      product,
      products: contents.map((c) => c.product),
      contents,
      mixed: isMixed,
      package: o.package,
      perParcel,
      courier,
      channels: [],
      orders: [],
    };
    group.orders.push(o);
    if (o.channel && !group.channels.includes(o.channel)) {
      group.channels.push(o.channel);
      group.channels.sort((a, b) => a.localeCompare(b));
    }
    groups.set(key, group);
  }
  return [...groups.values()].toSorted(
    (a, b) =>
      Number(a.mixed) - Number(b.mixed) ||
      a.product.localeCompare(b.product) ||
      a.package.localeCompare(b.package) ||
      a.perParcel - b.perParcel ||
      // Recorded couriers first, then orders without one.
      Number(!a.courier) - Number(!b.courier) ||
      a.courier.localeCompare(b.courier)
  );
};
/**
 * One product's demand on one day: every reviewed order with its expected quantity.
 */
const demandList = (s: Draft, date: string, productId: string) =>
  JSON.stringify(
    dailyOrders(s, date)
      .filter((o) => orderLines(o).some((l) => l.product === productId))
      .map((o) => [
        o.id,
        orderLines(o)
          .filter((l) => l.product === productId)
          .reduce((n, l) => n + l.expected, 0),
      ])
      .toSorted((a, b) => String(a[0]).localeCompare(String(b[0])))
  );
const DEMAND_DIGEST = "sha256:";
// Screens ask for the same day's digest on every render; the list is hashed once.
const demandDigests = new Map<string, string>();
const demandDigest = (list: string) => {
  let digest = demandDigests.get(list);
  if (!digest) {
    if (demandDigests.size >= 32) {
      demandDigests.clear();
    }
    digest = DEMAND_DIGEST + sha256Hex(list);
    demandDigests.set(list, digest);
  }
  return digest;
};
/**
 * What a supervisor's sort count was counted against: a digest of the day's demand for the
 * product. A count keeps it to show when orders changed afterwards. It is a fixed 71
 * characters; until 2026-12-29 a count stored the list itself (about 44 bytes per AWB),
 * which made the workspace document grow with order volume.
 */
export const demandFingerprint = (s: Draft, date: string, productId: string) =>
  demandDigest(demandList(s, date, productId));
/**
 * Whether a count's stored fingerprint (a digest, or the list on older counts) is this one.
 */
export const sameDemand = (stored: string, current: string) =>
  stored === current ||
  (!stored.startsWith(DEMAND_DIGEST) && demandDigest(stored) === current);
export const dailyTally = (s: Draft, date: string) =>
  products.map((p) => {
    const orders = dailyOrders(s, date).filter((o) =>
      orderLines(o).some((l) => l.product === p.id)
    );
    const lines = orders.flatMap((o) =>
      orderLines(o).filter((l) => l.product === p.id)
    );
    const count = s.sortCounts?.find(
      (c) => c.date === date && c.product === p.id
    );
    return {
      product: p.id,
      awbs: orders.length,
      expected: lines.reduce((n, l) => n + l.expected, 0),
      issued: orders.reduce((n, o) => n + orderIssued(s, o, p.id), 0),
      packed: lines.reduce((n, l) => n + (l.actual ?? 0), 0),
      missing: lines.filter((l) => l.actual === null).length,
      mismatched: lines.filter(
        (l) => l.actual !== null && l.actual !== l.expected
      ).length,
      count,
      stale:
        !!count &&
        !sameDemand(count.fingerprint, demandFingerprint(s, date, p.id)),
    };
  });
/**
 * Malaysia calendar day of a timestamp; "" when the timestamp cannot be read.
 */
const mytDay = (iso: string) => {
  const time = Date.parse(iso);
  return Number.isFinite(time)
    ? toMyt(new Date(time).toISOString()).slice(0, 10)
    : "";
};
export interface DailyInventory {
  product: string;
  /**
   * Balance on the racks before the day's movements.
   */
  opening: number;
  received: number;
  issued: number;
  returned: number;
  /**
   * Count adjustments (and any historical boxing out of a stock carton).
   */
  adjusted: number;
  /**
   * opening + received + returned + adjusted − issued. For today: on the racks now.
   */
  closing: number;
}
/**
 * Stock-side figures for one Malaysia day, per product, derived only from stock cartons, their issues, returns, adjustments and boxing by timestamp. No records are created.
 * Movements whose time cannot be read count as before the day (opening).
 */
export const dailyInventory = (s: Draft, date: string): DailyInventory[] =>
  products.map((p) => {
    const row: DailyInventory = {
      product: p.id,
      opening: 0,
      received: 0,
      issued: 0,
      returned: 0,
      adjusted: 0,
      closing: 0,
    };
    const ids = new Set(
      s.cartons
        .filter((c) => c.product === p.id && c.unit === p.unit)
        .map((c) => c.id)
    );
    const move = (
      at: string,
      qty: number,
      kind: Exclude<keyof DailyInventory, "product" | "opening" | "closing">
    ) => {
      const day = mytDay(at);
      if (day === date) {
        row[kind] += qty;
      } else if (day < date) {
        row.opening += kind === "issued" ? -qty : qty;
      }
    };
    for (const c of s.cartons) {
      if (ids.has(c.id)) {
        move(c.at, c.qty, "received");
      }
    }
    for (const i of s.issues) {
      if (ids.has(i.cartonId)) {
        move(i.at, i.qty, "issued");
      }
    }
    if (s.returns !== null && s.returns !== undefined) {
      for (const r of s.returns) {
        if (ids.has(r.cartonId)) {
          move(r.at, r.qty, "returned");
        }
      }
    }
    for (const a of s.adjustments) {
      if (ids.has(a.cartonId)) {
        move(a.at, a.delta, "adjusted");
      }
    }
    for (const b of s.boxing) {
      if (ids.has(b.sourceId)) {
        move(b.at, -(b.boxes * b.ratio + b.loss), "adjusted");
      }
    }
    row.closing =
      row.opening + row.received + row.returned + row.adjusted - row.issued;
    return row;
  });
export const batchReceived = (s: Draft, b: Batch) =>
  s.cartons
    .filter((c) => c.batchId === b.id && c.unit === batchUnit(b))
    .reduce((n, c) => n + c.qty, 0);
/**
 * A sachet batch's total finished boxes: every box count stocked in for it. Old sachet-unit cartons are not boxes and are left out. Null until the first box count.
 */
export const batchBoxTotal = (s: Draft, b: Batch): number | null =>
  s.cartons.some((c) => c.batchId === b.id && c.unit === batchUnit(b))
    ? batchReceived(s, b) + batchRecounted(s, b)
    : null;
/**
 * Net change to a sachet batch's box total from recounts (not from other adjustments).
 */
export const batchRecounted = (s: Draft, b: Batch) => {
  const ids = new Set(
    s.cartons
      .filter((c) => c.batchId === b.id && c.unit === batchUnit(b))
      .map((c) => c.id)
  );
  return s.adjustments
    .filter((a) => a.kind === "recount" && ids.has(a.cartonId))
    .reduce((n, a) => n + a.delta, 0);
};
export interface BoxTotalVersion {
  kind: "count" | "add" | "recount";
  /**
   * The batch total after this entry.
   */
  total: number;
  change: number;
  at: string;
  pic: string;
  reason?: string;
  recordedBy?: Recorder;
}
/**
 * The versions of a sachet batch's box total, oldest first: counts, added deliveries, recounts.
 */
export const batchBoxHistory = (s: Draft, b: Batch): BoxTotalVersion[] => {
  const cartons = s.cartons.filter(
    (c) => c.batchId === b.id && c.unit === batchUnit(b)
  );
  const ids = new Set(cartons.map((c) => c.id));
  const entries: Omit<BoxTotalVersion, "total">[] = [
    ...cartons.map((c) => ({
      kind: "add" as const,
      change: c.qty,
      at: c.at,
      pic: c.pic,
    })),
    ...s.adjustments
      .filter((a) => a.kind === "recount" && ids.has(a.cartonId))
      .map((a) => ({
        kind: "recount" as const,
        change: a.delta,
        at: a.at,
        pic: a.pic ?? "",
        reason: a.reason,
        recordedBy: a.recordedBy,
      })),
  ].toSorted((x, y) => x.at.localeCompare(y.at));
  let total = 0;
  return entries.map((e, i) => {
    total += e.change;
    return {
      ...e,
      kind: i === 0 && e.kind === "add" ? "count" : e.kind,
      total,
    };
  });
};
export const id = () => crypto.randomUUID();
const blankStep = (): Step => ({
  pic: "",
  qty: null,
  start: "",
  end: "",
  done: false,
  qc: "not-recorded",
});
export const createDraft = (): Draft => {
  const date = today();
  const at = `${date}T09:00:00+08:00`;
  const batches: Batch[] = products.map((p, i) => ({
    id: `b-${p.id}`,
    code: `TEST-${p.short}-001`,
    product: p.id,
    date,
    target: isSachet(p.id) ? 0 : 240,
    actual: isSachet(p.id) ? 0 : 240,
    sent: isSachet(p.id) ? 0 : 120,
    ...(isSachet(p.id) && {
      transferredAt: at,
      transferPic: people[0],
      route: {
        id: currentSachetRoute,
        stages: [...sachetRoutes[currentSachetRoute].stages],
        at,
      },
    }),
    steps: (isSachet(p.id)
      ? sachetRoutes[currentSachetRoute].stages
      : bottleSteps
    ).map((key, j) => ({
      ...(isSachet(p.id) && {
        machine: sachetStage(key as string)!.machine,
        sachetStage: key as string,
      }),
      pic: people[(i + j) % 4],
      qty: isSachet(p.id) ? null : 240,
      start: "08:00",
      end: "09:00",
      done: true,
      qc: "not-recorded",
    })),
  }));
  batches.push({
    id: "b-cav-next",
    code: "TEST-CAV-002",
    product: "cav",
    date,
    target: 300,
    actual: 0,
    sent: 0,
    steps: [
      {
        ...blankStep(),
        pic: people[0],
        qty: 300,
        start: "09:00",
        end: "10:00",
        done: true,
      },
      { ...blankStep(), pic: people[1] },
      blankStep(),
      blankStep(),
    ],
  });
  const cartons: Carton[] = products
    .filter((p) => !isSachet(p.id))
    .map((p, i) => ({
      id: `c-${p.id}`,
      ref: batches.find((b) => b.product === p.id)!.code,
      batchId: `b-${p.id}`,
      product: p.id,
      unit: "bottle",
      qty: 120,
      rack: `A-0${i + 1}`,
      pic: people[2],
      at,
    }));
  const orders: Order[] = [
    {
      id: "o-1",
      awb: "TEST-AWB-1001",
      channel: "Shopee",
      product: "cav",
      package: "Sample 2-bottle package",
      expected: 2,
      originalExpected: 2,
      actual: 2,
      packer: people[4],
      labelPic: people[5],
      printed: true,
      dispatched: true,
      handoverRef: "TEST-NV-001",
      date,
      note: "",
    },
    {
      id: "o-2",
      awb: "TEST-AWB-1002",
      channel: "TikTok",
      product: "cav",
      package: "Sample 2-bottle package",
      expected: 2,
      originalExpected: 2,
      actual: 4,
      packer: people[5],
      labelPic: people[4],
      printed: true,
      dispatched: false,
      handoverRef: "",
      date,
      note: "Sample mismatch for the team to investigate.",
    },
    {
      id: "o-3",
      awb: "TEST-AWB-1003",
      channel: "Luxana",
      product: "gly",
      package: "Sample 2-bottle package",
      expected: 2,
      originalExpected: 2,
      actual: null,
      packer: "",
      labelPic: "",
      printed: true,
      dispatched: false,
      handoverRef: "",
      date,
      note: "",
    },
    {
      id: "o-4",
      awb: "TEST-AWB-1004",
      channel: "Shopee",
      product: "lip",
      package: "Sample 1-bottle package",
      expected: 1,
      originalExpected: 1,
      actual: null,
      packer: "",
      labelPic: "",
      printed: false,
      dispatched: false,
      handoverRef: "",
      date,
      note: "",
    },
    {
      id: "o-5",
      awb: "TEST-AWB-1005",
      channel: "TikTok",
      product: "syn",
      package: "Sample 2-bottle package",
      expected: 2,
      originalExpected: 2,
      actual: 2,
      packer: people[4],
      labelPic: people[5],
      printed: true,
      dispatched: false,
      handoverRef: "",
      date,
      note: "",
    },
    {
      id: "o-6",
      awb: "TEST-AWB-1006",
      channel: "Luxana",
      product: "ady",
      package: "Sample 2-box package",
      expected: 2,
      originalExpected: 2,
      actual: null,
      packer: "",
      labelPic: "",
      printed: false,
      dispatched: false,
      handoverRef: "",
      date,
      note: "Stock-in supervisor confirms finished boxes after warehouse boxing.",
    },
  ];
  return {
    version: 1,
    adypocideReceipts: [
      {
        id: "r-ady",
        ref: batches.find((b) => b.product === "ady")!.code,
        batchId: "b-ady",
        pic: people[2],
        at,
      },
    ],
    batches,
    cartons,
    orders,
    issues: [
      {
        id: "i-1",
        cartonId: "c-cav",
        orderId: "o-1",
        qty: 2,
        pic: people[0],
        at,
      },
      {
        id: "i-2",
        cartonId: "c-cav",
        orderId: "o-2",
        qty: 4,
        pic: people[0],
        at,
      },
      {
        id: "i-3",
        cartonId: "c-gly",
        orderId: "o-3",
        qty: 2,
        pic: people[1],
        at,
      },
      {
        id: "i-5",
        cartonId: "c-syn",
        orderId: "o-5",
        qty: 2,
        pic: people[1],
        at,
      },
    ],
    boxing: [],
    counts: [],
    adjustments: [],
    // The sample packers the sample orders are assigned to and packed by (referenced by
    // ID, which for these fixtures is the name). No sample PIC presets: the preview offers
    // only the team profiles its testers add, exactly like an operational site.
    staffProfiles: people
      .filter((p) => p.includes("Packer"))
      .map((p) => ({ id: p, name: p, role: "packer" as Role, active: true })),
    events: [
      {
        id: "seed",
        entity: "workspace",
        action: "Sample workspace prepared",
        detail:
          "All quantities, people, packages and references in this draft are fictional test data.",
        actor: "Demo setup",
        at,
      },
    ],
    notes: [],
    closedDays: [],
  };
};
export interface Command {
  type: string;
  role: Role;
  input: Record<string, unknown>;
  /**
   * Server-derived recorder. Absent only in the fictional preview/tests.
   */
  actor?: Recorder;
  /**
   * Server-derived effective capabilities at this site. Preview: role defaults.
   */
  capabilities?: readonly Capability[] | readonly string[];
  /**
   * The packer profile unlocked with its PIN on the shared packer sign-in (pack-own only).
   * Set by the API server from its signed packer session; never taken from the input.
   */
  performer?: string;
}
/**
 * A stale edit. Carries the current record so the supervisor can review it.
 */
export class ConflictError extends Error {
  conflict: Record<string, unknown>;
  constructor(message: string, conflict: Record<string, unknown>) {
    super(message);
    this.conflict = conflict;
  }
}
export const roleLabel = (role: Role) =>
  roles.find((r) => r.id === role)?.en ?? role;
/**
 * Who keyed a parcel's packed count: the packer on the shared packer sign-in (PIN), a
 * supervisor, or unknown for older records saved before the recorder was kept.
 */
export const packEntrySource = (
  o: Pick<Order, "actual" | "packRecordedBy">
): "packer" | "supervisor" | "unknown" | null =>
  o.actual === null
    ? null
    : o.packRecordedBy
      ? o.packRecordedBy.role === "packer"
        ? "packer"
        : "supervisor"
      : "unknown";
export const recorderLabel = (r?: Recorder) =>
  r
    ? r.kind === "member"
      ? `${r.name} · ${roleLabel(r.role)}`
      : `${roleLabel(r.role)} (test view)`
    : "";
const MYT_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;
/**
 * Malaysia local "YYYY-MM-DDTHH:mm" to ISO.
 */
export const fromMyt = (local: string) => {
  if (!MYT_LOCAL.test(local)) {
    return null;
  }
  const time = new Date(`${local}:00+08:00`);
  return Number.isFinite(time.getTime()) ? time.toISOString() : null;
};
export const toMyt = (iso: string) =>
  new Date(new Date(iso).getTime() + 8 * 3_600_000).toISOString().slice(0, 16);
export const applyCommand = (current: Draft, cmd: Command): Draft => {
  if (roles.every((r) => r.id !== cmd.role)) {
    throw new Error("Choose a valid test role.");
  }
  if (cmd.actor && cmd.actor.role !== cmd.role) {
    throw new Error("Your signed-in role does not permit this action.");
  }
  const recorder: Recorder = cmd.actor ?? {
    kind: "preview",
    role: cmd.role,
    name: `${roleLabel(cmd.role)} (test view)`,
  };
  const capabilities: readonly string[] =
    cmd.capabilities ?? previewCapabilities(cmd.role);
  const rule = commandRules[cmd.type];
  if (rule && !capabilities.includes(rule.capability)) {
    throw new Error(
      cmd.actor?.kind === "member"
        ? "Your role at this site does not permit this action."
        : `Switch to the responsible ${roles
            .filter((r) => previewCapabilities(r.id).includes(rule.capability))
            .map((r) => r.en)
            .join(" or ")} role for this action.`
    );
  }
  if (!rule && cmd.actor?.kind === "member") {
    throw new Error("This action is not available in operational workspaces.");
  }
  const site = recorder.siteId;
  const s = withBatchReferences(current);
  const v = cmd.input;
  const at = new Date().toISOString();
  const eventsBefore = s.events.length;
  const str = (k: string, required = true) => {
    const val = typeof v[k] === "string" ? (v[k] as string).trim() : "";
    if (required && !val) {
      throw new Error(`Please complete ${k}.`);
    }
    if (val.length > 2000) {
      throw new Error("Text is too long.");
    }
    return val;
  };
  const num = (k: string, min = 0) => {
    const raw = v[k];
    if (raw === "" || raw === null || raw === undefined) {
      throw new Error(`Please enter ${k}.`);
    }
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n < min || n > 1_000_000) {
      throw new Error(`Enter a valid whole number for ${k}.`);
    }
    return n;
  };
  const allow = (...rs: Role[]) => {
    if (!rs.includes(cmd.role)) {
      throw new Error(
        "Switch to the responsible supervisor role for this action."
      );
    }
  };
  /**
   * Another active profile of the same kind with this name (case-insensitive). Packer names
   * are unique among packers; team names are unique across the three teams, since records
   * keep the name and the PIC history must point at one person.
   */
  const sameName = (
    draft: Pick<Draft, "staffProfiles">,
    kind: StaffRole,
    name: string,
    except?: string
  ) =>
    (kind === "packer" ? packerProfiles : teamProfiles)(draft).some(
      (p) => p.id !== except && p.name.toLowerCase() === name.toLowerCase()
    );
  const find = <T extends { id: string }>(list: T[], key = "id"): T => {
    const item = list.find((x) => x.id === str(key));
    if (!item) {
      throw new Error("This record could not be found. Refresh and try again.");
    }
    return item;
  };
  const noteScope = () => {
    const entity = str("entity", false);
    if (entity.length > 200) {
      throw new Error("Use a shorter record reference.");
    }
    return {
      author: recorder,
      ...(site && { siteId: site }),
      ...(entity && { entity }),
    };
  };
  const inSite = <T extends { siteId?: string }>(record: T) => {
    if (site && record.siteId && record.siteId !== site) {
      throw new Error("This record belongs to another site.");
    }
    return record;
  };
  /**
   * A batch of this site that is still in use. Cancelled batches stay in history only.
   */
  const liveBatch = (key = "id") => {
    const b = inSite(find(s.batches, key));
    if (b.cancelled) {
      throw new Error(
        `Batch ${b.code} was cancelled. Its records stay in history only; choose another batch.`
      );
    }
    return b;
  };
  const log = (
    entity: string,
    action: string,
    detail: string,
    extra: { performer?: string; occurredAt?: string } = {}
  ) =>
    s.events.unshift({
      id: id(),
      entity,
      action,
      detail,
      actor: recorderLabel(recorder),
      at,
      recorder,
      ...extra,
    });
  /**
   * Optional actual-occurrence time; defaults to entry time.
   */
  const occurrence = (key: string, notBefore?: string, notAfter?: string) => {
    const local = str(key, false);
    if (!local) {
      return at;
    }
    const iso = fromMyt(local);
    if (!iso) {
      throw new Error("Enter the actual date and time in Malaysia time.");
    }
    if (Date.parse(iso) > Date.now() + 5 * 60_000) {
      throw new Error("The actual time cannot be in the future.");
    }
    if (notBefore && local.slice(0, 10) < notBefore) {
      throw new Error("The actual time cannot be before the batch work date.");
    }
    if (notAfter && iso > notAfter) {
      throw new Error(
        "The actual time cannot be after the batch was sent to the warehouse."
      );
    }
    return iso;
  };
  const expectVersion = (
    current: { version?: number } | undefined,
    label: string,
    required = false,
    detail: () => Record<string, unknown> = () => ({})
  ) => {
    const raw = v.expectedVersion;
    if (raw === undefined || raw === null || raw === "") {
      if (required) {
        throw new Error("Reopen this record before saving the change.");
      }
      return;
    }
    const expected = Number(raw);
    const actual = current?.version ?? 0;
    if (expected !== actual) {
      throw new ConflictError(
        `${label} was changed by another entry after you opened it. Review the latest record, then save again if your change is still needed.`,
        {
          record: label,
          expectedVersion: expected,
          currentVersion: actual,
          ...detail(),
        }
      );
    }
  };
  /**
   * Required/optional actual trip time in Malaysia time; never in the future.
   */
  const tripTime = (key: string, required = true) => {
    const local = str(key, required);
    if (!local) {
      return undefined;
    }
    const iso = fromMyt(local);
    if (!iso) {
      throw new Error(
        "Enter the trip times as a date and time in Malaysia time."
      );
    }
    if (Date.parse(iso) > Date.now() + 5 * 60_000) {
      throw new Error("A trip time cannot be in the future.");
    }
    return iso;
  };
  /**
   * Optional uploaded trip photo; the API server checks the site folder and the file.
   */
  const tripPhoto = () => {
    const path = str("photo", false);
    if (path && !tripPhotoPath.test(path)) {
      throw new Error("The trip photo was not uploaded. Add it again.");
    }
    return path || undefined;
  };
  const bump = (record: { version?: number }) =>
    (record.version = (record.version ?? 0) + 1);
  const resolveStage = (b: Batch) => {
    const key = str("stage");
    const stage = sachetStage(key);
    if (!stage) {
      throw new Error(
        `Unknown production stage "${key}". Choose a fixed sachet stage from this batch's route.`
      );
    }
    const route = batchRoute(b);
    if (!route.stages.includes(stage.id)) {
      throw new Error(
        `${stage.en} is not part of this batch's route (${route.id}).${
          route.status === "needs-review"
            ? " Review the legacy route before recording it."
            : ""
        }`
      );
    }
    return stage;
  };
  /**
   * Stock-in records the warehouse stages only; the factory stages belong to production.
   */
  const warehouseOnly = (stage: SachetStage) => {
    if (cmd.role === "intake" && isFactoryStage(stage.id)) {
      throw new Error(
        `${stage.en}: mixing and filling are recorded by production. Stock-in records batching, hologram and wrapping.`
      );
    }
  };
  const pickMachine = (stageKey: string, forCorrection = false) => {
    const machineId = str("machineId", false);
    if (!machineId) {
      return undefined;
    }
    const machine = s.machines?.find((m) => m.id === machineId);
    if (!machine) {
      throw new Error("This machine could not be found for this site.");
    }
    if (site && machine.siteId && machine.siteId !== site) {
      throw new Error("This machine belongs to another site.");
    }
    if (machine.stage !== stageKey) {
      throw new Error(
        `${machine.name} is registered for ${sachetStage(machine.stage)?.en ?? machine.stage}, not this stage.`
      );
    }
    if (!machine.active && !forCorrection) {
      throw new Error(
        `${machine.name} is inactive. Choose an active machine or reactivate it first.`
      );
    }
    return machine;
  };
  /**
   * Records the first completion of a sachet stage: the actual PIC, optionally the machine
   * and the actual time. A skipped optional stage can still be completed; the skip is
   * cleared and noted in the audit entry. Shared by `machine` and `wrapping-count`.
   */
  const completeStage = (b: Batch, stage: SachetStage) => {
    // Factory stages close at transfer; warehouse stages are recorded after it.
    if (batchTransferred(b) && isFactoryStage(stage.id)) {
      throw new Error("This batch has already been sent to the warehouse.");
    }
    const previous = stageStep(b, stage.id);
    if (previous?.done) {
      throw new Error(
        "This process already has a recorded PIC. Use a correction or record rework."
      );
    }
    expectVersion(previous, `${b.code} · ${stage.en}`, false, () => ({
      pic: previous?.pic,
    }));
    const pic = str("pic");
    if (previous?.pic && previous.pic !== pic) {
      throw new Error(
        "Use Edit PIC or Shift handover to change the assigned person first."
      );
    }
    const machine = pickMachine(stage.id);
    const occurredAt = occurrence("occurredAt", b.date);
    const { skipped, ...kept } = previous ?? blankStep();
    const record: Step = {
      ...kept,
      machine: stage.machine,
      sachetStage: stage.id,
      pic,
      done: true,
      occurredAt,
      recordedAt: at,
      recordedBy: recorder,
      ...(machine && { machineId: machine.id, machineName: machine.name }),
    };
    bump(record);
    if (previous) {
      b.steps[b.steps.indexOf(previous)] = record;
    } else {
      b.steps.push(record);
    }
    log(
      b.id,
      "Machine responsibility recorded",
      `${b.code} · ${stage.en}${machine ? ` · ${machine.name}` : ""} · ${
        pic
      }${skipped ? " · recorded after being skipped" : ""}`,
      { performer: pic, occurredAt }
    );
    return record;
  };
  /**
   * The warehouse may receive or count a sachet batch production has not pressed "Send to
   * warehouse" for: the cartons are there. The receipt or count then records the transfer
   * itself, under the same factory gate production has (mixing and filling with a PIC;
   * legacy routes reviewed). The database checks that gate for every newly sent batch.
   */
  const ensureSent = (batch: Batch, pic: string, where: string) => {
    if (batchTransferred(batch)) {
      return;
    }
    // Production's own gate: the batch is marked as sent only once mixing and filling have
    // a PIC (and a legacy route is reviewed). Until then the warehouse still works on it;
    // its receipts, stage records and box cartons stand on their own, and the next
    // stock-in entry after production catches up records the transfer.
    if (
      batchRoute(batch).status === "needs-review" ||
      !factoryStagesDone(batch)
    ) {
      return;
    }
    batch.transferredAt = at;
    batch.transferPic = pic;
    log(
      batch.id,
      "Batch sent to warehouse",
      `${batch.code} · ${pic} · recorded at the ${where} by stock-in`
    );
  };
  /**
   * The sachet box stock-in: finalizes the batch's receipt awaiting boxing (or records one
   * with the count) and creates the box carton on its rack. Batches planned with a route
   * need every warehouse stage completed or skipped first; the factory stages were already
   * required at transfer. Historical batches without a route snapshot are not re-checked.
   */
  const countBoxes = (
    batch: Batch,
    awaiting: AdypocideReceipt | undefined,
    pic: string
  ) => {
    if (batch.route && !warehouseStagesDone(batch)) {
      throw new Error(
        "Record the warehouse stages (batching, hologram, wrapping) with their PICs, or skip an optional stage, before finalizing the box count."
      );
    }
    ensureSent(batch, pic, "box count");
    const isFactoryOpen = !factoryStagesDone(batch);
    const boxes = num("boxes");
    const rack = str("rack");
    const ref = batch.code;
    let receipt = awaiting;
    if (!receipt) {
      receipt = { id: id(), ref, batchId: batch.id, pic, at };
      (s.adypocideReceipts ??= []).unshift(receipt);
      log(
        batch.id,
        "Sachet cartons received for boxing",
        `${ref} · ${pic} · recorded at the box count`
      );
    }
    const carton: Carton = {
      id: id(),
      ref,
      batchId: receipt.batchId,
      product: batch.product,
      unit: batchUnit(batch),
      qty: boxes,
      rack,
      pic,
      at,
    };
    s.cartons.unshift(carton);
    const finalized = { ...receipt, stockedAt: at, stockCartonId: carton.id };
    s.adypocideReceipts ??= [];
    const index = s.adypocideReceipts.findIndex((r) => r.id === finalized.id);
    if (index === -1) {
      s.adypocideReceipts.unshift(finalized);
    } else {
      s.adypocideReceipts[index] = finalized;
    }
    log(
      receipt.batchId,
      "Sachet box count finalized",
      `${receipt.ref} · ${boxes} boxes · ${
        pic
      }${isFactoryOpen ? " · factory stages (mixing, filling) still open at production" : ""}`
    );
  };
  // Changes after transfer are flagged as revisions, except warehouse-stage records made before the box count: those stages are recorded at stock-in by design.
  const isRevision = (b: Batch, stage: string) =>
    batchTransferred(b) &&
    (!sachetStage(stage) ||
      isFactoryStage(stage) ||
      adypocideReceipts(s).some((r) => r.batchId === b.id && !!r.stockedAt));
  const markRevision = (
    b: Batch,
    stage: string,
    field: string,
    from: string,
    to: string,
    reason: string
  ) => {
    if (!isRevision(b, stage)) {
      return;
    }
    (b.revisions ??= []).push({
      id: id(),
      stage,
      field,
      from,
      to,
      reason,
      at,
      recordedBy: recorder,
    });
  };
  switch (cmd.type) {
    case "import-save":
    case "import-release":
    case "import-receive": {
      const detail = applyImportCommand(s, cmd.type, v, cmd.role, at);
      log(String(v.id ?? (v.batch as AwbImport)?.id), cmd.type, detail);
      break;
    }
    case "batch": {
      allow("production");
      const p = str("product");
      if (!product(p)) {
        throw new Error("Choose a product.");
      }
      const code = str("code");
      const taken = s.batches.find(
        (b) => b.code.toLowerCase() === code.toLowerCase()
      );
      // A cancelled batch keeps its number: its history and audit entries refer to it.
      if (taken) {
        throw new Error(
          taken.cancelled
            ? "That batch number belongs to a cancelled batch and stays reserved. Use another batch number."
            : "That batch number already exists."
        );
      }
      const routeKey = str("route", false);
      if (isSachet(p) && routeKey && routeKey !== currentSachetRoute) {
        throw new Error(
          `Unknown or retired production route "${routeKey}". Reload and plan the batch on the current route.`
        );
      }
      const route = sachetRoutes[currentSachetRoute];
      const b: Batch = {
        id: id(),
        code,
        product: p,
        date: str("date"),
        ...(site && { siteId: site }),
        ...(isSachet(p) && {
          route: { id: route.id, stages: [...route.stages], at },
        }),
        target: isSachet(p) ? 0 : num("target", 1),
        actual: 0,
        sent: 0,
        steps: isSachet(p)
          ? route.stages.map((key) => ({
              ...blankStep(),
              machine: sachetStage(key)!.machine,
              sachetStage: key,
            }))
          : bottleSteps.map(blankStep),
      };
      b.steps.forEach((step, index) => {
        const pic = str(`pic_${index}`, false);
        if (!pic) {
          return;
        }

        step.pic = pic;
        step.picHistory = [
          {
            kind: "assignment",
            from: "",
            to: pic,
            at,
            reason: "Assigned during batch planning",
            recordedBy: recorder,
          },
        ];
      });
      s.batches.unshift(b);
      log(
        b.id,
        "Batch planned",
        b.code +
          (isSachet(p)
            ? ` · ${route.en} · machine and PIC records`
            : ` · ${b.target} ${batchUnit(b)}`)
      );
      break;
    }
    case "batch-cancel":
    case "batch-correct": {
      allow("production");
      // Only while the batch is still only in the factory. Once it is sent or has warehouse records, mistakes are corrected on those records instead.
      const b = inSite(find(s.batches));
      const isCancel = cmd.type === "batch-cancel";
      const lock = batchLock(s, b);
      if (lock === "cancelled") {
        throw new Error(
          isCancel
            ? `Batch ${b.code} is already cancelled.`
            : `Batch ${b.code} was cancelled. Its record can no longer be changed.`
        );
      }
      if (lock) {
        throw new Error(
          (lock === "sent"
            ? `Batch ${b.code} has already been sent to ${isSachet(b.product) ? "the warehouse" : "fulfilment"}.`
            : `Batch ${b.code} already has warehouse receipts or stock cartons.`) +
            (isCancel
              ? " It can no longer be cancelled."
              : " Its work date can no longer be corrected.")
        );
      }
      expectVersion(b, b.code);
      if (isCancel) {
        const reason = str("reason");
        const pic = str("pic");
        b.cancelled = { at, reason, pic, recordedBy: recorder };
        bump(b);
        log(
          b.id,
          "Batch cancelled",
          `${b.code} · ${b.date} · ${pic} · ${reason}`,
          { performer: pic }
        );
        break;
      }
      if (str("field") !== "date") {
        throw new Error("Choose the batch work date to correct.");
      }
      const date = str("date");
      if (!isCalendarDate(date)) {
        throw new Error("Enter the work date as a calendar date (YYYY-MM-DD).");
      }
      if (date === b.date) {
        throw new Error("Enter a different work date.");
      }
      // Recorded actual times must stay on or after the batch work date.
      const [firstWork] = b.steps
        .flatMap((step) => [
          step.occurredAt,
          ...(step.occurrences ?? []).map((o) => o.occurredAt),
          ...(step.picHistory ?? []).map((h) => h.effectiveAt),
        ])
        .filter(
          (time): time is string => !!time && Number.isFinite(Date.parse(time))
        )
        .map((time) => toMyt(time).slice(0, 10))
        .toSorted();
      if (firstWork && date > firstWork) {
        throw new Error(
          `The work date cannot be after work already recorded on ${firstWork}.`
        );
      }
      const reason = str("reason");
      const pic = str("pic");
      const from = b.date;
      (b.corrections ??= []).push({
        id: id(),
        field: "date",
        from,
        to: date,
        reason,
        pic,
        at,
        recordedBy: recorder,
      });
      b.date = date;
      bump(b);
      log(
        b.id,
        "Batch date corrected",
        `${b.code} · work date: ${from} → ${date} · ${pic} · ${reason}`,
        { performer: pic }
      );
      break;
    }
    case "route-review": {
      allow("production");
      const b = liveBatch();
      if (!isSachet(b.product)) {
        throw new Error("Route review applies to sachet batches.");
      }
      const current = batchRoute(b);
      if (current.status !== "needs-review") {
        throw new Error(
          current.status === "historical"
            ? "Transferred batches keep their actual historical route."
            : "This batch already has a reviewed route."
        );
      }
      expectVersion(b, b.code);
      const decision = str("decision");
      const reason = str("reason");
      if (decision !== "upgrade" && decision !== "keep-legacy") {
        throw new Error(
          "Choose whether to upgrade to the five-stage route or keep the recorded four-stage route."
        );
      }
      const next =
        sachetRoutes[decision === "upgrade" ? currentSachetRoute : "sachet-v1"];
      b.route = {
        id: next.id,
        stages: [...next.stages],
        at,
        review: {
          decision,
          from: current.id,
          reason,
          at,
          recordedBy: recorder,
        },
      };
      // Append missing stages as open records. Existing positions and history are untouched;
      // a Hologram record is never created as completed.
      for (const key of next.stages) {
        if (!stageStep(b, key)) {
          b.steps.push({
            ...blankStep(),
            machine: sachetStage(key)!.machine,
            sachetStage: key,
          });
        }
      }
      bump(b);
      log(
        b.id,
        decision === "upgrade"
          ? "Legacy batch upgraded to five-stage route"
          : "Legacy four-stage route kept",
        `${b.code} · ${current.id} → ${next.id} · ${reason}`
      );
      break;
    }
    case "change-step-pic": {
      allow("production", "intake");
      const b = liveBatch();
      const stageKey = str("stage", false);
      const index = stageKey
        ? b.steps.findIndex((step) => step.sachetStage === stageKey)
        : num("step");
      const step = b.steps[index];
      if (!step) {
        throw new Error("Choose a valid production process.");
      }
      if (cmd.role === "intake" && !isSachet(b.product)) {
        throw new Error(
          "Stock-in can edit sachet machine/PIC records only. Ask production to change bottle records."
        );
      }
      expectVersion(
        step,
        `${b.code} · ${stepNames(b)[index][0]}`,
        false,
        () => ({
          pic: step.pic,
          last: step.picHistory?.at(-1),
        })
      );
      const kind = str("kind");
      const pic = str("pic");
      const reason = str("reason");
      if (!["correction", "handover", "reassignment"].includes(kind)) {
        throw new Error(
          "Choose a PIC correction, reassignment or shift handover."
        );
      }
      if (pic === step.pic) {
        throw new Error("Choose a different PIC.");
      }
      if (kind === "reassignment" && step.done) {
        throw new Error(
          "Completed work cannot be reassigned. Use a correction or shift handover."
        );
      }
      let effectiveAt: string | undefined;
      if (kind === "handover") {
        if (!step.pic) {
          throw new Error("Assign the first PIC before recording a handover.");
        }
        if (
          batchTransferred(b) &&
          (!step.sachetStage || isFactoryStage(step.sachetStage) || step.done)
        ) {
          throw new Error(
            "This batch is already transferred; use a correction for mistaken records."
          );
        }
        const local = str("effectiveAt");
        const iso = fromMyt(local);
        if (
          !iso ||
          Date.parse(iso) > Date.now() ||
          local.slice(0, 10) < b.date
        ) {
          throw new Error(
            "Takeover time must be on or after the batch date and not in the future."
          );
        }
        effectiveAt = iso;
        const lastHandover = step.picHistory?.findLast(
          (h) => h.kind === "handover"
        );
        if (
          lastHandover?.effectiveAt &&
          effectiveAt <= lastHandover.effectiveAt
        ) {
          throw new Error("Takeover must be later than the previous handover.");
        }
      }
      const previous = step.pic;
      (step.picHistory ??= []).push({
        kind: kind as PicChange["kind"],
        from: previous,
        to: pic,
        at,
        effectiveAt,
        reason,
        recordedBy: recorder,
      });
      step.pic = pic;
      bump(step);
      if (kind === "correction") {
        markRevision(
          b,
          step.sachetStage ?? String(index),
          "pic",
          previous,
          pic,
          reason
        );
      }
      log(
        b.id,
        kind === "handover"
          ? "Production shift handover"
          : kind === "reassignment"
            ? "Production PIC reassigned"
            : "Production PIC corrected",
        `${stepNames(b)[index][0]} · ${previous || "Unassigned"} → ${pic} · ${effectiveAt ?? at} · ${reason}${
          kind === "correction" &&
          isRevision(b, step.sachetStage ?? String(index))
            ? " · revised after transfer"
            : ""
        }`,
        { performer: pic, occurredAt: effectiveAt }
      );
      break;
    }
    case "machine": {
      allow("production", "intake");
      const b = liveBatch();
      if (!isSachet(b.product)) {
        throw new Error("Machine-only records are for sachet products.");
      }
      const stage = resolveStage(b);
      warehouseOnly(stage);
      const record = completeStage(b, stage);
      // Stock-in recording a warehouse stage means the batch is at the warehouse: it is marked as sent when production's factory gate allows, else at the box count.
      if (cmd.role === "intake" && !isFactoryStage(stage.id)) {
        ensureSent(b, record.pic, `${stage.en} record`);
      }
      break;
    }
    case "stage-skip": {
      // An optional stage this batch does not need: skipped with a reason instead of a PIC.
      allow("production", "intake");
      const b = liveBatch();
      if (!isSachet(b.product)) {
        throw new Error("Only sachet route stages can be skipped.");
      }
      const stage = resolveStage(b);
      warehouseOnly(stage);
      if (!isOptionalStage(stage.id)) {
        throw new Error(
          `${stage.en} is required for every batch and cannot be skipped. Record its PIC instead.`
        );
      }
      if (
        adypocideReceipts(s).some((r) => r.batchId === b.id && !!r.stockedAt)
      ) {
        throw new Error(
          "The box count is already finalized for this batch; its stages are closed."
        );
      }
      const previous = stageStep(b, stage.id);
      if (previous?.done) {
        throw new Error(
          "This stage already has a recorded PIC. Use a correction if it was recorded by mistake."
        );
      }
      if (previous?.skipped) {
        throw new Error("This stage is already skipped for this batch.");
      }
      expectVersion(previous, `${b.code} · ${stage.en}`, false, () => ({
        pic: previous?.pic,
      }));
      const reason = str("reason");
      const record: Step = {
        ...(previous ?? blankStep()),
        machine: stage.machine,
        sachetStage: stage.id,
        skipped: { at, reason, recordedBy: recorder },
      };
      bump(record);
      if (previous) {
        b.steps[b.steps.indexOf(previous)] = record;
      } else {
        b.steps.push(record);
      }
      log(b.id, "Stage skipped", `${b.code} · ${stage.en} · ${reason}`);
      if (cmd.role === "intake") {
        ensureSent(b, recorder.name, `${stage.en} skip`);
      }
      break;
    }
    case "wrapping-count": {
      // Stock-in records the Shrink machine (the last warehouse stage) and the finished box count in one entry: the stage completion, then the same box stock-in as stock-in-ady.
      allow("intake");
      const b = liveBatch();
      if (!isSachet(b.product)) {
        throw new Error("Choose a sachet batch.");
      }
      const stage = resolveStage(b);
      if (stage.id !== lastWarehouseStage(b)) {
        throw new Error(
          "The box count is entered with the last warehouse stage (Shrink machine)."
        );
      }
      if (stageStep(b, stage.id)?.done) {
        throw new Error(
          "This stage is already recorded. Enter the box count from the receipt awaiting boxing instead."
        );
      }
      const open = warehouseStages(b).filter(
        (key) => key !== stage.id && !stageSatisfied(b, key)
      );
      if (open.length) {
        throw new Error(
          `Record ${open
            .map((key) => sachetStage(key)!.en)
            .join(
              " and "
            )} (or skip an optional stage) before the Shrink machine and box count.`
        );
      }
      const pic = str("pic");
      completeStage(b, stage);
      countBoxes(
        b,
        adypocideReceipts(s).find((r) => r.batchId === b.id && !r.stockedAt),
        pic
      );
      break;
    }
    case "stage-rework": {
      allow("production", "intake");
      const b = liveBatch();
      if (!isSachet(b.product)) {
        throw new Error(
          "Rework can be recorded for sachet batches still in production."
        );
      }
      const stage = resolveStage(b);
      warehouseOnly(stage);
      // Factory-stage rework ends at transfer; warehouse-stage rework ends at the box count.
      if (
        batchTransferred(b) &&
        (isFactoryStage(stage.id) ||
          adypocideReceipts(s).some((r) => r.batchId === b.id && !!r.stockedAt))
      ) {
        throw new Error(
          "Rework can be recorded for sachet batches still in production."
        );
      }
      const step = stageStep(b, stage.id);
      if (!step?.done) {
        throw new Error("Record the first completion of this stage first.");
      }
      expectVersion(step, `${b.code} · ${stage.en}`);
      const pic = str("pic");
      const reason = str("reason");
      const machine = pickMachine(stage.id);
      const occurredAt = occurrence("occurredAt", b.date);
      (step.occurrences ??= []).push({
        id: id(),
        kind: "rework",
        pic,
        ...(machine && { machineId: machine.id, machineName: machine.name }),
        occurredAt,
        recordedAt: at,
        recordedBy: recorder,
        reason,
      });
      bump(step);
      log(
        b.id,
        "Stage rework recorded",
        `${b.code} · ${stage.en}${machine ? ` · ${machine.name}` : ""} · ${pic} · ${reason}`,
        { performer: pic, occurredAt }
      );
      break;
    }
    case "stage-correct": {
      allow("production", "intake");
      const b = liveBatch();
      if (!isSachet(b.product)) {
        throw new Error("Machine corrections apply to sachet batches.");
      }
      const stage = resolveStage(b);
      warehouseOnly(stage);
      const step = stageStep(b, stage.id);
      if (!step?.done) {
        throw new Error("Only a recorded stage completion can be corrected.");
      }
      expectVersion(step, `${b.code} · ${stage.en}`, true, () => ({
        machine: step.machineName ?? "",
        occurredAt: step.occurredAt ?? "",
        lastCorrection: step.corrections?.at(-1),
      }));
      const field = str("field");
      const reason = str("reason");
      let from: string;
      let to: string;
      if (field === "machine") {
        const machine = pickMachine(stage.id, true);
        if (!machine) {
          throw new Error("Choose the machine actually used.");
        }
        if (machine.id === step.machineId) {
          throw new Error("Choose a different machine.");
        }
        from = step.machineName ?? "";
        to = machine.name;
        step.machineId = machine.id;
        step.machineName = machine.name;
      } else if (field === "occurredAt") {
        if (!str("occurredAt", false)) {
          throw new Error("Enter the actual completion time.");
        }
        from = step.occurredAt ?? "";
        to = occurrence(
          "occurredAt",
          b.date,
          isFactoryStage(stage.id) ? b.transferredAt : undefined
        );
        if (to === from) {
          throw new Error("Enter a different time.");
        }
        step.occurredAt = to;
      } else {
        throw new Error(
          "Choose the machine or the completion time to correct."
        );
      }
      (step.corrections ??= []).push({
        id: id(),
        field,
        from,
        to,
        reason,
        at,
        recordedBy: recorder,
      });
      bump(step);
      markRevision(b, stage.id, field, from, to, reason);
      log(
        b.id,
        "Stage record corrected",
        `${b.code} · ${stage.en} · ${field}: ${from || "—"} → ${to} · ${reason}${
          isRevision(b, stage.id) ? " · revised after transfer" : ""
        }`
      );
      break;
    }
    case "machine-create": {
      allow("production", "intake");
      const stage = sachetStage(str("stage"));
      if (!stage) {
        throw new Error("Choose the stage this machine performs.");
      }
      const name = str("name");
      const code = str("code", false);
      if (name.length > 80 || code.length > 40) {
        throw new Error("Use a shorter machine name or code.");
      }
      const clash = s.machines?.find(
        (m) =>
          (!site || !m.siteId || m.siteId === site) &&
          m.name.toLowerCase() === name.toLowerCase()
      );
      if (clash) {
        throw new Error(
          `A machine named "${clash.name}" already exists for this site${clash.active ? "" : " (inactive)"}. Use or reactivate the existing record.`
        );
      }
      const machine: Machine = {
        id: id(),
        ...(site && { siteId: site }),
        stage: stage.id,
        name,
        ...(code && { code }),
        active: true,
        createdAt: at,
        updatedAt: at,
        version: 1,
        history: [
          {
            kind: "created",
            at,
            changes: { name: ["", name] },
            recordedBy: recorder,
          },
        ],
      };
      (s.machines ??= []).unshift(machine);
      log(machine.id, "Machine added", `${stage.machine} · ${name}`);
      break;
    }
    case "machine-update":
    case "machine-deactivate":
    case "machine-reactivate": {
      allow("production", "intake");
      const machine = inSite(find(s.machines ?? []));
      expectVersion(machine, machine.name, true, () => ({
        name: machine.name,
        code: machine.code ?? "",
        active: machine.active,
      }));
      const changes: Record<string, [string, string]> = {};
      let reason: string | undefined;
      if (cmd.type === "machine-update") {
        const name = str("name");
        const code = str("code", false);
        if (name.length > 80 || code.length > 40) {
          throw new Error("Use a shorter machine name or code.");
        }
        if (
          s.machines!.some(
            (m) =>
              m.id !== machine.id &&
              (!site || !m.siteId || m.siteId === site) &&
              m.name.toLowerCase() === name.toLowerCase()
          )
        ) {
          throw new Error("Another machine already uses this name.");
        }
        if (name !== machine.name) {
          changes.name = [machine.name, name];
        }
        if (code !== (machine.code ?? "")) {
          changes.code = [machine.code ?? "", code];
        }
        if (!Object.keys(changes).length) {
          throw new Error("No machine details changed.");
        }
        reason = str("reason", false) || undefined;
        machine.name = name;
        if (code) {
          machine.code = code;
        } else {
          delete machine.code;
        }
      } else {
        const isActive = cmd.type === "machine-reactivate";
        if (machine.active === isActive) {
          throw new Error(
            isActive
              ? "This machine is already active."
              : "This machine is already inactive."
          );
        }
        reason = str("reason");
        changes.active = [String(machine.active), String(isActive)];
        machine.active = isActive;
      }
      machine.updatedAt = at;
      machine.version += 1;
      machine.history.push({
        kind:
          cmd.type === "machine-update"
            ? "edited"
            : cmd.type === "machine-deactivate"
              ? "deactivated"
              : "reactivated",
        at,
        changes,
        reason,
        recordedBy: recorder,
      });
      // Historical stage records keep their own machine-name snapshot.
      log(
        machine.id,
        cmd.type === "machine-update"
          ? "Machine details edited"
          : cmd.type === "machine-deactivate"
            ? "Machine deactivated"
            : "Machine reactivated",
        Object.entries(changes)
          .map(([k, [a, b]]) => `${k}: ${a || "—"} → ${b || "—"}`)
          .join(" · ") + (reason ? ` · ${reason}` : "")
      );
      break;
    }
    case "step": {
      allow("production");
      const b = liveBatch();
      if (isSachet(b.product)) {
        throw new Error(
          "Record the machine and PIC without an output quantity."
        );
      }
      const index = num("step");
      const st = b.steps[index];
      if (!st) {
        throw new Error("Invalid process step.");
      }
      if (st.done) {
        throw new Error(
          "This step is already recorded; use a correction workflow."
        );
      }
      // Only the last step (Batching, Sticker & QC) records a count: the QC count of
      // finished bottles. Earlier machine steps record who did the work, never an output.
      const qcStep = isQcStep(b, index);
      const qc = qcStep ? str("qc") : "not-recorded";
      if (!["not-recorded", "pass", "issue"].includes(qc)) {
        throw new Error("Choose a QC result.");
      }
      if (st.pic && st.pic !== str("pic")) {
        throw new Error(
          "Use Edit PIC or Shift handover to change the assigned person first."
        );
      }
      const qty = qcStep ? num("qty") : null;
      b.steps[index] = {
        ...st,
        pic: str("pic"),
        qty,
        start: str("start", false),
        end: str("end", false),
        done: true,
        qc: qc as Step["qc"],
      };
      if (qcStep) {
        b.actual = qty!;
      }
      log(
        b.id,
        "Process recorded",
        `${
          qcStep
            ? `QC count ${qty} ${batchUnit(b)}s${
                qc === "not-recorded" ? " · QC not recorded" : ` · QC: ${qc}`
              }`
            : stepNames(b)[index][0]
        } · ${str("pic")}`
      );
      break;
    }
    case "transfer": {
      allow("production");
      const b = liveBatch();
      if (isSachet(b.product)) {
        if (batchTransferred(b)) {
          throw new Error("This batch has already been sent to the warehouse.");
        }
        const route = batchRoute(b);
        if (route.status === "needs-review") {
          throw new Error(
            "This batch was started before the five-stage route. Review its route (upgrade to five stages or keep the recorded four-stage route) before transfer."
          );
        }
        if (!factoryStagesDone(b)) {
          throw new Error(
            "Record a machine and PIC for the mixing and filling stages before sending to the warehouse."
          );
        }
        b.transferredAt = at;
        b.transferPic = str("pic");
        log(
          b.id,
          "Batch sent to warehouse",
          `${b.code} · ${b.transferPic} · box count pending stock-in`
        );
        break;
      }
      const qty = num("qty", 1);
      if (b.steps.some((st) => !st.done)) {
        throw new Error("Record the remaining process groups before transfer.");
      }
      if (qty > b.actual - b.sent) {
        throw new Error("Transfer quantity exceeds recorded output available.");
      }
      b.sent += qty;
      log(
        b.id,
        "Factory transfer",
        `${qty} ${batchUnit(b)} sent · ${str("pic")}`
      );
      break;
    }
    case "receive": {
      allow("intake");
      const b = liveBatch("batchId");
      if (isSachet(b.product)) {
        throw new Error(
          "Receive sachets for boxing before confirming its finished boxes."
        );
      }
      const qty = num("qty", 1);
      const ref = b.code;
      if (qty > b.sent - batchReceived(s, b)) {
        throw new Error(
          "Count exceeds the outstanding factory transfer. Review the transfer first."
        );
      }
      const c: Carton = {
        id: id(),
        ref,
        batchId: b.id,
        product: b.product,
        unit: batchUnit(b),
        qty,
        rack: str("rack"),
        pic: str("pic"),
        at,
      };
      s.cartons.unshift(c);
      log(b.id, "Stock received", `${ref} · ${qty} ${c.unit} · ${c.pic}`);
      break;
    }
    case "receive-ady": {
      allow("intake");
      const batch = liveBatch("batchId");
      if (!isSachet(batch.product)) {
        throw new Error("Choose a sachet batch.");
      }
      const ref = batch.code;
      if (
        adypocideReceipts(s).some((r) => r.batchId === batch.id && !r.stockedAt)
      ) {
        throw new Error(
          "This batch already has a receipt awaiting boxing. Finalize that receipt first."
        );
      }
      const receiver = str("pic");
      ensureSent(batch, receiver, "receipt");
      const receipt: AdypocideReceipt = {
        id: id(),
        ref,
        batchId: batch.id,
        pic: receiver,
        at,
      };
      (s.adypocideReceipts ??= []).unshift(receipt);
      log(
        batch.id,
        "Sachet cartons received for boxing",
        `${ref} · ${receipt.pic} · stock count pending`
      );
      break;
    }
    case "stock-in-ady": {
      allow("intake");
      // Finalize a receipt awaiting boxing (receiptId), or count a sent batch directly at its
      // last warehouse stage (batchId): its awaiting receipt is used, or one is created.
      const receiptId = str("receiptId", false);
      let receipt: AdypocideReceipt | undefined;
      let batch: Batch | undefined;
      if (receiptId || !str("batchId", false)) {
        receipt = adypocideReceipts(s).find((r) => r.id === str("receiptId"));
        if (!receipt) {
          throw new Error("Choose a sachet receipt awaiting boxing.");
        }
        if (receipt.stockedAt) {
          throw new Error("This receipt has already been stocked in.");
        }
        const receiptBatch = receipt.batchId;
        batch = s.batches.find((b) => b.id === receiptBatch);
        if (!batch || !isSachet(batch.product)) {
          throw new Error("Choose a sachet batch.");
        }
        if (batch.cancelled) {
          throw new Error(`Batch ${batch.code} was cancelled.`);
        }
      } else {
        const sent = liveBatch("batchId");
        if (!isSachet(sent.product)) {
          throw new Error("Choose a sachet batch.");
        }
        batch = sent;
        receipt = adypocideReceipts(s).find(
          (r) => r.batchId === sent.id && !r.stockedAt
        );
      }
      countBoxes(batch, receipt, str("pic"));
      break;
    }
    case "box": {
      throw new Error(
        "Use sachet box stock-in; sachet quantities and conversion ratios are no longer recorded."
      );
    }
    case "order": {
      allow("admin", "outbound");
      const p = str("product");
      const awb = normalizeAwb(str("awb"));
      const expected = num("expected", 1);
      if (!product(p)) {
        throw new Error("Choose a product.");
      }
      if (s.orders.some((o) => normalizeAwb(o.awb) === awb)) {
        throw new Error("This AWB is already recorded.");
      }
      if (!channels.includes(str("channel"))) {
        throw new Error("Choose an order source.");
      }
      const o: Order = {
        id: id(),
        awb,
        reviewState: "pending",
        product: p,
        channel: str("channel"),
        package: str("package"),
        expected,
        originalExpected: expected,
        actual: null,
        packer: "",
        labelPic: "",
        printed: false,
        dispatched: false,
        handoverRef: "",
        date: str("date"),
        note: str("note", false),
      };
      s.orders.unshift(o);
      log(
        o.id,
        "AWB recorded",
        `${awb} · expected ${expected} ${product(p).unit}`
      );
      break;
    }
    case "edit-order": {
      allow("admin", "outbound");
      const o = find(s.orders);
      if (orderReady(o)) {
        throw new Error("Reviewed orders require a supervisor correction.");
      }
      const p = str("product");
      const awb = normalizeAwb(str("awb"));
      const channel = str("channel");
      if (!product(p) || !channels.includes(channel)) {
        throw new Error("Choose a product and source.");
      }
      if (
        s.orders.some(
          (other) => other.id !== o.id && normalizeAwb(other.awb) === awb
        )
      ) {
        throw new Error("This AWB is already recorded.");
      }
      const before = `${o.awb} · ${o.package} · ${o.expected}`;
      o.awb = awb;
      o.product = p;
      o.channel = channel;
      o.package = str("package");
      o.expected = num("expected", 1);
      o.originalExpected = o.expected;
      o.date = str("date");
      log(
        o.id,
        "Pending order edited",
        `${before} → ${o.awb} · ${o.package} · ${o.expected}`
      );
      break;
    }
    case "review-order": {
      allow("admin", "outbound");
      const o = find(s.orders);
      if (orderReady(o)) {
        throw new Error("This order is already reviewed.");
      }
      o.reviewState = "confirmed";
      o.reviewedBy = str("pic");
      log(o.id, "Order reviewed", `${o.awb} · ${o.reviewedBy}`);
      break;
    }
    case "remove-order": {
      // Takes a mistaken or cancelled AWB out of the list. Only while nothing has moved for it; the audit entry keeps what was removed and why.
      allow("admin", "outbound");
      const o = find(s.orders);
      const reason = str("reason");
      if (orderHasActivity(s, o)) {
        throw new Error(
          "This AWB has stock, packing or handover records. It stays for traceability; ask the stock-out supervisor for a correction instead."
        );
      }
      s.orders.splice(s.orders.indexOf(o), 1);
      // The PDF label it came from is marked excluded, so the same upload no longer counts it and a later upload of the same label is not treated as a duplicate.
      const batch = o.importId
        ? s.awbImports?.find((b) => b.id === o.importId)
        : undefined;
      const row = batch?.rows.find((r) => r.id === o.importRowId);
      if (batch && row) {
        delete row.releasedOrderId;
        row.excluded = true;
        row.reviewed = true;
        row.reviewNote = `${row.reviewNote ? `${row.reviewNote} · ` : ""}Removed: ${reason}`;
        batch.updatedAt = at;
      }
      log(
        o.id,
        "AWB removed",
        `${o.awb} · ${o.package} · ${o.expected}${
          batch ? ` · from ${batch.name}` : ""
        }${
          o.assignedPacker
            ? ` · was assigned to ${staffName(s, o.assignedPacker)}`
            : ""
        } · ${reason}`
      );
      break;
    }
    case "import-delete": {
      // Removes a whole PDF upload and every AWB it released, as long as none of them has stock, packing or handover records. The source PDFs stay in storage.
      allow("admin");
      const batch = find(s.awbImports ?? []);
      const reason = str("reason");
      const released = s.orders.filter((o) => o.importId === batch.id);
      const blocked = released.filter((o) => orderHasActivity(s, o));
      if (blocked.length) {
        throw new Error(
          `${blocked.length} of the ${released.length} AWBs in this upload already have stock, packing or handover records (${blocked
            .slice(0, 5)
            .map((o) => o.awb)
            .join(
              ", "
            )}${blocked.length > 5 ? ", …" : ""}). They stay for traceability; remove the other AWBs one by one if needed.`
        );
      }
      s.orders = s.orders.filter((o) => o.importId !== batch.id);
      s.awbImports = s.awbImports!.filter((b) => b.id !== batch.id);
      log(
        batch.id,
        "Upload batch deleted",
        `${batch.name} · ${batch.files.length} PDF · ${batch.rows.length} labels · ${released.length} AWBs removed${
          released.length ? `: ${released.map((o) => o.awb).join(", ")}` : ""
        } · ${reason}`
      );
      break;
    }
    case "sort-count": {
      allow("outbound");
      const date = str("date");
      const p = str("product");
      const counted = num("counted");
      const tally = dailyTally(s, date).find((t) => t.product === p);
      if (!tally?.awbs) {
        throw new Error("No reviewed orders for this product and day.");
      }
      const note = str("note", !!tally.count || counted !== tally.expected);
      const count: SortCount = {
        id: id(),
        date,
        product: p,
        counted,
        expected: tally.expected,
        fingerprint: demandFingerprint(s, date, p),
        pic: str("pic"),
        note,
        at,
      };
      s.sortCounts ??= [];
      s.sortCounts.unshift(count);
      log(
        date,
        "Supervisor sort count recorded",
        `${product(p).name}: system ${tally.expected}, supervisor ${counted} · ${count.pic} · ${note}`
      );
      break;
    }
    case "assign-package": {
      allow("outbound");
      const date = str("date");
      const key = str("group");
      const pic = str("pic");
      const group = packageGroups(dailyOrders(s, date)).find(
        (g) => g.key === key
      );
      if (!group) {
        throw new Error(
          "This package group is no longer available. Refresh the day's packages and try again."
        );
      }
      // A mixed group needs a current count for every product its parcels hold.
      const tallies = dailyTally(s, date);
      for (const productId of group.products) {
        const tally = tallies.find((t) => t.product === productId)!;
        if (!tally.count || tally.stale) {
          throw new Error(
            group.mixed
              ? `Record a current supervisor count for ${product(productId).name} before assigning packers.`
              : "Record a current supervisor count before assigning packers."
          );
        }
      }
      const orders = group.orders
        .filter((o) => !o.dispatched && o.actual === null)
        .toSorted((a, b) => a.id.localeCompare(b.id));
      if (!orders.length) {
        throw new Error(
          "No unpacked parcels remain in this package and courier group."
        );
      }
      if (
        !Array.isArray(v.packers) ||
        !v.packers.length ||
        new Set(v.packers).size !== v.packers.length
      ) {
        throw new Error("Choose distinct packer profiles.");
      }
      const targets = v.packers.map((packer, i) => {
        if (
          typeof packer !== "string" ||
          packerProfiles(s).every((p) => p.id !== packer)
        ) {
          throw new Error("Choose a packer profile.");
        }
        return { packer, count: num(`allocation_${i}`) };
      });
      if (targets.reduce((n, t) => n + t.count, 0) > orders.length) {
        throw new Error(
          "Assigned parcels exceed the remaining parcels in this package and courier group."
        );
      }
      const assignments = new Map<string, string>();
      // Keep current assignments up to each quota, then allocate unassigned parcels.
      for (const target of targets) {
        for (const o of orders
          .filter((o) => o.assignedPacker === target.packer)
          .slice(0, target.count)) {
          assignments.set(o.id, target.packer);
        }
      }
      const free = orders.filter((o) => !assignments.has(o.id));
      for (const target of targets) {
        let remaining =
          target.count -
          [...assignments.values()].filter((p) => p === target.packer).length;
        while (remaining-- > 0) {
          assignments.set(free.shift()!.id, target.packer);
        }
      }
      if (
        orders.some(
          (o) => o.assignedPacker && o.assignedPacker !== assignments.get(o.id)
        )
      ) {
        str("reason");
      }
      for (const o of orders) {
        const next = assignments.get(o.id);
        if (o.assignedPacker === next) {
          continue;
        }
        const previous = o.assignedPacker ?? "Unassigned";
        o.assignedPacker = next;
        o.assignedAt = at;
        log(
          o.id,
          "Package packer assignment",
          `${group.package} · ${group.courier || "No courier recorded"} · ${previous} → ${next ?? "Unassigned"} · by ${pic} · ${str("reason", false)}`
        );
      }
      break;
    }
    case "split-order": {
      allow("admin", "outbound");
      const o = find(s.orders);
      if (singleProductOrder(o)) {
        throw new Error("This record already has one product.");
      }
      if (
        o.actual !== null ||
        o.dispatched ||
        s.issues.some((i) => i.orderId === o.id)
      ) {
        throw new Error(
          "This historical record has stock or packing activity. Preserve it and ask a supervisor to reconcile it separately."
        );
      }
      const pic = str("pic");
      const reason = str("reason");
      const totals = new Map<string, number>();
      for (const line of orderLines(o)) {
        totals.set(
          line.product,
          (totals.get(line.product) ?? 0) + line.expected
        );
      }
      const parcels = [...totals].map(([product, expected], i) => ({
        ...o,
        id: i === 0 ? o.id : id(),
        awb: normalizeAwb(str(`awb_${product}`)),
        product,
        package: str(`package_${product}`),
        expected,
        originalExpected: expected,
        lines: undefined,
        reviewState: "confirmed" as const,
        reviewedBy: pic,
        assignedPacker: undefined,
        assignedAt: undefined,
        printed: false,
        packer: "",
        labelPic: "",
        note: `${o.note} · Split from ${o.awb}: ${reason}`,
      }));
      if (
        new Set(parcels.map((p) => p.awb)).size !== parcels.length ||
        parcels.some((p) =>
          s.orders.some(
            (other) => other.id !== o.id && normalizeAwb(other.awb) === p.awb
          )
        )
      ) {
        throw new Error("Enter a distinct actual AWB for each product parcel.");
      }
      const original = { awb: o.awb, lines: orderLines(o), package: o.package };
      s.orders.splice(
        s.orders.findIndex((r) => r.id === o.id),
        1,
        ...parcels
      );
      for (const parcel of parcels) {
        log(
          parcel.id,
          "Brands separated into parcels",
          `${JSON.stringify(original)} → ${parcel.awb} · ${parcel.product} · ${parcel.expected} · ${pic} · ${reason}`
        );
      }
      break;
    }
    case "assign-orders":
    case "print-orders":
    case "move-orders":
    case "issue-orders": {
      allow("outbound");
      if (
        !Array.isArray(v.ids) ||
        !v.ids.length ||
        v.ids.length > 10_000 ||
        new Set(v.ids).size !== v.ids.length
      ) {
        throw new Error("Select distinct AWBs first.");
      }
      const orders = v.ids.map((key) => {
        const o = s.orders.find((o) => o.id === key);
        if (!o || !orderReady(o) || o.dispatched) {
          throw new Error("Select reviewed AWBs awaiting handover.");
        }
        return o;
      });
      const pic = str("pic");
      if (cmd.type === "assign-orders" || cmd.type === "issue-orders") {
        for (const o of orders) {
          for (const line of orderLines(o)) {
            const tally = dailyTally(s, o.date).find(
              (t) => t.product === line.product
            )!;
            if (!tally.count || tally.stale) {
              throw new Error(
                "Record a current supervisor count before issuing stock or assigning packers."
              );
            }
          }
        }
      }
      if (cmd.type === "move-orders") {
        const date = str("date");
        const reason = str("reason");
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) {
          throw new Error("Choose a valid fulfilment date.");
        }
        for (const o of orders) {
          if (o.actual !== null) {
            throw new Error(
              "Only unpacked AWBs can move days. Existing stock allocations and assignments follow the AWB."
            );
          }
          log(
            o.id,
            "Fulfilment date changed",
            `${o.date} → ${date} · ${pic} · ${reason}`
          );
          o.date = date;
        }
      } else if (cmd.type === "print-orders") {
        for (const o of orders) {
          if (o.printed) {
            continue;
          }
          o.printed = true;
          log(o.id, "AWB print recorded", `${o.awb} · ${pic}`);
        }
      } else if (cmd.type === "assign-orders") {
        const packer = str("packer");
        if (packerProfiles(s).every((p) => p.id !== packer)) {
          throw new Error("Choose a packer profile.");
        }
        for (const o of orders) {
          if (o.actual !== null) {
            throw new Error("Only unpacked parcels can be assigned.");
          }
          if (o.assignedPacker && o.assignedPacker !== packer) {
            str("reason");
          }
          const previous = o.assignedPacker ?? "Unassigned";
          o.assignedPacker = packer;
          o.assignedAt = at;
          log(
            o.id,
            "Packer assigned",
            `${previous} → ${packer} · by ${pic} · ${str("reason", false)}`
          );
        }
      } else {
        const c = find(s.cartons, "cartonId");
        const qty = num("qty", 1);
        if (c.unit !== product(c.product).unit) {
          throw new Error("Choose finished stock.");
        }
        const matching = orders.filter((o) =>
          orderLines(o).some((l) => l.product === c.product)
        );
        const remaining = (o: Order) =>
          Math.max(
            0,
            orderLines(o)
              .filter((l) => l.product === c.product)
              .reduce((n, l) => n + l.expected, 0) -
              orderIssued(s, o, c.product)
          );
        if (qty > available(s, c)) {
          throw new Error("Not enough stock in this carton.");
        }
        if (qty > matching.reduce((n, o) => n + remaining(o), 0)) {
          throw new Error(
            "Quantity exceeds the remaining demand for selected AWBs."
          );
        }
        let left = qty;
        for (const o of matching) {
          const allocated = Math.min(left, remaining(o));
          if (!allocated) {
            continue;
          }
          s.issues.unshift({
            id: id(),
            cartonId: c.id,
            orderId: o.id,
            qty: allocated,
            pic,
            at,
          });
          log(
            o.id,
            "Stock issued to packing",
            `${c.ref} · ${allocated} ${c.unit} · ${pic}`
          );
          left -= allocated;
        }
      }
      break;
    }
    case "print": {
      allow("outbound");
      const o = find(s.orders);
      if (!orderReady(o)) {
        throw new Error("Review this order first.");
      }
      if (o.printed) {
        throw new Error("Already recorded as printed.");
      }
      o.printed = true;
      log(o.id, "AWB print recorded", `${o.awb} · ${str("pic")}`);
      break;
    }
    case "issue": {
      allow("outbound");
      const c = find(s.cartons, "cartonId");
      const o = find(s.orders, "orderId");
      const qty = num("qty", 1);
      if (!orderReady(o)) {
        throw new Error("Review this order first.");
      }
      if (o.dispatched) {
        throw new Error("This parcel has already been handed over.");
      }
      if (
        orderLines(o).every((l) => l.product !== c.product) ||
        c.unit !== product(c.product).unit
      ) {
        throw new Error("Choose matching saleable stock for this order.");
      }
      if (qty > available(s, c)) {
        throw new Error("Not enough stock in this carton.");
      }
      s.issues.unshift({
        id: id(),
        cartonId: c.id,
        orderId: o.id,
        qty,
        pic: str("pic"),
        at,
      });
      log(
        o.id,
        "Stock issued to packing",
        `${c.ref} · ${qty} ${c.unit} · ${str("pic")}`
      );
      break;
    }
    case "pack":
    case "pack-own": {
      // The stock-out supervisor records the actual packer's count (pack), or a packer
      // records their own first count on the shared packer sign-in (pack-own). For
      // pack-own the packer is the profile the server unlocked with its PIN, never input.
      const isOwn = cmd.type === "pack-own";
      allow(isOwn ? "packer" : "outbound");
      const o = find(s.orders);
      if (o.actual !== null) {
        throw new Error(
          "Saved parcel quantities require a supervisor correction."
        );
      }
      if (!orderReady(o) || !o.assignedPacker) {
        throw new Error(
          "Only an assigned packer's work can be recorded. Assign this AWB first."
        );
      }
      const packer = isOwn ? (cmd.performer ?? "") : str("pic");
      if (isOwn) {
        if (packerProfiles(s).every((p) => p.id !== packer)) {
          throw new Error(
            "Choose your name and enter your PIN before recording."
          );
        }
        if (packer !== o.assignedPacker) {
          throw new Error(
            "This AWB is assigned to another packer. Ask your supervisor to reassign it."
          );
        }
      } else if (
        (s.staffProfiles ?? []).every(
          (p) => !(p.id === packer && p.role === "packer")
        )
      )
      // Always a packer profile: a site without profiles cannot record packing by name.
      {
        throw new Error("Choose the actual packer's profile.");
      }
      const reason = isOwn ? "" : str("reason", false);
      if (packer !== o.assignedPacker && !reason) {
        throw new Error(
          "The actual packer differs from the assigned packer. Enter a reason."
        );
      }
      const packedAt = isOwn ? at : occurrence("occurredAt");
      if (o.lines) {
        for (const l of o.lines) {
          l.actual = num(`actual_${l.product}`);
        }
        o.actual = o.lines.reduce((n, l) => n + l.actual!, 0);
      } else {
        o.actual = num("actual");
      }
      o.packer = packer;
      // A packer recording their own parcel also attached its AWB.
      o.labelPic = isOwn ? packer : str("labelPic");
      o.packedAt = packedAt;
      o.packRecordedAt = at;
      o.packRecordedBy = recorder;
      log(
        o.id,
        "Parcel quantity recorded",
        `${orderLines(o)
          .map(
            (l) =>
              `${product(l.product).name}: ${l.actual} ${product(l.product).unit}`
          )
          .join(" · ")} · packed by ${staffName(
          s,
          o.packer
        )} · AWB attached by ${staffName(s, o.labelPic)}${
          isOwn ? " · entered by the packer with their PIN" : ""
        }${
          packer === o.assignedPacker
            ? ""
            : ` · assigned to ${staffName(s, o.assignedPacker)}: ${reason}`
        }`,
        { performer: packer, occurredAt: packedAt }
      );
      break;
    }
    case "staff-profile-create": {
      // Packer profiles for the shared packer sign-in (the PIN is set separately and is
      // never part of the workspace state), or a team profile: a preset PIC name for the
      // production, stock-in or stock-out team.
      const profileRole = (str("role", false) || "packer") as StaffRole;
      if (profileRole !== "packer" && !isTeamRole(profileRole)) {
        throw new Error(
          "Choose a packer, production, stock-in or stock-out profile."
        );
      }
      allow(...profileManagers(profileRole));
      const profileId = str("profileId");
      if (!staffProfileId.test(profileId)) {
        throw new Error("Invalid profile reference. Refresh and try again.");
      }
      const name = str("name");
      if (name.length > 60) {
        throw new Error("Use a shorter name.");
      }
      if ((s.staffProfiles ?? []).some((p) => p.id === profileId)) {
        throw new Error("This profile already exists. Refresh and try again.");
      }
      if (sameName(s, profileRole, name)) {
        throw new Error(
          profileRole === "packer"
            ? "An active packer already has this name. Add an initial or surname."
            : "An active teammate already has this name. Add an initial or surname."
        );
      }
      (s.staffProfiles ??= []).push({
        id: profileId,
        name,
        role: profileRole,
        active: true,
        createdAt: at,
        createdBy: recorder,
      });
      log(
        `staff:${profileId}`,
        profileRole === "packer"
          ? "Packer profile added"
          : "Team profile added",
        profileRole === "packer" ? name : `${name} · ${roleLabel(profileRole)}`
      );
      break;
    }
    case "staff-profile-update": {
      const profile = find(s.staffProfiles ?? []);
      if (profile.role !== "packer" && !isTeamRole(profile.role)) {
        throw new Error("This profile cannot be managed here.");
      }
      allow(...profileManagers(profile.role as StaffRole));
      const name = str("name", false);
      const { active } = v;
      if (name.length > 60) {
        throw new Error("Use a shorter name.");
      }
      if (active !== undefined && typeof active !== "boolean") {
        throw new Error("Choose whether the profile is active.");
      }
      const taken =
        profile.role === "packer"
          ? "An active packer already has this name."
          : "An active teammate already has this name.";
      const changes: string[] = [];
      if (name && name !== profile.name) {
        if (sameName(s, profile.role as StaffRole, name, profile.id)) {
          throw new Error(`${taken} Add an initial or surname.`);
        }
        changes.push(`${profile.name} → ${name}`);
        profile.name = name;
      }
      if (
        typeof active === "boolean" &&
        active !== (profile.active !== false)
      ) {
        if (
          active &&
          sameName(s, profile.role as StaffRole, profile.name, profile.id)
        ) {
          throw new Error(`${taken} Rename one of them first.`);
        }
        changes.push(active ? "reactivated" : "deactivated");
        profile.active = active;
      }
      if (!changes.length) {
        throw new Error("Nothing to change.");
      }
      log(
        `staff:${profile.id}`,
        profile.role === "packer"
          ? "Packer profile updated"
          : "Team profile updated",
        `${profile.name} · ${changes.join(" · ")}`
      );
      break;
    }
    case "sku-alias-save":
    case "sku-alias-retire":
    case "sku-alias-reactivate": {
      allow("admin");
      const entry = applySkuAliasCommand(s, cmd.type, v, at, recorder);
      log(entry.entity, entry.action, entry.detail);
      break;
    }
    case "correct": {
      allow("outbound");
      const o = find(s.orders);
      const field = str("field");
      const reason = str("reason");
      if (field !== "actual" && field !== "expected") {
        throw new Error("Choose the quantity to correct.");
      }
      if (o.lines) {
        const line = o.lines.find((l) => l.product === str("product"));
        if (!line) {
          throw new Error("Choose the product to correct.");
        }
        if (field === "actual" && line.actual === null) {
          throw new Error("Record the packer's first count before correction.");
        }
        const before = line[field];
        line[field] = num("qty");
        o.expected = o.lines.reduce((n, l) => n + l.expected, 0);
        o.actual = o.lines.some((l) => l.actual === null)
          ? null
          : o.lines.reduce((n, l) => n + l.actual!, 0);
        log(
          o.id,
          "Quantity corrected",
          `${product(line.product).name} ${field}: ${before} → ${line[field]} · ${reason}`
        );
        break;
      }
      if (field === "actual" && o.actual === null) {
        throw new Error("No saved packed count exists yet.");
      }
      const old = o[field];
      const value = num("qty", field === "expected" ? 1 : 0);
      o[field] = value;
      log(
        o.id,
        "Supervisor correction",
        `${field}: ${old} → ${value} · ${
          reason
        }${o.dispatched ? " · revised after handover" : ""}`
      );
      break;
    }
    case "dispatch": {
      allow("outbound");
      const o = find(s.orders);
      if (o.actual === null) {
        throw new Error("Record the parcel quantity before handover.");
      }
      if (o.dispatched) {
        throw new Error("This parcel is already handed over.");
      }
      const note = str("note", variance(o) !== 0);
      o.dispatched = true;
      o.handoverRef = str("reference");
      log(
        o.id,
        "Courier handover",
        `${o.handoverRef} · ${str("pic")}${note ? ` · ${note}` : ""}`
      );
      break;
    }
    case "stock-add": {
      // "Count stock": a further delivery counted onto the rack tops the carton's balance up.
      // Recorded as an adjustment, so the balance, the daily inventory and the audit log all
      // follow; a correction of the balance is a recount instead.
      allow("intake");
      const c = find(s.cartons, "cartonId");
      if (isSachet(c.product)) {
        throw new Error(
          "Add boxes to the sachet batch's total in sachet stock-in instead."
        );
      }
      const qty = num("qty", 1);
      const pic = str("pic");
      const note = str("note", false);
      const before = available(s, c);
      s.adjustments.unshift({
        id: id(),
        cartonId: c.id,
        delta: qty,
        reason: note || "Stock added",
        at,
        kind: "add",
        from: before,
        to: before + qty,
        pic,
        recordedBy: recorder,
      });
      log(
        c.batchId,
        "Stock added",
        `${c.ref} · +${qty} ${c.unit} · ${before} → ${before + qty} · ${pic}${
          note ? ` · ${note}` : ""
        }`
      );
      break;
    }
    case "recount": {
      // A fresh count of a carton resets its balance to the counted total: the difference is
      // a recount adjustment, and the carton's earlier count entries leave the stock-count
      // list (they stay in the document and the audit log).
      allow("intake");
      const c = find(s.cartons, "cartonId");
      if (isSachet(c.product)) {
        throw new Error(
          "Recount a sachet batch's total boxes in sachet stock-in instead."
        );
      }
      const total = num("total");
      const reason = str("reason");
      const pic = str("pic");
      const before = available(s, c);
      if (total === before) {
        throw new Error(
          `${c.ref} already stands at ${before} ${c.unit}. Enter the recounted total if it differs.`
        );
      }
      s.adjustments.unshift({
        id: id(),
        cartonId: c.id,
        delta: total - before,
        reason,
        at,
        kind: "recount",
        from: before,
        to: total,
        pic,
        recordedBy: recorder,
      });
      log(
        c.batchId,
        "Stock recounted",
        `${c.ref} · ${before} → ${total} ${c.unit} · ${reason} · ${pic}`
      );
      break;
    }
    case "recount-ady": {
      // A fresh count of a sachet batch's finished boxes replaces the total: the difference
      // is recorded as a recount adjustment on the batch's stock carton(s), so the rack
      // balance, the daily inventory and the audit log all move with it, and the earlier
      // total stays as a version in the history.
      allow("intake");
      const batch = liveBatch("batchId");
      if (!isSachet(batch.product)) {
        throw new Error("Choose a sachet batch.");
      }
      const current = batchBoxTotal(s, batch);
      if (current === null) {
        throw new Error("Enter the first box count before recounting.");
      }
      const total = num("total");
      const reason = str("reason");
      const pic = str("pic");
      if (total === current) {
        throw new Error(
          `The total is already ${current} boxes. Enter the recounted total if it differs.`
        );
      }
      let delta = total - current;
      const cartons = s.cartons
        .filter((c) => c.batchId === batch.id && c.unit === batchUnit(batch))
        .toSorted((x, y) => y.at.localeCompare(x.at));
      if (delta < 0) {
        const onRack = cartons.reduce((n, c) => n + available(s, c), 0);
        if (-delta > onRack) {
          throw new Error(
            `Only ${onRack} boxes of ${batch.code} are still on the racks; the rest were issued. The total cannot go below ${current - onRack}.`
          );
        }
      }
      const entry = (carton: Carton, change: number): Adjustment => ({
        id: id(),
        cartonId: carton.id,
        delta: change,
        reason: `Recount: ${reason}`,
        at,
        kind: "recount",
        from: current,
        to: total,
        pic,
        recordedBy: recorder,
      });
      if (delta > 0) {
        s.adjustments.unshift(entry(cartons[0], delta));
      } else {
        for (const carton of cartons) {
          if (delta === 0) {
            break;
          }
          const take = Math.min(available(s, carton), -delta);
          if (take <= 0) {
            continue;
          }
          s.adjustments.unshift(entry(carton, -take));
          delta += take;
        }
      }
      log(
        batch.id,
        "Sachet box total recounted",
        `${batch.code} · ${current} → ${total} boxes · ${reason} · ${pic}`
      );
      break;
    }
    case "adjust": {
      allow("intake");
      const count = find(s.counts);
      if (count.adjusted) {
        throw new Error("This count has already been adjusted.");
      }
      if (count.supersededBy) {
        throw new Error(
          "This count was recounted. Review the latest count instead."
        );
      }
      const c = s.cartons.find((c) => c.id === count.cartonId)!;
      if (c.unit === "sachet") {
        throw new Error("Finalize the finished box count in sachet stock-in.");
      }
      const newest = latestCount(s, c);
      if (newest && newest.id !== count.id) {
        throw new Error(
          `${c.ref} has a newer count (${newest.actual} ${c.unit}). Review that count instead, or recount the carton.`
        );
      }
      if (available(s, c) !== count.book) {
        throw new Error(
          "Stock moved after this count. Recount the carton instead."
        );
      }
      const reason = str("reason");
      s.adjustments.unshift({
        id: id(),
        cartonId: c.id,
        delta: count.actual - count.book,
        reason,
        at,
      });
      count.adjusted = true;
      log(
        c.batchId,
        "Stock adjustment",
        `${c.ref} · ${count.actual - count.book} ${c.unit} · ${reason}`
      );
      break;
    }
    case "return": {
      allow("intake");
      const c = s.cartons.find((x) => x.id === str("cartonId"));
      if (!c || c.unit !== product(c.product).unit) {
        throw new Error(
          "Choose a stock carton of the batch. Returns go back into an existing carton on its rack."
        );
      }
      const batch = s.batches.find((b) => b.id === c.batchId);
      if (batch) {
        inSite(batch);
      }
      const qty = num("qty", 1);
      const reason = str("reason");
      const awb = normalizeAwb(str("awb", false));
      if (awb.length > 40) {
        throw new Error("Use an AWB of up to 40 characters.");
      }
      const pic = str("pic");
      (s.returns ??= []).unshift({
        id: id(),
        cartonId: c.id,
        qty,
        reason,
        pic,
        ...(awb && { awb }),
        at,
        recordedBy: recorder,
      });
      log(
        c.batchId,
        "Stock returned to rack",
        `${c.ref} · ${qty} ${c.unit} · rack ${c.rack} · ${reason}${
          awb ? ` · AWB ${awb}` : ""
        } · ${pic}`
      );
      break;
    }
    case "review": {
      allow("management");
      const text = str("text");
      s.notes.unshift({
        id: id(),
        kind: "review",
        text,
        role: cmd.role,
        at,
        ...noteScope(),
      });
      log("workspace", "Management follow-up", text);
      break;
    }
    case "feedback": {
      // Any signed-in role may post feedback; it never edits operational records.
      const text = str("text");
      s.notes.unshift({
        id: id(),
        kind: "feedback",
        text,
        role: cmd.role,
        at,
        ...noteScope(),
      });
      break;
    }
    case "trip": {
      // Drivers share one sign-in, so each trip names its driver; the signed-in account stays the recorder.
      const driver = str("driver");
      if (driver.length > 100) {
        throw new Error("Use a shorter driver name.");
      }
      // Assistants come from the repeatable list field (assistant_0, assistant_1, …) or,
      // from older clients, the single "assistant" field.
      const listed = Object.keys(v)
        .filter((k) => /^assistant_\d{1,2}$/u.test(k))
        .toSorted((a, b) => Number(a.slice(10)) - Number(b.slice(10)))
        .map((k) => str(k, false));
      const assistants = (
        listed.length ? listed : [str("assistant", false)]
      ).filter(Boolean);
      if (assistants.length > MAX_ASSISTANTS) {
        throw new Error(`Record up to ${MAX_ASSISTANTS} assistant drivers.`);
      }
      if (assistants.some((a) => a.length > 100)) {
        throw new Error("Use a shorter assistant name.");
      }
      if (
        new Set(assistants.map((a) => a.toLowerCase())).size !==
        assistants.length
      ) {
        throw new Error("Each assistant driver is listed once.");
      }
      const assistant = assistants[0] ?? "";
      const pickupAt = tripTime("pickupAt")!;
      const arriveAt = tripTime("arriveAt", false);
      if (arriveAt && arriveAt < pickupAt) {
        throw new Error("The arrival time cannot be before the pickup time.");
      }
      const photo = tripPhoto();
      const note = str("note", false);
      if (note.length > 300) {
        throw new Error("Use a shorter trip note.");
      }
      const trip: Trip = {
        id: id(),
        ...(site && { siteId: site }),
        date: toMyt(pickupAt).slice(0, 10),
        driver,
        assistant,
        assistants,
        pickupAt,
        ...(arriveAt && { arriveAt, arrivalRecordedAt: at }),
        ...(photo && { photo, photoRecordedAt: at }),
        ...(note && { note }),
        recordedAt: at,
        recordedBy: recorder,
      };
      (s.trips ??= []).unshift(trip);
      log(
        `trip:${trip.id}`,
        "Trip logged",
        [
          `Driver ${driver}`,
          `pickup ${toMyt(pickupAt).replace("T", " ")}`,
          arriveAt
            ? `arrival ${toMyt(arriveAt).replace("T", " ")}`
            : "arrival pending",
          assistants.length
            ? (assistants.length > 1 ? "assistants " : "assistant ") +
              assistants.join(", ")
            : "no assistant",
          photo ? "photo attached" : "",
        ]
          .filter(Boolean)
          .join(" · "),
        { performer: driver, occurredAt: pickupAt }
      );
      break;
    }
    case "trip-update": {
      const trip = inSite(find(s.trips ?? []));
      if (trip.recordedBy?.userId !== recorder.userId) {
        throw new Error("Only the driver who logged this trip can add to it.");
      }
      const arriveAt = tripTime("arriveAt", false);
      const photo = tripPhoto();
      if (!arriveAt && !photo) {
        throw new Error("Enter the arrival time or add a photo.");
      }
      if (arriveAt) {
        if (trip.arriveAt) {
          throw new Error(
            "The arrival time is already recorded for this trip."
          );
        }
        if (arriveAt < trip.pickupAt) {
          throw new Error("The arrival time cannot be before the pickup time.");
        }
        trip.arriveAt = arriveAt;
        trip.arrivalRecordedAt = at;
      }
      if (photo) {
        if (trip.photo) {
          throw new Error("This trip already has a photo.");
        }
        trip.photo = photo;
        trip.photoRecordedAt = at;
      }
      log(
        `trip:${trip.id}`,
        arriveAt ? "Trip arrival logged" : "Trip photo added",
        [
          arriveAt ? `Arrival ${toMyt(arriveAt).replace("T", " ")}` : "",
          photo ? "photo attached" : "",
        ]
          .filter(Boolean)
          .join(" · "),
        { performer: trip.driver, ...(arriveAt && { occurredAt: arriveAt }) }
      );
      break;
    }
    case "trip-dropoff": {
      // A drop-off along the trip, with its own actual time and a proof photo. Logged by the
      // sign-in that logged the trip, before or after arrival (owner decision 2026-10-09).
      const trip = inSite(find(s.trips ?? []));
      if (trip.recordedBy?.userId !== recorder.userId) {
        throw new Error("Only the driver who logged this trip can add to it.");
      }
      const dropAt = tripTime("at")!;
      if (dropAt < trip.pickupAt) {
        throw new Error("A drop-off cannot be before the pickup time.");
      }
      const photo = tripPhoto();
      if (!photo) {
        throw new Error("Add a photo of the drop-off as proof.");
      }
      const note = str("note", false);
      if (note.length > 300) {
        throw new Error("Use a shorter drop-off note.");
      }
      if ((trip.dropoffs?.length ?? 0) >= MAX_DROPOFFS) {
        throw new Error(`A trip can have up to ${MAX_DROPOFFS} drop-offs.`);
      }
      (trip.dropoffs ??= []).push({
        id: id(),
        at: dropAt,
        photo,
        ...(note && { note }),
        recordedAt: at,
      });
      log(
        `trip:${trip.id}`,
        "Trip drop-off logged",
        [`Drop-off ${toMyt(dropAt).replace("T", " ")}`, "photo attached", note]
          .filter(Boolean)
          .join(" · "),
        { performer: trip.driver, occurredAt: dropAt }
      );
      break;
    }
    case "close": {
      allow("production", "intake", "outbound");
      const date = str("date");
      const key = `${cmd.role}:${date}`;
      if (s.closedDays.includes(key)) {
        throw new Error("This role's day is already closed.");
      }
      s.closedDays.push(key);
      log("workspace", "Daily close", `${date} · ${str("note")}`);
      break;
    }
    case "reset": {
      return createDraft();
    }
    default: {
      throw new Error("Unknown action.");
    }
  }
  // Every audit entry created by this command carries the server-derived recorder.
  for (const e of s.events.slice(0, s.events.length - eventsBefore)) {
    if (e.recorder) {
      continue;
    }

    e.recorder = recorder;
    e.actor = recorderLabel(recorder);
  }
  // No ceiling on how many records a list may hold: a site keeps planning batches and
  // receiving stock for as long as it runs. The one real limit is the size of the saved
  // document (WORKSPACE_BYTES, checked by the API on the exact bytes it commits), and
  // finished records leave the document for the archive long before that
  // (20261229100000_operator_archive.sql).
  return s;
};

/**
 * Largest workspace document the API saves, as compact JSON. The database checks the
 * jsonb text (about 7% larger: it adds a space after every colon and comma) against
 * 4,000,000 bytes, and every load returns the whole document, which must stay under the
 * hosting platform's 4.5 MB function response limit.
 */
export const WORKSPACE_BYTES = 3_600_000;
export const WORKSPACE_FULL =
  "This site's records are full. This change has not been saved. Tell the office admin.";
/**
 * The lists the workspace document stores. Orders, stock issues, uploads and audit entries have their own tables and are not part of its size.
 */
export const DOCUMENT_LISTS = [
  "batches",
  "cartons",
  "adypocideReceipts",
  "adjustments",
  "counts",
  "boxing",
  "returns",
  "sortCounts",
  "trips",
  "notes",
  "closedDays",
  "machines",
  "staffProfiles",
  "skuAliases",
] as const;
export type DocumentList = (typeof DOCUMENT_LISTS)[number];
/**
 * From this share of WORKSPACE_BYTES the office is told; saves are refused only at 100%.
 */
export const WORKSPACE_WATCH = 0.6;
export const WORKSPACE_HIGH = 0.85;
export interface WorkspaceUsage {
  /**
   * Size of the saved document in bytes, and the most the API saves.
   */
  bytes: number;
  limit: number;
  /**
   * bytes / limit, from 0 to 1 and above.
   */
  share: number;
  level: "ok" | "watch" | "high";
  /**
   * Records and bytes per list, largest first.
   */
  lists: { key: DocumentList; count: number; bytes: number }[];
}
const utf8Bytes = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value) ?? "").length;
/**
 * How full a site's document is and what fills it. `bytes` is the size the server measured
 * on the stored document; without it the lists are added up, which is close.
 */
export const workspaceUsage = (
  doc: Partial<Draft>,
  bytes?: number
): WorkspaceUsage => {
  const lists = DOCUMENT_LISTS.map((key) => {
    const list = (doc[key] ?? []) as unknown[];
    return {
      key,
      count: list.length,
      bytes: list.length ? utf8Bytes(list) : 0,
    };
  }).toSorted((a, b) => b.bytes - a.bytes);
  const total = bytes ?? lists.reduce((n, l) => n + l.bytes, 0);
  const share = total / WORKSPACE_BYTES;
  return {
    bytes: total,
    limit: WORKSPACE_BYTES,
    share,
    level:
      share >= WORKSPACE_HIGH
        ? "high"
        : share >= WORKSPACE_WATCH
          ? "watch"
          : "ok",
    lists,
  };
};

/**
 * Archived records (20261229100000_operator_archive.sql). Finished batches leave the
 * document whole, with everything recorded against them; driver trips and supervisor sort
 * counts leave by work date. Screens add the ones they are asked to show back into the
 * state they read (`withHistory`); the server puts one back into the document when a
 * command names it (`archivedRefs`).
 */
export interface ArchivedBatch {
  batch: Batch;
  cartons: Carton[];
  receipts: AdypocideReceipt[];
  adjustments: Adjustment[];
  counts: Count[];
  boxing: Boxing[];
  returns: Return[];
}
export interface History {
  batches: ArchivedBatch[];
  trips: Trip[];
  sortCounts: SortCount[];
}
export const emptyHistory = (): History => ({
  batches: [],
  trips: [],
  sortCounts: [],
});
/**
 * Whether the archive holds anything for this site.
 */
export const archiveHolds = (s: Pick<Draft, "archive">) =>
  (s.archive?.batches ?? 0) +
    (s.archive?.trips ?? 0) +
    (s.archive?.sortCounts ?? 0) >
  0;
/**
 * Nothing newer than this many days is ever archived (the shortest window).
 */
export const ARCHIVE_MIN_DAYS = 7;
const byId = <T extends { id: string }>(first: T[], more: T[]) => {
  const seen = new Set(first.map((r) => r.id));
  const extra = more.filter((r) => !seen.has(r.id) && !!seen.add(r.id));
  return extra.length ? [...first, ...extra] : first;
};
/**
 * Two sets of archived records as one; the first copy of a record stands.
 */
export const mergeHistory = (a: History, b: History): History => {
  const seen = new Set(a.batches.map((x) => x.batch.id));
  return {
    batches: [
      ...a.batches,
      ...b.batches.filter(
        (x) => !seen.has(x.batch.id) && !!seen.add(x.batch.id)
      ),
    ],
    trips: byId(a.trips, b.trips),
    sortCounts: byId(a.sortCounts, b.sortCounts),
  };
};
/**
 * The state with archived records added after the live ones (the lists are newest first).
 * A record the document holds always stands: a batch that was put back is read from the document, never from an older archived copy, and an archived batch is added whole or not at all.
 */
export const withHistory = (s: Draft, h: History): Draft => {
  const live = new Set(s.batches.map((b) => b.id));
  const bundles = h.batches.filter((x) => !live.has(x.batch.id));
  if (!bundles.length && !h.trips.length && !h.sortCounts.length) {
    return s;
  }
  return {
    ...s,
    batches: byId(
      s.batches,
      bundles.map((x) => x.batch)
    ),
    cartons: byId(
      s.cartons,
      bundles.flatMap((x) => x.cartons)
    ),
    adypocideReceipts: byId(
      s.adypocideReceipts ?? [],
      bundles.flatMap((x) => x.receipts)
    ),
    adjustments: byId(
      s.adjustments,
      bundles.flatMap((x) => x.adjustments)
    ),
    counts: byId(
      s.counts,
      bundles.flatMap((x) => x.counts)
    ),
    boxing: byId(
      s.boxing,
      bundles.flatMap((x) => x.boxing)
    ),
    returns: byId(
      s.returns ?? [],
      bundles.flatMap((x) => x.returns)
    ),
    trips: byId(s.trips ?? [], h.trips),
    sortCounts: byId(s.sortCounts ?? [], h.sortCounts),
  };
};
/**
 * Input fields that name a record the archive can hold.
 */
const ARCHIVE_REF_FIELDS = [
  "id",
  "batchId",
  "cartonId",
  "receiptId",
  "countId",
  "sourceId",
];
/**
 * Record identifiers a command names that the document does not hold, when the archive holds records: the server looks them up there and puts their records back first.
 */
export const archivedRefs = (
  s: Draft,
  input: Record<string, unknown>
): string[] => {
  if (!archiveHolds(s)) {
    return [];
  }
  const named = ARCHIVE_REF_FIELDS.map((k) => input[k]).filter(
    (v): v is string => typeof v === "string" && v.length > 0 && v.length <= 200
  );
  if (!named.length) {
    return [];
  }
  const held = new Set<string>();
  for (const list of [
    s.batches,
    s.cartons,
    s.adypocideReceipts,
    s.counts,
    s.trips,
  ]) {
    if (list !== null && list !== undefined) {
      for (const r of list) {
        held.add(r.id);
      }
    }
  }
  return [...new Set(named.filter((id) => !held.has(id)))];
};

// Idempotency records commit atomically with the workspace state they describe.
export const OPERATION_LIMIT = 500;
export const findOperation = (s: Draft, operationId: string) =>
  s.operations?.find((op) => op.id === operationId);
export const recordOperation = (s: Draft, op: OperationRecord): Draft => {
  s.operations = [op, ...(s.operations ?? [])].slice(0, OPERATION_LIMIT);
  return s;
};
