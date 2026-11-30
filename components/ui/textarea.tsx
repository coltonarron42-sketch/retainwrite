import * as React from "react";
import { cn } from "@/lib/utils";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    className={cn(
      "flex min-h-[120px] w-full rounded-[8px] border border-ds-border bg-ds-surface px-3 py-2 text-sm text-ds-ink caret-ds-ink placeholder:text-ds-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    ref={ref}
    {...props}
  />
));
Textarea.displayName = "Textarea";
