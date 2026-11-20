package runout

import (
	"errors"
	"fmt"
)

// Model is every setting a run is made with: the alpha angles this package
// picks for each run, the margin the service reads around the route, and
// the Flow-Py and track settings the service applies (Flow). DefaultModel is
// what everyone gets; an account named in RUNOUT_TUNERS can send its own
// from the app to try the model out, and the stored run keeps what it used.
//
// These settings are a first pass. Before they're tied to the plan, they
// want more thought: how the forecast's avalanche sizes should weight the
// alpha angle and the energy cap, and what each terrain exposure should
// ask of the track buffer (wider for "Some", say). See
// docs/avalanche-path-model.md, "Settings still to decide".
type Model struct {
	AlphaLongDeg  float64 `json:"alpha_long_deg"`
	AlphaShortDeg float64 `json:"alpha_short_deg"`
	MarginM       float64 `json:"margin_m"`
	Flow
}

// Flow is the part of a Model the service applies (flowpy-service/app/model.py
// has the same names, defaults, and ranges).
type Flow struct {
	Exponent           float64 `json:"exponent"`
	FluxThreshold      float64 `json:"flux_threshold"`
	MaxZDeltaM         float64 `json:"max_z_delta_m"`
	ReleaseSlopeMinDeg float64 `json:"release_slope_min_deg"`
	ReleaseSlopeMaxDeg float64 `json:"release_slope_max_deg"`
	TrackBufferM       float64 `json:"track_buffer_m"`
}

// DefaultModel: alpha 20° for the wide-running problems and 23° for the
// rest, a 1.5 km margin, Flow-Py's published avalanche settings, release on
// 30° to 60°, and a 10 m track buffer either side of the route.
var DefaultModel = Model{
	AlphaLongDeg:  AlphaLong,
	AlphaShortDeg: AlphaShort,
	MarginM:       BufferM,
	Flow: Flow{
		Exponent:           8,
		FluxThreshold:      0.0003,
		MaxZDeltaM:         270,
		ReleaseSlopeMinDeg: 30,
		ReleaseSlopeMaxDeg: 60,
		TrackBufferM:       10,
	},
}

type modelRange struct {
	name   string
	v      float64
	lo, hi float64
}

// Check says whether every setting is in its range: the ranges the service
// accepts, and for the alpha angles and margin, what NewPlan's runs may ask.
func (m Model) Check() error {
	for _, r := range []modelRange{
		{"alpha_long_deg", m.AlphaLongDeg, 10, 40},
		{"alpha_short_deg", m.AlphaShortDeg, 10, 40},
		{"margin_m", m.MarginM, 0, 3000},
		{"exponent", m.Exponent, 1, 200},
		{"flux_threshold", m.FluxThreshold, 0.00001, 0.05},
		{"max_z_delta_m", m.MaxZDeltaM, 1, 500},
		{"release_slope_min_deg", m.ReleaseSlopeMinDeg, 15, 60},
		{"release_slope_max_deg", m.ReleaseSlopeMaxDeg, 20, 90},
		{"track_buffer_m", m.TrackBufferM, 0, 100},
	} {
		if !(r.v >= r.lo && r.v <= r.hi) {
			return fmt.Errorf("%s must be between %g and %g", r.name, r.lo, r.hi)
		}
	}
	if m.ReleaseSlopeMinDeg >= m.ReleaseSlopeMaxDeg {
		return errors.New("release_slope_min_deg must be below release_slope_max_deg")
	}
	return nil
}

// Alpha is a problem's alpha angle under this model: AlphaLongDeg for a
// persistent or deep persistent slab, or for any problem whose size reaches
// 3, AlphaShortDeg otherwise.
func (m Model) Alpha(p Problem) float64 {
	if longRunning(p) {
		return m.AlphaLongDeg
	}
	return m.AlphaShortDeg
}
