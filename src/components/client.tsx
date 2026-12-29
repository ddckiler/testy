"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "./ui";

export function SubmitButton({ children, pending, variant }: { children: ReactNode; pending?: ReactNode; variant?: "primary" | "signal" | "secondary" | "danger" | "ghost" }) {
  const { pending: busy } = useFormStatus();
  return (
    <Button type="submit" disabled={busy} variant={variant}>
      {busy ? (pending ?? "Зачекайте…") : children}
    </Button>
  );
}

/** Сторінка, що чекає на worker чи учнів, оновлює себе сама. */
export function AutoRefresh({ every = 3000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export function PrintButton({ children = "Друкувати" }: { children?: ReactNode }) {
  return (
    <Button type="button" variant="secondary" onClick={() => window.print()} className="print:hidden">
      {children}
    </Button>
  );
}
