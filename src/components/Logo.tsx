import { useId } from "react";

type Props = {
  size?: number;
  fill?: string;
  accent?: string;
  className?: string;
  withPlate?: boolean;
};

/**
 * Branchwriter origami mark — a folded-paper Y. Three opacity tiers
 * (1.0 / 0.78 / 0.55) give the sense of front face, top fold, and side fold.
 * Terracotta dots mark the branch tips (= leaf nodes in a decision tree).
 */
export function BranchwriterMark({
  size = 28,
  fill = "#1A1612",
  accent = "#E76F51",
  className,
  withPlate = false,
}: Props) {
  const id = useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-label="Branchwriter"
      role="img"
      className={className}
    >
      {withPlate && <rect width="64" height="64" fill="#F7F1E3" rx="8" />}

      <g>
        {/* Trunk */}
        <polygon points="26,32 38,32 38,56 26,56" fill={fill} />
        <polygon points="26,32 38,32 42,26 22,26" fill={fill} opacity="0.78" />
        <polygon points="38,32 42,26 42,50 38,56" fill={fill} opacity="0.55" />

        {/* Left branch */}
        <polygon points="26,32 22,26 8,12 12,18" fill={fill} />
        <polygon points="22,26 8,12 10,8 24,22" fill={fill} opacity="0.78" />

        {/* Right branch */}
        <polygon points="38,32 42,26 56,12 52,18" fill={fill} />
        <polygon points="42,26 56,12 54,8 40,22" fill={fill} opacity="0.78" />

        {/* Branch-tip accents */}
        <circle cx="9" cy="10" r="3" fill={accent} />
        <circle cx="55" cy="10" r="3" fill={accent} />
      </g>
      <g aria-hidden="true" data-mark-id={id} />
    </svg>
  );
}
