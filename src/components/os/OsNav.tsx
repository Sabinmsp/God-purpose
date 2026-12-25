"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Everything that is not today's one task. */
const LINKS = [
  { href: "/os/goals", label: "Goals and what you finished" },
  { href: "/os/day", label: "Full day: plan and score" },
  { href: "/os/review", label: "Daily review" },
  { href: "/os/memory", label: "Memory" },
  { href: "/os/context", label: "Life context" },
  { href: "/os/purpose", label: "Purpose" },
  { href: "/os/activity", label: "Activity" },
  { href: "/os/agents", label: "Agents" },
  { href: "/os/claude", label: "Claude" },
  { href: "/os/device", label: "Device Studio" },
  { href: "/os/settings", label: "Settings" },
  { href: "/?game=1", label: "Village" },
];

export default function OsNav() {
  const path = usePathname();
  return (
    <nav className="os-nav" aria-label="Life OS">
      {path === "/os" ? <span /> : <Link href="/os">← Rafa</Link>}
      {/* The key closes the menu when you arrive somewhere. */}
      <details key={path} className="os-menu">
        <summary>Menu</summary>
        <ul>
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} aria-current={path === l.href ? "page" : undefined}>{l.label}</Link>
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}
