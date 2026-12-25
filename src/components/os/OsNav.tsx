"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/os", label: "Today" },
  { href: "/os/goals", label: "Goals" },
  { href: "/os/purpose", label: "Purpose" },
  { href: "/os/review", label: "Daily review" },
  { href: "/os/agents", label: "Agents" },
  { href: "/os/activity", label: "Activity" },
  { href: "/os/memory", label: "Memory" },
  { href: "/os/context", label: "Life context" },
  { href: "/os/claude", label: "Claude" },
  { href: "/os/device", label: "Device Studio" },
  { href: "/os/settings", label: "Settings" },
];

export default function OsNav() {
  const path = usePathname();
  return (
    <nav className="os-nav" aria-label="Life OS">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
