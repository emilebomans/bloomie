import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Nav } from "@/components/Nav.tsx";

export const metadata: Metadata = {
  title: "Bloomie",
  description: "Training dashboard and auto-coach",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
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
        {children}
      </body>
    </html>
  );
}
