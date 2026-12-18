import { useState } from "react";
import { Camera, ChevronRight, Lightbulb, RefreshCw, Speaker, WashingMachine } from "lucide-react";
import type { Review } from "../../api/client";
import type { DashboardSnapshot, NavSection } from "../../types/dashboard";
import { CommandButton, type ViewProps } from "../views/controls";

export function localHomeAssistant(snapshot: DashboardSnapshot, hostname = window.location.hostname) {
  if (
    import.meta.env.MODE === "showcase" ||
    snapshot.mode !== "ha" ||
    !snapshot.host.ha_connected ||
    snapshot.host.ha_local !== true
  )
    return null;

  // Cookies are scoped to a hostname across ports. Use a separate host for
  // the local Home Assistant login, and never navigate to an upstream URL.
  if (hostname === "127.0.0.1") return "http://localhost:8123";
  if (hostname === "localhost") return "http://127.0.0.1:8123";
  return null;
}

export function Connections({
  snapshot,
  actions,
  onNavigate,
}: ViewProps & { onNavigate: (id: NavSection) => void }) {
  const [review, setReview] = useState<Review>();
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const lights = snapshot.lights.filter((l) => l.online !== false).length;
  const cameras = snapshot.security.cameras.length;
  const appliances = snapshot.appliances.length;
  const players = snapshot.media_players;
  const available = players.filter((item) => item.online !== false).length;
  const connected = snapshot.host.ha_connected;
  const local = localHomeAssistant(snapshot);
  const rows = [
    ["lights", "Lighting", Lightbulb, lights + " of " + snapshot.lights.length + " available"],
    ["security", "Cameras", Camera, cameras ? cameras + " mapped" : "Add Ring in Home Assistant"],
    [
      "appliances",
      "Laundry",
      WashingMachine,
      appliances ? appliances + " mapped" : "Add LG ThinQ in Home Assistant",
    ],
    [
      "media",
      "Media",
      Speaker,
      players.length ? available + " of " + players.length + " available" : "Add players in Home Assistant",
    ],
  ] as const;
  return (
    <section aria-label="Home Assistant connections">
      <div className="block-head">
        <h2>Connections</h2>
        {local && (
          <a href={`${local}/config/integrations`} target="_blank" rel="noopener noreferrer">
            Home Assistant ↗
          </a>
        )}
      </div>
      <div className="list-card surface">
        {rows.map(([id, title, Icon, message]) => (
          <button key={id} onClick={() => onNavigate(id)}>
            <Icon size={20} />
            <span>
              <strong>{title}</strong>
              <small>{connected ? message : "Waiting for Home Assistant"}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        {actions.checkConnections && actions.importConnections && (
          <div className="connection-review">
            {review && review.names.length > 0 && (
              <>
                <strong>New readings</strong>
                <ul>
                  {review.names.map((name, i) => (
                    <li key={i}>{name}</li>
                  ))}
                </ul>
                <CommandButton
                  className="save-readings"
                  disabled={!connected}
                  guard={{
                    title: "Add these readings?",
                    description:
                      "This updates your private mapping and saves a backup. No new physical controls are enabled.",
                    confirmLabel: "Add to home",
                  }}
                  onRun={async (pin, confirmed) => {
                    const result = await actions.importConnections!(review.revision, pin, confirmed);
                    if (result.ok) {
                      setReview(undefined);
                      setNotice(result.message);
                    }
                    return result;
                  }}
                >
                  Add to home
                </CommandButton>
              </>
            )}
            {notice && <p role="status">{notice}</p>}
            <button
              disabled={checking || !connected}
              onClick={async () => {
                setChecking(true);
                setNotice("");
                setReview(undefined);
                try {
                  const result = await actions.checkConnections!();
                  setReview(result);
                  if (!result.names.length) setNotice("No new Ring, ThinQ or weather readings found.");
                } catch (err) {
                  setNotice(err instanceof Error ? err.message : "Couldn’t check Home Assistant.");
                } finally {
                  setChecking(false);
                }
              }}
            >
              <RefreshCw size={15} className={checking ? "animate-spin" : ""} />
              {checking ? "Checking…" : "Check for new devices"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
