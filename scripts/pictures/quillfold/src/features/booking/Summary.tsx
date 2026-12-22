import { Trash2 } from "lucide-react";
import { TextLink } from "../../components/ui/TextLink";

export function Summary({ places, onRemove }: { places: number; onRemove: () => void }) {
  return (
    <section className="grid gap-4 rounded-lg bg-surface p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Your booking</h2>
        <button onClick={onRemove} className="rounded-md p-3 focus-visible:ring-2 focus-visible:ring-brand">
          <Trash2 />
        </button>
      </div>
      <p>
        <strong style={{ color: "#5c4cd8" }}>{places} places</strong> held for ten minutes.
      </p>
      <p className="bg-surface text-sm text-[#a3a3ad]">You can cancel up to a day before.</p>
      <TextLink href="/terms">Booking terms</TextLink>
    </section>
  );
}
