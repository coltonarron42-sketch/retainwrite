import Link from "next/link";

// Colton, Nov 24 12:18 AM: no public stage count; the method is the light "how".
const STAGES = [
  { n: "", title: "Start with the assignment", copy: "Pau reads the prompt with you and shows a clear summary before coaching begins." },
  { n: "", title: "See the roadmap", copy: "The sections, in order, with the job of each one from the assignment." },
  { n: "", title: "One section at a time", copy: "A short lesson, your idea or a few leads, a lock, and a light note. Skip or come back whenever." },
  { n: "", title: "Draft from those ideas", copy: "You write the paper from the ideas you locked. The coach stays with the section you're on." },
];

export function HowItWorks() {
  return (
    <section className="border-t border-rw-ink/10 bg-rw-paper px-5 py-20 md:px-8 md:py-28">
      <div className="mx-auto max-w-6xl">
        <h2 className="font-display text-3xl text-rw-ink md:text-4xl">
          How it works
        </h2>
        <p className="mt-3 max-w-2xl text-rw-ink/65">
          One section at a time. The coach teaches; you build a paper you understand.
        </p>
        <ol className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {STAGES.map((stage) => (
            <li key={stage.n} className="border-t border-rw-ink/15 pt-4">
              <p className="font-mono text-xs tracking-widest text-rw-teal">
                {stage.n}
              </p>
              <h3 className="mt-2 text-lg font-semibold text-rw-ink">
                {stage.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-rw-ink/65">
                {stage.copy}
              </p>
            </li>
          ))}
        </ol>
        <p className="mt-14 max-w-2xl text-base text-rw-ink/70">
          Your first paper is free, no card needed. After that, pay per paper or
          grab a 3-pack to save. Want to listen to your sources instead of
          rereading them? Add audio for $1.99, or get it included with any pack.
        </p>
        <Link
          href="/pricing"
          className="mt-4 inline-block text-sm font-semibold text-rw-teal underline-offset-4 hover:underline"
        >
          Pay per paper. No subscription. →
        </Link>
      </div>
    </section>
  );
}
