"use client";
// Drag a planned session to another day in the Calendar. The move goes through
// the same safety rules as everything else; a refused move says which rule
// stopped it. On a phone, use "Move to" on the session's page.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { moveSession } from "@/app/plan/compiler-actions.ts";

export function CalendarDnD() {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let dragId: number | null = null;
    const dayOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest(".day[data-date]") as HTMLElement | null) : null);
    const clear = () => document.querySelectorAll(".day.drop-ok").forEach((d) => d.classList.remove("drop-ok"));
    const onStart = (e: DragEvent) => {
      const el = e.target instanceof Element ? (e.target.closest("[data-session-id]") as HTMLElement | null) : null;
      if (!el) return;
      dragId = Number(el.dataset.sessionId);
      e.dataTransfer?.setData("text/plain", String(dragId));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    };
    const onOver = (e: DragEvent) => {
      const d = dayOf(e.target);
      if (!d || dragId === null) return;
      e.preventDefault();
      clear();
      d.classList.add("drop-ok");
    };
    const onDrop = async (e: DragEvent) => {
      const d = dayOf(e.target);
      clear();
      if (!d || dragId === null) return;
      e.preventDefault();
      const id = dragId;
      dragId = null;
      setBusy(true);
      try {
        const r = await moveSession(id, d.dataset.date as string);
        if (r.message) setMsg({ ok: r.ok, text: r.message });
        if (r.ok) router.refresh();
      } catch {
        setMsg({ ok: false, text: "The move couldn't be saved. Try again." });
      } finally {
        setBusy(false);
      }
    };
    const onEnd = () => {
      dragId = null;
      clear();
    };
    document.addEventListener("dragstart", onStart);
    document.addEventListener("dragover", onOver);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragend", onEnd);
    return () => {
      document.removeEventListener("dragstart", onStart);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragend", onEnd);
    };
  }, [router]);

  return (
    <div aria-live="polite">
      {busy ? <p className="notice small">Checking the move…</p> : msg ? <p className={`notice${msg.ok ? "" : " warn"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p> : null}
    </div>
  );
}
