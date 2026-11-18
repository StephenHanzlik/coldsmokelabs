package httpapi

import (
	"log"
	"net/http"
	"strconv"

	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/openmeteo"
	"coldsmokelabs/internal/roadweather"
	"coldsmokelabs/internal/snotel"
)

// Layers are the Conditions page's other sources, each proxied from a free
// upstream and cached here: Open-Meteo's forecast for a clicked point (in
// elevation bands around it), and the map's NRCS SNOTEL and state DOT road
// weather stations. Nothing they fetch is stored, except SNOTEL when
// SNOTEL_SYNC_ENABLED is on: then Snotel reads the backend's own copy
// (snotel.Stored), which a sync job keeps. A nil one answers 503.
// Their routes sit behind requireConditionsAccess (conditions.go), except
// the planned route's forecast (route_forecast.go), which a trip's own
// people can read.
type Layers struct {
	Forecast *openmeteo.Client
	Snotel   snotel.Source
	Road     *roadweather.Service
}

func bboxParam(w http.ResponseWriter, r *http.Request) (geo.BBox, bool) {
	b, err := geo.ParseBBox(r.URL.Query().Get("bbox"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return geo.BBox{}, false
	}
	return b, true
}

func latLonParams(w http.ResponseWriter, r *http.Request) (float64, float64, bool) {
	lat, err := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	if err != nil || lat < -90 || lat > 90 {
		writeError(w, http.StatusBadRequest, "invalid or missing lat")
		return 0, 0, false
	}
	lon, err := strconv.ParseFloat(r.URL.Query().Get("lon"), 64)
	if err != nil || lon < -180 || lon > 180 {
		writeError(w, http.StatusBadRequest, "invalid or missing lon")
		return 0, 0, false
	}
	return lat, lon, true
}

func (s *Server) getPointForecast(w http.ResponseWriter, r *http.Request) {
	if s.layers.Forecast == nil {
		writeError(w, http.StatusServiceUnavailable, "the model forecast isn't set up on this server")
		return
	}
	lat, lon, ok := latLonParams(w, r)
	if !ok {
		return
	}
	// The ground elevation at the point, in metres, when the browser has it
	// (from the maps' terrain tiles); without it Open-Meteo uses its own.
	var elevation *float64
	if v := r.URL.Query().Get("elevation_m"); v != "" {
		e, err := strconv.ParseFloat(v, 64)
		if err != nil || e < openmeteo.MinElevationM || e > openmeteo.MaxElevationM {
			writeError(w, http.StatusBadRequest, openmeteo.ErrBadElevation.Error())
			return
		}
		elevation = &e
	}
	f, err := s.layers.Forecast.Point(r.Context(), lat, lon, elevation)
	if err != nil {
		log.Printf("point forecast: %v", err)
		writeError(w, http.StatusBadGateway, "Open-Meteo didn't answer; try again shortly")
		return
	}
	writeJSON(w, http.StatusOK, f)
}

func (s *Server) getSnotelStations(w http.ResponseWriter, r *http.Request) {
	if s.layers.Snotel == nil {
		writeError(w, http.StatusServiceUnavailable, "SNOTEL isn't set up on this server")
		return
	}
	b, ok := bboxParam(w, r)
	if !ok {
		return
	}
	res, err := s.layers.Snotel.Stations(r.Context(), b)
	if err != nil {
		log.Printf("snotel: %v", err)
		writeError(w, http.StatusBadGateway, "NRCS's SNOTEL service didn't answer; try again later")
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) getRoadWeather(w http.ResponseWriter, r *http.Request) {
	if s.layers.Road == nil {
		writeError(w, http.StatusServiceUnavailable, "road weather isn't set up on this server")
		return
	}
	b, ok := bboxParam(w, r)
	if !ok {
		return
	}
	res, err := s.layers.Road.Stations(r.Context(), b)
	if err != nil {
		log.Printf("road weather: %v", err)
		writeError(w, http.StatusBadGateway, "the state DOT road weather feeds didn't answer; try again later")
		return
	}
	writeJSON(w, http.StatusOK, res)
}
