"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { GlobeLocation, GlobeView } from "@/components/globe/interactive-globe";
import { cn } from "@/lib/utils";

const InteractiveGlobe = dynamic(
  () => import("@/components/globe/interactive-globe").then((m) => m.InteractiveGlobe),
  { ssr: false }
);

interface MapExplorerProps {
  /** Already sorted oldest first. */
  locations: GlobeLocation[];
  initialView: GlobeView;
  timelineTitle: string;
  timelineHint: string;
}

/** The globe and the timeline drive each other: hovering a row lights its marker, picking one flies there. */
export function MapExplorer({ locations, initialView, timelineTitle, timelineHint }: MapExplorerProps) {
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [highlightId, setHighlightId] = React.useState<string | null>(null);
  const rowRefs = React.useRef(new Map<string, HTMLLIElement>());

  // Keep the current stop in view as the tour moves down the list, without moving the page.
  React.useEffect(() => {
    if (!activeId) return;
    const row = rowRefs.current.get(activeId);
    const list = row?.parentElement?.parentElement;
    if (!row || !list || list.scrollHeight <= list.clientHeight) return;
    const top = row.offsetTop - list.clientHeight / 2;
    list.scrollTo({ top, behavior: "smooth" });
  }, [activeId]);

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <InteractiveGlobe
        locations={locations}
        initialView={initialView}
        activeId={activeId}
        onActiveChange={setActiveId}
        highlightId={highlightId}
        className="aspect-square w-full sm:aspect-auto sm:h-[calc(100svh-15rem)] sm:min-h-[520px]"
      />

      <section aria-label={timelineTitle} className="flex min-h-0 flex-col xl:h-[calc(100svh-15rem)] xl:min-h-[520px]">
        <div className="border-b border-border pb-3">
          <h2 className="font-serif text-2xl font-normal tracking-[-0.02em]">{timelineTitle}</h2>
          <p className="text-xs text-muted-foreground">{timelineHint}</p>
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto">
          <ol>
            {locations.map((loc) => {
              const isActive = loc.id === activeId;
              return (
                <li
                  key={loc.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(loc.id, el);
                    else rowRefs.current.delete(loc.id);
                  }}
                  onMouseEnter={() => setHighlightId(loc.id)}
                  onMouseLeave={() => setHighlightId(null)}
                  className={cn(
                    "group grid grid-cols-[3.75rem_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-border py-2.5 transition-colors",
                    isActive && "bg-accent"
                  )}
                >
                  <span className="ps-1 font-mono text-[11px] text-muted-foreground">{loc.year ?? "—"}</span>
                  <button
                    type="button"
                    onClick={() => setActiveId(loc.id)}
                    onFocus={() => setHighlightId(loc.id)}
                    onBlur={() => setHighlightId(null)}
                    aria-current={isActive ? "true" : undefined}
                    className="line-clamp-2 text-start text-sm leading-snug text-foreground"
                  >
                    {loc.name}
                  </button>
                  <Link
                    href={`/a/${loc.id}`}
                    className="pe-1 text-xs text-muted-foreground underline-offset-4 opacity-0 transition-opacity hover:text-foreground hover:underline focus-visible:opacity-100 group-hover:opacity-100 max-xl:opacity-100"
                  >
                    Read
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      </section>
    </div>
  );
}
