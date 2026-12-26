"use client";

export function PrintButton({ label = "🖨 Drukuj raport" }: { label?: string }) {
  return (
    <button type="button" className="btn-primary" onClick={() => window.print()}>
      {label}
    </button>
  );
}
