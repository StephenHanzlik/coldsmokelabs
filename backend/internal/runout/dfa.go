package runout

import (
	"fmt"
	"slices"
)

// DFA is com1DFA's own settings (com1dfa-service/app/dfa.py has the same
// names, defaults, and ranges, and the Vertex page offers them,
// frontend/src/api/dfa.ts; change all three together). Only a run on the
// com1DFA engine sends them, as the request's dfa object. com1DFA simulates
// the flow from a friction model, so the Model's alpha angles and energy
// caps reach it only through the filters' energy rules (which release cells
// can reach the track, and which flow goes on to it).
type DFA struct {
	// samosATAuto (samosAT, calibrated by release volume, ignoring Mu),
	// samosAT, Voellmy, or Coulomb.
	FrictionModel string `json:"friction_model"`
	// The snow released on every release cell, metres deep.
	ReleaseThicknessM float64 `json:"release_thickness_m"`
	DensityKgM3       float64 `json:"density_kg_m3"`
	// The friction coefficient, for every model but samosATAuto.
	Mu float64 `json:"mu"`
	// Voellmy's turbulent friction, m/s².
	Xsi float64 `json:"xsi"`
	// The longest a simulation runs, in simulated seconds.
	TEndS float64 `json:"t_end_s"`
	// It stops once its kinetic energy falls to this percent of its peak.
	StopEnergyPct float64 `json:"stop_energy_pct"`
	// A cell is reached where the peak pressure gets to this, kPa.
	MinPressureKPa float64 `json:"min_pressure_kpa"`
}

// FrictionModels are the friction models a DFA can name.
var FrictionModels = []string{"samosATAuto", "samosAT", "Voellmy", "Coulomb"}

// DefaultDFA is com1DFA's own defaults, with a 1 m release everywhere and
// AvaFrame's 1 kPa runout contour.
var DefaultDFA = DFA{
	FrictionModel:     "samosATAuto",
	ReleaseThicknessM: 1,
	DensityKgM3:       200,
	Mu:                0.155,
	Xsi:               4000,
	TEndS:             400,
	StopEnergyPct:     1,
	MinPressureKPa:    1,
}

// Check says what's out of range.
func (d DFA) Check() error {
	if !slices.Contains(FrictionModels, d.FrictionModel) {
		return fmt.Errorf("friction_model must be one of %v", FrictionModels)
	}
	for _, r := range []struct {
		name   string
		v      float64
		lo, hi float64
	}{
		{"release_thickness_m", d.ReleaseThicknessM, 0.1, 5},
		{"density_kg_m3", d.DensityKgM3, 50, 600},
		{"mu", d.Mu, 0.01, 1},
		{"xsi", d.Xsi, 100, 10000},
		{"t_end_s", d.TEndS, 10, 1200},
		{"stop_energy_pct", d.StopEnergyPct, 0.1, 50},
		{"min_pressure_kpa", d.MinPressureKPa, 0.1, 100},
	} {
		if !(r.v >= r.lo && r.v <= r.hi) {
			return fmt.Errorf("dfa.%s must be between %g and %g", r.name, r.lo, r.hi)
		}
	}
	return nil
}
