"use client";
// Registers the service worker and shows a note while offline (Sprint 15).
import { useEffect, useState } from "react";

export function Pwa() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const secure = location.protocol === "https:" || location.hostname === "localhost";
    if ("serviceWorker" in navigator && secure) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <p className="offline-note" role="status">
      Offline: this is the copy from your last visit. Changes need a connection.
    </p>
  );
}
