"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Today" },
  { href: "/plan", label: "Plan" },
  { href: "/insights", label: "Insights" },
  { href: "/coach", label: "Coach" },
  { href: "/calendar", label: "Calendar" },
  { href: "/performance", label: "Performance" },
  { href: "/peaks", label: "Peaks" },
  { href: "/strength", label: "Strength" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/metrics", label: "Metrics" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  const path = usePathname();
  if (path.startsWith("/login") || path.startsWith("/auth")) return null;
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href) || (href === "/calendar" && path.startsWith("/activity")));
  return (
    <div className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="wordmark">Bloomie</Link>
        <nav className="nav" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={active(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
