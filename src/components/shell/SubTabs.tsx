"use client";
// Sub-tabs under Plan and Metrics.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { METRICS_TABS, PLAN_TABS, type SubTab } from "@/lib/nav.ts";

const SETS: Record<"plan" | "metrics", { label: string; tabs: SubTab[] }> = {
  plan: { label: "Plan", tabs: PLAN_TABS },
  metrics: { label: "Metrics", tabs: METRICS_TABS },
};

export function SubTabs({ set }: { set: "plan" | "metrics" }) {
  const path = (usePathname() ?? "").replace(/\/+$/, "") || "/";
  const { label, tabs } = SETS[set];
  return (
    <div className="subtabs-wrap">
      <nav className="subtabs" aria-label={`${label} sections`}>
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.match(path) ? "page" : undefined}>{t.label}</Link>
        ))}
      </nav>
    </div>
  );
}
