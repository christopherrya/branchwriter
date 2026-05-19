<img src="public/logo.svg" alt="Branchwriter" width="320">

**Capture-first decision trees. Press any letter, type a node.**

Branchwriter is a keyboard-first decision-tree typist. Structure trails the thought instead of leading it — you type, and the tree tidies itself behind you.

---

## Keyboard

| Key | Action |
| --- | --- |
| _any letter_ | Create a new sibling node with that letter prefilled |
| `Tab` | Create a child of the focused node |
| `Enter` | Create a true sibling (same parent as focused node) |
| `Shift+Tab` | Jump focus to the parent |
| `↑` `↓` `←` `→` | Navigate between nodes |
| `.` | Collapse / expand the focused parent |
| `/` | Open the per-node notes popover |
| `⌫` | Delete the focused node (children reparent to grandparent) |
| `⌘+⌫` | Delete the entire current selection |
| `Shift+click` | Toggle a node in/out of the selection |
| `⌘+drag` | Marquee-select on the canvas |
| `drag` | Pan the canvas |
| `Space+drag` | Pan the canvas (alt) |
| `⌘+wheel` | Zoom with cursor anchoring |
| `⌘+0` | Reset zoom and re-center |
| `⌘+click` / double-click | Open the focused node's subtree as a workspace |
| `⌘+L` | Toggle canvas / outline view |
| `⌘+K` | Command palette (fuzzy node search + commands) |
| `⌘+P` | Workspace picker (switch / create / delete trees) |
| `⌘+Z` / `⌘+Shift+Z` | Undo / redo (50-step ring) |

Click a node's title or subtitle to edit inline — no side panel.

---

## Why it exists

Outliners like Workflowy are fast at capture but flat. Mind-mappers like Whimsical are spatial but slow at capture — you click, then drag, then type. Branchwriter is fast at capture **and** spatial. Press a letter; a node appears, prefilled, focused. A Reingold–Tilford-style auto-layout pass runs after every structural change, so children of different parents never overlap and each subtree owns its own horizontal lane. You can still drag nodes to rearrange — the next structural change re-tidies.

---

## Features

- **Auto-layout** — Reingold–Tilford-style pass after every structural change. Choose top→bottom or left→right.
- **Two views** — canvas (spatial) and outline (Workflowy-style). Toggle with `⌘+L`. View persists.
- **Pan + zoom Figma-style** — plain drag pans, `⌘+drag` marquee-selects, `⌘+wheel` zooms with cursor anchoring, `⌘+0` resets.
- **Drag-to-rearrange** with snap-to-grid (transient — re-tidies on next structural change).
- **Multi-select + multi-delete** — `⌘+drag`, `Shift+click`, `⌫` / `⌘+⌫`.
- **Reparent-on-delete** — deleting a parent re-attaches its children to the grandparent, so the tree never fragments.
- **Undo / redo** — `⌘+Z` / `⌘+Shift+Z`, 50-step ring, snapshots before every structural mutation.
- **Collapse / expand** — chevron, `.` keystroke, or palette command. Works in canvas + outline.
- **Inline editing on the card** — click title or subtitle, type.
- **Nested decision trees** — `⌘+click` or double-click a node to open its subtree as its own workspace.
- **⌘+K command palette** — fuzzy node search + structured commands (add child, rename, edit notes, delete, open subtree, toggle collapse, export markdown).
- **⌘+P workspace picker** — many top-level trees, create / switch / delete.
- **`/` notes popover** — lightweight per-node notes drawer.
- **Markdown export** to clipboard.
- **localStorage persistence** — refresh-proof, schema-versioned.

---

## Design system

The aesthetic is **warm origami**: cream paper, ink, teal, terracotta accents. The origami mark is a folded-paper Y built from three opacity tiers (1.0 / 0.78 / 0.55) with terracotta branch-tip dots — the same facet language used across the design family. Type is **IBM Plex Mono** everywhere. The chrome leans on plus-mark corners and bracketed mono labels in a Composio-influenced bento layout.

---

## Stack

- Vite
- React 18
- TypeScript
- Tailwind
- shadcn primitives
- lucide-react icons

No backend. State lives in `localStorage`.

---

## Local dev

```bash
npm install
npm run dev
```

Then open http://127.0.0.1:5173/

To build:

```bash
npm run build
```

---

## Roadmap

**Explicit non-goals** (for now): no auth, no real-time collab, no AI assist, no mobile. Desktop wedge first.

**Maybe later**: templates, drag-pin to preserve manual position across re-tidy, tag / color per node.

---

Built one session at a time with Claude Code.
