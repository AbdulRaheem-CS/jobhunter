import Link from "next/link";
import { logout } from "@/lib/actions";

export type Tab = "review" | "link" | "sent" | "other" | "settings";

export function Header({ active, counts }: { active: Tab; counts: Partial<Record<Tab, number>> }) {
  const tabs: { id: Tab; label: string; href: string }[] = [
    { id: "review", label: "Review emails", href: "/" },
    { id: "link", label: "Apply via link", href: "/?tab=link" },
    { id: "sent", label: "Applied", href: "/?tab=sent" },
    { id: "other", label: "Not a fit", href: "/?tab=other" },
    { id: "settings", label: "Settings", href: "/settings" },
  ];
  return (
    <header className="top">
      <div className="wrap">
        <span className="brand">Job Hunter</span>
        <nav className="tabs">
          {tabs.map((t) => (
            <Link key={t.id} href={t.href} className={active === t.id ? "on" : ""}>
              {t.label}
              {counts[t.id] ? <span className="count">{counts[t.id]}</span> : null}
            </Link>
          ))}
        </nav>
        <form action={logout}>
          <button className="ghost">Log out</button>
        </form>
      </div>
    </header>
  );
}
