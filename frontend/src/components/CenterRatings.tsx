import { type CSSProperties, useEffect, useId, useState } from "react";
import { api } from "../api/client";
import {
  centerRatings,
  ratingDay,
  zoneOfRoute,
  type ZoneRating,
} from "../api/centerForecast";
import type { AvalancheCenter } from "../api/avalancheCenters";
import { DANGER_LEVELS } from "../api/planForm";
import { formatDate } from "../api/format";
import { formatShortDate, formatTime } from "../api/records";
import type { ForecastZones, RouteGeoJSON } from "../api/types";
import Icon from "./Icon";

// Today's danger ratings for the trip's center, under Plan's "Start with
// today’s avalanche forecast at …" prompt: each zone's rating and the
// standard travel advice for it, from Avalanche.org's map layer. It is a
// glance, not the forecast, so it always ends on a link to the forecast
// itself. While the zones load, or when they can't be had, it shows nothing
// and the prompt's own link stands alone.

const SHOWN = 4;

// Folded or open, remembered in this browser for every trip.
const FOLD_KEY = "coldsmokelabs.center-ratings.folded";
function loadFolded(): boolean {
  try {
    return localStorage.getItem(FOLD_KEY) === "1";
  } catch {
    return false;
  }
}
function saveFolded(folded: boolean) {
  try {
    if (folded) localStorage.setItem(FOLD_KEY, "1");
    else localStorage.removeItem(FOLD_KEY);
  } catch {
    // Storage is blocked: it stays as it is until the page closes.
  }
}

const color = (level: number | null) =>
  DANGER_LEVELS.find((d) => d.level === level)?.color ?? "var(--step-ahead)";

// "07:00", or "Nov 22 07:00" when it isn't today.
function when(d: Date, now: Date): string {
  const iso = d.toISOString();
  return d.toDateString() === now.toDateString()
    ? formatTime(iso)
    : `${formatShortDate(iso)} ${formatTime(iso)}`;
}

function Rating({ r }: { r: ZoneRating }) {
  return (
    <span
      className={`cr-rating${r.level ? "" : " is-none"}`}
      style={{ "--level": color(r.level) } as CSSProperties}
    >
      {r.label}
    </span>
  );
}

export default function CenterRatings({
  center,
  tripDate,
  route,
  frozen,
  asOf,
  zoneId,
  onChooseZone,
}: {
  center: AvalancheCenter;
  tripDate: string | null;
  route: RouteGeoJSON | null | undefined;
  // The zone the trip is in (the feed's feature id). Without one, the route's
  // zone is shown, else the card asks for the zone (onChooseZone saves it).
  zoneId?: string | null;
  onChooseZone?: (id: string) => void;
  // A signed-off plan passes the zones saved at sign-off, with the time they
  // were read, and nothing is fetched. Undefined asks the center live.
  frozen?: ForecastZones | null;
  asOf?: string;
}) {
  const [fetched, setFetched] = useState<ForecastZones | null>(null);
  const [all, setAll] = useState(false);
  const [folded, setFolded] = useState(loadFolded);
  const bodyId = useId();
  const now = asOf ? new Date(asOf) : new Date();
  const day = ratingDay(tripDate, now);
  const isFrozen = frozen !== undefined;
  const zones = isFrozen ? frozen : fetched;

  useEffect(() => {
    if (isFrozen || day === "past") return;
    let live = true;
    setFetched(null);
    api
      .getCenterZones(center.id)
      .then((z) => live && setFetched(z))
      .catch(() => live && setFetched(null));
    return () => {
      live = false;
    };
  }, [center.id, day, isFrozen]);

  if ((!isFrozen && day === "past") || !zones || zones.features.length === 0) return null;

  const own = zoneId ? zones.features.filter((f) => String(f.id) === zoneId) : [];
  if (onChooseZone && own.length === 0 && !zoneOfRoute(zones, route)) {
    return (
      <div className="center-ratings zone-nudge">
        <p className="help">Pick the zone you’re touring in to see its rating.</p>
        <select
          className="input"
          aria-label="Forecast zone"
          defaultValue=""
          onChange={(e) => e.target.value && onChooseZone(e.target.value)}
        >
          <option value="">Choose a zone</option>
          {zones.features
            .filter((f) => f.id != null)
            .map((f) => (
              <option key={String(f.id)} value={String(f.id)}>
                {f.properties.name}
              </option>
            ))}
        </select>
      </div>
    );
  }
  const scoped = own.length ? { ...zones, features: own } : zones;
  const { onRoute, ratings } = centerRatings(scoped, route, now);
  const lead = ratings[0];
  const shown = all ? ratings : ratings.slice(0, SHOWN);
  const forecastHref = (onRoute ? lead.link : null) ?? center.url;
  const issued = lead.issued && !lead.expired ? lead.issued : null;
  const anyRated = ratings.some((r) => r.level);

  return (
    <div className={`center-ratings${folded ? " is-folded" : ""}`}>
      <button
        type="button"
        className="cr-head"
        aria-expanded={!folded}
        aria-controls={bodyId}
        onClick={() => {
          setFolded(!folded);
          saveFolded(!folded);
        }}
      >
        <span className="cr-title">
          {onRoute
            ? "Today’s rating where your route starts"
            : `Today’s ratings at ${center.abbr}`}
        </span>
        {folded ? (
          <Rating r={lead} />
        ) : (
          issued && (
            <span className="cr-time">
              Issued {when(issued, now)}
              {lead.expires && <> · expires {when(lead.expires, now)}</>}
            </span>
          )
        )}
        <Icon name="chevron-down" size={16} className="cr-chevron" />
        <span className="sr-only">
          {folded ? " (show the ratings)" : " (hide the ratings)"}
        </span>
      </button>

      {!folded && (
        <div id={bodyId}>
          <ul className="cr-zones">
            {shown.map((r, i) => (
              <li key={`${r.name}-${i}`} className="cr-zone">
                <Rating r={r} />
                <span className="cr-zone-name">{r.name}</span>
                {r.warning && (
                  <span className="cr-warning">Avalanche warning</span>
                )}
              </li>
            ))}
          </ul>
          {ratings.length > SHOWN && (
            <button
              type="button"
              className="cr-more"
              onClick={() => setAll(!all)}
            >
              {all ? "Show fewer zones" : `Show all ${ratings.length} zones`}
            </button>
          )}

          {lead.advice && anyRated && (
            <p className="cr-advice">
              <span className="cr-advice-label">{lead.label}:</span>{" "}
              {lead.advice}
            </p>
          )}
          {!anyRated && (
            <p className="cr-advice">
              {ratings.some((r) => r.expired)
                ? "The last rating expired and the next one isn’t out yet."
                : `${center.abbr} has no danger rating out today. It may still post conditions or a summary.`}
            </p>
          )}
          {day === "later" && tripDate && (
            <p className="cr-note">
              These are today’s ratings. Your trip is on {formatDate(tripDate)}:
              read the forecast issued that morning.
            </p>
          )}

          <div className="cr-foot">
            <a
              className="cr-read"
              href={forecastHref}
              target="_blank"
              rel="noopener noreferrer"
            >
              Read the full {center.abbr} forecast
              <Icon name="external" size={12} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <span className="cr-why">
              The rating is one line of it. The problems, where they are, and
              the weather are in the forecast.
            </span>
            <span className="cr-source">
              Ratings from{" "}
              <a
                href="https://avalanche.org/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Avalanche.org
              </a>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
