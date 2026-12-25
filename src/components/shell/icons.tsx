// Line icons for the menu, 24×24, drawn in currentColor.
import type { TabKey } from "@/lib/nav.ts";

const P: Record<TabKey | "more" | "collapse", string> = {
  overview: "M3 11.5 12 4l9 7.5M5.5 9.5V20h4.5v-5.5h4V20h4.5V9.5",
  activities: "M3 12h4l2.5-6 5 12 2.5-6h4",
  calendar: "M4 6.5h16V20H4zM4 10.5h16M8.5 3.5v5M15.5 3.5v5",
  plan: "M9 6.5h11M9 12h11M9 17.5h11M4 6.5l1 1 2-2M4 12l1 1 2-2M4 17.5l1 1 2-2",
  metrics: "M4 20V10M9.5 20V4M15 20v-7M20.5 20v-11",
  nutrition: "M7 3v7.5a2 2 0 0 0 4 0V3M9 12.5V21M17 21V3c-2 1.5-3 4-3 7v3h3",
  routes: "M6 19a2 2 0 1 0 0-.01M18 5a2 2 0 1 0 0-.01M6 17V9a3 3 0 0 1 3-3h3M18 7v8a3 3 0 0 1-3 3h-3",
  coach: "M4 5.5h16v10H10l-4.5 4v-4H4z",
  settings: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  collapse: "M15 5l-7 7 7 7",
};

export function Icon({ name, size = 20 }: { name: keyof typeof P; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 3.2 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={P[name]} />
    </svg>
  );
}
