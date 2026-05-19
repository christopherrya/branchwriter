import { useEffect, useRef } from "react";
import { StickyNote } from "lucide-react";

type Props = {
  open: boolean;
  nodeLabel: string;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
};

export function NotesPopover({ open, nodeLabel, value, onChange, onClose }: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="notes-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="notes-popover plus-corners">
        <span className="plus-bl" />
        <span className="plus-br" />

        <header className="notes-header">
          <span className="label-mono inline-flex items-center gap-1.5">
            <StickyNote className="h-3 w-3" /> Notes
          </span>
          <span className="mono text-[12px] font-semibold text-[color:var(--ink)]">
            {nodeLabel || "Untitled"}
          </span>
          <span className="label-mono">esc · close</span>
        </header>

        <textarea
          ref={textareaRef}
          className="notes-textarea"
          value={value}
          placeholder="// implications · assumptions · risks · questions"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
        />
      </div>
    </div>
  );
}
