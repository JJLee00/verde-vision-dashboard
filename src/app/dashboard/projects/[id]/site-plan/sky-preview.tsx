"use client";

import { useEffect, useState } from "react";
import { LivingBlueprint } from "@/lib/viewer/LivingBlueprint";
import { events } from "@/lib/viewer/light/sky";
import type { ProjectFileJSON } from "@/lib/viewer/types";

export function SkyPreview({ project }: { project: ProjectFileJSON }) {
  const [cue, setCue] = useState({ index: -1, serial: 0, all: false });
  useEffect(() => {
    if (cue.index < 0) return;
    const timer = setTimeout(() => {
      const more = cue.all && cue.index + 1 < events.length;
      setCue({ index: more ? cue.index + 1 : -1, serial: cue.serial + 1, all: more });
    }, events[cue.index][2] * 1000 + (cue.all ? 750 : 150));
    return () => clearTimeout(timer);
  }, [cue]);

  return (
    <section className="fixed inset-0 z-[80] bg-slate-950" data-sky-preview=""
      data-trigger={cue.index < 0 ? "" : cue.index + ":" + cue.serial}>
      <LivingBlueprint project={project} projectName={project.projectName} embed interactive night showPrices={false} />
      <div role="group" aria-label="Preview night sky events"
        className="absolute inset-x-3 bottom-6 z-10 mx-auto flex w-fit max-w-[95vw] flex-wrap justify-center gap-1 rounded-3xl border border-white/15 bg-[#0a1327]/85 p-2 text-sm text-white shadow-xl backdrop-blur-md">
        {events.map(([name], index) => (
          <button key={name} data-index={index} aria-pressed={cue.index === index}
            onClick={() => setCue({ index, serial: cue.serial + 1, all: false })}
            className="cursor-pointer rounded-full px-3 py-2 hover:bg-white/15 aria-pressed:bg-[#ffdfae] aria-pressed:text-slate-950">
            {name[0].toUpperCase() + name.slice(1)}
          </button>
        ))}
        <button className="cursor-pointer rounded-full bg-white/15 px-4 py-2 font-semibold hover:bg-white/25"
          onClick={() => setCue({ index: cue.all ? cue.index : 0, serial: cue.all ? cue.serial : cue.serial + 1, all: !cue.all })}>
          {cue.all ? "Stop after this" : "▶ Play all"}
        </button>
      </div>
    </section>
  );
}
