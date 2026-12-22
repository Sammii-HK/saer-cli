export function Tabs({ items, current }: { items: string[]; current: string }) {
  return (
    <div role="tablist" className="flex gap-4 border-b border-line">
      {items.map((item) => (
        <button key={item} role="tab" aria-selected={item === current} className="min-h-11 px-2 text-ink focus-visible:ring-2 focus-visible:ring-brand">
          {item}
        </button>
      ))}
    </div>
  );
}
