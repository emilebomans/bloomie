"use client";
// Asks the browser for the phone's location and posts it (never in the address bar).
import { useRef, useState } from "react";

export function HereButton({ action, date, find, meal }: { action: (f: FormData) => void | Promise<void>; date: string; find?: string; meal?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const lat = useRef<HTMLInputElement>(null);
  const lon = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const go = () => {
    if (!("geolocation" in navigator)) return setMsg("This browser can't share its location.");
    setMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        lat.current!.value = String(p.coords.latitude);
        lon.current!.value = String(p.coords.longitude);
        form.current!.requestSubmit();
      },
      () => setMsg("Location was not shared. Use a saved place instead."),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  };
  return (
    <form ref={form} action={action} style={{ display: "inline" }}>
      <input type="hidden" name="date" value={date} />
      {find ? <input type="hidden" name="find" value={find} /> : null}
      {meal ? <input type="hidden" name="meal" value={meal} /> : null}
      <input ref={lat} type="hidden" name="lat" />
      <input ref={lon} type="hidden" name="lon" />
      <button type="button" className="quiet small-btn" onClick={go}>Use where I am</button>
      {msg ? <span className="small muted"> {msg}</span> : null}
    </form>
  );
}
