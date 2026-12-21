import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./design.css";
import { AppShell } from "@/components/shell/AppShell.tsx";
import { Pwa } from "@/components/Pwa.tsx";

export const metadata: Metadata = {
  title: "Bloomie",
  description: "Training dashboard and auto-coach",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Bloomie", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Sprint 20: the browser and phone chrome match the grouped background.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Pwa />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
