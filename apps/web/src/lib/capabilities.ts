// Role capabilities and command rules. Mirrors the reference tables seeded by
// supabase/migrations/20261005090000_operator_trusted_commands.sql; tests/capabilities
// checks that both stay identical. The database copy is authoritative for writes.
export type Capability =
  | "production.plan"
  | "stage.record"
  | "stage.correct"
  | "machines.manage"
  | "stock.receive"
  | "stock.adjust"
  | "orders.enter"
  | "orders.import"
  | "outbound.fulfil"
  | "outbound.correct"
  | "sources.read"
  | "review.comment"
  | "feedback.post"
  | "day.close"
  | "members.manage"
  | "trips.log"
  | "trips.read"
  | "packing.record";
export type MemberRole =
  | "production"
  | "intake"
  | "outbound"
  | "admin"
  | "hr"
  | "management"
  | "packer"
  | "driver";
export const memberRoles: MemberRole[] = [
  "production",
  "intake",
  "outbound",
  "admin",
  "hr",
  "management",
  "packer",
  "driver",
];
/**
 * Only these roles may hold an all-sites membership.
 */
export const crossSiteRoles: MemberRole[] = ["admin", "hr", "management"];
export const roleCapabilities: Record<MemberRole, Capability[]> = {
  production: [
    "production.plan",
    "stage.record",
    "stage.correct",
    "machines.manage",
    "day.close",
    "feedback.post",
    "members.manage",
  ],
  intake: [
    "stage.record",
    "stage.correct",
    "machines.manage",
    "stock.receive",
    "stock.adjust",
    "day.close",
    "feedback.post",
    "members.manage",
  ],
  outbound: [
    "orders.enter",
    "outbound.fulfil",
    "outbound.correct",
    "sources.read",
    "day.close",
    "feedback.post",
    "members.manage",
    "trips.read",
  ],
  admin: ["orders.import", "orders.enter", "sources.read", "feedback.post"],
  hr: ["members.manage", "feedback.post"],
  management: ["review.comment", "sources.read", "feedback.post", "trips.read"],
  // Packers share one sign-in per site and record their own packed counts after unlocking
  // their profile with a PIN (see apps/web/src/lib/packer-session.ts).
  packer: ["feedback.post", "packing.record"],
  // Drivers log their own trips (assistant, pickup/arrival time, photo). One role covers
  // the whole crew: the assistant is recorded by name on the trip, not as a separate login.
  driver: ["trips.log", "feedback.post"],
};
export const commandRules: Record<
  string,
  { capability: Capability; stateKeys: string[] }
> = {
  batch: { capability: "production.plan", stateKeys: ["batches", "events"] },
  "route-review": {
    capability: "production.plan",
    stateKeys: ["batches", "events"],
  },
  step: { capability: "production.plan", stateKeys: ["batches", "events"] },
  transfer: { capability: "production.plan", stateKeys: ["batches", "events"] },
  "batch-cancel": {
    capability: "production.plan",
    stateKeys: ["batches", "events"],
  },
  "batch-correct": {
    capability: "production.plan",
    stateKeys: ["batches", "events"],
  },
  machine: { capability: "stage.record", stateKeys: ["batches", "events"] },
  "stage-rework": {
    capability: "stage.record",
    stateKeys: ["batches", "events"],
  },
  "stage-skip": {
    capability: "stage.record",
    stateKeys: ["batches", "events"],
  },
  "change-step-pic": {
    capability: "stage.correct",
    stateKeys: ["batches", "events"],
  },
  "stage-correct": {
    capability: "stage.correct",
    stateKeys: ["batches", "events"],
  },
  "machine-create": {
    capability: "machines.manage",
    stateKeys: ["machines", "events"],
  },
  "machine-update": {
    capability: "machines.manage",
    stateKeys: ["machines", "events"],
  },
  "machine-deactivate": {
    capability: "machines.manage",
    stateKeys: ["machines", "events"],
  },
  "machine-reactivate": {
    capability: "machines.manage",
    stateKeys: ["machines", "events"],
  },
  receive: { capability: "stock.receive", stateKeys: ["cartons", "events"] },
  "receive-ady": {
    capability: "stock.receive",
    stateKeys: ["batches", "adypocideReceipts", "events"],
  },
  "stock-in-ady": {
    capability: "stock.receive",
    stateKeys: ["batches", "cartons", "adypocideReceipts", "events"],
  },
  "wrapping-count": {
    capability: "stock.receive",
    stateKeys: ["batches", "cartons", "adypocideReceipts", "events"],
  },
  // "Count stock" adds to a carton's balance; "Recount" resets it. Both are adjustments
  // (20261028090000_operator_stock_add_recount.sql; the physical-count `count` rule is gone).
  "stock-add": {
    capability: "stock.receive",
    stateKeys: ["adjustments", "events"],
  },
  recount: { capability: "stock.adjust", stateKeys: ["adjustments", "events"] },
  return: { capability: "stock.receive", stateKeys: ["returns", "events"] },
  adjust: {
    capability: "stock.adjust",
    stateKeys: ["adjustments", "counts", "events"],
  },
  "recount-ady": {
    capability: "stock.adjust",
    stateKeys: ["adjustments", "events"],
  },
  order: { capability: "orders.enter", stateKeys: ["orders", "events"] },
  "edit-order": { capability: "orders.enter", stateKeys: ["orders", "events"] },
  "review-order": {
    capability: "orders.enter",
    stateKeys: ["orders", "events"],
  },
  "split-order": {
    capability: "orders.enter",
    stateKeys: ["orders", "events"],
  },
  "remove-order": {
    capability: "orders.enter",
    stateKeys: ["orders", "awbImports", "events"],
  },
  "import-save": {
    capability: "orders.import",
    stateKeys: ["awbImports", "events"],
  },
  "import-release": {
    capability: "orders.import",
    stateKeys: ["awbImports", "orders", "events"],
  },
  "import-receive": {
    capability: "outbound.fulfil",
    stateKeys: ["awbImports", "orders", "events"],
  },
  "import-delete": {
    capability: "orders.import",
    stateKeys: ["awbImports", "orders", "events"],
  },
  // Package SKU catalogue for AWB imports: custom SKUs and built-in overrides
  // (20261020090000_operator_sku_aliases.sql; same commands and state key).
  "sku-alias-save": {
    capability: "orders.import",
    stateKeys: ["skuAliases", "events"],
  },
  "sku-alias-retire": {
    capability: "orders.import",
    stateKeys: ["skuAliases", "events"],
  },
  "sku-alias-reactivate": {
    capability: "orders.import",
    stateKeys: ["skuAliases", "events"],
  },
  "sort-count": {
    capability: "outbound.fulfil",
    stateKeys: ["sortCounts", "events"],
  },
  "assign-package": {
    capability: "outbound.fulfil",
    stateKeys: ["orders", "events"],
  },
  "assign-orders": {
    capability: "outbound.fulfil",
    stateKeys: ["orders", "events"],
  },
  "print-orders": {
    capability: "outbound.fulfil",
    stateKeys: ["orders", "events"],
  },
  "move-orders": {
    capability: "outbound.fulfil",
    stateKeys: ["orders", "events"],
  },
  print: { capability: "outbound.fulfil", stateKeys: ["orders", "events"] },
  "issue-orders": {
    capability: "outbound.fulfil",
    stateKeys: ["issues", "events"],
  },
  issue: { capability: "outbound.fulfil", stateKeys: ["issues", "events"] },
  pack: { capability: "outbound.fulfil", stateKeys: ["orders", "events"] },
  "pack-own": { capability: "packing.record", stateKeys: ["orders", "events"] },
  dispatch: { capability: "outbound.fulfil", stateKeys: ["orders", "events"] },
  correct: { capability: "outbound.correct", stateKeys: ["orders", "events"] },
  review: { capability: "review.comment", stateKeys: ["notes", "events"] },
  feedback: { capability: "feedback.post", stateKeys: ["notes"] },
  close: { capability: "day.close", stateKeys: ["closedDays", "events"] },
  trip: { capability: "trips.log", stateKeys: ["trips", "events"] },
  "trip-update": { capability: "trips.log", stateKeys: ["trips", "events"] },
  "trip-dropoff": { capability: "trips.log", stateKeys: ["trips", "events"] },
  "staff-profile-create": {
    capability: "members.manage",
    stateKeys: ["staffProfiles", "events"],
  },
  "staff-profile-update": {
    capability: "members.manage",
    stateKeys: ["staffProfiles", "events"],
  },
};
export const grantableRoles: Partial<Record<MemberRole, MemberRole[]>> = {
  hr: [...memberRoles],
  production: ["packer", "driver"],
  intake: ["packer", "driver"],
  outbound: ["packer", "driver"],
};
/**
 * Role ceiling, optionally narrowed by the site's policy for that role.
 */
export const effectiveCapabilities = (
  role: string,
  sitePolicy?: unknown
): Capability[] => {
  const ceiling = roleCapabilities[role as MemberRole] ?? [];
  const policy = (sitePolicy ?? {}) as Record<string, unknown>;
  const narrowed = policy[role];
  return Array.isArray(narrowed)
    ? ceiling.filter((c) => narrowed.includes(c))
    : [...ceiling];
};
