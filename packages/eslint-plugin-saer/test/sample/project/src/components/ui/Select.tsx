export function Select({ label, options }: { label: string; options: string[] }) {
  return (
    <label className="grid gap-2 text-sm text-ink">
      {label}
      <select className="min-h-11 rounded-md border border-ink-muted bg-surface px-3 text-ink focus-visible:ring-2 focus-visible:ring-brand">
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}
