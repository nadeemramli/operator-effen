"use client";

import { useMemo } from "react";
import {
  tr,
  workspaceUsage,
  WORKSPACE_HIGH,
  WORKSPACE_WATCH,
} from "@/lib/draft";
import { fmt, Panel } from "./draft-primitives";
import type { DocumentList, Draft, Lang } from "@/lib/draft";

/**
 * How full the site's document is, as the server measured it on the last load or save.
 */
export interface Capacity {
  bytes: number;
  limit: number;
}

const listNames: Record<DocumentList, [string, string]> = {
  batches: ["Production batches", "Kelompok pengeluaran"],
  cartons: ["Stock cartons", "Karton stok"],
  adypocideReceipts: ["Sachet receipts", "Penerimaan sachet"],
  adjustments: [
    "Stock additions and recounts",
    "Tambahan dan kiraan semula stok",
  ],
  counts: ["Stock counts", "Kiraan stok"],
  boxing: ["Boxing records", "Rekod pengkotakan"],
  returns: ["Stock returns", "Pemulangan stok"],
  sortCounts: ["Supervisor sort counts", "Kiraan isihan penyelia"],
  trips: ["Driver trips", "Perjalanan pemandu"],
  notes: ["Review notes and feedback", "Catatan semakan dan maklum balas"],
  closedDays: ["Closed days", "Hari ditutup"],
  machines: ["Machines", "Mesin"],
  staffProfiles: ["Team profiles", "Profil pasukan"],
  skuAliases: ["Package SKUs", "SKU pakej"],
};
const size = (bytes: number) =>
  bytes >= 1_000_000
    ? `${(bytes / 1_000_000).toFixed(2)} MB`
    : `${Math.max(bytes ? 1 : 0, Math.round(bytes / 1000))} KB`;
const percent = (share: number) => Math.min(999, Math.round(share * 100));

/**
 * A warning above every screen once the site's records pass 60% of what a save can hold.
 * Saves are refused only at 100%; finished records are archived long before that, so this
 * shows only when something keeps the document large (for example stock that is never
 * issued or recounted to zero).
 */
export const StorageNotice = ({
  capacity,
  lang,
  early,
}: {
  readonly capacity: Capacity | null;
  readonly lang: Lang;
  /**
   * Supervisors, the office admin and management are told from 60%; everyone from 85%.
   */
  readonly early: boolean;
}) => {
  if (!capacity?.limit) {
    return null;
  }
  const share = capacity.bytes / capacity.limit;
  if (share < (early ? WORKSPACE_WATCH : WORKSPACE_HIGH)) {
    return null;
  }
  const isHigh = share >= WORKSPACE_HIGH;
  const used = percent(share);
  const message =
    share >= 1
      ? tr(
          lang,
          `This site's records are full (${used}%). The next save moves finished records to older records to make room. If a save is still refused, tell the office admin: Reports → Record storage shows what fills them.`,
          `Rekod tapak ini penuh (${used}%). Simpanan seterusnya memindahkan rekod siap ke rekod lama untuk memberi ruang. Jika simpanan masih ditolak, maklumkan pentadbir pejabat: Laporan → Storan rekod menunjukkan apa yang memenuhinya.`
        )
      : isHigh
        ? tr(
            lang,
            `This site's records are ${used}% full. Saving stops at 100%. Tell the office admin now: Reports → Record storage shows what fills them.`,
            `Rekod tapak ini ${used}% penuh. Simpanan berhenti pada 100%. Maklumkan pentadbir pejabat sekarang: Laporan → Storan rekod menunjukkan apa yang memenuhinya.`
          )
        : tr(
            lang,
            `This site's records are ${used}% full. Nothing is blocked yet. Reports → Record storage shows what fills them.`,
            `Rekod tapak ini ${used}% penuh. Tiada yang disekat lagi. Laporan → Storan rekod menunjukkan apa yang memenuhinya.`
          );
  return (
    <div
      className={`form-error mb-5${isHigh ? "form-error-strong" : ""}`}
      role={isHigh ? "alert" : "status"}
    >
      {message}
    </div>
  );
};

/**
 * Reports → Record storage: how full the site's records are, what fills them, the archive.
 */
export const RecordStorage = ({
  state,
  capacity,
  lang,
}: {
  /**
   * The records in use (without the older records a screen added for display).
   */
  readonly state: Draft;
  readonly capacity: Capacity | null;
  readonly lang: Lang;
}) => {
  const t = (en: string, ms: string) => tr(lang, en, ms);
  const usage = useMemo(
    () => workspaceUsage(state, capacity?.bytes),
    [state, capacity]
  );
  const { archive } = state;
  const tone =
    usage.level === "high"
      ? "tone-danger"
      : usage.level === "watch"
        ? "tone-warning"
        : "tone-success";
  return (
    <Panel
      title={t("Record storage", "Storan rekod")}
      detail={t(
        "Each site keeps its records in use in one document. Finished batches with no stock left, driver trips and supervisor sort counts move to older records after 30 days without activity, so the document stays the size of the work in hand. Older records stay searchable and return to use when someone records against them.",
        "Setiap tapak menyimpan rekod yang sedang digunakan dalam satu dokumen. Kelompok siap tanpa baki stok, perjalanan pemandu dan kiraan isihan penyelia berpindah ke rekod lama selepas 30 hari tanpa aktiviti, supaya dokumen kekal sebesar kerja semasa. Rekod lama kekal boleh dicari dan kembali digunakan apabila seseorang merekod padanya."
      )}
    >
      <div className="storage-summary">
        <span className={`status-pill ${tone}`}>
          {percent(usage.share)}% {t("used", "digunakan")}
        </span>
        <span>
          {size(usage.bytes)} / {size(usage.limit)}
        </span>
        <div
          className="storage-bar"
          role="img"
          aria-label={t(
            `${percent(usage.share)}% of record storage used`,
            `${percent(usage.share)}% storan rekod digunakan`
          )}
        >
          <span
            className={tone}
            style={{
              width: `${Math.min(100, Math.max(1, usage.share * 100))}%`,
            }}
          />
        </div>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t("Records in use", "Rekod sedang digunakan")}</th>
              <th className="num">{t("Records", "Rekod")}</th>
              <th className="num">{t("Size", "Saiz")}</th>
            </tr>
          </thead>
          <tbody>
            {usage.lists
              .filter((l) => l.count)
              .map((l) => (
                <tr key={l.key}>
                  <td>{listNames[l.key][lang === "ms" ? 1 : 0]}</td>
                  <td className="num">{fmt(l.count)}</td>
                  <td className="num">{size(l.bytes)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p className="storage-archive">
        {archive?.checkedOn
          ? t(
              `Older records: ${fmt(archive.batches ?? 0)} batches, ${fmt(archive.trips ?? 0)} driver trips, ${fmt(archive.sortCounts ?? 0)} sort counts. Last checked ${archive.checkedOn}.`,
              `Rekod lama: ${fmt(archive.batches ?? 0)} kelompok, ${fmt(archive.trips ?? 0)} perjalanan pemandu, ${fmt(archive.sortCounts ?? 0)} kiraan isihan. Semakan terakhir ${archive.checkedOn}.`
            )
          : t(
              "Older records are not in use on this site yet.",
              "Rekod lama belum digunakan di tapak ini."
            )}{" "}
        {t(
          "A batch stays in use while any of its cartons holds stock: issue or recount leftover stock to let it move.",
          "Kelompok kekal digunakan selagi mana-mana kartonnya mempunyai stok: keluarkan atau kira semula baki stok supaya ia boleh berpindah."
        )}
      </p>
    </Panel>
  );
};
