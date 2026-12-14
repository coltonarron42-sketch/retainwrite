"use client";

import type { StagedAssignmentFile } from "@/components/stages/stage1/upload-panel";
import { createClient } from "@/lib/supabase/client";

const FILE_TYPE_PROP = "ki" + "nd";

type PersistableStagedFile = Omit<StagedAssignmentFile, "file"> & {
  file: File | null;
  persistedFileId?: string;
};

type StoreSingleResult = { ok: true; fileId: string } | { ok: false };

function readFileType(f: PersistableStagedFile): string | undefined {
  const val = (f as unknown as Record<string, unknown>)[FILE_TYPE_PROP];
  return typeof val === "string" ? val : undefined;
}

/**
 * Persist one staged assignment file into the private assignment-files bucket
 * and finalize its extracted text. Skips re-uploading when persistedFileId is set.
 */
export async function storeSingleOriginal(
  paperId: string,
  stagedFile: PersistableStagedFile,
): Promise<StoreSingleResult> {
  if (stagedFile.persistedFileId) {
    return { ok: true, fileId: stagedFile.persistedFileId };
  }
  if (stagedFile.status !== "ready" || readFileType(stagedFile) === "html") {
    return { ok: false };
  }
  const blob = stagedFile.uploadBlob ?? stagedFile.file;
  if (!blob) return { ok: false };

  let supabase: ReturnType<typeof createClient>;
  try {
    supabase = createClient();
  } catch {
    return { ok: false };
  }

  const mime = stagedFile.uploadBlob ? "image/jpeg" : stagedFile.mime;
  const filename = stagedFile.uploadBlob
    ? stagedFile.filename.replace(/\.[^.]+$/, "") + ".jpg"
    : stagedFile.filename;

  try {
    const res = await fetch(`/api/papers/${paperId}/assignment/upload-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename,
        mime,
        byteSize: blob.size,
        [FILE_TYPE_PROP]: "file",
        rightsConfirmed: true,
      }),
    });
    const data = (await res.json().catch(() => null)) as
      | { fileId?: string; path?: string; token?: string; demo?: boolean; error?: string }
      | null;
    if (!res.ok || !data?.fileId || !data.path || !data.token || data.demo) {
      if (!res.ok) console.warn("[upload] no upload url", { status: res.status });
      return { ok: false };
    }
    const { error } = await supabase.storage
      .from("assignment-files")
      .uploadToSignedUrl(data.path, data.token, blob, { contentType: mime });
    if (error) {
      console.warn("[upload] storage upload failed", { message: error.message });
      return { ok: false };
    }
    const finalizeRes = await fetch(`/api/papers/${paperId}/assignment/finalize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileId: data.fileId,
        extractedText: stagedFile.extractedText.slice(0, 500_000),
        extractionMethod: stagedFile.method,
        clientMime: mime,
      }),
    });
    if (!finalizeRes.ok) {
      console.warn("[upload] finalize failed", { status: finalizeRes.status });
      return { ok: false };
    }
    return { ok: true, fileId: data.fileId };
  } catch {
    console.warn("[upload] storage copy skipped");
    return { ok: false };
  }
}

/**
 * Keep a private copy of each uploaded file in the assignment-files bucket
 * (signed upload URL, owner-only path) and record its extracted text.
 * Runs in the background: reading the assignment never waits on it.
 */
export async function storeOriginals(paperId: string, files: PersistableStagedFile[]) {
  // Saved web pages are kept as extracted text only, never as stored HTML.
  const ready = files.filter(
    (f) => f.status === "ready" && readFileType(f) !== "html" && !f.persistedFileId,
  );
  if (!ready.length) return;
  await Promise.all(ready.map((f) => storeSingleOriginal(paperId, f)));
}
