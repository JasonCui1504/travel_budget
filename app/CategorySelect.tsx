"use client";

/**
 * The expense-type picker. Only the fixed categories can be chosen; a value
 * from before the list changed is still shown (marked "old") so editing that
 * row doesn't silently relabel it.
 */
export function CategorySelect({
  categories,
  value,
  onChange,
  placeholder,
  className,
}: {
  categories: readonly string[];
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  const legacy = value && !categories.includes(value) ? value : null;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={className} aria-label="Expense type">
      <option value="">{placeholder}</option>
      {categories.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
      {legacy && <option value={legacy}>{legacy} (old)</option>}
    </select>
  );
}
