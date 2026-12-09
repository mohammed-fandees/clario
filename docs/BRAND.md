# Brand identity

## Name: **Clario**

- **Idea:** AI writes code faster than people can read it. Clario closes that gap: it turns what the AI built into paths a developer can see, follow and review with confidence.
- **Root:** from *clarity*. Not a dictionary word, so it can be owned as a brand.
- **Say it:** "KLAH-ree-oh". Three soft syllables, same in English and Arabic (كلاريو).
- **CLI:** `clario scan`, `clario view`. No clash with common Unix commands.
- **Files:** `.cgraph` (map), `.ctrace` (runtime trace). The format keeps its own name so it reads as an open, tool-neutral file format rather than a Clario-only artifact.
- **Tagline:** *See what your AI actually built.*

Availability checked 2026-12-08: `clario` is free on npm. "Clario" is used by unrelated companies in other industries, so a trademark search in software (class 9 / 42) matters more than usual. Also secure the GitHub org, the `@clario` npm scope and a domain (`clario.dev` / `getclario.dev`).

## Logo

**Filament channel.** A C-shaped channel is the code path. An amber filament runs inside it: execution. It ends in a lit node: where the call lands. The C doubles as the initial. The lit node is the only filled accent shape in the mark.

Files live in [`brand/logo/`](../brand/logo).

| File | Use |
| --- | --- |
| `clario-mark-{dark,light}.svg` | The mark, 32px and up |
| `clario-mark-small-{dark,light}.svg` | 24px and below (solid C, larger node) |
| `clario-mark-mono.svg` | One color, `currentColor` |
| `clario-wordmark-{dark,light}.svg` | Name only |
| `clario-lockup-{dark,light}.svg` | Mark and name, the default |
| `favicon.svg` | Follows `prefers-color-scheme` |
| `clario-app-icon.svg` | VS Code and app stores |

### Construction

- 24-unit grid. Arc centered at (12, 12), radius 7.5, open from −46° to 46°.
- Channel: stroke 5 with a 2.6 gap cut out by a mask. Filament: 0.9, amber.
- Node: radius 2.9 at the arc's end (17.21, 17.395), with a 4.1 knockout so it never touches the channel.
- Small mark: the channel becomes a solid 3.6 stroke and the node grows to 3.4, because a 2.6 gap disappears below 24px.
- Wordmark: hand-drawn monoline, stroke 1.8, elliptical bowls. The dot on the i is the only amber.
- Clear space: the node's diameter on every side. Minimum size: 16px (small mark), 32px (full mark).

### Don't

Rotate or mirror the mark, recolor the channel amber, add glows or gradients, put the node anywhere but the end of the arc, or set the name in a typeface. Avoid brain icons, circuit traces and generic node-link blobs; that is what every dev-graph tool already uses.

### Motion

On load, the filament draws from start to end (1.6s), then the node lights (380ms). It plays once and never loops. Logo files carry no glow: glow is a live state in the product, never part of the mark. With reduced motion the mark appears in its final state.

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
| UI + docs | **IBM Plex Sans** | technical, neutral, open license |
| Arabic | **Noto Sans Arabic** | same optical size and colour as Plex Sans in mixed Arabic and English lines, plain naskh forms that read well at 14–16px |
| Code, IDs, CLI | **JetBrains Mono** | clear glyphs, ligatures optional |

Scale: 12 / 13 / 14 (base) / 16 / 20 / 28. Dense UI uses 13.

## Voice

Short, plain, calm. Say what happened and what to do next.

| Instead of | Write |
|---|---|
| "Analysis completed successfully!" | "Mapped 318 functions in 1.4s." |
| "Error: Unable to resolve module specifier" | "Couldn't find `./utils/auth`. Add an alias in `clario.config.json`?" |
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
