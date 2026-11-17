package httpapi

import (
	"errors"
	"log"
	"net/http"
	"strconv"

	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/openmeteo"
	"coldsmokelabs/internal/roadweather"
	"coldsmokelabs/internal/snotel"
)

// Layers are the Weather map's data layers, each proxied from a free
// upstream and cached here: Open-Meteo's gridded model forecast, NRCS
// SNOTEL stations, and state DOT road weather stations. Like /api/weather,
// nothing they fetch is stored. A nil one answers 503.
type Layers struct {
	Forecast *openmeteo.Client
	Snotel   *snotel.Client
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

func (s *Server) getForecastGrid(w http.ResponseWriter, r *http.Request) {
	if s.layers.Forecast == nil {
		writeError(w, http.StatusServiceUnavailable, "the forecast grid isn't set up on this server")
		return
	}
	b, ok := bboxParam(w, r)
	if !ok {
		return
	}
	grid, err := s.layers.Forecast.Grid(r.Context(), b)
	if errors.Is(err, openmeteo.ErrTooLarge) {
		writeError(w, http.StatusUnprocessableEntity, "zoom in to see the forecast grid")
		return
	}
	if err != nil {
		log.Printf("forecast grid: %v", err)
		writeError(w, http.StatusBadGateway, "Open-Meteo didn't answer; try again shortly")
		return
	}
	writeJSON(w, http.StatusOK, grid)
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
	f, err := s.layers.Forecast.Point(r.Context(), lat, lon)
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
