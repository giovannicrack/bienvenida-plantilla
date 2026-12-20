import { TrackerPage } from "@/components/tracker/tracker-page";

// Vista del tracker en SIMULACIÓN, como la vería un invitado (sólo admin).
export default function Page() {
  return (
    <main className="mx-auto max-w-md px-4 py-5">
      <TrackerPage channel="sim" />
    </main>
  );
}
