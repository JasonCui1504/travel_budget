"use client";

import { useState } from "react";
import type { Todo } from "@/lib/queries";
import { api, btnCls, ghostCls, inputCls } from "../../api";

/** The trip's urgent to-dos, above its calendar. Open ones are also under this trip in the Trips page's "TO DOs" and are in the budget page's list. */
export default function UrgentTodos({
  todos,
  tripId,
  busy,
  run,
}: {
  todos: Todo[];
  tripId: number;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showDone, setShowDone] = useState(false);
  const open = todos.filter((t) => !t.done);
  const done = todos.filter((t) => t.done);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (await run(() => api("todos", "POST", { text: t, trip_id: tripId, urgent: true }))) setText("");
  }

  const row = (t: Todo) => (
    <li key={t.id} className="flex items-center gap-2.5 border-t border-line py-1.5 text-sm first:border-t-0">
      <input
        type="checkbox"
        checked={t.done}
        disabled={busy}
        onChange={() => run(() => api(`todos/${t.id}`, "PUT", { done: !t.done }))}
        className="h-4 w-4 shrink-0"
        aria-label={`Mark “${t.text}” ${t.done ? "not done" : "done"}`}
      />
      {editingId === t.id ? (
        <input
          autoFocus
          defaultValue={t.text}
          maxLength={200}
          aria-label="Edit to-do"
          onBlur={(e) => {
            const v = e.target.value.trim();
            setEditingId(null);
            if (v && v !== t.text) run(() => api(`todos/${t.id}`, "PUT", { text: v }));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setEditingId(null);
          }}
          className={`${inputCls} min-w-0 flex-1 py-0.5`}
        />
      ) : (
        <button
          className={`min-w-0 flex-1 text-left [overflow-wrap:anywhere] ${t.done ? "text-faint line-through" : "text-prose"}`}
          title="Click to edit"
          onClick={() => setEditingId(t.id)}
        >
          {t.text}
        </button>
      )}
      <button
        className={`${ghostCls} hover:text-red-400`}
        disabled={busy}
        aria-label={`Delete ${t.text}`}
        onClick={() => run(() => api(`todos/${t.id}`, "DELETE"))}
      >
        ✕
      </button>
    </li>
  );

  return (
    <section className={`rounded-lg border bg-surface p-4 ${open.length ? "border-[#e66767]/50" : "border-line"}`}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className={`text-sm font-medium ${open.length ? "text-[#e66767]" : "text-subtle"}`}>Urgent to-dos</h2>
        {open.length > 0 && <span className="rounded-full bg-[#e6676726] px-2 py-0.5 text-xs text-[#e66767]">{open.length}</span>}
      </div>
      {open.length > 0 && <ul className="mb-3">{open.map(row)}</ul>}
      <form onSubmit={add} className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add something urgent, e.g. Check in online"
          aria-label="New urgent to-do"
          maxLength={200}
          className={`${inputCls} min-w-0 flex-1`}
        />
        <button className={btnCls} disabled={busy || !text.trim()}>
          Add
        </button>
      </form>
      {done.length > 0 && (
        <div className="mt-2">
          <button className={ghostCls} onClick={() => setShowDone(!showDone)}>
            {showDone ? "Hide" : "Show"} {done.length} done
          </button>
          {showDone && <ul className="mt-1">{done.map(row)}</ul>}
        </div>
      )}
    </section>
  );
}
