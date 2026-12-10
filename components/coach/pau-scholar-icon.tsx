"use client";

import { cn } from "@/lib/utils";

/** 4b Scholar: squared oversized nerd glasses + green mortarboard (design sheet). */
export type PauScholarState = "idle" | "think" | "listen";

export function PauScholarIcon({
  size = 26,
  className,
  state = "idle",
  face = "dark",
  title = "Pau",
}: {
  size?: number;
  className?: string;
  state?: PauScholarState;
  /** Face fill on light backgrounds. */
  face?: "dark" | "light";
  title?: string;
}) {
  const head = face === "light" ? "#E7F1E5" : "#0F2414";
  const pupilL = state === "think" ? { cx: 18.1, cy: 27.7 } : { cx: 15.5, cy: 30.5 };
  const pupilR = state === "think" ? { cx: 35.1, cy: 27.7 } : { cx: 32.5, cy: 30.5 };
  const highlightL = state === "think" ? { cx: 19.2592, cy: 26.5408 } : { cx: 16.6592, cy: 29.3408 };
  const highlightR = state === "think" ? { cx: 36.2592, cy: 26.5408 } : { cx: 33.6592, cy: 29.3408 };
  return (
    <svg
      className={cn("inline-block shrink-0", className)}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-label={title}
      role="img"
      data-pau-scholar-icon
      data-pau-scholar-state={state}
    >
      <rect x="6" y="14" width="36" height="31" rx="11" fill={head} />
      <path d="M24 2.5 46 10.5 24 18.5 2 10.5z" fill="#0B6909" />
      <path d="M40 12v8.5" stroke="#FEC100" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="40" cy="22" r="2" fill="#FEC100" />
      <path
        d="M6.6000000000000005 27.5H1.6M41.4 27.5H46.4"
        stroke="#0F2414"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <rect x="6.4" y="22.3" width="18.2" height="16.4" rx="5.6" fill="#F1F5F1" />
      <rect x="23.4" y="22.3" width="18.2" height="16.4" rx="5.6" fill="#F1F5F1" />
      {state === "listen" ? (
        <>
          <path
            d="M11.100000000000001 33.1q4.399999999999999 -3.9599999999999986 8.799999999999997 0"
            fill="none"
            stroke="#0F2414"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path
            d="M28.1 33.1q4.399999999999999 -3.9599999999999986 8.799999999999997 0"
            fill="none"
            stroke="#0F2414"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <circle cx={pupilL.cx} cy={pupilL.cy} r="3.22" fill="#0F2414" />
          <circle cx={highlightL.cx} cy={highlightL.cy} r="1.0948" fill="#FFFFFF" />
          <circle cx={pupilR.cx} cy={pupilR.cy} r="3.22" fill="#0F2414" />
          <circle cx={highlightR.cx} cy={highlightR.cy} r="1.0948" fill="#FFFFFF" />
        </>
      )}
      <rect x="6.4" y="22.3" width="18.2" height="16.4" rx="5.6" fill="none" stroke="#0F2414" strokeWidth="2.4" />
      <rect x="23.4" y="22.3" width="18.2" height="16.4" rx="5.6" fill="none" stroke="#0F2414" strokeWidth="2.4" />
    </svg>
  );
}