// SOP: coaching only, never generate submission text

/** Raw PDF byte cap before base64 (Vercel ~4.5 MB body limit). */
export const INTAKE_SOURCE_PDF_MAX_BYTES = 3 * 1024 * 1024;

/** Base64 string cap (~4/3 × 3 MB) for JSON upload bodies. */
export const INTAKE_SOURCE_PDF_BASE64_MAX_CHARS = 4_200_000;

export const INTAKE_SOURCE_PDF_TOO_LARGE_LINE =
  "That PDF is too big to upload here. Try a smaller file or just the pages you need.";