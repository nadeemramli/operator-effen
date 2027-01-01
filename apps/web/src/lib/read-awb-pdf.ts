import {
  mergeOcrText,
  needsOcr,
  pageLimit,
  pagesNeedingAwbOcr,
} from "./awb-import";
import { errorMessage } from "./error-message.ts";
import type { ParsedPage } from "./awb-import";

export const readAwbPdf = async (
  file: File,
  fileId: string,
  progress: (page: number, total: number, ocr: boolean) => void,
  signal: AbortSignal,
  forceOcr = false,
  /**
   * Pages already read from earlier files of the same upload.
   */
  pagesBefore = 0
) => {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });
  const doc = await task.promise;
  let worker:
    Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | undefined;
  const abort = () => {
    void worker?.terminate();
    void task.destroy();
  };
  signal.addEventListener("abort", abort, { once: true });
  const pages: ParsedPage[] = [];
  const ocr = async (
    page: Awaited<ReturnType<typeof doc.getPage>>
  ): Promise<string> => {
    if (!worker) {
      const { createWorker } = await import("tesseract.js");
      worker = await createWorker("eng", 1, {
        workerPath: "/vendor/ocr/worker.min.js",
        corePath: "/vendor/ocr",
        langPath: "/vendor/ocr",
        workerBlobURL: false,
        cacheMethod: "none",
      });
    }
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(
      2.5,
      Math.sqrt(5_000_000 / (base.width * base.height))
    );
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    try {
      await page.render({ canvas, viewport }).promise;
      return (await worker.recognize(canvas)).data.text;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  };
  try {
    // Checked before any page is read, so an oversized upload fails in seconds, not after OCR.
    if (pagesBefore + doc.numPages > pageLimit) {
      throw new Error(
        `Use up to ${pageLimit} PDF pages per upload: ${file.name} has ${doc.numPages} pages${
          pagesBefore ? ` and ${pagesBefore} are already chosen.` : "."
        } Split the labels into two uploads.`
      );
    }
    for (let i = 1; i <= doc.numPages; i += 1) {
      signal.throwIfAborted();
      progress(i, doc.numPages, false);
      try {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const items = content.items.filter(
          (v): v is import("pdfjs-dist/types/src/display/api").TextItem =>
            "str" in v
        );
        const grouped: { y: number; items: typeof items }[] = [];
        for (const item of items) {
          const y = item.transform[5];
          let line = grouped.find((l) => Math.abs(l.y - y) < 3);
          if (!line) {
            line = { y, items: [] };
            grouped.push(line);
          }
          line.items.push(item);
        }
        let text = grouped
          .toSorted((a, b) => b.y - a.y)
          .map((l) =>
            l.items
              .toSorted((a, b) => a.transform[4] - b.transform[4])
              .map((x) => x.str)
              .join(" ")
          )
          .join("\n");
        let method: "text" | "ocr" = "text";
        // OCR whenever the text layer yields no AWB and no order reference.
        if (needsOcr(text, forceOcr)) {
          method = "ocr";
          progress(i, doc.numPages, true);
          text = await ocr(page);
        }
        pages.push({ file: fileId, page: i, text, method });
        page.cleanup();
      } catch (error) {
        signal.throwIfAborted();
        pages.push({
          file: fileId,
          page: i,
          text: "",
          method: "text",
          error: "Page could not be read; review original PDF",
        });
        if (/password/iu.test(errorMessage(error, ""))) {
          throw error;
        }
      }
    }
    // Second pass: a page with an order reference whose tracking number is nowhere in the
    // text layer (an image label) is read by OCR, keeping its text for the order and products.
    for (const n of pagesNeedingAwbOcr(pages)) {
      signal.throwIfAborted();
      progress(n, doc.numPages, true);
      const entry = pages.find((p) => p.page === n)!;
      try {
        const page = await doc.getPage(n);
        const merged = mergeOcrText(entry.text, await ocr(page));
        page.cleanup();
        if (merged !== entry.text) {
          entry.text = merged;
          entry.method = "ocr";
        }
      } catch {
        // Keep the text-layer reading; the label stays in review without an AWB.
        signal.throwIfAborted();
      }
    }
    return { pages, pageCount: doc.numPages };
  } finally {
    signal.removeEventListener("abort", abort);
    await worker?.terminate();
    await task.destroy();
  }
};
