# RetainWrite site look: visual spec for Paper Coach

Status: Colton approved this look ("I trust you … make a choice"), and Design made the choice. **This document is a spec only.** Design did not ship anything, edit the product repo, PLAN.md, .cursorrules, globals.css or main-snapshot, or message anyone. Implementing it is a separate step.

**What it replaces:** the **Editorial-Warm site look only** (cream, terracotta, Fraunces / Source Sans 3). Product behavior, rules, labels and copy do not change.

## 1. Must NOT change
- Product rules, flows, every UI label, and all copy. The live homepage copy is locked, word for word.
- Professor Pau PDF ink: red `#C62828` and blue `#1F4FA3`. Do not change these.
- The clean submission PDF in Tinos. Do not change it.
- Behavior rules stay as they are:
  - Status is always shown as an icon plus a word.
  - Pau's grade and the AI Check get no pass/fail colors.
  - Error red is used only for true failures.
  - Logic warnings use the accent for strong and warn-ink for moderate.
  - One primary CTA.
  - 48px buttons on an 8px grid.
- Never use the words "undetectable", "AI-proof" or "guaranteed" anywhere.

## 2. Locked tokens
| Role | Hex | Suggested token (name only, not applied) |
|---|---|---|
| Page | `#F5F5F1` | `--ds-page` |
| Surface | `#FFFFFF` | `--ds-surface` |
| Band / tiles | `#ECF3EA` | `--ds-band` (new) |
| Accent wash (selected) | `#E7F1E5` | `--p-accent-wash` |
| Ink | `#151915` | `--ds-ink` |
| Muted | `#464D46` | `--ds-muted` |
| Faint | `#566056` | `--ds-faint` |
| Border | `#DCDFD7` | `--ds-border` |
| Accent (CTA, links, active nav, focus ring, done progress) | `#0B6909` | `--ds-accent` |
| Accent pressed/hover | `#014501` | (new) |
| Success (teal, "Finished"; always icon + word) | `#0E6B6B` | `--ds-sage` → success |
| Warn fill (pencil yellow; fill/line only, never text on light) | `#FEC100` | `--ds-amber` → warn |
| Warn-ink (moderate logic warning text) | `#7A5600` | `--p-amber-ink` |
| Error (true failures only) | `#B42318` | `--ds-error` |
| Dark (Skeleton, dark bar) | `#0F2414` | `--ds-dark` (new) |
| Text on dark | `#F1F5F1` | (new) |
| Muted on dark | `#B5C9B8` | (new) |
| "Write" on dark (logo only) | `#8CD67C` | logo only |

These shapes come from the Study Hall direction: card radius 10, button radius 8, and almost no shadows.

## 3. Type
- **Headings:** Literata.
- **UI and body:** Atkinson Hyperlegible Next.
- Both are Google Fonts under the OFL. Mono stays JetBrains Mono.
- The logo is **not** set in a font. It is drawn paths only (see section 9). Do not retype "RetainWrite" in a font as the logo.

## 4. Logo and lockup rules
- **Header, footer, app and marketing:** use `RetainWrite-lockup-horizontal-light.svg`, the R plus the wordmark with **no underline**. "Retain" is `#151915` and "Write" is `#0B6909`.
- In the mockups it is 40px tall on desktop and 32px on mobile.
- The **wordmark/lockup always links to the homepage** (`/`).
- **Log out is always visible.** That doesn't change.
- **Underline lockups are alternates, not the system.** Don't use them in the header or the app.
- **Do not** add a square or tile behind the R, and don't add an eraser, wood, gloss, glow or shadow. Don't recolor, stretch or retype the logo.
- **Filled vs open in the mark.**
  - The pencil sweep, the second thin pencil line and the thin gaps on both sides of the yellow band are a **filled `#FFFFFF` shape** in every light and dark file. They are not holes, and they stay white on any background.
  - Only the R's letter counter (inside the bowl) is open, like the counters in the wordmark letters.
  - Don't knock the sweep out to the background color, and don't "optimize" it into a hole.
- The header lockup has a slightly wider gap between the tip and "Retain" than his underline drawing. That spacing is baked into the file, so use it as is.

## 5. Dark rules (on `#0F2414`)
- Use `RetainWrite-lockup-horizontal-dark.svg`. These colors are already in the file:
  - The R stays `#0B6909`.
  - The band stays `#FEC100`.
  - The tip is `#F1F5F1` (dark only).
  - "Retain" is `#FFFFFF`.
  - "Write" is `#8CD67C`.
- **Do not** use the `#8CD67C` R. It's an unchosen alternate, kept for reference only.
- The pencil sweep stays filled `#FFFFFF` on dark (16.37:1 against `#0F2414`).
- Keeping the R `#0B6909` on dark was a Design choice, made inside the look Colton asked Design to choose. He did not separately sign off on the contrast number.
- Honest status: the R's green body is still 2.37:1 against `#0F2414`, below 3:1 for non-text graphics. With the sweep filled white, the pencil now reads on dark: white sweep 16.37:1, yellow band 10.01:1, light tip 14.87:1. The R's outer edge and its open counter remain the dim part.
- If the dark R ever needs to read more strongly, raise it as a design question. Don't fix it quietly.

## 6. Favicon
- **64 and 32:** the R (`RetainWrite-favicon.svg`, and the PNGs `-64` and `-32`).
- **16:** a pixel-grid redraw (`RetainWrite-favicon-16.svg` / `.png`). The white sweep is dropped, and the yellow band and dark tip are kept. Ship the 16 PNG as it is. Don't let a tool downscale the 32 to make it.
- Known weakness: on dark browser chrome, the 16px ink tip disappears. The green R and the yellow band remain.

## 7. Yellow `#FEC100`: the only uses
1. The homepage headline highlight behind "where you are". This is styling only, and the copy is unchanged.
2. The current progress segment: the section you're on now. Done segments are green and upcoming segments are gray.
3. The writing-frame underline under the sentence being typed. The caret stays ink, and the focus ring is green.
4. "Needs attention" on the dark Skeleton, always shown with its icon and word.
5. The pencil band in the logo.

**Never yellow:**
- Buttons, links and nav.
- The In-progress dot (it's green).
- The selected Export row (it uses the green wash).
- Status text.
- Any text on a light background.

## 8. Contrast (WCAG 2.x relative luminance)
| Pair | FG | BG | Ratio | Use |
|---|---|---|---|---|
| Ink on page | `#151915` | `#F5F5F1` | 16.26 | body text |
| Muted on page | `#464D46` | `#F5F5F1` | 7.97 | secondary text |
| Faint on white | `#566056` | `#FFFFFF` | 6.56 | captions |
| Faint on band | `#566056` | `#ECF3EA` | 5.80 | captions |
| Accent on page | `#0B6909` | `#F5F5F1` | 6.32 | links, small text |
| Accent on white | `#0B6909` | `#FFFFFF` | 6.91 | links, small text |
| Accent on accent wash | `#0B6909` | `#E7F1E5` | 5.96 | selected row |
| White on accent | `#FFFFFF` | `#0B6909` | 6.91 | button label |
| White on pressed | `#FFFFFF` | `#014501` | 11.33 | button label |
| Success teal on white | `#0E6B6B` | `#FFFFFF` | 6.30 | "Finished" (+ icon) |
| Warn-ink on white | `#7A5600` | `#FFFFFF` | 6.65 | moderate warning |
| Error on white | `#B42318` | `#FFFFFF` | 6.57 | true failures |
| Ink on yellow | `#151915` | `#FEC100` | 10.87 | highlight |
| Yellow on white | `#FEC100` | `#FFFFFF` | 1.64 | **never text** |
| Yellow vs green | `#FEC100` | `#0B6909` | 4.23 | logo band |
| Yellow on dark | `#FEC100` | `#0F2414` | 10.01 | "Needs attention" |
| Text on dark | `#F1F5F1` | `#0F2414` | 14.87 | dark text, dark tip |
| Muted on dark | `#B5C9B8` | `#0F2414` | 9.36 | dark secondary |
| "Retain" white on dark | `#FFFFFF` | `#0F2414` | 16.37 | logo |
| "Write" on dark | `#8CD67C` | `#0F2414` | 9.37 | logo |
| R green on dark | `#0B6909` | `#0F2414` | **2.37** | logo body on dark: below 3:1 (Design choice, see section 5) |
| White sweep on dark | `#FFFFFF` | `#0F2414` | 16.37 | logo: pencil sweep, filled |
| White sweep vs green R | `#FFFFFF` | `#0B6909` | 6.91 | logo: sweep inside the R |

Teal success and green accent are about the same lightness and differ mainly in hue. That's fine only because status is always icon plus word.

## 9. Logo files (SVG paths)
All of these live in `/workspace/retainwrite-design/green-lockup/v2/vector-kit/`. The same files are in `../RetainWrite-logo-vectors.zip`.

Each SVG is built the same way:
- Only `<path>` elements: no `<text>`, no bitmaps and no transforms.
- A tight viewBox in px units with y pointing down.
- Exact hex fills, a color comment at the top, and a transparent background.
- In marks and lockups, the first `<path>` is the filled white pencil sweep (`#FFFFFF`). The green, yellow and tip paths are drawn on top of it. The R's counter is the only hole.

Main files:
- `RetainWrite-lockup-horizontal-light.svg`: **header/footer lockup**, viewBox `0 0 1348.25 283.14`
- `RetainWrite-lockup-horizontal-dark.svg`: same on dark
- `RetainWrite-mark-R.svg` / `RetainWrite-mark-R-dark.svg`: the R, viewBox `0 0 995.90 1155.70`
- `RetainWrite-wordmark-light.svg` / `-dark.svg`: wordmark only, viewBox `0 0 1319.48 204.91`
- `RetainWrite-favicon.svg` (square, for 64 and 32), `RetainWrite-favicon-16.svg` (16×16 pixel grid)

Alternates, not for the header or app:
- `alternates/RetainWrite-lockup-underline-*.svg`
- `alternates/RetainWrite-wordmark-underline-*.svg`
- `alternates/NOT-CHOSEN-…`

The 16px favicon grid (G = `#0B6909`, Y = `#FEC100`, K = `#151915`):
```
................
..GGGGGGGG......
..GGGGGGGGGG....
..GGG.....GGG...
..GGG......GGG..
..GGG......GGG..
..GGG.....GGG...
..GGGGGGGGGG....
..GGGGGGGGG.....
..GGG..GGG......
..GGG...GGG.....
..GGG....GGG....
..GGG.....YYY...
..GGG......KKK..
..GGG.......KK..
.............K..
```

## 10. UI patterns (unchanged from the coder spec; color/type only)
- Same layout, components, IA and labels as today:
  - The header wordmark goes to `/`, and Log out is always visible.
  - One primary CTA.
  - The My Papers list keeps the same labels and statuses, plus the Export menu, Refresh actions and credits line.
- Primary button: `#0B6909` fill with a white label, pressed/hover `#014501`, 48px tall, radius 8.
- Links and the active nav underline use `#0B6909`. The focus ring is `#0B6909`.
- Selected rows (for example, in the Export menu) use the `#E7F1E5` wash with `#0B6909` text.
- Status: icon plus word. "Finished" uses teal `#0E6B6B`, and In-progress uses a green dot.
- No new behavior is introduced by this look.

Reference renders, for look only and not as UI spec:
- `png/03-homepage-1440.png`, `png/04-my-papers-1440.png`, `png/05-skeleton-1024.png`
- `png/06-header-desktop-1440.png`, `png/07-header-mobile-390.png`

`../png/08-writing-frame` is **not current UI** (it shows an old "Drafting / Stage 5 of 6") and must not be used as a reference.
