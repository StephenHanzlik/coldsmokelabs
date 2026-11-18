package openmeteo

import (
	"context"
	"net/url"
	"strings"
	"time"

	"coldsmokelabs/internal/cache"
)

// Open-Meteo's place search (GeoNames underneath), on its own host.
const DefaultGeocodeURL = "https://geocoding-api.open-meteo.com/v1"

// Place is a town found by name: where the Conditions map opens for
// someone with a city in their profile.
type Place struct {
	Name      string  `json:"name"`
	State     string  `json:"state"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

// geocodeCache holds found places, and places not found (nil), for a day:
// a town doesn't move, and a profile's city changes rarely.
func newGeocodeCache() *cache.TTL[string, *Place] {
	return cache.NewTTL[string, *Place](24*time.Hour, 5_000)
}

// FindUSPlace looks up a US town by name. stateName, the state's full name
// ("Colorado"), picks among towns that share a name; without it the most
// prominent US match wins, as Open-Meteo orders them. It answers nil, not
// an error, when nothing matches.
func (c *Client) FindUSPlace(ctx context.Context, city, stateName string) (*Place, error) {
	city = strings.TrimSpace(city)
	if city == "" {
		return nil, nil
	}
	key := strings.ToLower(city + "|" + stateName)
	if p, ok := c.places.Get(key); ok {
		return p, nil
	}

	q := url.Values{}
	q.Set("name", city)
	// Enough to reach a small town that shares its name with bigger ones.
	q.Set("count", "50")
	q.Set("language", "en")
	q.Set("format", "json")
	q.Set("countryCode", "US")
	var resp struct {
		Results []struct {
			Name        string  `json:"name"`
			Latitude    float64 `json:"latitude"`
			Longitude   float64 `json:"longitude"`
			CountryCode string  `json:"country_code"`
			Admin1      string  `json:"admin1"`
		} `json:"results"`
	}
	if err := c.getAt(ctx, c.GeocodeURL, "/search", q, &resp); err != nil {
		return nil, err
	}
	var found *Place
	for _, r := range resp.Results {
		if r.CountryCode != "US" {
			continue
		}
		if stateName != "" && !strings.EqualFold(r.Admin1, stateName) {
			continue
		}
		found = &Place{Name: r.Name, State: r.Admin1, Latitude: r.Latitude, Longitude: r.Longitude}
		break
	}
	c.places.Set(key, found)
	return found, nil
}
