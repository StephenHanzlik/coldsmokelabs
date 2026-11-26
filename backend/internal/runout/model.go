package runout

import (
	"errors"
	"fmt"
	"strings"
)

// Model is every setting a run is made with: how far each size of avalanche
// runs (its alpha angle and energy cap), the margin the service reads
// around the route, and the Flow-Py and track settings the service applies
// (Flow). DefaultModel is what everyone gets; an account named in
// RUNOUT_TUNERS can send its own from the app to try the model out, and the
// stored run keeps what it used.
//
// The problem decides which size's settings a run uses (SizeClass), so the
// forecast's size changes the run, not only the aspects. Its type changes
// it too: a loose problem starts only on steeper slopes
// (LooseReleaseSlopeMinDeg), and a wet one keeps closer to the fall line
// (WetExponent). The values are a first guess, uncalibrated: they want
// checking against observed avalanches with known sizes and runouts. See
// docs/avalanche-path-model.md, "Settings still to decide".
type Model struct {
	// The alpha angle for each destructive size class: lower runs farther.
	AlphaD1Deg float64 `json:"alpha_d1_deg"`
	AlphaD2Deg float64 `json:"alpha_d2_deg"`
	AlphaD3Deg float64 `json:"alpha_d3_deg"`
	AlphaD4Deg float64 `json:"alpha_d4_deg"`
	AlphaD5Deg float64 `json:"alpha_d5_deg"`
	// The cap on the energy line height for each size class, so on a
	// path's speed (v = sqrt(2 g z)).
	MaxZDeltaD1M float64 `json:"max_z_delta_d1_m"`
	MaxZDeltaD2M float64 `json:"max_z_delta_d2_m"`
	MaxZDeltaD3M float64 `json:"max_z_delta_d3_m"`
	MaxZDeltaD4M float64 `json:"max_z_delta_d4_m"`
	MaxZDeltaD5M float64 `json:"max_z_delta_d5_m"`
	MarginM      float64 `json:"margin_m"`
	// The gentlest slope a loose problem (dry or wet) starts on, in place
	// of Flow's ReleaseSlopeMinDeg: loose snow seldom releases below about
	// 35°.
	LooseReleaseSlopeMinDeg float64 `json:"loose_release_slope_min_deg"`
	// The spread exponent for a wet problem (wet loose or wet slab), in
	// place of Flow's Exponent: wet snow is slow and dense and keeps to
	// gullies and the fall line, so it spreads less sideways.
	WetExponent float64 `json:"wet_exponent"`
	Flow
}

// Flow is the part of a Model the service applies to every run
// (flowpy-service/app/model.py has the same names, defaults, and ranges).
// The energy cap goes with each run instead (Run.MaxZDeltaM), and so do the
// exponent and the release floor, which a problem's type may change.
type Flow struct {
	Exponent           float64 `json:"exponent"`
	FluxThreshold      float64 `json:"flux_threshold"`
	ReleaseSlopeMinDeg float64 `json:"release_slope_min_deg"`
	ReleaseSlopeMaxDeg float64 `json:"release_slope_max_deg"`
	TrackBufferM       float64 `json:"track_buffer_m"`
}

// DefaultModel: per size, D1 30° and 10 m, D2 27° and 18 m, D3 23° and
// 50 m, and D4 and D5 20° and 270 m (Flow-Py's published cap); a 1.5 km
// margin, Flow-Py's published spread settings (exponent 12 for wet
// problems), release on 30° to 60° (35° for loose problems), and a 10 m
// track buffer either side of the route.
var DefaultModel = Model{
	AlphaD1Deg:              30,
	AlphaD2Deg:              27,
	AlphaD3Deg:              23,
	AlphaD4Deg:              20,
	AlphaD5Deg:              20,
	MaxZDeltaD1M:            10,
	MaxZDeltaD2M:            18,
	MaxZDeltaD3M:            50,
	MaxZDeltaD4M:            270,
	MaxZDeltaD5M:            270,
	MarginM:                 BufferM,
	LooseReleaseSlopeMinDeg: 35,
	WetExponent:             12,
	Flow: Flow{
		Exponent:           8,
		FluxThreshold:      0.0003,
		ReleaseSlopeMinDeg: 30,
		ReleaseSlopeMaxDeg: 60,
		TrackBufferM:       10,
	},
}

// Size is the settings for one size class.
func (m Model) Size(class int) (alphaDeg, maxZDeltaM float64) {
	switch class {
	case 1:
		return m.AlphaD1Deg, m.MaxZDeltaD1M
	case 2:
		return m.AlphaD2Deg, m.MaxZDeltaD2M
	case 3:
		return m.AlphaD3Deg, m.MaxZDeltaD3M
	case 4:
		return m.AlphaD4Deg, m.MaxZDeltaD4M
	default:
		return m.AlphaD5Deg, m.MaxZDeltaD5M
	}
}

type modelRange struct {
	name   string
	v      float64
	lo, hi float64
}

// Check says whether every setting is in its range: the ranges the service
// accepts, and for the alpha angles and margin, what NewPlan's runs may ask.
func (m Model) Check() error {
	ranges := []modelRange{
		{"margin_m", m.MarginM, 0, 3000},
		{"exponent", m.Exponent, 1, 200},
		{"flux_threshold", m.FluxThreshold, 0.00001, 0.05},
		{"release_slope_min_deg", m.ReleaseSlopeMinDeg, 15, 60},
		{"loose_release_slope_min_deg", m.LooseReleaseSlopeMinDeg, 15, 60},
		{"wet_exponent", m.WetExponent, 1, 200},
		{"release_slope_max_deg", m.ReleaseSlopeMaxDeg, 20, 90},
		{"track_buffer_m", m.TrackBufferM, 0, 100},
	}
	for c := 1; c <= 5; c++ {
		alpha, z := m.Size(c)
		ranges = append(ranges,
			modelRange{fmt.Sprintf("alpha_d%d_deg", c), alpha, 10, 40},
			modelRange{fmt.Sprintf("max_z_delta_d%d_m", c), z, 1, 500})
	}
	for _, r := range ranges {
		if !(r.v >= r.lo && r.v <= r.hi) {
			return fmt.Errorf("%s must be between %g and %g", r.name, r.lo, r.hi)
		}
	}
	if m.ReleaseSlopeMinDeg >= m.ReleaseSlopeMaxDeg {
		return errors.New("release_slope_min_deg must be below release_slope_max_deg")
	}
	if m.LooseReleaseSlopeMinDeg >= m.ReleaseSlopeMaxDeg {
		return errors.New("loose_release_slope_min_deg must be below release_slope_max_deg")
	}
	return nil
}

// RunFor is the run a problem makes under this model, without its id or
// aspects: its size class's alpha angle and energy cap (SizeClass), the
// release floor (LooseReleaseSlopeMinDeg for a loose problem), and the
// spread exponent (WetExponent for a wet one).
func (m Model) RunFor(p Problem) Run {
	alpha, z := m.Size(SizeClass(p))
	r := Run{AlphaDeg: alpha, MaxZDeltaM: z, ReleaseSlopeMinDeg: m.ReleaseSlopeMinDeg, Exponent: m.Exponent}
	if IsLoose(p) {
		r.ReleaseSlopeMinDeg = m.LooseReleaseSlopeMinDeg
	}
	if IsWet(p) {
		r.Exponent = m.WetExponent
	}
	return r
}

// IsLoose is a dry or wet loose problem. The type is free text.
func IsLoose(p Problem) bool { return strings.Contains(strings.ToLower(p.ProblemType), "loose") }

// IsWet is a wet loose or wet slab problem.
func IsWet(p Problem) bool { return strings.Contains(strings.ToLower(p.ProblemType), "wet") }
