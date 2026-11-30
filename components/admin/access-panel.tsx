"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Row = {
  userId: string;
  email: string;
  active: boolean;
  credits: number;
  paperCount: number;
  latestTitle: string | null;
  latestStatus: string | null;
};

export function AccessPanel({ rows, selfId }: { rows: Row[]; selfId: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [query, setQuery] = useState("");
  const [creditEmail, setCreditEmail] = useState("");
  const [creditAmount, setCreditAmount] = useState("1");
  const [message, setMessage] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [pending, setPending] = useState(false);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => row.email.toLowerCase().includes(needle));
  }, [query, rows]);

  async function saveUnlimited(target: string, grant: boolean) {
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

  async function saveCredits(mode: "add" | "set") {
    const amount = Number(creditAmount);
    if (!Number.isInteger(amount) || amount < 0) {
      setMessage("Enter a whole number of credits.");
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: creditEmail, credits: amount, creditMode: mode }),
      });
      const data = (await res.json().catch(() => ({}))) as { found?: boolean; message?: string; credits?: number };
      if (!res.ok || data.found === false || typeof data.credits !== "number") {
        setBalance(null);
        setMessage(data.message ?? "No account for that email.");
        return;
      }
      setBalance(data.credits);
      setMessage(`Credits: ${data.credits}`);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-8">
      <p className="max-w-[640px] text-[16px] leading-[1.6] text-ds-muted">
        To reuse an account that already exists, grant unlimited or credits to that email here. This does not create an account.
      </p>
      <label className="mt-6 block text-[16px] text-ds-ink">
        Search email
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          type="search"
          className="mt-2 block w-full max-w-[320px] rounded-[8px] border border-ds-border bg-ds-surface px-3 py-2"
        />
      </label>
      <form
        className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void saveUnlimited(email, true);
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
      <form
        className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void saveCredits("add");
        }}
      >
        <label className="block text-[16px] text-ds-ink">
          Existing email
          <input
            value={creditEmail}
            onChange={(event) => setCreditEmail(event.target.value)}
            type="email"
            required
            className="mt-2 block w-[280px] rounded-[8px] border border-ds-border bg-ds-surface px-3 py-2"
          />
        </label>
        <label className="block text-[16px] text-ds-ink">
          Credits
          <input
            value={creditAmount}
            onChange={(event) => setCreditAmount(event.target.value)}
            type="number"
            min={0}
            step={1}
            required
            className="mt-2 block w-[120px] rounded-[8px] border border-ds-border bg-ds-surface px-3 py-2"
          />
        </label>
        <button type="submit" className="ds-btn-primary" disabled={pending}>
          Add credits
        </button>
        <button type="button" className="ds-btn-secondary" disabled={pending} onClick={() => void saveCredits("set")}>
          Set credits
        </button>
      </form>
      {message ? (
        <p className="mt-4 text-[16px] text-ds-ink" role="status">
          {message}
        </p>
      ) : null}
      {balance !== null ? <p className="sr-only">Balance {balance}</p> : null}
      <ul className="mt-8 divide-y divide-ds-border rounded-[10px] border border-ds-border bg-ds-surface">
        {shown.map((row) => (
          <li key={row.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
            <div>
              <p className="text-[16px] text-ds-ink">
                {row.email}
                {row.userId === selfId ? " (you)" : ""}
              </p>
              <p className="text-[13px] text-ds-muted">
                {row.active ? "On" : "Off"}
                {" · "}
                Credits: {row.credits}
                {" · "}
                {row.paperCount} {row.paperCount === 1 ? "paper" : "papers"}
              </p>
              {row.latestTitle ? (
                <p className="text-[13px] text-ds-muted">
                  {row.latestTitle}
                  {row.latestStatus ? ` · ${row.latestStatus}` : ""}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="ds-btn-secondary"
              disabled={pending}
              onClick={() => void saveUnlimited(row.email, !row.active)}
            >
              {row.active ? "Turn off" : "Turn on"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
