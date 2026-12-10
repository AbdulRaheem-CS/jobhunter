"use client";

import { useActionState } from "react";
import { login, type ActionResult } from "@/lib/actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(login, null);
  return (
    <main className="login">
      <div className="card">
        <h1 style={{ marginTop: 4 }}>Job Hunter</h1>
        <p className="sub">Enter your dashboard password.</p>
        <form action={action}>
          <input type="password" name="password" autoFocus required autoComplete="current-password" />
          <div className="actions">
            <button className="primary" disabled={pending}>
              {pending ? "Checking…" : "Log in"}
            </button>
            {state && !state.ok && <span className="msg err">{state.message}</span>}
          </div>
        </form>
      </div>
    </main>
  );
}
