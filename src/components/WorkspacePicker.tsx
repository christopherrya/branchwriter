import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, FolderPlus, Layers, Search, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type WorkspaceEntry = {
  id: string;
  title: string;
  subtitle: string;
  nodeCount: number;
  isActive: boolean;
};

type Props = {
  open: boolean;
  workspaces: WorkspaceEntry[];
  onClose: () => void;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
};

export function WorkspacePicker({
  open,
  workspaces,
  onClose,
  onSwitch,
  onCreate,
  onDelete,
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

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return workspaces;
    return workspaces.filter(
      (w) =>
        w.title.toLowerCase().includes(q) ||
        w.subtitle.toLowerCase().includes(q),
    );
  }, [query, workspaces]);

  // items[N+1] is the "new workspace" action; clamp active accordingly.
  const totalRows = filtered.length + 1;

  useEffect(() => {
    if (active >= totalRows) setActive(Math.max(0, totalRows - 1));
  }, [totalRows, active]);

  if (!open) return null;

  const runAt = (idx: number) => {
    if (idx < filtered.length) {
      onSwitch(filtered[idx].id);
      onClose();
    } else {
      onCreate();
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
            setActive((i) => Math.min(totalRows - 1, i + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            runAt(active);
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
            placeholder="Switch workspace or create a new one…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
          />
          <span className="label-mono">esc</span>
        </div>

        <div className="palette-list">
          <div className="palette-header label-mono">Workspaces</div>
          {filtered.length === 0 && (
            <div className="palette-empty mono">No matches.</div>
          )}
          {filtered.map((ws, idx) => (
            <button
              key={ws.id}
              className={cn("palette-row", idx === active && "palette-row-active")}
              onMouseEnter={() => setActive(idx)}
              onClick={() => runAt(idx)}
            >
              <Layers className="h-3.5 w-3.5 text-[color:var(--ink-faint)]" />
              <span className="palette-row-label">{ws.title || "Untitled"}</span>
              <span className="palette-row-sub">
                {ws.subtitle ? `${ws.subtitle} · ` : ""}
                {ws.nodeCount} {ws.nodeCount === 1 ? "node" : "nodes"}
              </span>
              {ws.isActive && <span className="label-mono ml-2">active</span>}
              {!ws.isActive && workspaces.length > 1 && (
                <button
                  type="button"
                  className="node-chip node-chip-danger ml-2"
                  title="Delete workspace"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(ws.id);
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </button>
          ))}

          <button
            className={cn(
              "palette-row",
              active === filtered.length && "palette-row-active",
            )}
            onMouseEnter={() => setActive(filtered.length)}
            onClick={() => runAt(filtered.length)}
          >
            <FolderPlus className="h-3.5 w-3.5 text-[color:var(--ink-faint)]" />
            <span className="palette-row-label">Create new workspace</span>
            <span className="palette-row-sub">starts a fresh tree</span>
          </button>
        </div>

        <div className="palette-footer label-mono">
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="h-3 w-3" /> open
          </span>
          <span>↑↓ navigate</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
