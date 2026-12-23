export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="text-brand underline focus-visible:ring-2 focus-visible:ring-brand">
      {children}
    </a>
  );
}
