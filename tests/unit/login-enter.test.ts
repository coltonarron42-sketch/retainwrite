// @vitest-environment jsdom
/**
 * QA: the login form must submit when Enter is pressed in the email or password
 * field, the same as clicking Log in. Enter must not start the demo session.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LoginForm } from "@/components/auth/login-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { signInAction, startDemoSessionAction } = vi.hoisted(() => ({
  signInAction: vi.fn(async (_prev: unknown, _formData: FormData) => ({})),
  startDemoSessionAction: vi.fn(async (_prev: unknown, _formData: FormData) => ({})),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children),
}));

vi.mock("@/app/auth/actions", () => ({
  signInAction,
  startDemoSessionAction,
}));

describe("login submits on Enter", () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    signInAction.mockClear();
    startDemoSessionAction.mockClear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  async function typeAndEnter(field: "email" | "password") {
    await act(async () => {
      root.render(createElement(LoginForm, { defaultEmail: "student@example.com" }));
    });
    const email = host.querySelector<HTMLInputElement>('input[name="email"]')!;
    const password = host.querySelector<HTMLInputElement>('input[name="password"]')!;
    email.value = "student@example.com";
    password.value = "correct horse";
    const input = field === "email" ? email : password;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
  }

  it("Enter in the password field signs in and does not open the demo", async () => {
    await typeAndEnter("password");
    expect(signInAction).toHaveBeenCalledTimes(1);
    const formData = signInAction.mock.calls[0]![1];
    expect(formData.get("email")).toBe("student@example.com");
    expect(formData.get("password")).toBe("correct horse");
    expect(startDemoSessionAction).not.toHaveBeenCalled();
  });

  it("Enter in the email field signs in the same way", async () => {
    await typeAndEnter("email");
    expect(signInAction).toHaveBeenCalledTimes(1);
    expect(startDemoSessionAction).not.toHaveBeenCalled();
  });

  it("keeps the email and clears only the password after a failed login", async () => {
    const message = "Incorrect email or password. Use Forgot password to set a new one.";
    signInAction.mockImplementation(async () => ({ error: message }));
    await act(async () => {
      root.render(createElement(LoginForm));
    });
    const email = host.querySelector<HTMLInputElement>('input[name="email"]')!;
    const password = host.querySelector<HTMLInputElement>('input[name="password"]')!;
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      value.call(email, "student@example.com");
      email.dispatchEvent(new Event("input", { bubbles: true }));
      value.call(password, "wrong-password");
      password.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      email.form?.requestSubmit();
    });
    const emailAfter = host.querySelector<HTMLInputElement>('input[name="email"]')!;
    const passwordAfter = host.querySelector<HTMLInputElement>('input[name="password"]')!;
    expect(emailAfter.value).toBe("student@example.com");
    expect(passwordAfter.value).toBe("");
    expect(host.textContent).toContain(message);
    expect(startDemoSessionAction).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(host.querySelector('input[name="password"]'));
  });

  it("clears the error while the next sign-in is in progress and focuses the password", async () => {
    const message = "Incorrect email or password. Use Forgot password to set a new one.";
    let release: (value: { error: string }) => void = () => undefined;
    let calls = 0;
    signInAction.mockImplementation(
      () =>
        new Promise((resolve) => {
          calls += 1;
          if (calls === 1) resolve({ error: message });
          else release = resolve;
        }),
    );
    await act(async () => {
      root.render(createElement(LoginForm, { defaultEmail: "student@example.com" }));
    });
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const firstPassword = host.querySelector<HTMLInputElement>('input[name="password"]')!;
    await act(async () => {
      value.call(firstPassword, "wrong-password");
      firstPassword.form?.requestSubmit();
    });
    expect(host.textContent).toContain(message);
    const password = host.querySelector<HTMLInputElement>('input[name="password"]')!;
    expect(document.activeElement).toBe(password);
    await act(async () => {
      value.call(password, "next-try");
      password.form?.requestSubmit();
    });
    expect(host.textContent).not.toContain(message);
    expect(host.textContent).toContain("Signing in…");
    await act(async () => {
      release({ error: message });
    });
    expect(host.textContent).toContain(message);
    expect(document.activeElement).toBe(host.querySelector('input[name="password"]'));
  });
});
