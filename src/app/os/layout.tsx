import type { Metadata } from "next";
import OsNav from "@/components/os/OsNav";
import "./os.css";

export const metadata: Metadata = { title: "Four Wins · Life OS" };

export default function OsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="os">
      <OsNav />
      {children}
    </main>
  );
}
