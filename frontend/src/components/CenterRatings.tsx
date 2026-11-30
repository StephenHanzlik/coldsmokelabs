import { type CSSProperties, useEffect, useId, useState } from "react";
import { api } from "../api/client";
import {
  centerRatings,
  ratingFit,
  zoneClock,
  zoneDate,
  type ZoneRating,
} from "../api/centerForecast";
import type { AvalancheCenter } from "../api/avalancheCenters";
import { DANGER_LEVELS } from "../api/planForm";
import { formatDate } from "../api/format";
import type { ForecastZones } from "../api/types";
import ZonePicker from "./ZonePicker";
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

// A trip more than a day and a half gone is past on any zone's clock, so
// its card isn't worth fetching. Closer than that, the zones decide.
function clearlyPast(tripDate: string | null, now: Date): boolean {
  if (!tripDate) return false;
  const d = new Date(now.getTime() - 36 * 3_600_000);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return tripDate < day;
}

// Now, again each minute, so a rating that runs out while the page is open
// reads as expired. A signed-off plan's card keeps its sign-off time.
function useNow(asOf: string | undefined): Date {
  const [tick, setTick] = useState(() => new Date());
  useEffect(() => {
    if (asOf) return;
    const timer = window.setInterval(() => setTick(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [asOf]);
  return asOf ? new Date(asOf) : tick;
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
  frozen,
  asOf,
  zoneId,
  onChooseZone,
}: {
  center: AvalancheCenter;
  tripDate: string | null;
  // The zone the trip is in (the feed's feature id). Without one, the card
  // asks for the zone (onChooseZone saves it). The planned route plays no part.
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
  const now = useNow(asOf);
  const isFrozen = frozen !== undefined;
  const past = clearlyPast(tripDate, now);
  const zones = isFrozen ? frozen : fetched;

  useEffect(() => {
    if (isFrozen || past) return;
    let live = true;
    setFetched(null);
    api
      .getCenterZones(center.id)
      .then((z) => live && setFetched(z))
      .catch(() => live && setFetched(null));
    return () => {
      live = false;
    };
  }, [center.id, past, isFrozen]);

  if ((!isFrozen && past) || !zones || zones.features.length === 0) return null;

  const own = zoneId ? zones.features.filter((f) => String(f.id) === zoneId) : [];
  if (onChooseZone && own.length === 0) {
    return (
      <div className="center-ratings zone-nudge">
        <p className="help">Pick the zone you’re touring in to see its rating.</p>
        <ZonePicker zones={zones} value={null} onChange={onChooseZone} />
      </div>
    );
  }
  const scoped = own.length ? { ...zones, features: own } : zones;
  // The route has no say here: the ratings are the trip's zone, and only that.
  const { onRoute, ratings } = centerRatings(scoped, undefined, now);
  const lead = ratings[0];
  const shown = all ? ratings : ratings.slice(0, SHOWN);
  const forecastHref = (onRoute ? lead.link : null) ?? center.url;
  const issued = lead.issued && !lead.expired ? lead.issued : null;
  const anyRated = ratings.some((r) => r.level);
  // Whether the lead rating is the trip day's. A live card for a trip
  // already past shows nothing: today's rating isn't that day's.
  const fit = ratingFit(lead, tripDate, now);
  if (!isFrozen && fit === "past") return null;
  const tz = lead.timeZone;
  const title = isFrozen
    ? `${center.abbr} at sign-off, ${zoneClock(now, tz)}`
    : onRoute
      ? "Today’s rating where your route starts"
      : fit !== "covers"
        ? `Current ratings at ${center.abbr}`
        : tripDate && tripDate !== zoneDate(now, tz)
          ? `Ratings for ${formatDate(tripDate)} at ${center.abbr}`
          : `Today’s ratings at ${center.abbr}`;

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
        <span className="cr-title">{title}</span>
        {folded ? (
          <Rating r={lead} />
        ) : (
          issued && (
            <span className="cr-time">
              Issued {zoneClock(issued, tz)}
              {lead.expires && <> · expires {zoneClock(lead.expires, tz)}</>}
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
              className="link-btn link-btn-sm cr-more"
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
          {fit !== "covers" && tripDate && !lead.expired && (
            <p className="cr-note">
              {lead.issued && lead.expires
                ? `These ratings aren’t for your trip on ${formatDate(tripDate)}. `
                : `Your trip is on ${formatDate(tripDate)}. `}
              Read the forecast for that day.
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
