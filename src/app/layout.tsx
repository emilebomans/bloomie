import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Nav } from "@/components/Nav.tsx";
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
        <Nav />
        <Pwa />
        {children}
      </body>
    </html>
  );
}
