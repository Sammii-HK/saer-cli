import { BookingForm } from "./features/booking/BookingForm";
import { Summary } from "./features/booking/Summary";
import { ClassCard } from "./features/classes/ClassCard";

export function App() {
  return (
    <main className="grid gap-6 bg-canvas p-8 text-ink">
      <ClassCard title="Bookbinding for beginners" photo="/bookbinding.jpg" when="Saturday, 10am" />
      <BookingForm full={false} />
      <Summary places={2} onRemove={() => {}} />
    </main>
  );
}
