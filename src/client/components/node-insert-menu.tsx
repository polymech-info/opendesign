import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { createPortal } from "preact/compat";

export type NodeInsertEntry = {
  key: string;
  label: string;
  sub?: string;
  group?: string;
  haystack: string;
};

type NodeInsertMenuProps = {
  entries: NodeInsertEntry[];
  anchor: { x: number; y: number };
  ariaLabel?: string;
  onPick: (key: string) => void;
  onClose: () => void;
};

export function NodeInsertMenu({
  entries,
  anchor,
  ariaLabel = "Create node",
  onPick,
  onClose,
}: NodeInsertMenuProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => entry.haystack.includes(q));
  }, [entries, query]);

  useEffect(() => {
    setActiveIndex((index) => (index >= filtered.length ? Math.max(0, filtered.length - 1) : index));
  }, [filtered.length]);

  useLayoutEffect(() => {
    const focusSearch = () => {
      searchRef.current?.focus({ preventScroll: true });
      searchRef.current?.select();
    };
    focusSearch();
    const id = window.requestAnimationFrame(focusSearch);
    return () => window.cancelAnimationFrame(id);
  }, []);

  useLayoutEffect(() => {
    let retryFrame = 0;
    const reposition = () => {
      const popover = popoverRef.current;
      if (!popover) {
        retryFrame = window.requestAnimationFrame(reposition);
        return;
      }
      const margin = 8;
      const width = popover.offsetWidth || 340;
      const height = popover.offsetHeight || 360;
      let left = anchor.x + 12;
      left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
      let top = anchor.y + 12;
      if (top + height > window.innerHeight - margin) {
        top = Math.max(margin, anchor.y - height - 12);
      }
      setPos({ left, top });
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.cancelAnimationFrame(retryFrame);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [anchor.x, anchor.y, filtered.length]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [onClose]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const commit = useCallback(
    (index: number) => {
      const entry = filtered[index];
      if (entry) onPick(entry.key);
    },
    [filtered, onPick],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      event.stopPropagation();
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          setActiveIndex((index) => (filtered.length ? (index + 1) % filtered.length : 0));
          break;
        case "ArrowUp":
          event.preventDefault();
          setActiveIndex((index) => (filtered.length ? (index - 1 + filtered.length) % filtered.length : 0));
          break;
        case "Home":
          event.preventDefault();
          setActiveIndex(0);
          break;
        case "End":
          event.preventDefault();
          setActiveIndex(Math.max(0, filtered.length - 1));
          break;
        case "Enter":
          event.preventDefault();
          commit(activeIndex);
          break;
        case "Escape":
          event.preventDefault();
          onClose();
          break;
        default:
          break;
      }
    },
    [activeIndex, commit, filtered.length, onClose],
  );

  const menu = (
    <div
      ref={popoverRef}
      class="opend-node-insert-menu"
      role="dialog"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
    >
      <label class="opend-node-insert-search">
        <input
          ref={searchRef}
          type="search"
          autoFocus
          value={query}
          placeholder="Search nodes"
          onInput={(event) => {
            setQuery((event.target as HTMLInputElement).value);
            setActiveIndex(0);
          }}
        />
      </label>
      <div ref={listRef} class="opend-node-insert-list" role="listbox">
        {filtered.map((entry, index) => {
          const previous = filtered[index - 1];
          const showGroup = Boolean(entry.group && entry.group !== previous?.group);
          return (
            <div key={entry.key} class="opend-node-insert-row">
              {showGroup ? <div class="opend-node-insert-group">{entry.group}</div> : null}
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                data-index={index}
                data-active={index === activeIndex}
                class="opend-node-insert-item"
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => commit(index)}
              >
                <span class="opend-node-insert-item-label">{entry.label}</span>
                {entry.sub ? <small class="opend-node-insert-item-sub">{entry.sub}</small> : null}
              </button>
            </div>
          );
        })}
        {!filtered.length ? <p class="opend-node-insert-empty">No matching nodes</p> : null}
      </div>
    </div>
  );

  return typeof document === "undefined" ? null : createPortal(menu, document.body);
}
