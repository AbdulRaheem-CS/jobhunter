"use client";

import { useFormStatus } from "react-dom";

export function Submit({
  children,
  className,
  pendingText,
  name,
  value,
}: {
  children: React.ReactNode;
  className?: string;
  pendingText?: string;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} name={name} value={value}>
      {pending ? pendingText || "…" : children}
    </button>
  );
}
