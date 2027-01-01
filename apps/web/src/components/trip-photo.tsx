"use client";
import { useEffect, useRef, useState } from "react";
import { FormError } from "./form-error";
import type { Lang } from "@/lib/draft";
import { errorMessage } from "@/lib/error-message";
import { hex } from "@/lib/hex";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { tr } from "@/lib/draft";

const MAX_SIDE = 1600;

/**
 * Re-encodes a camera or gallery image as a resized JPEG (also strips its metadata).
 */
const toJpeg = async (file: File): Promise<Blob> => {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  }).catch(() => null);
  if (!bitmap) {
    throw new Error("unreadable");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("unreadable"))),
      "image/jpeg",
      0.82
    );
  });
};

/**
 * Photo field for the trip forms. The photo is uploaded as soon as it is chosen; the form submits only its stored path, and cannot be submitted while an upload is in progress.
 */
export const TripPhotoInput = ({
  name,
  lang,
  workspace,
  required = false,
}: {
  readonly name: string;
  readonly lang: Lang;
  readonly workspace?: string;
  /**
   * A required photo blocks the form until one has finished uploading.
   */
  readonly required?: boolean;
}) => {
  const t = (en: string, ms: string) => tr(lang, en, ms);
  const input = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState("");
  const [preview, setPreview] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => URL.revokeObjectURL(preview), [preview]);
  // Native validation blocks the submit while a required photo is missing or uploading.
  useEffect(() => {
    if (!required || uploading) {
      return;
    }
    input.current?.setCustomValidity(
      path ? "" : t("Add a photo as proof.", "Tambah gambar sebagai bukti.")
    );
  });
  const choose = async (file?: File) => {
    setPath("");
    setPreview("");
    setError("");
    if (!file) {
      input.current?.setCustomValidity("");
      return;
    }
    setUploading(true);
    input.current?.setCustomValidity(
      t(
        "Wait for the photo to finish uploading.",
        "Tunggu gambar selesai dimuat naik."
      )
    );
    try {
      const blob = await toJpeg(file).catch(() => {
        throw new Error(
          t(
            "This photo could not be read. Take it again or choose a JPEG or PNG photo.",
            "Gambar ini tidak dapat dibaca. Ambil semula atau pilih gambar JPEG atau PNG."
          )
        );
      });
      const hash = hex(
        await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())
      );
      const res = await fetch("/api/trip-photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hash, size: blob.size, workspace }),
      });
      const signed = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          signed.error ??
            t("Unable to upload the photo.", "Gambar tidak dapat dimuat naik.")
        );
      }
      if (!signed.exists) {
        const sent = await fetch(signed.url, {
          method: "PUT",
          headers: { "Content-Type": "image/jpeg" },
          body: blob,
        }).catch(() => null);
        if (!sent?.ok) {
          throw new Error(
            t(
              "Photo upload failed. Check your connection and try again.",
              "Muat naik gambar gagal. Semak sambungan dan cuba lagi."
            )
          );
        }
      }
      setPath(signed.path);
      setPreview(URL.createObjectURL(blob));
      input.current?.setCustomValidity("");
    } catch (error_) {
      // Leave the form usable: the trip can be saved without a photo and the photo added later.
      if (input.current) {
        input.current.value = "";
      }
      input.current?.setCustomValidity("");
      setError(errorMessage(error_, String(error_)));
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className="trip-photo-input">
      <Input
        ref={input}
        id={`field-${name}`}
        type="file"
        accept="image/*"
        onChange={(event) => void choose(event.currentTarget.files?.[0])}
      />
      <input type="hidden" name={name} value={path} />
      {!!uploading && (
        <p className="field-hint">
          {t("Uploading photo…", "Memuat naik gambar…")}
        </p>
      )}
      {!!preview && (
        // A local preview of the photo that was just uploaded.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview}
          alt={t("Selected trip photo", "Gambar perjalanan dipilih")}
        />
      )}
      <FormError message={error} />
    </div>
  );
};

/**
 * Thumbnail of a stored trip photo; opens larger on click. Signed URLs are short-lived.
 */
export const TripPhoto = ({
  path,
  lang,
}: {
  readonly path: string;
  readonly lang: Lang;
}) => {
  const t = (en: string, ms: string) => tr(lang, en, ms);
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let isActive = true;
    fetch(`/api/trip-photos?path=${encodeURIComponent(path)}`, {
      cache: "no-store",
    })
      .then((res) =>
        res.ok
          ? res.json()
          : Promise.reject(new Error("The photo is not available."))
      )
      .then((data) => isActive && setUrl(data.url))
      .catch(() => isActive && setFailed(true));
    return () => {
      isActive = false;
    };
  }, [path]);
  if (failed) {
    return (
      <span className="text-muted-foreground">{t("Unavailable", "Tiada")}</span>
    );
  }
  if (!url) {
    return <span className="text-muted-foreground">…</span>;
  }
  const alt = t("Trip photo", "Gambar perjalanan");
  return (
    <>
      <button
        type="button"
        className="trip-photo-thumb"
        onClick={() => setOpen(true)}
      >
        {/* Signed storage URL; next/image cannot optimize it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={alt} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{alt}</DialogTitle>
            <DialogDescription className="sr-only">{alt}</DialogDescription>
          </DialogHeader>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="trip-photo-full" src={url} alt={alt} />
        </DialogContent>
      </Dialog>
    </>
  );
};
