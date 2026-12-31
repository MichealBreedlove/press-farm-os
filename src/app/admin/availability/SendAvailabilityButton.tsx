"use client";

import { useState } from "react";
import { Send } from "lucide-react";

export function SendAvailabilityButton({ date, itemCount }: { date: string; itemCount: number }) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [retryIds, setRetryIds] = useState<string[]>();
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function handleSend() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/availability/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delivery_date: date, retryIds }),
      });
      const data = await res.json();
      setSkipped(data.skipped ?? 0);
      if (res.ok && data.success) {
        setSent(true);
      } else {
        if (data.failedIds?.length) setRetryIds(data.failedIds);
        setError(data.error ?? "Failed to send");
      }
    } catch {
      setError("Network error");
    }
    setSending(false);
  }

  if (sent) {
    return (
      <span className="text-xs text-white/70 flex items-center gap-1">
        <Send className="w-3.5 h-3.5" /> Sent to chefs{skipped ? ` · ${skipped} skipped` : ""}
      </span>
    );
  }

  return (
    <div>
      <button
        onClick={handleSend}
        disabled={sending || itemCount === 0}
        className="w-full flex items-center justify-center gap-1.5 bg-farm-green text-white text-sm font-medium rounded-xl px-4 py-3 min-h-[44px] hover:bg-farm-green-dark transition-colors disabled:opacity-50"
      >
        <Send className="w-3.5 h-3.5" />
        {sending ? "Sending..." : retryIds ? "Retry failed emails" : "Email Chefs"}
      </button>
      {error && <p className="text-xs text-red-300 mt-1">{error}</p>}
    </div>
  );
}
