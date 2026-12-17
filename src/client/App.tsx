import { useEffect, useState } from "react";
import { DeviceSheet, Link } from "./components";
import { useHome } from "./context";
import { clockParts } from "./format";
import { useLocation } from "./location";
import { alarmPanel, nowPlaying } from "../domain/selectors";
import { ClimatePage, KioskPage, LaundryPage, LightsPage, MusicPage, NetworkPage, OverviewPage, RoomsPage, SecurityPage } from "./pages";

const NAV = [
  ["/", "Overview", "overview"],
  ["/rooms", "Rooms", "rooms"],
  ["/security", "Security", "security"],
  ["/climate", "Climate", "climate"],
  ["/lights", "Lights", "lights"],
  ["/laundry", "Laundry", "laundry"],
  ["/music", "Music", "music"],
  ["/network", "Network", "network"],
] as const;

export function App() {
  const { ready, authenticated, authRequired } = useHome();
  const location = useLocation();
  if (!ready) return <p className="boot">Loading the house…</p>;
  if (authRequired && !authenticated) return <Login />;
  if (location.path === "/kiosk") return <KioskPage />;
  return <Shell path={location.path} />;
}

function Shell({ path }: { path: string }) {
  const { snapshot, toast, dismissToast, logout, authRequired } = useHome();
  const [now, setNow] = useState(() => new Date());
  const [more, setMore] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const page = pageFor(path);
  const alarm = snapshot ? alarmPanel(snapshot.entities) : null;
  const playing = snapshot && path !== "/" && path !== "/music" ? nowPlaying(snapshot.entities) : null;
  const alert = alarm && (alarm.state === "triggered" || alarm.state === "pending" || alarm.state === "arming");
  const clock = clockParts(now);
  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="rail">
        <div>
          <p className="eyebrow">{clock.date}</p>
          <p className="brand">Home</p>
        </div>
        <nav aria-label="Dashboard">
          {NAV.map(([href, label, id]) => (
            <Link key={href} to={href} testId={`nav-${id}`} current={path === href}>
              {label}
            </Link>
          ))}
          <Link to="/kiosk" testId="nav-kiosk" current={false}>
            Display
          </Link>
        </nav>
        <div className="rail-foot">
          <ThemeButton />
          {authRequired && (
            <button type="button" className="btn" onClick={() => void logout()}>
              Lock
            </button>
          )}
        </div>
      </aside>
      <div className="content">
        <header className="top">
          <div>
            <p className="eyebrow">{clock.time}</p>
            <h1>{titleFor(path)}</h1>
          </div>
          <div className="top-actions">
            {playing && (
              <Link to="/music" className="np-pill">
                {String(playing.attributes.media_title ?? "Playing")}
              </Link>
            )}
            <p className={`connection ${snapshot?.connected ? "ok" : "down"}`} data-testid="connection">
              {snapshot?.mode === "demo" ? "Demo" : snapshot?.connected ? "Live" : "Reconnecting"}
            </p>
          </div>
        </header>
        {snapshot?.mode === "demo" && (
          <p className="banner" data-testid="demo-banner">
            Demo house. These devices are fictional.
          </p>
        )}
        {snapshot && snapshot.mode === "live" && !snapshot.connected && (
          <p className="banner warn">Home Assistant is disconnected.</p>
        )}
        {alert && alarm && (
          <Link to="/security" className={`alarm-banner ${alarm.state}`}>
            {alarm.state === "triggered" ? "The alarm is triggered." : alarm.state === "pending" ? "Entry delay is running." : "The alarm is arming."}
          </Link>
        )}
        <main id="main">{page}</main>
      </div>
      <nav className="tabbar" aria-label="Primary">
        <Link to="/" current={path === "/"} testId="tab-overview">
          Overview
        </Link>
        <Link to="/rooms" current={path === "/rooms"}>
          Rooms
        </Link>
        <Link to="/security" current={path === "/security"}>
          Security
        </Link>
        <Link to="/music" current={path === "/music"}>
          Music
        </Link>
        <button type="button" className={more ? "tab current" : "tab"} onClick={() => setMore((value) => !value)}>
          More
        </button>
      </nav>
      {more && (
        <div className="more">
          {NAV.slice(3).map(([href, label]) => (
            <Link key={href} to={href} current={path === href}>
              {label}
            </Link>
          ))}
          <Link to="/kiosk">Display</Link>
          <ThemeButton />
          <button type="button" className="btn" onClick={() => setMore(false)}>
            Close
          </button>
        </div>
      )}
      <DeviceSheet />
      {toast && (
        <div className="toast" role="status">
          <p>{toast}</p>
          <button type="button" className="btn" onClick={dismissToast}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

function pageFor(path: string) {
  switch (path) {
    case "/rooms":
      return <RoomsPage />;
    case "/security":
      return <SecurityPage />;
    case "/climate":
      return <ClimatePage />;
    case "/lights":
      return <LightsPage />;
    case "/laundry":
      return <LaundryPage />;
    case "/music":
      return <MusicPage />;
    case "/network":
      return <NetworkPage />;
    default:
      return <OverviewPage />;
  }
}

function titleFor(path: string): string {
  return NAV.find(([href]) => href === path)?.[1] ?? "Home";
}

function ThemeButton() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  return (
    <button
      type="button"
      className="btn"
      data-testid="theme-toggle"
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        localStorage.setItem("dashboard-theme", next);
        setTheme(next);
      }}
    >
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </button>
  );
}

function Login() {
  const { login } = useHome();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <main className="login">
      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          void login(password).catch((reason: unknown) => {
            setError(reason instanceof Error ? reason.message : "Wrong password.");
          });
        }}
      >
        <p className="brand">Home</p>
        <h1>This dashboard is locked.</h1>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            data-testid="password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <button type="submit" className="btn primary" data-testid="sign-in">
          Continue
        </button>
      </form>
    </main>
  );
}
