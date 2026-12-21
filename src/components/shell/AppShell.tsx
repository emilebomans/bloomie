"use client";
// The app frame (Sprint 16): a left sidebar on a computer (collapsible to
// icons), a bottom bar on the phone with More for the rest, and a Coach button
// on every page.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { MOBILE_PRIMARY, SETTINGS, TABS, tabFor, type Tab } from "@/lib/nav.ts";
import { Icon } from "./icons.tsx";

const KEY = "bloomie.sidebar.collapsed";

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "/";
  const [collapsed, setCollapsed] = useState(false);
  const [more, setMore] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(KEY) === "1");
    } catch {
      /* storage can be unavailable; the sidebar just starts open */
    }
  }, []);
  useEffect(() => setMore(false), [path]);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);

  if (path.startsWith("/login") || path.startsWith("/auth")) return <>{children}</>;

  const current = tabFor(path);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      window.localStorage.setItem(KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  };
  const item = (t: Tab, cls: string) =>
    t.soon ? (
      <span key={t.key} className={`${cls} soon`} title={`${t.label}: ${t.soon}`} aria-disabled="true">
        <Icon name={t.key} />
        <span className="lbl">{t.label}</span>
        <span className="tag">soon</span>
      </span>
    ) : (
      <Link key={t.key} href={t.href} className={cls} aria-current={current === t.key ? "page" : undefined} title={collapsed ? t.label : t.hint}>
        <Icon name={t.key} />
        <span className="lbl">{t.label}</span>
      </Link>
    );
  const primary = TABS.filter((t) => MOBILE_PRIMARY.includes(t.key));
  const rest = [...TABS.filter((t) => !MOBILE_PRIMARY.includes(t.key)), SETTINGS];
  const moreActive = current !== null && !MOBILE_PRIMARY.includes(current);

  return (
    <div className={`app${collapsed ? " collapsed" : ""}`}>
      <aside className="sidebar" aria-label="Main menu">
        <div className="side-head">
          <Link href="/" className="wordmark">{collapsed ? "B" : "Bloomie"}</Link>
          <button type="button" className="side-toggle" onClick={toggle} aria-label={collapsed ? "Expand the menu" : "Collapse the menu"} aria-expanded={!collapsed}>
            <Icon name="collapse" size={16} />
          </button>
        </div>
        <nav className="side-nav">{TABS.map((t) => item(t, "side-item"))}</nav>
        <nav className="side-foot">{item(SETTINGS, "side-item")}</nav>
      </aside>

      <div className="app-main">{children}</div>

      {current !== "coach" ? (
        <Link href="/coach" className="coach-fab" aria-label="Ask the coach">
          <Icon name="coach" size={22} />
          <span className="lbl">Coach</span>
        </Link>
      ) : null}

      <nav className="bottombar" aria-label="Main menu">
        {primary.map((t) => item(t, "bb-item"))}
        <button type="button" className="bb-item" aria-expanded={more} aria-controls="more-sheet" aria-current={moreActive ? "page" : undefined} onClick={() => setMore(!more)}>
          <Icon name="more" />
          <span className="lbl">More</span>
        </button>
      </nav>
      {more ? (
        <>
          <button type="button" className="sheet-scrim" aria-label="Close" onClick={() => setMore(false)} />
          <div className="sheet" id="more-sheet" role="dialog" aria-label="More">
            {rest.map((t) => item(t, "sheet-item"))}
          </div>
        </>
      ) : null}
    </div>
  );
}
