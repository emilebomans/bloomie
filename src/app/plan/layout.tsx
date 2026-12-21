import type { ReactNode } from "react";
import { SubTabs } from "@/components/shell/SubTabs.tsx";

export default function PlanLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SubTabs set="plan" />
      {children}
    </>
  );
}
