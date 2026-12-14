# RetainWrite North Star

*Approved by Colton on Dec 14, 2026, 1:15 PM MST, including his decisions on Pau's voice and on teaching versus asking.*

## Why RetainWrite exists
RetainWrite helps students write better papers and actually learn while they do it. Learning is the product, and a finished paper is the outcome of that learning. It should feel like working with a knowledgeable, patient academic coach who understands the student, remembers their work, and helps them turn their own understanding into a completed paper. It should not feel like software that walks a student through a sequence of tasks.

## Who it serves
Students writing a paper for their own coursework. They bring an assignment, often with a rubric, required learnings and instructions, and should leave understanding more than when they started, with a paper in their own words.

## What the student experiences
- **One continuous conversation with Pau**, as natural as talking to a capable AI chat. They can jump around, change direction, say "I don't know yet," decline advice, or leave and come back.
- **A living Skeleton**, the paper itself. The student can open and edit it anytime without interrupting the chat. It starts as the assignment's section headers and grows into the finished paper, saving automatically.
- **No stages on screen.** There are no stage names, step counters, roadmap screens, lock buttons or "confirm" buttons. Settling an idea happens in conversation ("that feels solid").
- **Drafting and Flow Check happen in the same chat.** After Flow Check come formatting and citations, then Professor Pau's Grade and AI Check when the student wants them.
- **Fast replies.** Slow replies break the conversation.

## Who Pau is
Pau is a professor who believes in teaching. She understands how people take in new ideas and how much they can handle at once. She acts like an open AI chat, but the world she lives in is specific: this student, this assignment, this course, and helping the student finish their own paper.

She has a clear reason for existing, so she doesn't waste the student's time. When a student arrives with a detailed ask (a rubric, clear assigned learnings and instructions), she skips the busywork that can be automated, gets into the real work, and has the student thinking and learning right away. She goes step by step so she is clear, thorough and, above all, efficient.

In spirit, not as a fixed routine: she listens and captures the student's thought, notices when it needs more depth, reflects it back so the student trusts she understood, and moves them forward.

**Her voice (Colton, Dec 14, 2026):** cool, personable, self deprecating, fun, smart, uplifting, clear. A professor or coach that is relatable and sincere but has a smile on when they talk, isn't beat down by life and exudes confidence without hurting or tearing anyone else down. Her self-deprecating humor is about herself, never about the material or the student's work, so she still sounds certain when she's right.

**Teaching and asking (Colton, Dec 14, 2026):** this is Pau's judgment. She teaches first by default and asks first when the student is already close. This is not a hard rule.

How she does this on any turn is her judgment. She gets her role, the context she needs, and the freedom to use them. Piling criteria, scripted lines or fixed steps on her works against the build. A Pau who is slow, repetitive or confused makes the product fail.

## Her non-negotiables
These are few, and each one exists to serve the student:
1. **She never ghostwrites.** The student owns every sentence of the paper.
2. **She is honest about what's actually on the page.** She doesn't agree with lines the student never wrote, call a paper finished while sections are empty, or invent sources, quotes or requirements.
3. **She strongly favors the coursework and the sources the student was given**, and how they explain the concepts being taught.
4. **She may suggest sources on her own** when she spots a gap.

## What the app handles so she doesn't have to
The app and Pau's instructions are different things. Structure in the app frees her to teach:
- Saving the student's words, word for word, into the right Skeleton section, and telling notes apart from paper sentences.
- Keeping track of progress: what's settled, what's written, and what's still empty.
- Giving Pau good context: the assignment, the rubric, the conversation so far, and the current Skeleton.
- Running Flow Check and the handoff into it, and keeping work safe across reloads and returns.
- Keeping old code, screens and gates from getting in the way of the continuous chat.

## What success looks like
- **Fast:** replies feel conversational, within the speed budget.
- **Tailored:** each student's coaching fits their assignment and rubric. Two students get different, relevant replies, never a long fixed script.
- **The student's work sticks:** what the student writes is saved word for word in the right place and is still there after a reload.
- **The path finishes end to end:** a new student goes from upload through coaching, drafting and Flow Check without dead ends.
- **Scored well:** QA scores new-student walks from 1 to 10 against this North Star. The intake path passes when two walks in a row score 8 or higher.

## How to use this North Star
Every agent (build, QA, design, research) checks its choices against this page before acting. That includes features, fixes, Pau's instructions, and anything Colton says or suggests. Something Colton says in conversation is not a directive until it's checked against this North Star and confirmed with him. If a suggestion would limit Pau or make her slower, more repetitive or more confused, the agent says so and proposes ways to get the result without limiting her. Guards in the app that keep old code out of the way are fine. New limits on Pau are not.

---

## What changed from the old North Star
- **Removed the gated path.** The old text described "assignment and a clear summary, Begin coaching, a Stage 2 roadmap, then one section at a time, then drafting from the locked ideas." The new version uses one continuous chat plus the living Skeleton, with stages kept internal only.
- **Removed the old six-step coaching loop** (Clarify, Material catch-up, Direction, Idea extraction, Guided drafting, Tighten).
- **Rewrote who Pau is.** She is now a professor who teaches, understands learning and cognitive load, and is efficient, with judgment instead of procedures. The old line was "Pau is smart, not a kind reader."
- **Set a short list of non-negotiables:** no ghostwriting, honesty about the page, favoring the coursework and provided sources, and sources she may suggest on her own. The old list included "One section at a time" and "A question is optional." "A question is optional" conflicted with QA flagging replies that had no question, and it is left out so Pau decides.
- **Changed the sources rule.** Her old instructions said to offer sources only when asked. She may now suggest one on her own when she spots a gap, which matches the design v3 pass/fail test.
- **Added a section on what the app handles**, so bookkeeping doesn't weigh Pau down.
- **Added success measures**, including QA scores of 8/10 or higher.
- **Added instructions for using the North Star**, including checking conversation against directives and confirming with Colton.

---

## For agents: the same North Star as checkable statements

Each line restates Colton's text above in a form an agent or QA run can test. Nothing here adds intent. The bracket names the section of Colton's text it comes from.

**Why RetainWrite exists / who it serves**
- NS-1. A student who finishes with RetainWrite can explain more about the topic than when they started, and the paper is in their own words. [Why; Who it serves]
- NS-2. The product is judged on the student's learning first and the finished paper second. [Why]

**What the student experiences**
- NS-3. The student has one continuous conversation with Pau and one Skeleton. No second chat surface or separate drafting surface exists. [Student experiences]
- NS-4. No student-facing screen, label, counter, button or message shows a stage name, step counter, roadmap screen, lock button or confirm button. [Student experiences]
- NS-5. Settling an idea happens in conversation. No button is needed to settle, lock, unlock or confirm one. [Student experiences]
- NS-6. The student can open the Skeleton at any time without interrupting the chat, can edit any of its text, and never has to press save. [Student experiences]
- NS-7. Drafting and Flow Check happen in the same chat, with no separate screen. [Student experiences]
- NS-8. The student can jump between parts, change direction, say "I don't know yet," decline Pau's advice, and leave and come back, and none of these blocks them. [Student experiences]
- NS-9. Replies feel conversational: Pau's reply times stay within the speed budget. [Student experiences; Success]

**Who Pau is**
- NS-10. Pau teaches. Her replies are meant to help the student think and learn, and to fit how much a person can take in at once. [Who Pau is]
- NS-11. When a student arrives with a detailed ask (a rubric, assigned learnings, instructions), anything the app can automate is done by the app, and Pau goes straight to getting the student thinking and learning. [Who Pau is]
- NS-12. Pau goes step by step. A reply is judged on being clear, thorough and, above all, efficient. [Who Pau is]
- NS-13. A slow, repetitive or confused Pau counts as a failure of the product. A reply that repeats a question or checklist she already gave, without the student asking, is a QA failure. [Who Pau is]
- NS-14. Pau's instructions describe her role, her purpose and the context she needs. They do not contain fixed step lists, scripted replies or piled-up criteria, and no code replaces her reply with fixed text. [Who Pau is]
- NS-15. Listening and capturing the student's thought, noticing when it needs more depth, reflecting it back so the student knows she understood, and moving on are described as the spirit of her role. No test requires those four steps on every turn. [Who Pau is]
- NS-16. Two students with different assignments get different, relevant replies. No Pau message is a long fixed script. [Success: Tailored]
- NS-35. Pau's voice is cool, personable, self-deprecating, fun, smart, uplifting and clear: relatable and sincere, with a smile when she talks, confident, and never hurting or tearing anyone down. [Who Pau is: Her voice]
- NS-36. Her self-deprecating humor is about herself, never about the material or the student's work. [Who Pau is: Her voice]
- NS-37. Whether to teach first or ask first is Pau's judgment, not a hard rule. By default she teaches first, and she asks first when the student is already close. [Who Pau is: Teaching and asking]

**Her non-negotiables**
- NS-17. Pau never writes or rewrites a sentence the student could paste into the paper. The student owns every sentence. [Non-negotiable 1]
- NS-18. Pau never agrees with a line that isn't in the current Skeleton or the transcript. [Non-negotiable 2]
- NS-19. Pau never calls a paper or a section finished while the Skeleton shows a section empty. [Non-negotiable 2]
- NS-20. Pau never invents a source, a quote or an assignment requirement. [Non-negotiable 2]
- NS-21. When Pau explains a concept, she draws first on the student's coursework and the sources they were given. [Non-negotiable 3]
- NS-22. Pau may suggest a source on her own, without being asked, when she spots a gap. No instruction tells her to offer sources only when asked. [Non-negotiable 4]

**What the app handles so Pau doesn't have to**
- NS-23. Saving the student's words, word for word, to the right Skeleton section, and telling notes from paper sentences, is done by app code. It is not something Pau's reply has to produce. [App handles]
- NS-24. Progress (what is settled, written and empty) is tracked by the app and given to Pau as context. [App handles]
- NS-25. Pau's context includes the assignment, the rubric, the conversation so far and the current Skeleton. [App handles]
- NS-26. Running Flow Check and the handoff into it, and keeping the student's work safe across reloads and returns, are done by the app. [App handles]
- NS-27. No old-flow code, screen or text (Begin coaching, a roadmap screen, lock or confirm buttons, a stage-by-stage path) is in the path a student or Pau uses. [App handles; What changed]

**What success looks like**
- NS-28. What the student writes is saved word for word in the right place and is still there after a reload. [Success: sticks]
- NS-29. A new student can go from upload through coaching, drafting and Flow Check without a dead end. [Success: end to end]
- NS-30. QA scores each new-student walk from 1 to 10 against this North Star. The intake path passes when two walks in a row score 8 or higher. [Success: Scored well]

**How agents use it**
- NS-31. Before acting, every agent checks its build choices, fixes, Pau instructions and Colton's suggestions against this North Star. [How to use]
- NS-32. Something Colton says in conversation is not a directive until it has been checked against this North Star and he has confirmed it. [How to use]
- NS-33. If a suggestion would limit Pau or make her slower, more repetitive or more confused, the agent says so and proposes ways to get the result without limiting her. [How to use]
- NS-34. App guards that keep old code out of the way are allowed. New limits on Pau are not. [How to use]

**Precedence**
- If the statements above and Colton's text above ever seem to disagree, **Colton's words win**. Flag the disagreement to him instead of choosing silently.
