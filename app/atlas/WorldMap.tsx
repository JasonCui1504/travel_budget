"use client";

import { geoNaturalEarth1 } from "d3-geo";
import { useEffect, useMemo, useRef, useState } from "react";
import world from "@/lib/world.json";

// A hand-drawn-style world map in SVG (Natural Earth countries, pre-projected
// by scripts/build-world.mjs): no tiles, no map service. Drag to pan, scroll or
// pinch to zoom. Countries with a pin are lit up.

export const MAP_W = world.width;
export const MAP_H = world.height;
const projection = geoNaturalEarth1()
  .scale(world.scale)
  .translate(world.translate as [number, number]);

export function project(lat: number, lng: number): [number, number] {
  return projection([lng, lat]) ?? [0, 0];
}

export type Pin = { id: number; lat: number; lng: number; label: string; count: number };
/** A pin we think belongs on the map but isn't saved: drawn hollow, click to add it. */
export type SuggestedPin = { key: string; lat: number; lng: number; label: string };
type View = { x: number; y: number; k: number };

const MAX_K = 40;
const clampView = (v: View): View => {
  const k = Math.min(MAX_K, Math.max(1, v.k));
  // Keep the map covering the frame (no panning off into empty space).
  const x = Math.min(0, Math.max(MAP_W - MAP_W * k, v.x));
  const y = Math.min(0, Math.max(MAP_H - MAP_H * k, v.y));
  return { x, y, k };
};

export default function WorldMap({
  pins,
  selected,
  draft,
  adding,
  focus,
  suggested = [],
  onSelect,
  onPick,
  onSuggest,
}: {
  pins: Pin[];
  selected: number | null;
  /** A pin being placed (not saved yet). */
  draft: { lat: number; lng: number } | null;
  /** In "add a place" mode a click drops the draft pin instead of selecting. */
  adding: boolean;
  /** Bumped (new object) to fly the view to a point. */
  focus: { lat: number; lng: number; k?: number } | null;
  suggested?: SuggestedPin[];
  onSelect: (id: number | null) => void;
  onPick: (p: { lat: number; lng: number; country: string }) => void;
  onSuggest?: (key: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const countryEls = useRef(new Map<string, SVGPathElement>());
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<number | null>(null);
  const [hoverSuggest, setHoverSuggest] = useState<string | null>(null);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [animate, setAnimate] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: number; pinch?: number; pin?: number; suggest?: string } | null>(null);
  // Map units per screen pixel, so pins and labels keep the same on-screen size on any screen.
  const [u, setU] = useState(1);
  useEffect(() => {
    const el = svg.current!;
    const ro = new ResizeObserver(() => setU(MAP_W / Math.max(1, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Which countries hold a pin: point-in-shape on the drawn paths themselves.
  useEffect(() => {
    const lit = new Set<string>();
    for (const p of pins) {
      const [x, y] = project(p.lat, p.lng);
      for (const [id, el] of countryEls.current) {
        if (el.isPointInFill(new DOMPoint(x, y))) {
          lit.add(id);
          break;
        }
      }
    }
    // Reads the drawn shapes, so it can only run after they're in the DOM.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisited(lit);
  }, [pins]);

  // Fly to a newly requested point (adjusting state while rendering, not in an effect).
  const [flewTo, setFlewTo] = useState<typeof focus>(null);
  if (focus !== flewTo) {
    setFlewTo(focus);
    if (focus) {
      const [px, py] = project(focus.lat, focus.lng);
      const k = Math.max(view.k, focus.k ?? 4);
      setAnimate(true);
      setView(clampView({ k, x: MAP_W / 2 - px * k, y: MAP_H / 2 - py * k }));
    }
  }

  /** A screen point in map (viewBox) units. */
  function toSvg(clientX: number, clientY: number): [number, number] {
    const el = svg.current!;
    const m = el.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }

  function zoomAt(cx: number, cy: number, factor: number, smooth = false) {
    setAnimate(smooth);
    setView((v) => {
      const k = Math.min(MAX_K, Math.max(1, v.k * factor));
      const f = k / v.k;
      return clampView({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f });
    });
  }

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = svg.current!;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const [cx, cy] = toSvg(e.clientX, e.clientY);
      zoomAt(cx, cy, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  function down(e: React.PointerEvent) {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Read the pin now: once the pointer is captured, later events target the svg.
    const pin = (e.target as Element).closest("[data-pin]");
    const suggest = (e.target as Element).closest("[data-suggest]")?.getAttribute("data-suggest") ?? undefined;
    if (pointers.current.size === 1) gesture.current = { moved: 0, pin: pin ? Number(pin.getAttribute("data-pin")) : undefined, suggest };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { moved: 99, pinch: Math.hypot(a.x - b.x, a.y - b.y) };
    }
    setAnimate(false);
  }

  function move(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !gesture.current) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    if (pointers.current.size === 2 && gesture.current.pinch) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const [cx, cy] = toSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoomAt(cx, cy, d / gesture.current.pinch);
      gesture.current.pinch = d;
      return;
    }
    const [x0, y0] = toSvg(prev.x, prev.y);
    const [x1, y1] = toSvg(now.x, now.y);
    gesture.current.moved += Math.hypot(now.x - prev.x, now.y - prev.y);
    setView((v) => clampView({ ...v, x: v.x + x1 - x0, y: v.y + y1 - y0 }));
  }

  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) return;
    gesture.current = null;
    if (!g || g.moved > 6) return; // a drag, not a click
    if (g.suggest != null) {
      onSuggest?.(g.suggest);
      return;
    }
    if (g.pin != null && !adding) {
      onSelect(g.pin);
      return;
    }
    const [sx, sy] = toSvg(e.clientX, e.clientY);
    const mx = (sx - view.x) / view.k;
    const my = (sy - view.y) / view.k;
    if (!adding) {
      onSelect(null);
      return;
    }
    const ll = projection.invert?.([mx, my]);
    if (!ll || !Number.isFinite(ll[0]) || Math.abs(ll[1]) > 90) return;
    let country = "";
    for (const c of world.countries) {
      if (countryEls.current.get(c.id)?.isPointInFill(new DOMPoint(mx, my))) {
        country = c.name;
        break;
      }
    }
    onPick({ lat: ll[1], lng: ll[0], country });
  }

  const shown = useMemo(() => {
    // Selected pin and hovered pin draw last, on top.
    const order = (p: Pin) => (p.id === selected ? 2 : p.id === hover ? 1 : 0);
    return [...pins].sort((a, b) => order(a) - order(b) || b.lat - a.lat);
  }, [pins, selected, hover]);

  const at = (lat: number, lng: number) => {
    const [px, py] = project(lat, lng);
    return [view.x + px * view.k, view.y + py * view.k];
  };
  const hovered: { lat: number; lng: number; label: string } | undefined =
    suggested.find((s) => s.key === hoverSuggest) ?? pins.find((p) => p.id === (hover ?? selected));
  const ease = animate ? "transform 450ms cubic-bezier(.2,.7,.2,1)" : undefined;

  return (
    <div className="relative overflow-hidden rounded-lg border border-line bg-[#0a0e0d]">
      <svg
        ref={svg}
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        className={`block h-auto w-full touch-none select-none ${adding ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          gesture.current = null;
        }}
        role="img"
        aria-label="World map of the places we've been"
      >
        <defs>
          <radialGradient id="atlas-glow">
            <stop offset="0%" stopColor="#7fd3a0" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#7fd3a0" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: "0 0", transition: ease }}
        >
          <path d={world.graticule} fill="none" stroke="#16201b" strokeWidth={0.5 / view.k} />
          {world.countries.map((c) => {
            const lit = visited.has(c.id);
            return (
              <path
                key={c.id}
                ref={(el) => {
                  if (el) countryEls.current.set(c.id, el);
                  else countryEls.current.delete(c.id);
                }}
                d={c.d}
                fill={lit ? "#2d5a42" : "#1d2a23"}
                stroke={lit ? "#4f8f69" : "#314038"}
                strokeWidth={(lit ? 0.7 : 0.45) / view.k}
                strokeLinejoin="round"
              >
                <title>{c.name}</title>
              </path>
            );
          })}
        </g>

        {/* Pins stay the same size at every zoom, so they're drawn outside the scaled group. */}
        <g style={{ transition: ease }}>
          {suggested.map((s) => {
            const [x, y] = at(s.lat, s.lng);
            const hot = s.key === hoverSuggest;
            return (
              <g
                key={s.key}
                data-suggest={s.key}
                transform={`translate(${x} ${y}) scale(${u})`}
                style={{ transition: ease, cursor: "pointer" }}
                onPointerEnter={() => setHoverSuggest(s.key)}
                onPointerLeave={() => setHoverSuggest((h) => (h === s.key ? null : h))}
              >
                <circle r={10} fill="transparent" />
                <circle
                  r={hot ? 6.5 : 5}
                  fill={hot ? "#7fd3a033" : "#0a0e0d88"}
                  stroke="#7fd3a0"
                  strokeWidth={1.4}
                  strokeDasharray="2.2 1.8"
                  opacity={hot ? 1 : 0.8}
                />
                <text y={hot ? 2.6 : 2.2} textAnchor="middle" fontSize={hot ? 8 : 7} fill="#7fd3a0" pointerEvents="none">
                  +
                </text>
              </g>
            );
          })}
          {shown.map((p) => {
            const [x, y] = at(p.lat, p.lng);
            const on = p.id === selected;
            const hot = on || p.id === hover;
            return (
              <g
                key={p.id}
                data-pin={p.id}
                transform={`translate(${x} ${y}) scale(${u})`}
                style={{ transition: ease, cursor: adding ? "crosshair" : "pointer" }}
                onPointerEnter={() => setHover(p.id)}
                onPointerLeave={() => setHover((h) => (h === p.id ? null : h))}
              >
                <circle r={hot ? 16 : 11} fill="url(#atlas-glow)" />
                <circle r={9} fill="transparent" />
                <circle
                  r={hot ? 5.5 : 4.2}
                  fill={on ? "#e8fff0" : "#7fd3a0"}
                  stroke="#0a0e0d"
                  strokeWidth={1.5}
                />
                {p.count > 0 && !hot && <circle r={1.6} fill="#0a0e0d" />}
              </g>
            );
          })}
          {draft &&
            (() => {
              const [x, y] = at(draft.lat, draft.lng);
              return (
                <g transform={`translate(${x} ${y}) scale(${u})`} pointerEvents="none">
                  <circle r={10} fill="none" stroke="#f0c674" strokeWidth={1.5} strokeDasharray="3 3" />
                  <circle r={4.5} fill="#f0c674" stroke="#0a0e0d" strokeWidth={1.5} />
                </g>
              );
            })()}
        </g>

        {hovered &&
          (() => {
            const [x, y] = at(hovered.lat, hovered.lng);
            if (x < 0 || x > MAP_W || y < 0 || y > MAP_H) return null;
            const w = Math.min(260, hovered.label.length * 6.4 + 18);
            const left = Math.min(MAP_W - (w + 4) * u, Math.max(4 * u, x - (w / 2) * u));
            const top = y - 34 * u < 4 * u ? y + 14 * u : y - 34 * u;
            return (
              <g pointerEvents="none" transform={`translate(${left} ${top}) scale(${u})`}>
                <rect width={w} height={22} rx={3} fill="#141c17" stroke="#2c3a32" />
                <text x={w / 2} y={15} textAnchor="middle" fontSize={11.5} fill="#deeade">
                  {hovered.label.length > 40 ? hovered.label.slice(0, 39) + "…" : hovered.label}
                </text>
              </g>
            );
          })()}
      </svg>

      <div className="absolute right-2 bottom-2 flex flex-col overflow-hidden rounded border border-line bg-surface text-subtle">
        {[
          { label: "+", title: "Zoom in", f: 1.8 },
          { label: "−", title: "Zoom out", f: 1 / 1.8 },
        ].map((b) => (
          <button
            key={b.label}
            title={b.title}
            onClick={() => zoomAt(MAP_W / 2, MAP_H / 2, b.f, true)}
            className="h-7 w-7 border-b border-line text-sm leading-none hover:bg-lift hover:text-prose sm:h-8 sm:w-8 sm:text-base"
          >
            {b.label}
          </button>
        ))}
        <button
          title="Whole world"
          onClick={() => {
            setAnimate(true);
            setView({ x: 0, y: 0, k: 1 });
          }}
          className="h-7 w-7 text-xs hover:bg-lift hover:text-prose sm:h-8 sm:w-8"
        >
          ⤢
        </button>
      </div>
      {adding && (
        <div className="pointer-events-none absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#f0c674]/50 bg-[#141c17]/95 px-4 py-1.5 text-sm whitespace-nowrap text-[#f0c674] shadow-lg">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f0c674] opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#f0c674]" />
          </span>
          {draft ? "Pin dropped — click again to move it" : "Click the map where you went"}
        </div>
      )}
    </div>
  );
}
