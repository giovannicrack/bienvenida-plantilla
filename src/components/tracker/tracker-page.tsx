"use client";

import { useConfig } from "../config-context";
import { SectionTitle, Spinner } from "../postal";
import { TrackerView } from "./tracker-view";
import { useTracker } from "./use-tracker";

export function TrackerPage({ channel = "live" }: { channel?: "live" | "sim" }) {
  const c = useConfig();
  const { data, error } = useTracker(channel);
  return (
    <div className="space-y-5 pb-4">
      {channel === "sim" && (
        <div className="airmail-band rounded-xl p-[6px]">
          <p className="rounded-lg bg-ink text-sol text-center font-mono font-bold py-2 tracking-widest">SIMULACIÓN · sólo admin</p>
        </div>
      )}
      <SectionTitle kicker="Seguimiento de envío" title={`¿Dónde está ${c.name}?`} />
      {data ? (
        <TrackerView st={data} />
      ) : error ? (
        <p className="text-sello font-semibold">{error.message}</p>
      ) : (
        <Spinner label="Rastreando el paquete" />
      )}
    </div>
  );
}
