"use client";

import { useEffect, useState } from "react";
import { alertState, startAlerts, stopAlerts, type AlertState } from "../../alerts";

const HINT: Record<AlertState, string> = {
  on: "Before each event and 3 hours before your flights",
  off: "Get a notification before each event and flight",
  blocked: "Notifications are blocked: allow them for this app in your phone's settings",
  unsupported: "On iPhone: tap Share → Add to Home Screen, then open the app from there",
};

/** The switch for alerts on this phone. It covers every trip, not just this one. */
export default function TripAlerts() {
  const [state, setState] = useState<AlertState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    alertState().then(setState, () => setState("off"));
  }, []);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (state === "on") {
        await stopAlerts();
        setState(await alertState());
      } else {
        setState(await startAlerts());
      }
    } catch (e) {
      setError(`Couldn't turn alerts on: ${e instanceof Error ? e.message : "something went wrong"}`);
    } finally {
      setBusy(false);
    }
  }

  const on = state === "on";
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p id="trip-alerts" className="text-sm text-prose">
          🔔 Trip alerts on this phone
        </p>
        <p className={`text-xs ${error ? "text-red-400" : "text-faint"}`} role="status">
          {error || (state ? HINT[state] : "…")}
        </p>
      </div>
      <button
        role="switch"
        aria-checked={on}
        aria-labelledby="trip-alerts"
        disabled={busy || (state !== "on" && state !== "off")}
        onClick={toggle}
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40 ${on ? "bg-[#17a06b]" : "bg-line"}`}
      >
        <span className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
      </button>
    </div>
  );
}
