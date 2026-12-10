"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AudioLines, Keyboard, Mic, MicOff, X } from "lucide-react";
import { PauFace } from "@/components/stages/stage1/pau-presence";
import type { RealtimeCall } from "@/components/stages/loop/realtime-voice";
import { cn } from "@/lib/utils";

function liveYouLine(rows: RealtimeCall["live"]): string {
  const row = [...rows].reverse().find((r) => r.who === "you" && !r.saved && r.text.trim());
  return row?.text ?? "";
}

function livePauLine(rows: RealtimeCall["live"]): string {
  const row = [...rows].reverse().find((r) => r.who === "pau" && !r.saved && r.text.trim());
  return row?.text ?? "";
}

/** Full-screen “Talking with Pau” call UI (design v3 / v5). */
export function VoiceCallOverlay({
  call,
  title,
  subtitle,
  flowSentence,
  onEnd,
  onType,
}: {
  call: RealtimeCall;
  title: string;
  subtitle: string;
  /** Flow-check call: the sentence under discussion (v5). */
  flowSentence?: string | null;
  onEnd: () => void;
  onType: () => void;
}) {
  if (!call.on) return null;
  const you = liveYouLine(call.live);
  const pau = livePauLine(call.live);
  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-[#0d2818] text-white"
      data-voice-call-overlay
      data-talking-with-pau
      role="dialog"
      aria-modal
      aria-label={title}
    >
      <header className="flex items-start gap-3 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <button
          type="button"
          className="ds-focus mt-1 flex h-11 w-11 items-center justify-center rounded-full text-white/80 hover:bg-white/10"
          aria-label="Minimize call"
          onClick={onEnd}
        >
          <span aria-hidden className="text-xl leading-none">
            ⌄
          </span>
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="font-ds-sans text-lg font-semibold">{title}</p>
          <p className="font-ds-sans text-sm text-white/65">{subtitle}</p>
        </div>
        <span className="w-11" aria-hidden />
      </header>

      <div className="flex flex-1 flex-col items-center justify-center gap-8 px-6 pb-4">
        <div className="relative flex h-36 w-36 items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-[#1a4d32]/40 motion-safe:animate-pulse" aria-hidden />
          <span className="absolute inset-3 rounded-full bg-[#1a4d32]/55" aria-hidden />
          <PauFace alive className="relative z-10 h-24 w-24 shadow-lg" />
        </div>

        <div className="w-full max-w-md space-y-5 font-ds-serif text-[17px] leading-[1.55]">
          {flowSentence ? (
            <p className="border-l-4 border-amber-400/90 pl-3 text-white/95" data-flow-check-sentence>
              {flowSentence}
            </p>
          ) : null}
          {pau ? (
            <TranscriptBlock type="pau" label="Pau" text={pau} />
          ) : null}
          {you ? (
            <div data-live-you>
              <TranscriptBlock type="you" label="You" text={you} />
              <WaveBars active={call.phase === "listening"} />
            </div>
          ) : call.phase === "listening" ? (
            <WaveBars active />
          ) : null}
        </div>
      </div>

      <div className="flex items-end justify-center gap-10 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
        <RoundControl
          label="Mute"
          pressed={call.muted}
          onClick={call.toggleMute}
          icon={call.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          data-mic-mute
        />
        <RoundControl
          label="Type"
          onClick={onType}
          icon={<Keyboard className="h-5 w-5" />}
          data-voice-call-type
        />
        <RoundControl
          label="End"
          large
          onClick={onEnd}
          icon={<X className="h-6 w-6 text-[#0d2818]" />}
          className="bg-white text-[#0d2818]"
          data-voice-call-end
        />
      </div>
    </div>
  );
}

function TranscriptBlock({ type, label, text }: { type: "pau" | "you"; label: string; text: string }) {
  return (
    <div>
      <p className="mb-1 font-ds-sans text-[11px] font-semibold uppercase tracking-wider text-amber-300/90">{label}</p>
      <p className={cn(type === "pau" ? "text-white" : "text-amber-50")}>{text}</p>
    </div>
  );
}

function WaveBars({ active }: { active?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("mt-2 flex h-6 items-end gap-1", active ? "opacity-100" : "opacity-40")}
      data-voice-wave-bars
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className="block w-1 rounded-full bg-amber-300 motion-safe:animate-pulse"
          style={{ height: `${10 + (i % 3) * 6}px`, animationDelay: `${i * 80}ms` }}
        />
      ))}
    </span>
  );
}

function RoundControl({
  label,
  onClick,
  icon,
  pressed,
  large,
  className,
  ...rest
}: {
  label: string;
  onClick: () => void;
  icon: ReactNode;
  pressed?: boolean;
  large?: boolean;
  className?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <ControlStack>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={cn(
          "ds-focus flex items-center justify-center rounded-full transition-colors",
          large ? "h-16 w-16" : "h-12 w-12 bg-white/15 text-white hover:bg-white/25",
          pressed && !large ? "bg-white/30" : "",
          className,
        )}
        {...rest}
      >
        {icon}
      </button>
      <span className="mt-2 block text-center font-ds-sans text-xs text-white/75">{label}</span>
    </ControlStack>
  );
}

function ControlStack({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col items-center">{children}</div>;
}

/** Dark wave button beside Send (starts a call; End is on the overlay). */
export function MainChatVoiceWaveButton({ call, disabled }: { call: RealtimeCall; disabled?: boolean }) {
  if (call.on) return null;
  return (
    <button
      type="button"
      data-main-chat-voice-call
      aria-label="Talk with Pau"
      disabled={disabled}
      className="ds-focus flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#0d2818] text-white shadow-ds-button transition-opacity hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
      onClick={() => call.start()}
    >
      <AudioLines aria-hidden className="h-5 w-5" />
    </button>
  );
}