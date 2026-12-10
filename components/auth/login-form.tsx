"use client";

import { useActionState, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  signInAction,
  startDemoSessionAction,
  type AuthActionState,
} from "@/app/auth/actions";
import { authPathWithNext } from "@/lib/auth/site-url";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  dsBody,
  dsCaption,
  dsError,
  dsInput,
  dsLabel,
  dsLink,
  dsStatus,
} from "@/lib/ds/classes";

const initialState: AuthActionState = {};

/** Enter in the email or password field submits Log in, the same as the button. */
export function submitLoginOnEnter(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key !== "Enter" && event.key !== "NumpadEnter") return;
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.type === "hidden" || target.type === "checkbox" || target.type === "submit" || target.type === "button") return;
  event.preventDefault();
  event.currentTarget.requestSubmit();
}

type Props = {
  nextPath?: string;
  defaultEmail?: string;
};

export function LoginForm({ nextPath = "/app", defaultEmail = "" }: Props) {
  const signupHref = authPathWithNext("/signup", nextPath);
  const [email, setEmail] = useState(defaultEmail);
  const [passwordAttempt, setPasswordAttempt] = useState(0);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [signInState, signIn, signInPending] = useActionState(
    async (prev: AuthActionState, formData: FormData) => {
      const result = await signInAction(prev, formData);
      if (result.error) setPasswordAttempt((attempt) => attempt + 1);
      return result;
    },
    initialState,
  );
  const [demoState, startDemo, demoPending] = useActionState(
    startDemoSessionAction,
    initialState,
  );

  const error = signInPending ? null : (signInState.error ?? demoState.error);
  const notice = signInState.notice ?? demoState.notice;
  const pending = signInPending || demoPending;

  useEffect(() => {
    if (signInPending || !signInState.error) return;
    passwordRef.current?.focus();
  }, [signInPending, signInState.error, passwordAttempt]);

  return (
    <div className="space-y-4 md:space-y-6">
      <form action={signIn} className="space-y-4" onKeyDown={submitLoginOnEnter}>
        <input type="hidden" name="next" value={nextPath} />
        <div className="space-y-2">
          <Label className={dsLabel} htmlFor="email">
            Email
          </Label>
          <Input
            className={dsInput}
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label className={dsLabel} htmlFor="password">
            Password
          </Label>
          <Input
            key={passwordAttempt}
            ref={passwordRef}
            className={dsInput}
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
        {error ? (
          <p className={dsError} role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className={dsStatus} role="status">
            {notice}
          </p>
        ) : null}
        <button
          type="submit"
          className="ds-btn-primary w-full disabled:opacity-60"
          disabled={pending}
        >
          {signInPending ? "Signing in…" : "Log in"}
        </button>
        <p className="text-right text-[16px]">
          <Link href="/forgot-password" className={dsLink}>
            Forgot password?
          </Link>
        </p>
      </form>

      <div className="flex items-center gap-4 text-[13px] uppercase tracking-[0.08em] text-ds-muted">
        <span className="h-px flex-1 bg-ds-border" />
        or
        <span className="h-px flex-1 bg-ds-border" />
      </div>

      <form action={startDemo}>
        <input type="hidden" name="next" value={nextPath} />
        <input type="hidden" name="email" value="demo@retainwrite.com" />
        <button
          type="submit"
          className="ds-btn-secondary w-full disabled:opacity-60"
          disabled={pending}
        >
          {demoPending ? "Opening demo…" : "Continue in demo"}
        </button>
        <p className={`mt-2 text-center ${dsCaption}`}>
          Progress won&apos;t be saved. Create a free account to save and resume
          anytime.
        </p>
      </form>

      <p className={dsBody}>
        New here?{" "}
        <Link href={signupHref} className={dsLink}>
          Start free
        </Link>
      </p>
    </div>
  );
}
