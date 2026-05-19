import { useEffect, useMemo, useRef } from "react";
import { ChevronDown, ChevronRight, FolderOpen, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type OutlineNode = {
  id: string;
  parentId: string | null;
  depth: number;
  label: string;
  subtitle: string;
  hasSubtree: boolean;
  notes: string;
  hasChildren: boolean;
  collapsed: boolean;
};

type Props = {
  rows: OutlineNode[];
  selectedId: string;
  rootId: string;
  onSelect: (id: string) => void;
  onChange: (id: string, field: "label" | "subtitle", value: string) => void;
  onAddSibling: (afterId: string) => void;
  onIndent: (id: string) => void;
  onOutdent: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenSubtree: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  focusKey: number;
};

export function OutlineView({
  rows,
  selectedId,
  rootId,
  onSelect,
  onChange,
  onAddSibling,
  onIndent,
  onOutdent,
  onDelete,
  onOpenSubtree,
  onToggleCollapse,
  focusKey,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  // Focus the selected row's title input whenever selection changes or focusKey bumps.
  useEffect(() => {
    const el = containerRef.current?.querySelector<HTMLInputElement>(
      `[data-outline-title="${selectedId}"]`,
    );
    if (el && document.activeElement !== el) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    }
  }, [selectedId, focusKey]);

  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((row, i) => map.set(row.id, i));
    return map;
  }, [rows]);

  const moveSelection = (delta: 1 | -1) => {
    const idx = indexById.get(selectedId) ?? 0;
    const next = Math.max(0, Math.min(rows.length - 1, idx + delta));
    onSelect(rows[next].id);
  };

  return (
    <div ref={containerRef} className="outline">
      {rows.map((row) => {
        const isSelected = row.id === selectedId;
        const isRoot = row.id === rootId;
        return (
          <div
            key={row.id}
            className={cn("outline-row", isSelected && "outline-row-active")}
            style={{ paddingLeft: 12 + row.depth * 22 }}
            onMouseDown={() => onSelect(row.id)}
          >
            {row.hasChildren ? (
              <button
                type="button"
                className="outline-chevron"
                title={row.collapsed ? "Expand" : "Collapse"}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleCollapse(row.id);
                }}
              >
                {row.collapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <span className="outline-bullet" aria-hidden>
                {row.hasSubtree ? <FolderOpen className="h-3 w-3" /> : "•"}
              </span>
            )}
            <div className="outline-fields">
              <input
                data-outline-title={row.id}
                className="outline-input outline-input-title"
                value={row.label}
                placeholder={isRoot ? "Root" : "Untitled"}
                onChange={(event) => onChange(row.id, "label", event.target.value)}
                onFocus={() => onSelect(row.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onAddSibling(row.id);
                  } else if (event.key === "Tab" && !event.shiftKey) {
                    event.preventDefault();
                    onIndent(row.id);
                  } else if (event.key === "Tab" && event.shiftKey) {
                    event.preventDefault();
                    onOutdent(row.id);
                  } else if (event.key === "ArrowDown" && !event.shiftKey) {
                    event.preventDefault();
                    moveSelection(1);
                  } else if (event.key === "ArrowUp" && !event.shiftKey) {
                    event.preventDefault();
                    moveSelection(-1);
                  } else if (
                    (event.key === "Backspace" || event.key === "Delete") &&
                    row.label === "" &&
                    !isRoot
                  ) {
                    event.preventDefault();
                    onDelete(row.id);
                  }
                }}
              />
              <input
                className="outline-input outline-input-sub"
                value={row.subtitle}
                placeholder="…"
                onChange={(event) => onChange(row.id, "subtitle", event.target.value)}
                onFocus={() => onSelect(row.id)}
              />
            </div>
            <div className="outline-actions">
              <button
                type="button"
                className="node-chip"
                title="Open subtree"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenSubtree(row.id);
                }}
              >
                <FolderOpen className="h-3 w-3" />
              </button>
              <button
                type="button"
                className="node-chip node-chip-danger"
                title="Delete"
                disabled={isRoot}
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(row.id);
                }}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
