import type { ReactNode } from "react";
import { SubTabs } from "@/components/shell/SubTabs.tsx";

export default function MetricsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SubTabs set="metrics" />
      {children}
    </>
  );
}
