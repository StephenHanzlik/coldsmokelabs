package httpapi

import (
	_ "embed"
	"encoding/json"
	"slices"
)

// The US avalanche centers a trip can plan against. The frontend keeps the
// same list in src/api/avalancheCenters.ts, and its tests fail if the two
// differ; edit both together.
//
//go:embed avalanche_centers.json
var avalancheCentersJSON []byte

type avalancheCenter struct {
	ID     string   `json:"id"`
	Abbr   string   `json:"abbr"`
	Name   string   `json:"name"`
	URL    string   `json:"url"`
	States []string `json:"states"`
}

var avalancheCenters = func() map[string]avalancheCenter {
	var list []avalancheCenter
	if err := json.Unmarshal(avalancheCentersJSON, &list); err != nil {
		panic("avalanche_centers.json: " + err.Error())
	}
	byID := make(map[string]avalancheCenter, len(list))
	for _, c := range list {
		byID[c.ID] = c
	}
	return byID
}()

// centerCovers reports whether id is a known center that forecasts in state.
func centerCovers(id, state string) bool {
	c, ok := avalancheCenters[id]
	return ok && slices.Contains(c.States, state)
}
