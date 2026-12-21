import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AppShell } from "@/components/shell/AppShell.tsx";
import { Pwa } from "@/components/Pwa.tsx";

export const metadata: Metadata = {
  title: "Bloomie",
  description: "Training dashboard and auto-coach",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Bloomie", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#1d4a3c",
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
