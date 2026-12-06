"use client";

import { useEffect, useState } from "react";
import { api } from "@/client/api";
import { useGame } from "@/client/store";
import { useBusy } from "../ui";

type Status = { connected: boolean; createdAt: string | null; lastUsedAt: string | null };

/**
 * Settings → Connect Claude: a private link that lets the player's own Claude
 * (a claude.ai custom connector) read their dashboard and suggest missions.
 */
export function ConnectClaudeSection() {
  const { toast } = useGame();
  const { busy, run } = useBusy();
  const [status, setStatus] = useState<Status | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    api<{ connector: Status }>("/api/connector")
      .then((r) => setStatus(r.connector))
      .catch(() => setStatus({ connected: false, createdAt: null, lastUsedAt: null }));
  }, []);

  const fail = (err: unknown, title: string) => toast({ kind: "error", title: err instanceof Error ? err.message : title });

  const make = () =>
    run(async () => {
      try {
        const r = await api<{ url: string; connector: Status }>("/api/connector", { body: {} });
        setUrl(r.url);
        setStatus(r.connector);
      } catch (err) {
        fail(err, "Could not make a link");
      }
    });

  const revoke = () =>
    run(async () => {
      try {
        const r = await api<{ connector: Status }>("/api/connector", { method: "DELETE" });
        setUrl(null);
        setStatus(r.connector);
        toast({ kind: "info", title: "Claude is disconnected", detail: "The old link no longer works." });
      } catch (err) {
        fail(err, "Could not disconnect");
      }
    });

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast({ kind: "info", title: "Link copied", detail: "Paste it into Claude → Settings → Connectors → Add custom connector." });
    } catch {
      toast({ kind: "error", title: "Could not copy — select the link and copy it yourself." });
    }
  };

  return (
    <div className="space-y-2" data-testid="connect-claude">
      <p className="text-sm text-cream-dim">
        Let your own Claude (claude.ai or the Claude app) read your dashboard so your four mentors — money, health, God and mind — can coach you there. Claude can only read and
        suggest; nothing changes until you approve it here.
      </p>
      {status?.connected && !url && (
        <p className="text-xs text-cream-faint">
          Connected since {new Date(status.createdAt!).toLocaleDateString()}
          {status.lastUsedAt ? ` · last used ${new Date(status.lastUsedAt).toLocaleString()}` : " · not used yet"}. The link is only shown once — make a new one if you lost it.
        </p>
      )}
      {url && (
        <div className="space-y-2 card border-gold/40 p-2">
          <p className="text-xs text-cream-faint">Your private connector link (shown once — treat it like a password):</p>
          <input className="px-input font-mono text-xs" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Connector link" data-testid="connector-url" />
          <button className="px-btn w-full" onClick={copy}>
            📋 Copy link
          </button>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-cream-dim">
            <li>In Claude open Settings → Connectors → Add custom connector.</li>
            <li>Name it “Four Wins” and paste the link as the URL. Leave the OAuth fields empty.</li>
            <li>Make a Project and paste the prompt from the guide (docs/claude-project.md).</li>
          </ol>
        </div>
      )}
      <button className="px-btn secondary w-full" disabled={busy || status === null} onClick={make}>
        {status?.connected ? "🔄 Make a new link (old one stops working)" : "🔗 Make my Claude link"}
      </button>
      {status?.connected && (
        <button className="px-btn secondary w-full" disabled={busy} onClick={revoke}>
          ✖ Disconnect Claude
        </button>
      )}
    </div>
  );
}
