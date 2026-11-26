package runout

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"coldsmokelabs/internal/upstream"
)

// AvaFrameClient calls the AvaFrame com4FlowPy service
// (avaframework-service/), a second engine for the Flowpy Playground. Its
// API isn't the Flow-Py service's: it takes one run's settings and a route,
// starts avalanches from steep cells within 1.5 km of the route (aspects
// aren't used), keeps all of their flow, even where it misses the route, and answers a GeoJSON FeatureCollection of where they reach.
// This client turns a Request into one call per run and the answers into a
// Result, so the rest of the backend sees the same shape from both engines.
// The answer has no crossings, release aspects, or steep stretches yet, so
// the findings are empty; the paths are drawn on the map.
//
// BaseURL is http://avaframe.internal behind the Worker, which hands it to
// the service's container (cloudflare/src/index.ts), or http://avaframe:8000
// in Docker Compose.
type AvaFrameClient struct {
	BaseURL string
	HTTP    *http.Client
}

func NewAvaFrameClient(baseURL string) *AvaFrameClient {
	return &AvaFrameClient{
		BaseURL: strings.TrimRight(baseURL, "/"),
		HTTP:    upstream.Client("avaframe", Timeout, upstream.FixedEndpoint("/runout")),
	}
}

// avaFrameRequest is the service's body (app/runout.py).
type avaFrameRequest struct {
	Lines       [][][2]float64 `json:"lines"`
	Alpha       float64        `json:"alpha"`
	Exp         float64        `json:"exp"`
	FluxThresh  float64        `json:"flux_threshold"`
	MaxZDelta   float64        `json:"max_z_delta"`
	RunoutPadM  float64        `json:"runout_pad_m"`
	MinSlopeDeg float64        `json:"min_slope"`
	MaxSlopeDeg float64        `json:"max_slope"`
}

type avaFrameAnswer struct {
	Features []struct {
		Geometry   json.RawMessage `json:"geometry"`
		Properties struct {
			RunoutAreaM2 float64 `json:"runout_area_m2"`
		} `json:"properties"`
	} `json:"features"`
	Summary struct {
		Tiles []string `json:"tiles"`
	} `json:"summary"`
}

// The service's answer when no cell near the route is steep enough to
// start an avalanche: a 400, though it's a real answer (no paths).
const avaFrameNoRelease = "No valid avalanche release terrain"

func (c *AvaFrameClient) Calculate(ctx context.Context, req Request) (json.RawMessage, error) {
	res := Result{Steep: []Steep{}, Runs: []RunResult{}}
	var tiles []string
	for _, run := range req.Runs {
		ans, err := c.calculateRun(ctx, req, run)
		if err != nil {
			return nil, err
		}
		rr := RunResult{ID: run.ID, AlphaDeg: run.AlphaDeg, MaxZDeltaM: run.MaxZDeltaM,
			ReleaseSlopeMinDeg: run.ReleaseSlopeMinDeg, Exponent: run.Exponent, Aspects: run.Aspects, Paths: []Path{}}
		if ans != nil {
			for i, f := range ans.Features {
				rr.Paths = append(rr.Paths, Path{ID: fmt.Sprintf("%s-%d", run.ID, i+1), ReleaseAspects: []string{},
					AreaM2: f.Properties.RunoutAreaM2, Crossings: []Stretch{}, Geometry: f.Geometry})
			}
			tiles = append(tiles, ans.Summary.Tiles...)
		}
		res.Runs = append(res.Runs, rr)
	}
	out := struct {
		Result
		ServiceVersion string `json:"service_version"`
		DEM            any    `json:"dem"`
	}{Result: res, ServiceVersion: "avaframe-com4flowpy", DEM: map[string]any{"source": "USGS 3DEP 1/3 arc-second DEM", "tiles": tiles}}
	return json.Marshal(out)
}

// calculateRun asks the service about one run. A nil answer is no release
// terrain, so no paths.
func (c *AvaFrameClient) calculateRun(ctx context.Context, req Request, run Run) (*avaFrameAnswer, error) {
	body, err := json.Marshal(avaFrameRequest{
		Lines: req.Lines, Alpha: run.AlphaDeg, Exp: run.Exponent, FluxThresh: req.Model.FluxThreshold,
		MaxZDelta: run.MaxZDeltaM, RunoutPadM: req.BufferM, MinSlopeDeg: run.ReleaseSlopeMinDeg,
		MaxSlopeDeg: req.Model.ReleaseSlopeMaxDeg,
	})
	if err != nil {
		return nil, err
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/runout", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTP.Do(r)
	if err != nil {
		return nil, fmt.Errorf("avaframe: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxResult+1))
	if err != nil {
		return nil, fmt.Errorf("avaframe: reading the answer: %w", err)
	}
	if resp.StatusCode == http.StatusBadRequest || resp.StatusCode == http.StatusUnprocessableEntity {
		var e struct {
			Error   string `json:"error"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(data, &e)
		switch {
		case strings.Contains(e.Message, avaFrameNoRelease):
			return nil, nil
		case e.Error == RefusedTooLarge || strings.Contains(e.Message, "square kilometres"):
			return nil, &RefusedError{Code: RefusedTooLarge, Message: e.Message}
		case e.Error == RefusedNoElevation || strings.Contains(e.Message, "no 3DEP elevation"):
			return nil, &RefusedError{Code: RefusedNoElevation, Message: e.Message}
		}
		return nil, fmt.Errorf("avaframe: status %d: %s", resp.StatusCode, e.Message)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("avaframe: status %d", resp.StatusCode)
	}
	if len(data) > MaxResult {
		return nil, errors.New("avaframe: the answer is too large to keep")
	}
	var ans avaFrameAnswer
	if err := json.Unmarshal(data, &ans); err != nil {
		return nil, fmt.Errorf("avaframe: the answer isn't a FeatureCollection: %w", err)
	}
	return &ans, nil
}
