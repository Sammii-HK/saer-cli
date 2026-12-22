export function ClassCard({ title, photo, when }: { title: string; photo: string; when: string }) {
  return (
    <article className="rounded-[14px] border border-line bg-surface p-6">
      <img src={photo} className="mb-4 w-full rounded-md" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-ink-muted">{when}</p>
    </article>
  );
}
