import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Layers,
  LayoutGrid,
  List,
  MoveDown,
  MoveRight,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { loadState, saveState } from "@/lib/storage";
import { CommandPalette, type PaletteCommand, type PaletteNode } from "@/components/CommandPalette";
import { NotesPopover } from "@/components/NotesPopover";
import { OutlineView, type OutlineNode } from "@/components/OutlineView";
import { WorkspacePicker, type WorkspaceEntry } from "@/components/WorkspacePicker";
import { BranchwriterMark } from "@/components/Logo";

type Direction = "up" | "down" | "left" | "right";

type DecisionNode = {
  id: string;
  label: string;
  subtitle: string;
  notes: string;
  x: number;
  y: number;
  accent: string;
  subtreeId?: string;
  collapsed?: boolean;
};

type DecisionEdge = {
  id: string;
  from: string;
  to: string;
  direction: Direction;
};

type DecisionTree = {
  id: string;
  parentNodeId?: string;
  title: string;
  subtitle: string;
  nodes: Record<string, DecisionNode>;
  edges: DecisionEdge[];
  selectedId: string;
};

type ViewMode = "canvas" | "outline";
type TreeDirection = "tb" | "lr";

type PersistShape = {
  trees: Record<string, DecisionTree>;
  activeTreeId: string;
  treePath: string[];
  recentDirection: Direction;
  view?: ViewMode;
  workspaces?: string[];
  treeDirection?: TreeDirection;
};

const directions: Record<Direction, { x: number; y: number; icon: typeof ArrowUp }> = {
  up: { x: 0, y: -1, icon: ArrowUp },
  down: { x: 0, y: 1, icon: ArrowDown },
  left: { x: -1, y: 0, icon: ArrowLeft },
  right: { x: 1, y: 0, icon: ArrowRight },
};

const accents = ["#297373", "#E76F51", "#3A5A40", "#7353BA", "#C0842D", "#2E5077"];

const makeId = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;

const rootNodeId = "node-root";
const rootTreeId = "tree-root";

const CELL_W = 220;
const CELL_H = 150;
const NODE_W = 184;
const NODE_H = 96;

const printableRe = /^[\p{L}\p{N}\p{P}\p{S}]$/u;

function createInitialTree(): DecisionTree {
  return {
    id: rootTreeId,
    title: "Branchwriter",
    subtitle: "Map the choice. Branch the consequences.",
    selectedId: rootNodeId,
    nodes: {
      [rootNodeId]: {
        id: rootNodeId,
        label: "Start decision",
        subtitle: "What are we choosing?",
        notes: "",
        x: 0,
        y: 0,
        accent: accents[0],
      },
    },
    edges: [],
  };
}

function findOpenPosition(tree: DecisionTree, from: DecisionNode, direction: Direction) {
  // Invariants:
  //   1. Children always have y > parent.y (a child is never above its parent).
  //   2. All siblings (children of one parent) share the same Y row.
  // The direction parameter is now only an x-bias hint for which side of the
  // parent the new sibling prefers (left vs right). Vertical direction is ignored.
  const occupied = new Set(Object.values(tree.nodes).map((node) => `${node.x},${node.y}`));

  // Find existing children of `from`. If any exist, place new sibling on their row.
  const childIds = tree.edges
    .filter((edge) => edge.from === from.id)
    .map((edge) => edge.to);
  const existingChildren = childIds.map((id) => tree.nodes[id]).filter(Boolean);

  const baseY =
    existingChildren.length > 0
      ? Math.min(...existingChildren.map((c) => c.y))
      : from.y + 1;

  // Direction → x bias: left = prefer -1 side first, right = prefer +1, else neutral.
  const xBias = direction === "left" ? -1 : direction === "right" ? 1 : 0;
  const sideOrder = xBias > 0 ? [1, -1] : xBias < 0 ? [-1, 1] : [1, -1];

  // Try the same row first, fanning x outward from parent.x.
  for (let row = 0; row <= 6; row += 1) {
    const y = baseY + row;
    for (let perp = 0; perp <= 24; perp += 1) {
      const signs = perp === 0 ? [0] : sideOrder;
      for (const sign of signs) {
        const x = from.x + perp * sign;
        if (!occupied.has(`${x},${y}`)) return { x, y };
      }
    }
  }
  return { x: from.x, y: baseY + 7 };
}

function createNode(
  tree: DecisionTree,
  fromId: string,
  direction: Direction,
  label = "",
) {
  const from = tree.nodes[fromId];
  const position = findOpenPosition(tree, from, direction);
  const nodeCount = Object.keys(tree.nodes).length;
  const id = makeId("node");
  const newNode: DecisionNode = {
    id,
    label,
    subtitle: "",
    notes: "",
    x: position.x,
    y: position.y,
    accent: accents[nodeCount % accents.length],
  };

  return {
    next: {
      ...tree,
      selectedId: id,
      nodes: { ...tree.nodes, [id]: newNode },
      edges: [
        ...tree.edges,
        {
          id: makeId("edge"),
          from: fromId,
          to: id,
          direction,
        },
      ],
    },
    newId: id,
  };
}

function deleteNode(tree: DecisionTree, nodeId: string) {
  if (nodeId === rootNodeId || Object.keys(tree.nodes).length === 1) {
    return tree;
  }

  const nodes = { ...tree.nodes };
  delete nodes[nodeId];

  // Find the parent of the node being deleted so we can reparent its children.
  const parentEdge = tree.edges.find((edge) => edge.to === nodeId);
  const parentId = parentEdge?.from;

  // Drop every edge touching the deleted node.
  let edges = tree.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId);

  // Reconnect orphaned children to the deleted node's parent (if any).
  if (parentId) {
    const orphanedEdges = tree.edges.filter((edge) => edge.from === nodeId);
    for (const orphan of orphanedEdges) {
      edges = [
        ...edges,
        {
          id: makeId("edge"),
          from: parentId,
          to: orphan.to,
          direction: orphan.direction,
        },
      ];
    }
  }

  const selectedId = parentId ?? Object.keys(nodes)[0];
  return { ...tree, nodes, edges, selectedId };
}

function nearestNode(tree: DecisionTree, fromId: string, direction: Direction) {
  const from = tree.nodes[fromId];
  const candidates = Object.values(tree.nodes).filter((node) => {
    if (node.id === from.id) return false;
    if (direction === "up") return node.y < from.y;
    if (direction === "down") return node.y > from.y;
    if (direction === "left") return node.x < from.x;
    return node.x > from.x;
  });

  const axis = direction === "up" || direction === "down" ? "y" : "x";
  const crossAxis = axis === "y" ? "x" : "y";

  return candidates
    .map((node) => ({
      node,
      score:
        Math.abs(node[axis] - from[axis]) * 10 +
        Math.abs(node[crossAxis] - from[crossAxis]),
    }))
    .sort((a, b) => a.score - b.score)[0]?.node;
}

function parentNode(tree: DecisionTree, nodeId: string) {
  const incoming = tree.edges.find((edge) => edge.to === nodeId);
  return incoming ? tree.nodes[incoming.from] : null;
}

function childIds(tree: DecisionTree, nodeId: string) {
  return tree.edges.filter((edge) => edge.from === nodeId).map((edge) => edge.to);
}

function flattenTree(tree: DecisionTree): OutlineNode[] {
  const rows: OutlineNode[] = [];
  const walk = (id: string, parentId: string | null, depth: number) => {
    const node = tree.nodes[id];
    if (!node) return;
    rows.push({
      id: node.id,
      parentId,
      depth,
      label: node.label,
      subtitle: node.subtitle,
      hasSubtree: Boolean(node.subtreeId),
      notes: node.notes,
      hasChildren: childIds(tree, id).length > 0,
      collapsed: Boolean(node.collapsed),
    });
    if (node.collapsed) return;
    for (const child of childIds(tree, id)) walk(child, id, depth + 1);
  };
  walk(rootNodeId, null, 0);
  // Append any orphaned nodes (shouldn't exist normally, but defensive).
  for (const id of Object.keys(tree.nodes)) {
    if (!rows.find((row) => row.id === id)) {
      walk(id, null, 0);
    }
  }
  return rows;
}

function treeToMarkdown(tree: DecisionTree): string {
  const lines: string[] = [];
  const title = (tree.title || "Untitled").trim();
  lines.push(`# ${title}`);
  if (tree.subtitle) lines.push("", tree.subtitle.trim());
  lines.push("");

  const walk = (id: string, depth: number, visited: Set<string>) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = tree.nodes[id];
    if (!node) return;
    const indent = "  ".repeat(depth);
    const subtitle = node.subtitle ? ` — ${node.subtitle}` : "";
    lines.push(`${indent}- ${node.label || "Untitled"}${subtitle}`);
    if (node.notes && node.notes.trim()) {
      const noteIndent = "  ".repeat(depth + 1);
      for (const noteLine of node.notes.split("\n")) {
        lines.push(`${noteIndent}${noteLine}`);
      }
    }
    for (const childId of tree.edges.filter((e) => e.from === id).map((e) => e.to)) {
      walk(childId, depth + 1, visited);
    }
  };
  walk(rootNodeId, 0, new Set());
  return lines.join("\n");
}

function reparentNode(tree: DecisionTree, nodeId: string, newParentId: string): DecisionTree {
  if (nodeId === newParentId) return tree;
  // Don't create cycles.
  let cursor: string | null = newParentId;
  while (cursor) {
    if (cursor === nodeId) return tree;
    const incoming = tree.edges.find((edge) => edge.to === cursor);
    cursor = incoming ? incoming.from : null;
  }

  const filteredEdges = tree.edges.filter((edge) => edge.to !== nodeId);
  const newEdge: DecisionEdge = {
    id: makeId("edge"),
    from: newParentId,
    to: nodeId,
    direction: "right",
  };
  return { ...tree, edges: [...filteredEdges, newEdge] };
}

function autoLayout(tree: DecisionTree, direction: TreeDirection = "tb"): DecisionTree {
  // Reingold-Tilford-style layout.
  //   depth axis  = depth from root (children one step further from root)
  //   spread axis = DFS-assigned lane; each subtree owns a contiguous lane range
  //   For "tb" tree direction: x = spread, y = depth (top → bottom)
  //   For "lr" tree direction: x = depth,  y = spread (left → right)
  const nodes = { ...tree.nodes };
  const spreadByNode = new Map<string, number>();
  const visited = new Set<string>();
  let cursor = 0;

  const assign = (id: string, spread: number, depth: number) => {
    if (direction === "tb") nodes[id] = { ...nodes[id], x: spread, y: depth };
    else nodes[id] = { ...nodes[id], x: depth, y: spread };
  };

  const layout = (id: string, depth: number): void => {
    if (visited.has(id) || !nodes[id]) return;
    visited.add(id);
    const children = tree.edges.filter((e) => e.from === id).map((e) => e.to);
    if (children.length === 0) {
      const s = cursor;
      cursor += 1;
      spreadByNode.set(id, s);
      assign(id, s, depth);
      return;
    }
    for (const c of children) layout(c, depth + 1);
    const childSpreads = children
      .map((c) => spreadByNode.get(c))
      .filter((v): v is number => v !== undefined);
    const first = childSpreads[0];
    const last = childSpreads[childSpreads.length - 1];
    const s = (first + last) / 2;
    spreadByNode.set(id, s);
    assign(id, s, depth);
  };

  layout(rootNodeId, 0);
  for (const id of Object.keys(nodes)) {
    if (!visited.has(id)) {
      const s = cursor;
      cursor += 1;
      spreadByNode.set(id, s);
      assign(id, s, 0);
      visited.add(id);
    }
  }

  // Center the tree: shift all positions so the root sits on the spread axis at 0.
  const rootSpread = spreadByNode.get(rootNodeId) ?? 0;
  for (const id of Object.keys(nodes)) {
    if (direction === "tb") {
      nodes[id] = { ...nodes[id], x: nodes[id].x - rootSpread };
    } else {
      nodes[id] = { ...nodes[id], y: nodes[id].y - rootSpread };
    }
  }

  return { ...tree, nodes };
}

function updateTree(
  trees: Record<string, DecisionTree>,
  treeId: string,
  updater: (tree: DecisionTree) => DecisionTree,
) {
  return { ...trees, [treeId]: updater(trees[treeId]) };
}

function shortId(id: string) {
  return id.split("-").slice(-2, -1)[0]?.toUpperCase() ?? "ROOT";
}

export default function App() {
  const persisted = useMemo(() => loadState<PersistShape>(), []);

  const [trees, setTrees] = useState<Record<string, DecisionTree>>(() => {
    if (persisted?.trees) return persisted.trees;
    const initial = createInitialTree();
    return { [initial.id]: initial };
  });
  const [activeTreeId, setActiveTreeId] = useState<string>(
    () => persisted?.activeTreeId ?? rootTreeId,
  );
  const [treePath, setTreePath] = useState<string[]>(
    () => persisted?.treePath ?? [rootTreeId],
  );
  const [recentDirection, setRecentDirection] = useState<Direction>(
    () => persisted?.recentDirection ?? "right",
  );

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [view, setView] = useState<ViewMode>(() => persisted?.view ?? "canvas");
  const [outlineFocusKey, setOutlineFocusKey] = useState(0);
  const [treeDirection, setTreeDirection] = useState<TreeDirection>(
    () => persisted?.treeDirection ?? "tb",
  );
  const [workspaces, setWorkspaces] = useState<string[]>(() => {
    if (persisted?.workspaces && persisted.workspaces.length > 0) return persisted.workspaces;
    // Derive from existing trees: any top-level (no parentNodeId) tree is a workspace.
    if (persisted?.trees) {
      const derived = Object.values(persisted.trees)
        .filter((t) => !t.parentNodeId)
        .map((t) => t.id);
      if (derived.length > 0) return derived;
    }
    return [rootTreeId];
  });
  const [multiSelected, setMultiSelected] = useState<Set<string>>(new Set());
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const spaceHeldRef = useRef(false);
  const panRef = useRef<{ startX: number; startY: number; startScrollLeft: number; startScrollTop: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const dragInfoRef = useRef<{ id: string; startX: number; startY: number; started: boolean } | null>(null);
  const wasDraggedRef = useRef(false);
  const [past, setPast] = useState<Array<Record<string, DecisionTree>>>([]);
  const [future, setFuture] = useState<Array<Record<string, DecisionTree>>>([]);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const flashToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1800);
  }, []);
  const treesRef = useRef(trees);
  useEffect(() => {
    treesRef.current = trees;
  }, [trees]);
  const titleBarRef = useRef<HTMLInputElement>(null);

  const activeTree = trees[activeTreeId];
  const selectedNode = activeTree.nodes[activeTree.selectedId];
  const depth = treePath.length;
  const nodeCount = Object.keys(activeTree.nodes).length;
  const edgeCount = activeTree.edges.length;

  // Persist to localStorage on every state change.
  useEffect(() => {
    saveState<PersistShape>({
      trees,
      activeTreeId,
      treePath,
      recentDirection,
      view,
      workspaces,
      treeDirection,
    });
  }, [trees, activeTreeId, treePath, recentDirection, view, workspaces, treeDirection]);

  // Track when the space bar is held — enables pan-by-drag on the canvas.
  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (isTyping) return;
      event.preventDefault();
      if (!spaceHeldRef.current) {
        spaceHeldRef.current = true;
        document.body.classList.add("space-pan");
      }
    };
    const onUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      spaceHeldRef.current = false;
      document.body.classList.remove("space-pan");
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, []);

  const lastCenteredRef = useRef<string>("");

  // Non-passive wheel listener for ⌘+wheel zoom (with cursor anchoring).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const cursorX = event.clientX - rect.left + el.scrollLeft;
      const cursorY = event.clientY - rect.top + el.scrollTop;
      const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
      setZoom((current) => {
        const nextScale = Math.max(0.3, Math.min(2.5, current * factor));
        const ratio = nextScale / current;
        // Adjust scroll so the point under the cursor stays visually fixed.
        requestAnimationFrame(() => {
          el.scrollLeft = cursorX * ratio - (event.clientX - rect.left);
          el.scrollTop = cursorY * ratio - (event.clientY - rect.top);
        });
        return nextScale;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const focusNodeTitle = useCallback((id: string, selectAll = false) => {
    const el = document.querySelector<HTMLInputElement>(`[data-node-title="${id}"]`);
    if (!el) return;
    el.focus();
    if (selectAll) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const grid = useMemo(() => {
    const nodes = Object.values(activeTree.nodes);
    const minX = Math.min(...nodes.map((node) => node.x), -2);
    const maxX = Math.max(...nodes.map((node) => node.x), 2);
    const minY = Math.min(...nodes.map((node) => node.y), -2);
    const maxY = Math.max(...nodes.map((node) => node.y), 2);

    return {
      minX,
      maxX,
      minY,
      maxY,
      width: (maxX - minX + 1) * CELL_W,
      height: (maxY - minY + 1) * CELL_H,
      offsetX: -minX * CELL_W + 40,
      offsetY: -minY * CELL_H + 36,
    };
  }, [activeTree]);

  const pushHistory = useCallback(() => {
    setPast((p) => {
      const next = [...p, treesRef.current];
      return next.length > 50 ? next.slice(next.length - 50) : next;
    });
    setFuture([]);
  }, []);

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const prev = p[p.length - 1];
      setFuture((f) => [...f, treesRef.current]);
      setTrees(prev);
      return p.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[f.length - 1];
      setPast((p) => [...p, treesRef.current]);
      setTrees(next);
      return f.slice(0, -1);
    });
  }, []);

  const selectNode = useCallback(
    (nodeId: string) => {
      setTrees((current) =>
        updateTree(current, activeTreeId, (tree) => ({ ...tree, selectedId: nodeId })),
      );
    },
    [activeTreeId],
  );

  // Center the viewport on the root after workspace switch or first mount.
  useEffect(() => {
    if (view !== "canvas") return;
    const workspaceId = treePath[0];
    const stamp = `${workspaceId}|${view}`;
    if (lastCenteredRef.current === stamp) return;
    lastCenteredRef.current = stamp;
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      const root = activeTree.nodes[rootNodeId];
      if (!root) return;
      const px = (root.x * CELL_W + grid.offsetX + NODE_W / 2) * zoom;
      const py = (root.y * CELL_H + grid.offsetY + NODE_H / 2) * zoom;
      el.scrollLeft = Math.max(0, px - el.clientWidth / 2);
      el.scrollTop = Math.max(0, py - 80);
    });
  }, [treePath, view, activeTree, grid, zoom]);

  const mutateActiveTree = useCallback(
    (updater: (tree: DecisionTree) => DecisionTree) => {
      setTrees((current) => updateTree(current, activeTreeId, updater));
    },
    [activeTreeId],
  );

  type AddOpts = { label?: string; focus?: boolean; selectAll?: boolean };

  const addChildOf = useCallback(
    (parentId: string, direction: Direction, opts?: AddOpts) => {
      setRecentDirection(direction);
      pushHistory();
      let newId: string | null = null;
      flushSync(() => {
        setTrees((current) =>
          updateTree(current, activeTreeId, (tree) => {
            const result = createNode(tree, parentId, direction, opts?.label ?? "");
            newId = result.newId;
            return autoLayout(result.next, treeDirection);
          }),
        );
      });
      if (opts?.focus !== false && newId) {
        focusNodeTitle(newId, opts?.selectAll);
      }
    },
    [activeTreeId, focusNodeTitle, pushHistory, treeDirection],
  );

  const addBranch = useCallback(
    (direction: Direction, opts?: AddOpts) => {
      const tree = trees[activeTreeId];
      addChildOf(tree.selectedId, direction, opts);
    },
    [activeTreeId, trees, addChildOf],
  );

  // Add a sibling of the currently-selected node = child of its parent.
  // Falls back to creating a child if the selected node is root.
  const addSibling = useCallback(
    (direction: Direction = "down", opts?: AddOpts) => {
      const tree = trees[activeTreeId];
      const sel = tree.selectedId;
      const parent = parentNode(tree, sel);
      if (!parent || sel === rootNodeId) {
        addChildOf(sel, direction, opts);
        return;
      }
      addChildOf(parent.id, direction, opts);
    },
    [activeTreeId, trees, addChildOf],
  );

  const openSubtree = useCallback(
    (nodeId: string) => {
      const sourceNode = activeTree.nodes[nodeId];
      const subtreeId = sourceNode.subtreeId ?? makeId("tree");

      setTrees((current) => {
        const tree = current[activeTreeId];
        const node = tree.nodes[nodeId];
        const updatedTree: DecisionTree = {
          ...tree,
          selectedId: nodeId,
          nodes: {
            ...tree.nodes,
            [nodeId]: { ...node, subtreeId },
          },
        };

        const childTree =
          current[subtreeId] ??
          ({
            id: subtreeId,
            parentNodeId: nodeId,
            title: node.label || "Subtree",
            subtitle: node.subtitle || "Nested decision tree",
            selectedId: rootNodeId,
            nodes: {
              [rootNodeId]: {
                id: rootNodeId,
                label: `${node.label || "Subtree"} start`,
                subtitle: "Nested start",
                notes: node.notes,
                x: 0,
                y: 0,
                accent: node.accent,
              },
            },
            edges: [],
          } satisfies DecisionTree);

        return { ...current, [activeTreeId]: updatedTree, [subtreeId]: childTree };
      });
      setActiveTreeId(subtreeId);
      setTreePath((path) =>
        path[path.length - 1] === subtreeId ? path : [...path, subtreeId],
      );
    },
    [activeTree, activeTreeId],
  );

  const activeWorkspaceId = useMemo(() => {
    return treePath[0] && workspaces.includes(treePath[0]) ? treePath[0] : workspaces[0];
  }, [treePath, workspaces]);

  const navigateToTree = (treeId: string) => {
    setActiveTreeId(treeId);
    const index = treePath.indexOf(treeId);
    setTreePath(index >= 0 ? treePath.slice(0, index + 1) : [activeWorkspaceId, treeId]);
  };

  const switchWorkspace = useCallback(
    (workspaceId: string) => {
      setActiveTreeId(workspaceId);
      setTreePath([workspaceId]);
      setMultiSelected(new Set());
    },
    [],
  );

  const createWorkspace = useCallback(() => {
    pushHistory();
    const newTreeId = makeId("tree");
    const titleNumber = workspaces.length + 1;
    const newTree: DecisionTree = {
      id: newTreeId,
      title: `Workspace ${titleNumber}`,
      subtitle: "",
      selectedId: rootNodeId,
      nodes: {
        [rootNodeId]: {
          id: rootNodeId,
          label: "Start decision",
          subtitle: "What are we choosing?",
          notes: "",
          x: 0,
          y: 0,
          accent: accents[0],
        },
      },
      edges: [],
    };
    setTrees((current) => ({ ...current, [newTreeId]: newTree }));
    setWorkspaces((current) => [...current, newTreeId]);
    setActiveTreeId(newTreeId);
    setTreePath([newTreeId]);
    setMultiSelected(new Set());
  }, [pushHistory, workspaces.length]);

  const deleteWorkspace = useCallback(
    (workspaceId: string) => {
      if (workspaces.length <= 1) return;
      pushHistory();
      // Also drop any subtrees that descended from this workspace.
      const toRemove = new Set<string>([workspaceId]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const t of Object.values(trees)) {
          if (t.parentNodeId && toRemove.has(t.parentNodeId)) {
            // parentNodeId is a node id, not a tree id. Check whose tree it belongs to.
          }
          if (t.id !== workspaceId && toRemove.has(t.id)) continue;
          // Crude descendant scan: a subtree belongs to the workspace if walking
          // up via parentNodeId leads there. We don't model that explicitly,
          // so for v1 we just drop the workspace and orphan its subtrees.
        }
      }
      setTrees((current) => {
        const next = { ...current };
        for (const id of toRemove) delete next[id];
        return next;
      });
      setWorkspaces((current) => {
        const next = current.filter((id) => id !== workspaceId);
        if (activeTreeId === workspaceId || activeWorkspaceId === workspaceId) {
          setActiveTreeId(next[0]);
          setTreePath([next[0]]);
        }
        return next;
      });
    },
    [activeTreeId, activeWorkspaceId, pushHistory, trees, workspaces.length],
  );

  const setTreeField = (field: "title" | "subtitle", value: string) => {
    mutateActiveTree((tree) => ({ ...tree, [field]: value }));
  };

  const setNodeField = (
    nodeId: string,
    field: "label" | "subtitle" | "notes",
    value: string,
  ) => {
    mutateActiveTree((tree) => ({
      ...tree,
      nodes: {
        ...tree.nodes,
        [nodeId]: { ...tree.nodes[nodeId], [field]: value },
      },
    }));
  };

  const commitNodeMove = useCallback(
    (nodeId: string, dx: number, dy: number) => {
      const tree = trees[activeTreeId];
      const node = tree?.nodes[nodeId];
      if (!node) return;
      pushHistory();
      const targetX = Math.round(node.x + dx / CELL_W);
      const targetY = Math.round(node.y + dy / CELL_H);
      const occupied = new Set(
        Object.values(tree.nodes)
          .filter((n) => n.id !== nodeId)
          .map((n) => `${n.x},${n.y}`),
      );
      let finalX = targetX;
      let finalY = targetY;
      if (occupied.has(`${finalX},${finalY}`)) {
        outer: for (let r = 1; r <= 12; r += 1) {
          for (let yy = -r; yy <= r; yy += 1) {
            for (let xx = -r; xx <= r; xx += 1) {
              if (Math.abs(xx) !== r && Math.abs(yy) !== r) continue;
              const x = targetX + xx;
              const y = targetY + yy;
              if (!occupied.has(`${x},${y}`)) {
                finalX = x;
                finalY = y;
                break outer;
              }
            }
          }
        }
      }
      mutateActiveTree((t) => ({
        ...t,
        nodes: { ...t.nodes, [nodeId]: { ...t.nodes[nodeId], x: finalX, y: finalY } },
      }));
    },
    [activeTreeId, mutateActiveTree, pushHistory, trees],
  );

  const toggleView = useCallback(() => {
    setView((current) => {
      const next = current === "canvas" ? "outline" : "canvas";
      if (next === "canvas") {
        // Re-layout the active tree so any outline-created nodes get positions.
        pushHistory();
        mutateActiveTree((tree) => autoLayout(tree, treeDirection));
      }
      return next;
    });
  }, [mutateActiveTree, pushHistory, treeDirection]);

  const setDirection = useCallback(
    (next: TreeDirection) => {
      if (next === treeDirection) return;
      pushHistory();
      setTreeDirection(next);
      mutateActiveTree((tree) => autoLayout(tree, next));
    },
    [mutateActiveTree, pushHistory, treeDirection],
  );

  // Outline-view handlers.
  const outlineAddSibling = useCallback(
    (afterId: string) => {
      const tree = trees[activeTreeId];
      const parent = parentNode(tree, afterId);
      if (!parent) {
        // afterId is the root → add a child instead.
        let newId: string | null = null;
        flushSync(() => {
          setTrees((current) =>
            updateTree(current, activeTreeId, (t) => {
              const result = createNode(t, afterId, "right", "");
              newId = result.newId;
              return result.next;
            }),
          );
        });
        if (newId) setOutlineFocusKey((k) => k + 1);
        return;
      }
      let newId: string | null = null;
      flushSync(() => {
        setTrees((current) =>
          updateTree(current, activeTreeId, (t) => {
            const result = createNode(t, parent.id, "down", "");
            newId = result.newId;
            return result.next;
          }),
        );
      });
      if (newId) setOutlineFocusKey((k) => k + 1);
    },
    [activeTreeId, trees],
  );

  const outlineIndent = useCallback(
    (nodeId: string) => {
      const tree = trees[activeTreeId];
      if (nodeId === rootNodeId) return;
      const parent = parentNode(tree, nodeId);
      if (!parent) return;
      const siblings = childIds(tree, parent.id);
      const idx = siblings.indexOf(nodeId);
      if (idx <= 0) return; // can't indent first child
      const newParent = siblings[idx - 1];
      pushHistory();
      mutateActiveTree((t) => reparentNode(t, nodeId, newParent));
      setOutlineFocusKey((k) => k + 1);
    },
    [activeTreeId, mutateActiveTree, pushHistory, trees],
  );

  const outlineOutdent = useCallback(
    (nodeId: string) => {
      const tree = trees[activeTreeId];
      if (nodeId === rootNodeId) return;
      const parent = parentNode(tree, nodeId);
      if (!parent || parent.id === rootNodeId) return;
      const grandparent = parentNode(tree, parent.id);
      if (!grandparent) return;
      pushHistory();
      mutateActiveTree((t) => reparentNode(t, nodeId, grandparent.id));
      setOutlineFocusKey((k) => k + 1);
    },
    [activeTreeId, mutateActiveTree, pushHistory, trees],
  );

  const outlineRows = useMemo(() => flattenTree(activeTree), [activeTree]);

  const toggleCollapsed = useCallback(
    (nodeId: string) => {
      pushHistory();
      mutateActiveTree((tree) => ({
        ...tree,
        nodes: {
          ...tree.nodes,
          [nodeId]: { ...tree.nodes[nodeId], collapsed: !tree.nodes[nodeId].collapsed },
        },
      }));
    },
    [mutateActiveTree, pushHistory],
  );

  // Compute which nodes are visible on the canvas (skipping descendants of collapsed).
  const visibleNodeIds = useMemo(() => {
    const visible = new Set<string>();
    const walk = (id: string) => {
      const node = activeTree.nodes[id];
      if (!node || visible.has(id)) return;
      visible.add(id);
      if (node.collapsed) return;
      for (const childId of childIds(activeTree, id)) walk(childId);
    };
    walk(rootNodeId);
    // Defensive: include any orphans so they aren't accidentally hidden.
    for (const id of Object.keys(activeTree.nodes)) {
      if (!visible.has(id)) visible.add(id);
    }
    return visible;
  }, [activeTree]);

  const hiddenDescendantCount = useCallback(
    (nodeId: string) => {
      let count = 0;
      const walk = (id: string) => {
        for (const c of childIds(activeTree, id)) {
          count += 1;
          walk(c);
        }
      };
      walk(nodeId);
      return count;
    },
    [activeTree],
  );

  // Global keymap — outliner-style.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      // ⌘K opens the command palette from anywhere (including while typing).
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }

      // ⌘P opens the workspace picker.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        setWorkspacePickerOpen(true);
        return;
      }

      // ⌘L toggles canvas/outline view. Auto-layout when re-entering canvas.
      // preventDefault overrides the browser's "focus address bar" binding.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "l") {
        event.preventDefault();
        toggleView();
        return;
      }

      // ⌘0 resets the canvas zoom.
      if ((event.metaKey || event.ctrlKey) && event.key === "0") {
        event.preventDefault();
        setZoom(1);
        return;
      }

      // ⌘+Backspace deletes the selected node(s) from anywhere (incl. while typing).
      if ((event.metaKey || event.ctrlKey) && event.key === "Backspace") {
        event.preventDefault();
        pushHistory();
        if (multiSelected.size > 0) {
          mutateActiveTree((tree) => {
            let next = tree;
            for (const id of multiSelected) next = deleteNode(next, id);
            return autoLayout(next, treeDirection);
          });
          setMultiSelected(new Set());
        } else {
          mutateActiveTree((tree) => autoLayout(deleteNode(tree, tree.selectedId), treeDirection));
        }
        return;
      }

      // ⌘+Z undo / ⌘+Shift+Z redo. Only when not typing — let inputs do native undo.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !isTyping) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }

      if (isTyping) return;

      // `/` opens the notes popover for the selected node.
      if (event.key === "/" && !event.shiftKey) {
        event.preventDefault();
        setNotesOpen(true);
        return;
      }

      // Arrow navigation + Shift+arrow create (power-user override).
      const direction = event.key.replace("Arrow", "").toLowerCase() as Direction;
      if (direction in directions) {
        event.preventDefault();
        if (event.shiftKey) {
          addBranch(direction, { focus: false });
          return;
        }
        setRecentDirection(direction);
        const next = nearestNode(activeTree, activeTree.selectedId, direction);
        if (next) selectNode(next.id);
        return;
      }

      // Tab → create child to the right.
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        addBranch("right");
        return;
      }

      // Shift+Tab → move selection to parent.
      if (event.key === "Tab" && event.shiftKey) {
        event.preventDefault();
        const p = parentNode(activeTree, activeTree.selectedId);
        if (p) selectNode(p.id);
        return;
      }

      // Enter → create true sibling below (same parent as selected).
      if (event.key === "Enter") {
        event.preventDefault();
        addSibling("down");
        return;
      }

      // Delete/Backspace → delete multi-selection, or selected if none.
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        pushHistory();
        if (multiSelected.size > 0) {
          mutateActiveTree((tree) => {
            let next = tree;
            for (const id of multiSelected) next = deleteNode(next, id);
            return autoLayout(next, treeDirection);
          });
          setMultiSelected(new Set());
        } else {
          mutateActiveTree((tree) => autoLayout(deleteNode(tree, tree.selectedId), treeDirection));
        }
        return;
      }

      // Cmd/Ctrl+Enter (when not typing) → open subtree of selected.
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        openSubtree(activeTree.selectedId);
        return;
      }

      // `.` toggles collapse of the selected node.
      if (event.key === "." && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        toggleCollapsed(activeTree.selectedId);
        return;
      }

      // Letter / digit / symbol — create sibling, prefill, focus.
      // Exclude `/` (notes popover), `.` (collapse), and any modifier-augmented keys.
      if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key !== "/" &&
        event.key !== "." &&
        event.key.length === 1 &&
        printableRe.test(event.key)
      ) {
        event.preventDefault();
        addBranch("down", { label: event.key, focus: true, selectAll: false });
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTree,
    addBranch,
    addSibling,
    mutateActiveTree,
    multiSelected,
    openSubtree,
    pushHistory,
    redo,
    selectNode,
    toggleView,
    undo,
  ]);

  const workspaceEntries: WorkspaceEntry[] = useMemo(() => {
    return workspaces
      .map((id) => {
        const t = trees[id];
        if (!t) return null;
        return {
          id,
          title: t.title || "Untitled workspace",
          subtitle: t.subtitle || "",
          nodeCount: Object.keys(t.nodes).length,
          isActive: id === activeWorkspaceId,
        } satisfies WorkspaceEntry;
      })
      .filter((w): w is WorkspaceEntry => w !== null);
  }, [workspaces, trees, activeWorkspaceId]);

  const paletteNodes: PaletteNode[] = useMemo(
    () =>
      Object.values(activeTree.nodes).map((node) => ({
        id: node.id,
        label: node.label,
        subtitle: node.subtitle,
        isSelected: node.id === activeTree.selectedId,
      })),
    [activeTree.nodes, activeTree.selectedId],
  );

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: "add-child",
        label: "Add child",
        hint: "Tab",
        run: () => addBranch("right"),
      },
      {
        id: "add-sibling",
        label: "Add sibling",
        hint: "Enter",
        run: () => addBranch("down"),
      },
      {
        id: "rename",
        label: "Rename selected",
        hint: "R",
        run: () => focusNodeTitle(activeTree.selectedId, true),
      },
      {
        id: "edit-notes",
        label: "Edit notes for selected",
        hint: "/",
        run: () => setNotesOpen(true),
      },
      {
        id: "toggle-collapse",
        label: "Collapse / expand selected",
        hint: ".",
        disabled: childIds(activeTree, selectedNode.id).length === 0,
        run: () => toggleCollapsed(activeTree.selectedId),
      },
      {
        id: "export-markdown",
        label: "Export tree to Markdown (clipboard)",
        run: async () => {
          const md = treeToMarkdown(activeTree);
          try {
            await navigator.clipboard.writeText(md);
            flashToast(`Copied ${md.split("\n").length} lines to clipboard`);
          } catch {
            flashToast("Clipboard blocked — see console");
            // eslint-disable-next-line no-console
            console.log(md);
          }
        },
      },
      {
        id: "open-subtree",
        label: "Open subtree of selected",
        hint: "⌘+click",
        run: () => openSubtree(activeTree.selectedId),
      },
      {
        id: "delete",
        label: "Delete selected",
        hint: "⌫",
        disabled: selectedNode.id === rootNodeId,
        run: () => {
          pushHistory();
          mutateActiveTree((tree) => deleteNode(tree, tree.selectedId));
        },
      },
      {
        id: "parent-tree",
        label: "Go to parent tree",
        disabled: treePath.length <= 1,
        run: () => {
          if (treePath.length > 1) navigateToTree(treePath[treePath.length - 2]);
        },
      },
    ],
    [activeTree, activeTree.selectedId, addBranch, flashToast, focusNodeTitle, mutateActiveTree, openSubtree, pushHistory, selectedNode.id, toggleCollapsed, treePath],
  );

  return (
    <main className="bg-paper min-h-screen text-foreground">
      {/* ───── Top bar ───── */}
      <div className="sticky top-0 z-20 border-b border-[color:var(--rule)] bg-[color:var(--paper)]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1840px] items-center justify-between gap-4 px-5 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex items-center gap-2">
              <BranchwriterMark size={26} />
              <span className="mono text-[12px] font-semibold tracking-[0.18em] text-[color:var(--ink)]">
                BRANCHWRITER
              </span>
            </div>

            <span className="mx-1 hidden h-4 w-px bg-[color:var(--rule)] md:block" />

            {/* Tree title — inline-editable in the bar */}
            <input
              ref={titleBarRef}
              value={activeTree.title}
              onChange={(event) => setTreeField("title", event.target.value)}
              aria-label="Workspace title"
              className="min-w-0 max-w-[360px] flex-shrink bg-transparent font-mono text-[13px] font-semibold text-[color:var(--ink)] outline-none placeholder:text-[color:var(--ink-faint)]"
              placeholder="Untitled workspace"
            />

            <span className="mx-1 hidden h-4 w-px bg-[color:var(--rule)] md:block" />

            <nav className="flex items-center gap-1 overflow-x-auto">
              <button
                onClick={() => setWorkspacePickerOpen(true)}
                className="crumb"
                title="Switch workspace (⌘P)"
              >
                <Layers className="h-3 w-3" />
                <span>{workspaces.length} workspace{workspaces.length === 1 ? "" : "s"}</span>
              </button>
              {treePath.map((treeId, index) => (
                <div key={treeId} className="flex items-center gap-1">
                  <ChevronRight className="h-3 w-3 text-[color:var(--ink-faint)]" />
                  <button
                    onClick={() => navigateToTree(treeId)}
                    className={cn("crumb", treeId === activeTreeId && "crumb-active")}
                  >
                    {index === 0
                      ? trees[treeId]?.title || "Workspace"
                      : trees[treeId]?.title || "subtree"}
                  </button>
                </div>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              className="view-toggle"
              title="Tree direction (top-to-bottom or left-to-right)"
              onClick={() => setDirection(treeDirection === "tb" ? "lr" : "tb")}
            >
              <span
                className={cn(
                  "view-toggle-segment inline-flex items-center gap-1",
                  treeDirection === "tb" && "view-toggle-segment-active",
                )}
              >
                <MoveDown className="h-3 w-3" /> T→B
              </span>
              <span
                className={cn(
                  "view-toggle-segment inline-flex items-center gap-1",
                  treeDirection === "lr" && "view-toggle-segment-active",
                )}
              >
                <MoveRight className="h-3 w-3" /> L→R
              </span>
            </button>
            <button
              type="button"
              className="view-toggle"
              title="Toggle canvas / outline (⌘L)"
              onClick={toggleView}
            >
              <span
                className={cn(
                  "view-toggle-segment inline-flex items-center gap-1",
                  view === "canvas" && "view-toggle-segment-active",
                )}
              >
                <LayoutGrid className="h-3 w-3" /> canvas
              </span>
              <span
                className={cn(
                  "view-toggle-segment inline-flex items-center gap-1",
                  view === "outline" && "view-toggle-segment-active",
                )}
              >
                <List className="h-3 w-3" /> outline
              </span>
            </button>
            <div className="status-pill">
              <span className="status-dot" />
              <span>Session live</span>
            </div>
            <div className="hidden items-center gap-2 lg:flex">
              <span className="label-mono bracket">Depth</span>
              <span className="mono text-[12px] text-[color:var(--ink)]">{String(depth).padStart(2, "0")}</span>
              <span className="label-mono bracket">Nodes</span>
              <span className="mono text-[12px] text-[color:var(--ink)]">{String(nodeCount).padStart(2, "0")}</span>
              <span className="label-mono bracket">Edges</span>
              <span className="mono text-[12px] text-[color:var(--ink)]">{String(edgeCount).padStart(2, "0")}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1840px] px-5 pb-6 pt-5">
        {/* ───── Canvas (full width) ───── */}
        <div className="bento plus-corners flex flex-col">
          <span className="plus-bl" />
          <span className="plus-br" />

          {view === "outline" ? (
            <div
              className="relative overflow-auto"
              style={{ height: "calc(100vh - 168px)", minHeight: 560 }}
            >
              <OutlineView
                rows={outlineRows}
                selectedId={activeTree.selectedId}
                rootId={rootNodeId}
                focusKey={outlineFocusKey}
                onSelect={(id) => selectNode(id)}
                onChange={(id, field, value) => setNodeField(id, field, value)}
                onAddSibling={(id) => outlineAddSibling(id)}
                onIndent={(id) => outlineIndent(id)}
                onOutdent={(id) => outlineOutdent(id)}
                onDelete={(id) => {
                  pushHistory();
                  mutateActiveTree((tree) => deleteNode(tree, id));
                }}
                onOpenSubtree={(id) => openSubtree(id)}
                onToggleCollapse={(id) => toggleCollapsed(id)}
              />
            </div>
          ) : (
          <div
            ref={scrollRef}
            className="canvas-dots relative overflow-auto"
            style={{ height: "calc(100vh - 168px)", minHeight: 560 }}
          >
            <div
              style={{
                width: Math.max((grid.width + 80) * zoom, 2000),
                height: Math.max((grid.height + 80) * zoom, 1400),
                position: "relative",
              }}
            >
            <div
              className="absolute left-0 top-0"
              style={{
                width: grid.width + 80,
                height: grid.height + 80,
                transform: `scale(${zoom})`,
                transformOrigin: "0 0",
              }}
              onPointerDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.button !== 0 && event.button !== 1) return;
                // Cmd/Ctrl-drag → marquee select. Shift extends the existing set.
                if (event.metaKey || event.ctrlKey) {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const x = (event.clientX - rect.left) / zoom;
                  const y = (event.clientY - rect.top) / zoom;
                  marqueeStartRef.current = { x, y };
                  setMarquee({ x, y, w: 0, h: 0 });
                  if (!event.shiftKey) setMultiSelected(new Set());
                  event.currentTarget.setPointerCapture(event.pointerId);
                  return;
                }
                // Plain drag, space-held, or middle button → pan (Figma-style).
                const el = scrollRef.current;
                if (!el) return;
                panRef.current = {
                  startX: event.clientX,
                  startY: event.clientY,
                  startScrollLeft: el.scrollLeft,
                  startScrollTop: el.scrollTop,
                };
                event.currentTarget.setPointerCapture(event.pointerId);
                document.body.classList.add("panning");
              }}
              onPointerMove={(event) => {
                if (panRef.current) {
                  const el = scrollRef.current;
                  if (!el) return;
                  el.scrollLeft = panRef.current.startScrollLeft - (event.clientX - panRef.current.startX);
                  el.scrollTop = panRef.current.startScrollTop - (event.clientY - panRef.current.startY);
                  return;
                }
                const start = marqueeStartRef.current;
                if (!start) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const x = (event.clientX - rect.left) / zoom;
                const y = (event.clientY - rect.top) / zoom;
                setMarquee({
                  x: Math.min(start.x, x),
                  y: Math.min(start.y, y),
                  w: Math.abs(x - start.x),
                  h: Math.abs(y - start.y),
                });
              }}
              onPointerUp={(event) => {
                if (panRef.current) {
                  panRef.current = null;
                  document.body.classList.remove("panning");
                  event.currentTarget.releasePointerCapture(event.pointerId);
                  return;
                }
                const start = marqueeStartRef.current;
                const box = marquee;
                marqueeStartRef.current = null;
                setMarquee(null);
                if (!start || !box) return;
                if (box.w < 4 && box.h < 4) return; // treat tiny boxes as plain clicks
                const hit = Object.values(activeTree.nodes).filter((n) => {
                  const nx = n.x * CELL_W + grid.offsetX;
                  const ny = n.y * CELL_H + grid.offsetY;
                  return (
                    nx < box.x + box.w &&
                    nx + NODE_W > box.x &&
                    ny < box.y + box.h &&
                    ny + NODE_H > box.y
                  );
                });
                if (hit.length > 0) {
                  setMultiSelected((current) => {
                    const next = event.shiftKey ? new Set(current) : new Set<string>();
                    for (const n of hit) next.add(n.id);
                    return next;
                  });
                  selectNode(hit[0].id);
                }
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
            >
              <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                {activeTree.edges
                  .filter((edge) => visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to))
                  .map((edge) => {
                  const from = activeTree.nodes[edge.from];
                  const to = activeTree.nodes[edge.to];
                  const x1 = from.x * CELL_W + grid.offsetX + NODE_W / 2;
                  const y1 = from.y * CELL_H + grid.offsetY + NODE_H / 2;
                  const x2 = to.x * CELL_W + grid.offsetX + NODE_W / 2;
                  const y2 = to.y * CELL_H + grid.offsetY + NODE_H / 2;
                  const isActive =
                    activeTree.selectedId === edge.from || activeTree.selectedId === edge.to;
                  const dx = (x2 - x1) / 2;
                  const dy = (y2 - y1) / 2;
                  const path =
                    treeDirection === "lr"
                      ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
                      : `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
                  return (
                    <g key={edge.id}>
                      <path
                        d={path}
                        className={cn("branch-line", isActive && "branch-line-active")}
                      />
                      <circle
                        cx={(x1 + x2) / 2}
                        cy={(y1 + y2) / 2}
                        r={isActive ? 2.5 : 1.75}
                        className="branch-dot"
                        style={isActive ? undefined : { fill: "rgba(26,22,18,0.45)" }}
                      />
                    </g>
                  );
                })}
              </svg>

              {marquee && (
                <div
                  className="marquee"
                  style={{
                    left: marquee.x,
                    top: marquee.y,
                    width: marquee.w,
                    height: marquee.h,
                  }}
                />
              )}

              {Object.values(activeTree.nodes)
                .filter((node) => visibleNodeIds.has(node.id))
                .map((node) => {
                const isSelected = activeTree.selectedId === node.id;
                const isMulti = multiSelected.has(node.id);
                const isDragging = drag?.id === node.id;
                const childCount = childIds(activeTree, node.id).length;
                const isParent = childCount > 0;
                return (
                  <div
                    key={node.id}
                    role="button"
                    className={cn(
                      "node-card node-fade-in",
                      isSelected && "node-card-selected",
                      isMulti && "node-card-multi",
                      node.notes && "node-has-notes",
                      isDragging && "node-card-dragging",
                    )}
                    style={{
                      left: node.x * CELL_W + grid.offsetX,
                      top: node.y * CELL_H + grid.offsetY,
                      color: node.accent,
                      transform: isDragging ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
                      zIndex: isDragging ? 10 : undefined,
                    }}
                    onPointerDown={(event) => {
                      // Don't initiate drag from clicks on the inputs or the hover chips.
                      const target = event.target as HTMLElement;
                      if (target.closest("input, button")) return;
                      if (event.button !== 0) return;
                      if (spaceHeldRef.current) return; // let space+drag pan instead
                      dragInfoRef.current = {
                        id: node.id,
                        startX: event.clientX,
                        startY: event.clientY,
                        started: false,
                      };
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      const info = dragInfoRef.current;
                      if (!info || info.id !== node.id) return;
                      const sx = event.clientX - info.startX;
                      const sy = event.clientY - info.startY;
                      if (!info.started && sx * sx + sy * sy < 16) return;
                      info.started = true;
                      wasDraggedRef.current = true;
                      setDrag({ id: node.id, dx: sx / zoom, dy: sy / zoom });
                    }}
                    onPointerUp={(event) => {
                      const info = dragInfoRef.current;
                      dragInfoRef.current = null;
                      const liveDrag = drag;
                      setDrag(null);
                      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                        event.currentTarget.releasePointerCapture(event.pointerId);
                      }
                      if (!info || !info.started || !liveDrag) return;
                      commitNodeMove(node.id, liveDrag.dx, liveDrag.dy);
                    }}
                    onClick={(event) => {
                      if (wasDraggedRef.current) {
                        wasDraggedRef.current = false;
                        return;
                      }
                      if (event.metaKey || event.ctrlKey) {
                        event.preventDefault();
                        openSubtree(node.id);
                        return;
                      }
                      if (event.shiftKey) {
                        setMultiSelected((current) => {
                          const next = new Set(current);
                          if (next.has(node.id)) next.delete(node.id);
                          else next.add(node.id);
                          return next;
                        });
                        selectNode(node.id);
                        return;
                      }
                      setMultiSelected(new Set());
                      selectNode(node.id);
                    }}
                    onDoubleClick={() => openSubtree(node.id)}
                  >
                    <span className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1">
                        {isParent && (
                          <button
                            type="button"
                            className="node-collapse"
                            title={node.collapsed ? `Expand (${hiddenDescendantCount(node.id)} hidden)` : "Collapse"}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleCollapsed(node.id);
                            }}
                          >
                            {node.collapsed ? (
                              <ChevronRight className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                        <span className="node-id">
                          {node.id === rootNodeId ? "ROOT" : shortId(node.id)}
                        </span>
                        {node.collapsed && isParent && (
                          <span className="node-collapse-count" title="Hidden descendants">
                            +{hiddenDescendantCount(node.id)}
                          </span>
                        )}
                      </span>
                      <span className="node-chips">
                        {node.subtreeId ? (
                          <FolderOpen className="h-3 w-3" style={{ color: "var(--ink-faint)" }} />
                        ) : null}
                        <button
                          type="button"
                          className="node-chip"
                          title="Open subtree (⌘+click)"
                          onClick={(event) => {
                            event.stopPropagation();
                            openSubtree(node.id);
                          }}
                        >
                          <FolderOpen className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          className="node-chip node-chip-danger"
                          title="Delete node"
                          disabled={node.id === rootNodeId}
                          onClick={(event) => {
                            event.stopPropagation();
                            pushHistory();
                            mutateActiveTree((tree) => deleteNode(tree, node.id));
                          }}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    </span>
                    <input
                      data-node-title={node.id}
                      className="node-input node-input-title"
                      value={node.label}
                      placeholder="Untitled"
                      onChange={(event) => setNodeField(node.id, "label", event.target.value)}
                      onDoubleClick={(event) => event.preventDefault()}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.currentTarget.blur();
                        } else if (event.key === "Tab" && !event.shiftKey) {
                          event.preventDefault();
                          addChildOf(node.id, "right");
                        } else if (event.key === "Tab" && event.shiftKey) {
                          event.preventDefault();
                          const p = parentNode(activeTree, node.id);
                          if (p) {
                            event.currentTarget.blur();
                            selectNode(p.id);
                          }
                        } else if (event.key === "Enter") {
                          event.preventDefault();
                          const p = parentNode(activeTree, node.id);
                          if (!p || node.id === rootNodeId) {
                            addChildOf(node.id, "down");
                          } else {
                            addChildOf(p.id, "down");
                          }
                        }
                      }}
                    />
                    <input
                      className="node-input node-input-sub"
                      value={node.subtitle}
                      placeholder="Outcome or condition"
                      onChange={(event) => setNodeField(node.id, "subtitle", event.target.value)}
                      onDoubleClick={(event) => event.preventDefault()}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.currentTarget.blur();
                        } else if (event.key === "Tab" && !event.shiftKey) {
                          event.preventDefault();
                          addChildOf(node.id, "right");
                        } else if (event.key === "Enter") {
                          event.preventDefault();
                          const p = parentNode(activeTree, node.id);
                          if (!p || node.id === rootNodeId) {
                            addChildOf(node.id, "down");
                          } else {
                            addChildOf(p.id, "down");
                          }
                        }
                      }}
                    />
                  </div>
                );
              })}
            </div>
            </div>
          </div>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--rule)] bg-[rgba(255,252,240,0.5)] px-4 py-2.5">
            <span className="label-mono inline-flex items-center gap-3">
              <span>Selected · <span className="text-[color:var(--ink)]">{selectedNode.label || "Untitled"}</span></span>
              {view === "canvas" && (
                <button
                  type="button"
                  className="zoom-pill"
                  title="Reset zoom (⌘0)"
                  onClick={() => setZoom(1)}
                >
                  {Math.round(zoom * 100)}%
                </button>
              )}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">type</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">new sibling</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">Tab</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">child</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">⏎</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">sibling</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">↑↓←→</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">move</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">drag</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">pan</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">⌘</span>+<span className="kbd">drag</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">select</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">/</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">notes</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">⌘</span>+<span className="kbd">K</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">palette</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">⌘</span>+<span className="kbd">P</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">workspaces</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">⌘</span>+<span className="kbd">L</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">view</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">⌘</span>+<span className="kbd">⌫</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">delete</span>
              </span>
              <span className="mono inline-flex items-center gap-1.5 rounded border border-[color:var(--rule)] bg-[color:var(--paper-card)] px-2 py-1 text-[10.5px] text-[color:var(--ink-soft)]">
                <span className="kbd">⌘</span>+<span className="kbd">Z</span>
                <span className="ml-0.5 text-[color:var(--ink-faint)]">undo</span>
              </span>
            </div>
          </footer>
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        nodes={paletteNodes}
        commands={paletteCommands}
        onSelectNode={(id) => selectNode(id)}
        onOpenSubtree={(id) => openSubtree(id)}
      />

      <NotesPopover
        open={notesOpen}
        nodeLabel={selectedNode.label}
        value={selectedNode.notes}
        onChange={(value) => setNodeField(selectedNode.id, "notes", value)}
        onClose={() => setNotesOpen(false)}
      />

      <WorkspacePicker
        open={workspacePickerOpen}
        workspaces={workspaceEntries}
        onClose={() => setWorkspacePickerOpen(false)}
        onSwitch={(id) => switchWorkspace(id)}
        onCreate={() => createWorkspace()}
        onDelete={(id) => deleteWorkspace(id)}
      />

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
