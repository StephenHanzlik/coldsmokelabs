"""com1DFA's settings: the defaults, and the overrides a request may send.

These are the request's `dfa` object, apart from the shared model's
settings (app/model.py), which com1DFA reads only through the filters'
energy rules: the alpha angle and energy cap say which release cells can
reach the track (rule 1) and which flow goes on to it (rule 2), but the
flow itself is com1DFA's, from its friction model.

The backend checks the same ranges (internal/runout, DFA), and the Vertex
page offers them (frontend/src/api/dfa.ts); change all three together. The
ranges keep a request to what com1DFA can run in the backend's time limit;
they aren't advice on good values.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

# com1DFA's friction models that a request can pick. samosATAuto picks
# samosAT's small, medium, or large calibration from the release volume, and
# ignores mu; the others take mu, and Voellmy takes xsi too.
FRICTION_MODELS = ("samosATAuto", "samosAT", "Voellmy", "Coulomb")

# Each number's default and allowed range.
_SETTINGS = {
    # The snow released on every release cell, metres deep.
    "release_thickness_m": (1.0, 0.1, 5.0),
    # The flowing snow's density (com1DFA's rho).
    "density_kg_m3": (200.0, 50.0, 600.0),
    # The friction coefficient (samosAT, Voellmy, and Coulomb).
    "mu": (0.155, 0.01, 1.0),
    # Voellmy's turbulent friction, m/s².
    "xsi": (4000.0, 100.0, 10000.0),
    # The longest a simulation runs, in simulated seconds.
    "t_end_s": (400.0, 10.0, 1200.0),
    # A simulation stops once its kinetic energy falls to this share of its
    # peak (com1DFA's stopCrit, as a percent).
    "stop_energy_pct": (1.0, 0.1, 50.0),
    # A cell counts as reached where the peak pressure gets to this, kPa
    # (AvaFrame's own runout contour is 1 kPa).
    "min_pressure_kpa": (1.0, 0.1, 100.0),
}


class DFAError(ValueError):
    """A setting is out of range or unknown (a 400)."""


@dataclass(frozen=True)
class DFA:
    friction_model: str
    release_thickness_m: float
    density_kg_m3: float
    mu: float
    xsi: float
    t_end_s: float
    stop_energy_pct: float
    min_pressure_kpa: float

    def as_dict(self) -> dict:
        return asdict(self)


DEFAULT = DFA(friction_model="samosATAuto", **{k: v[0] for k, v in _SETTINGS.items()})


def parse(raw) -> DFA:
    """A request's dfa object, with defaults for what it leaves out."""
    if raw is None:
        return DEFAULT
    if not isinstance(raw, dict):
        raise DFAError("dfa must be an object")
    unknown = set(raw) - set(_SETTINGS) - {"friction_model"}
    if unknown:
        raise DFAError("unknown dfa settings: " + ", ".join(sorted(unknown)))
    friction = raw.get("friction_model", DEFAULT.friction_model)
    if friction not in FRICTION_MODELS:
        raise DFAError("friction_model must be one of " + ", ".join(FRICTION_MODELS))
    values = {}
    for k, (default, lo, hi) in _SETTINGS.items():
        v = raw.get(k, default)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
            raise DFAError(f"dfa.{k} must be between {lo:g} and {hi:g}")
        values[k] = float(v)
    return DFA(friction_model=friction, **values)
