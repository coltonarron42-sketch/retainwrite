"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Row = { userId: string; email: string; active: boolean };

export function AccessPanel({ rows, selfId }: { rows: Row[]; selfId: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(target: string, grant: boolean) {
    setPending(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: target, grant }),
      });
      const data = (await res.json().catch(() => ({}))) as { found?: boolean; message?: string };
      if (!res.ok || data.found === false) {
        setMessage(data.message ?? "No account for that email.");
        return;
      }
      setEmail("");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-8">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save(email, true);
        }}
      >
        <label className="block text-[16px] text-ds-ink">
          Email
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            required
            className="mt-2 block w-[280px] rounded-[8px] border border-ds-border bg-ds-surface px-3 py-2"
          />
        </label>
        <button type="submit" className="ds-btn-primary" disabled={pending}>
          Turn on
        </button>
      </form>
      {message ? (
        <p className="mt-4 text-[16px] text-ds-ink" role="status">
          {message}
        </p>
      ) : null}
      <ul className="mt-8 divide-y divide-ds-border rounded-[10px] border border-ds-border bg-ds-surface">
        {rows.map((row) => (
          <li key={row.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
            <div>
              <p className="text-[16px] text-ds-ink">
                {row.email}
                {row.userId === selfId ? " (you)" : ""}
              </p>
              <p className="text-[13px] text-ds-muted">{row.active ? "On" : "Off"}</p>
            </div>
            <button
              type="button"
              className="ds-btn-secondary"
              disabled={pending}
              onClick={() => void save(row.email, !row.active)}
            >
              {row.active ? "Turn off" : "Turn on"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
