// The app's menu (Sprint 16): one obvious home for every page.
// Sidebar on a computer, a bottom bar with the 5 most-used tabs on the phone.

export type TabKey = "overview" | "activities" | "calendar" | "plan" | "metrics" | "nutrition" | "routes" | "coach" | "settings";
export type Tab = { key: TabKey; label: string; href: string; hint: string; soon?: string };

export const TABS: Tab[] = [
  { key: "overview", label: "Overview", href: "/", hint: "How am I today, and what's next?" },
  { key: "activities", label: "Activities", href: "/activities", hint: "What have I done?" },
  { key: "calendar", label: "Calendar", href: "/calendar", hint: "When?" },
  { key: "plan", label: "Plan", href: "/plan", hint: "What do I need to do, and am I on track?" },
  { key: "metrics", label: "Metrics", href: "/metrics", hint: "What do my numbers say?" },
  { key: "nutrition", label: "Nutrition", href: "/nutrition", hint: "What should I eat or order today?", soon: "Coming in Sprint 18" },
  { key: "routes", label: "Routes", href: "/routes", hint: "Where do I ride or run?", soon: "Coming in Sprint 19" },
  { key: "coach", label: "Coach", href: "/coach", hint: "Explain, change or automate something." },
];
export const SETTINGS: Tab = { key: "settings", label: "Settings", href: "/settings", hint: "Zones, sports, calendar, system." };

/** The phone's bottom bar; everything else sits under More. */
export const MOBILE_PRIMARY: TabKey[] = ["overview", "calendar", "plan", "activities"];

/** Which main tab a path belongs to. */
export function tabFor(path: string): TabKey | null {
  const p = path.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (p === "/") return "overview";
  if (p.startsWith("/activities") || p.startsWith("/activity/")) return "activities";
  if (p.startsWith("/calendar")) return "calendar";
  if (p.startsWith("/plan")) return "plan";
  if (p.startsWith("/metrics")) return "metrics";
  if (p.startsWith("/nutrition")) return "nutrition";
  if (p.startsWith("/routes")) return "routes";
  if (p.startsWith("/coach") || p === "/settings/memory") return "coach";
  if (p.startsWith("/settings")) return "settings";
  return null;
}

export type SubTab = { label: string; href: string; match: (p: string) => boolean };
const ISO_DAY = /^\/metrics\/\d{4}-\d{2}-\d{2}$/;

export const PLAN_TABS: SubTab[] = [
  { label: "To do", href: "/plan", match: (p) => p === "/plan" || p.startsWith("/plan/session/") },
  { label: "Progress", href: "/plan/progress", match: (p) => p.startsWith("/plan/progress") || p.startsWith("/plan/insights") },
  { label: "Season", href: "/plan/season", match: (p) => p.startsWith("/plan/season") },
  { label: "Events", href: "/plan/events", match: (p) => p.startsWith("/plan/events") || p.startsWith("/plan/race/") },
  { label: "Library", href: "/plan/library", match: (p) => p.startsWith("/plan/library") },
  { label: "History", href: "/plan/history", match: (p) => p.startsWith("/plan/history") },
];

export const METRICS_TABS: SubTab[] = [
  { label: "Health", href: "/metrics", match: (p) => p === "/metrics" || ISO_DAY.test(p) },
  { label: "Fitness", href: "/metrics/fitness", match: (p) => p.startsWith("/metrics/fitness") },
  { label: "Performance", href: "/metrics/performance", match: (p) => p.startsWith("/metrics/performance") },
  { label: "Peaks", href: "/metrics/peaks", match: (p) => p.startsWith("/metrics/peaks") },
  { label: "Load", href: "/metrics/load", match: (p) => p.startsWith("/metrics/load") },
  { label: "Strength", href: "/metrics/strength", match: (p) => p.startsWith("/metrics/strength") },
];

/** Old addresses (before Sprint 16) and where they live now. Query strings carry over. */
export const LEGACY_REDIRECTS: { source: string; destination: string }[] = [
  { source: "/insights", destination: "/plan/insights" },
  { source: "/performance", destination: "/metrics/performance" },
  { source: "/peaks", destination: "/metrics/peaks" },
  { source: "/dashboard", destination: "/metrics/load" },
  { source: "/strength", destination: "/metrics/strength" },
];
