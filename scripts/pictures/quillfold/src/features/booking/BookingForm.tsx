import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";

export function BookingForm({ full }: { full: boolean }) {
  return (
    <form className="grid gap-[1.25rem] rounded-[14px] bg-surface p-[1.5rem]">
      <h2 className="text-lg font-semibold">Book a place</h2>
      <div className="grid gap-2">
        <label className="text-sm">Your name</label>
        <input name="name" className="rounded-md border border-ink-muted px-3 py-2 outline-none" />
      </div>
      <div className="grid gap-2">
        <label className="text-sm">Email address</label>
        <input name="email" type="email" className="rounded-md border border-ink-muted px-3 py-2 focus-visible:ring-2 focus-visible:ring-brand" />
      </div>
      <Select label="How many places?" options={["1", "2", "3"]} />
      {full ? <p className="notice text-[#c0362c]">This class is full.</p> : null}
      <Button type="submit">Book</Button>
    </form>
  );
}
