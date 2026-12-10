"use client";

import { useActionState } from "react";
import { approveAllDrafts, runNow, sendApproved, type ActionResult } from "@/lib/actions";
import { Submit } from "./Submit";

export function RunNow() {
  const [state, action, pending] = useActionState<ActionResult | null>(runNow, null);
  return (
    <form action={action} style={{ display: "contents" }}>
      <button className="primary" disabled={pending}>
        {pending ? "Hunting… (1–4 min)" : "Find jobs now"}
      </button>
      {state && !pending && <div className={`msg ${state.ok ? "ok" : "err"}`} style={{ flexBasis: "100%" }}>{state.message}</div>}
    </form>
  );
}

export function SendApprovedButton({ approved, remainingToday }: { approved: number; remainingToday: number }) {
  const [state, action, pending] = useActionState<ActionResult | null>(sendApproved, null);
  const n = Math.min(approved, remainingToday);
  return (
    <form action={action} style={{ display: "contents" }}>
      <button className="good" disabled={pending || n === 0} title={n === 0 && approved ? "Daily limit reached" : ""}>
        {pending ? "Sending…" : `Send approved (${n})`}
      </button>
      {state && !pending && <div className={`msg ${state.ok ? "ok" : "err"}`} style={{ flexBasis: "100%" }}>{state.message}</div>}
    </form>
  );
}

export function ApproveAll({ drafts }: { drafts: number }) {
  return (
    <form action={approveAllDrafts}>
      <Submit pendingText="Approving…">Approve all {drafts} drafts</Submit>
    </form>
  );
}
