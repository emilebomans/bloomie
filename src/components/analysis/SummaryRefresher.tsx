"use client";
// Asks for a model-written summary after the page has loaded, so the page
// never waits for the model, then shows it.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { writeSummaryAction } from "@/app/activity/[id]/summary-action.ts";

export function SummaryRefresher({ id }: { id: number }) {
  const router = useRouter();
  const started = useRef(false);
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    writeSummaryAction(id)
      .then((r) => {
        setState(r.written ? "done" : "failed");
        if (r.written) router.refresh();
      })
      .catch(() => setState("failed"));
  }, [id, router]);
  if (state === "done" || state === "failed") return null;
  return <p className="small muted" style={{ margin: "6px 0 0" }} aria-live="polite">Writing a fuller summary…</p>;
}
