package httpapi

import "testing"

func TestEveryStateHasAName(t *testing.T) {
	if len(usStateNames) != len(usStates) {
		t.Fatalf("%d names for %d states", len(usStateNames), len(usStates))
	}
	for code := range usStates {
		if usStateNames[code] == "" {
			t.Errorf("%s has no name", code)
		}
	}
}
