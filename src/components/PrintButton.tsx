"use client";

export function PrintButton() {
  return (
    <button type="button" className="quiet no-print" onClick={() => window.print()}>
      Print
    </button>
  );
}
