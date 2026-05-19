import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, CornerDownLeft, Hash, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type PaletteCommand = {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  run: () => void;
};

export type PaletteNode = {
  id: string;
  label: string;
  subtitle: string;
  isSelected: boolean;
};

type Props = {
  open: boolean;
  onClose: () => void;
  nodes: PaletteNode[];
  commands: PaletteCommand[];
  onSelectNode: (id: string) => void;
  onOpenSubtree: (id: string) => void;
};

type Row =
  | { kind: "header"; label: string }
  | { kind: "node"; node: PaletteNode }
  | { kind: "command"; command: PaletteCommand };

function scoreMatch(query: string, text: string): number {
  if (!query) return 1;
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  const idx = t.indexOf(q);
  if (idx === -1) return 0;
  // Earlier match = higher score; shorter target = higher score.
  return 1000 - idx - text.length * 0.5;
}

export function CommandPalette({
  open,
  onClose,
  nodes,
  commands,
  onSelectNode,
  onOpenSubtree,
}: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const { rows, items } = useMemo(() => {
    const nodeMatches = nodes
      .map((node) => ({
        node,
        score: Math.max(scoreMatch(query, node.label), scoreMatch(query, node.subtitle) * 0.8),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    const cmdMatches = commands
      .map((command) => ({ command, score: scoreMatch(query, command.label) }))
      .filter((entry) => entry.score > 0 && !entry.command.disabled)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    const rows: Row[] = [];
    const items: Row[] = [];

    if (nodeMatches.length) {
      rows.push({ kind: "header", label: "Nodes" });
      for (const { node } of nodeMatches) {
        const row: Row = { kind: "node", node };
        rows.push(row);
        items.push(row);
      }
    }

    if (cmdMatches.length) {
      rows.push({ kind: "header", label: "Commands" });
      for (const { command } of cmdMatches) {
        const row: Row = { kind: "command", command };
        rows.push(row);
        items.push(row);
      }
    }

    return { rows, items };
  }, [query, nodes, commands]);

  useEffect(() => {
    if (active >= items.length) setActive(Math.max(0, items.length - 1));
  }, [items.length, active]);

  if (!open) return null;

  const runItem = (item: Row, opts?: { openSubtree?: boolean }) => {
    if (item.kind === "node") {
      if (opts?.openSubtree) onOpenSubtree(item.node.id);
      else onSelectNode(item.node.id);
      onClose();
    } else if (item.kind === "command") {
      item.command.run();
      onClose();
    }
  };

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="palette plus-corners"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((i) => Math.min(items.length - 1, i + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            const item = items[active];
            if (item) runItem(item, { openSubtree: event.metaKey || event.ctrlKey });
          }
        }}
      >
        <span className="plus-bl" />
        <span className="plus-br" />

        <div className="palette-input-row">
          <Search className="h-4 w-4 text-[color:var(--ink-faint)]" />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Jump to a node or run a command…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
          />
          <span className="label-mono">esc</span>
        </div>

        <div className="palette-list">
          {rows.length === 0 && (
            <div className="palette-empty mono">No matches.</div>
          )}
          {rows.map((row, rowIdx) => {
            if (row.kind === "header") {
              return (
                <div key={`h-${rowIdx}`} className="palette-header label-mono">
                  {row.label}
                </div>
              );
            }

            const itemIndex = items.indexOf(row);
            const isActive = itemIndex === active;

            if (row.kind === "node") {
              return (
                <button
                  key={row.node.id}
                  className={cn("palette-row", isActive && "palette-row-active")}
                  onMouseEnter={() => setActive(itemIndex)}
                  onClick={(event) => runItem(row, { openSubtree: event.metaKey || event.ctrlKey })}
                >
                  <Hash className="h-3.5 w-3.5 text-[color:var(--ink-faint)]" />
                  <span className="palette-row-label">
                    {row.node.label || <span className="text-[color:var(--ink-faint)]">Untitled</span>}
                  </span>
                  {row.node.subtitle && (
                    <span className="palette-row-sub">{row.node.subtitle}</span>
                  )}
                  {row.node.isSelected && <span className="label-mono ml-auto">selected</span>}
                </button>
              );
            }

            return (
              <button
                key={row.command.id}
                className={cn("palette-row", isActive && "palette-row-active")}
                onMouseEnter={() => setActive(itemIndex)}
                onClick={() => runItem(row)}
                disabled={row.command.disabled}
              >
                <ChevronRight className="h-3.5 w-3.5 text-[color:var(--ink-faint)]" />
                <span className="palette-row-label">{row.command.label}</span>
                {row.command.hint && (
                  <span className="palette-row-sub">{row.command.hint}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="palette-footer label-mono">
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="h-3 w-3" /> select
          </span>
          <span>↑↓ navigate</span>
          <span>⌘+⏎ open subtree</span>
        </div>
      </div>
    </div>
  );
}
