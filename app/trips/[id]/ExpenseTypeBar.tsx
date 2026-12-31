"use client";

import { useEffect, useRef, useState } from "react";
import type { ExpenseTypeTotal } from "@/lib/expense-types";
import { usd } from "../../api";

/**
 * A trip's spending as one bar split by expense type, with the types and their
 * shares as its legend. Hover (or tap, or tab to) a segment or its legend entry
 * for the exact amount. A type whose credits outweigh its costs has no segment,
 * so its amount stands in the legend instead.
 */
export default function ExpenseTypeBar({ rows, colors }: { rows: ExpenseTypeTotal[]; colors: Map<string, string> }) {
  const [active, setActive] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // A tap has no "leave": tapping anywhere else closes the readout.
  useEffect(() => {
    if (!active) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [active]);

  const drawn = rows.filter((r) => r.total > 0);
  const whole = drawn.reduce((t, r) => t + r.total, 0);
  const parts = drawn.map((r, i) => {
    const share = (r.total / whole) * 100;
    const before = drawn.slice(0, i).reduce((t, x) => t + x.total, 0);
    return {
      ...r,
      share,
      middle: (before / whole) * 100 + share / 2,
      pct: share < 1 ? "<1%" : `${Math.round(share)}%`,
      logged: [
        r.count > 0 && `${r.count} ${r.count === 1 ? "expense" : "expenses"}`,
        r.credits > 0 && `${r.credits} ${r.credits === 1 ? "credit" : "credits"}`,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  });
  const sel = parts.find((p) => p.category === active);
  const show = (category: string) => ({
    onPointerEnter: () => setActive(category),
    // Touch "leaves" as soon as the finger lifts, which would close what the tap just opened.
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && setActive(null),
    onClick: () => setActive(category),
  });

  return (
    <div ref={box}>
      <div className="relative">
        <div className="flex h-3.5 w-full gap-0.5 overflow-hidden rounded bg-line" aria-hidden>
          {parts.map((p) => (
            <div
              key={p.category}
              {...show(p.category)}
              className="min-w-0.5 transition-opacity"
              style={{ width: `${p.share}%`, background: colors.get(p.category), opacity: !sel || sel === p ? 1 : 0.35 }}
            />
          ))}
        </div>
        {sel && (
          <div
            role="tooltip"
            className="pointer-events-none absolute bottom-full z-10 mb-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs shadow-lg"
            // Over the segment's middle, sliding inwards near the ends so it never leaves the box.
            style={{ left: `${sel.middle}%`, transform: `translateX(-${sel.middle}%)` }}
          >
            <span className="block font-medium tabular-nums text-prose">
              {usd(sel.total)} · {sel.pct}
            </span>
            <span className="text-subtle">
              {sel.category} · {sel.logged}
            </span>
          </div>
        )}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-faint">
        {parts.map((p) => (
          <li key={p.category}>
            <button
              type="button"
              {...show(p.category)}
              onFocus={() => setActive(p.category)}
              onBlur={() => setActive(null)}
              aria-label={`${p.category}: ${usd(p.total)}, ${p.pct}, ${p.logged}`}
              className={`flex cursor-default items-center gap-1.5 py-0.5 transition-colors ${sel === p ? "text-prose" : ""}`}
            >
              <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: colors.get(p.category) }} />
              {p.category} <span className="tabular-nums text-subtle">{p.pct}</span>
            </button>
          </li>
        ))}
        {rows
          .filter((r) => r.total <= 0)
          .map((r) => (
            <li key={r.category} className="flex items-center gap-1.5 py-0.5" title="Credits cover this type, so it isn't in the bar">
              <span className="h-2 w-2 shrink-0 rounded-sm border" style={{ borderColor: colors.get(r.category) }} />
              {r.category} <span className="tabular-nums">{usd(r.total)}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}
