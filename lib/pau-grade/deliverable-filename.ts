// SOP: coaching only, never generate submission text

import { exportFilename } from "@/lib/papers/student-paper";

export function handGradedExportFilename(title: string, format: "pdf" | "docx"): string {
  const base = exportFilename(title, format).replace(/\.(pdf|docx)$/i, "");
  return `${base}-hand-graded.${format}`;
}