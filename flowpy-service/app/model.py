"""The model's settings: the defaults, and the overrides a request may send.

The backend sends every setting with each request (internal/runout, Model),
so a stored result always says what it was run with. A request may leave
any of them out, and gets the default. The ranges keep a request from
asking for something Flow-Py can't run or that would take hours; they
aren't advice on good values.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

# Each setting's default and allowed range.
_SETTINGS = {
    # How strongly a path keeps to the steepest way down: 8 is Flow-Py's
    # published avalanche value; higher spreads less sideways. A run may
    # send its own (the backend does, for wet problems).
    "exponent": (8.0, 1.0, 200.0),
    # A branch whose share of a path's flux falls below this stops.
    "flux_threshold": (3e-4, 1e-5, 0.05),
    # The cap on the energy line height, so on a path's speed:
    # v = sqrt(2 g z), 270 m is about 73 m/s. Only the default for a run
    # that doesn't send its own: the backend sends one with each run, from
    # the problem's size.
    "max_z_delta_m": (270.0, 1.0, 500.0),
    # The slopes a release cell can be on. A run may send its own floor (the
    # backend does, for loose problems).
    "release_slope_min_deg": (30.0, 15.0, 60.0),
    "release_slope_max_deg": (60.0, 20.0, 90.0),
    # The route counts as this wide either side: a path that comes within
    # it crosses the route.
    "track_buffer_m": (10.0, 0.0, 100.0),
}


class ModelError(ValueError):
    """A setting is out of range (a 400)."""


@dataclass(frozen=True)
class Model:
    exponent: float
    flux_threshold: float
    max_z_delta_m: float
    release_slope_min_deg: float
    release_slope_max_deg: float
    track_buffer_m: float

    def as_dict(self) -> dict:
        return asdict(self)


DEFAULT = Model(**{k: v[0] for k, v in _SETTINGS.items()})


def parse(raw) -> Model:
    """A request's model object, with defaults for what it leaves out."""
    if raw is None:
        return DEFAULT
    if not isinstance(raw, dict):
        raise ModelError("model must be an object")
    unknown = set(raw) - set(_SETTINGS)
    if unknown:
        raise ModelError("unknown model settings: " + ", ".join(sorted(unknown)))
    values = {}
    for k, (default, lo, hi) in _SETTINGS.items():
        v = raw.get(k, default)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
            raise ModelError(f"{k} must be between {lo:g} and {hi:g}")
        values[k] = float(v)
    if values["release_slope_min_deg"] >= values["release_slope_max_deg"]:
        raise ModelError("release_slope_min_deg must be below release_slope_max_deg")
    return Model(**values)
