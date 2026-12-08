# Brand identity

## Name: **Clario**

- **Idea:** AI writes code faster than people can read it. Clario closes that gap: it turns what the AI built into paths a developer can see, follow and review with confidence.
- **Root:** from *clarity*. Not a dictionary word, so it can be owned as a brand.
- **Say it:** "KLAH-ree-oh". Three soft syllables, same in English and Arabic (كلاريو).
- **CLI:** `clario scan`, `clario view`. No clash with common Unix commands.
- **Files:** `.cgraph` (map), `.ctrace` (runtime trace). The format keeps its own name so it reads as an open, tool-neutral file format rather than a Clario-only artifact.
- **Tagline:** *See what your AI actually built.*

Availability checked 2026-12-08: `clario` is free on npm. "Clario" is used by unrelated companies in other industries, so a trademark search in software (class 9 / 42) matters more than usual. Also secure the GitHub org, the `@clario` npm scope and a domain (`clario.dev` / `getclario.dev`).

## Logo concept

A single continuous line that branches once and ends in a lit node — a path, not a network diagram. Built on a 24px grid, 2px stroke, rounded joins. The lit node is the only filled shape and the only place the accent color appears.

```
   ○
    ╲
     ╲___●      ← the lit node (accent)
     ╱
   ○
```

Do not use: brain icons, circuit-board traces, generic "node-link" blobs, gradients across the whole mark. These are what every dev-graph tool already uses.

## Color

Warm light on a cool, deep background. Most dev tools use neon purple or cyan; an amber "filament" glow stands out and reads naturally as *light moving through a path*.

### Dark (primary theme)

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#0B0E14` | app background |
| `--surface` | `#121722` | panels, sidebar |
| `--raised` | `#1A2030` | cards, nodes at rest |
| `--line` | `#262E40` | borders, idle edges |
| `--text` | `#E6E9F0` | primary text |
| `--muted` | `#8A93A6` | secondary text |
| `--filament` | `#F5A524` | **execution path glow, primary actions, focus** |
| `--filament-soft` | `#F5A52433` | glow halo, selected backgrounds |
| `--current` | `#3DD6C6` | **data moving along edges** (argument packets) |
| `--danger` | `#F26D6D` | errors, unresolved edges |
| `--ok` | `#5FD08A` | success, certain edges in legends |

### Light (docs, website, VS Code light themes)

| Token | Hex |
|---|---|
| `--bg` | `#FAFAF7` |
| `--surface` | `#FFFFFF` |
| `--line` | `#E3E1DA` |
| `--text` | `#14171F` |
| `--muted` | `#5D6475` |
| `--filament` | `#C77700` |
| `--current` | `#0E8F84` |

### Meaning is never color alone
- Execution path: amber **+ thicker stroke + moving dash**.
- Data: teal **+ small packet dots** travelling the edge.
- Confidence: `certain` solid, `likely` long dash, `guess` dotted, `unknown` dotted + danger color.
- Dimmed (out of focus) nodes: 18% opacity, no glow, still clickable.

## Type

| Role | Font | Why |
|---|---|---|
| UI + docs | **IBM Plex Sans** / **IBM Plex Sans Arabic** | technical, neutral, open license, matching Arabic family for Arabic docs |
| Code, IDs, CLI | **JetBrains Mono** | clear glyphs, ligatures optional |

Scale: 12 / 13 / 14 (base) / 16 / 20 / 28. Dense UI uses 13.

## Voice

Short, plain, calm. Say what happened and what to do next.

| Instead of | Write |
|---|---|
| "Analysis completed successfully!" | "Mapped 318 functions in 1.4s." |
| "Error: Unable to resolve module specifier" | "Couldn't find `./utils/auth`. Add an alias in `clario.config.ts`?" |
| "No features detected." | "No entry points found yet. Point Clario at your routes or bin files." |

## Viewer UX principles

1. **Focus, not overview.** Start on the feature list. Pick an action and everything else dims; only its path is lit.
2. **Play it like a story.** Timeline at the bottom: play, pause, step ← →, speed. Each step lights the next edge and slides the data packet along it.
3. **Keyboard first.** `⌘K` / `Ctrl K` palette for features, actions and functions. `J`/`K` next/prev step, `Space` play/pause, `Esc` back to overview, `O` open in editor.
4. **Inspector on the right.** Selected function: signature, params, the arguments it received on this path, callers, callees, and highlighted code.
5. **Shareable state.** URL holds feature, action and step (`?a=POST%20/auth/login&s=3`). Paste a link, land on the same moment.
6. **Calm motion.** 180–240ms ease-out per step. Honour `prefers-reduced-motion`: no travelling dots, steps switch instantly.
7. **Honest uncertainty.** Guessed edges look guessed. A legend is always one click away.

## Layout

```
┌──────────────┬──────────────────────────────────────┬────────────────┐
│ Features     │                                      │ Inspector      │
│  ▸ Auth   2  │        canvas (React Flow)           │  login()       │
│    Log in    │   dimmed project · lit action path   │  params        │
│    Log out   │                                      │  args on path  │
│  ▸ Orders 4  │                                      │  code          │
├──────────────┴──────────────────────────────────────┴────────────────┤
│ ◀  ▶  ⏸   step 3 / 9   ─────●──────────   1x         confidence ⓘ  │
└──────────────────────────────────────────────────────────────────────┘
```
