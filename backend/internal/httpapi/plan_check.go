package httpapi

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/plancheck"
)

// The Plan check (docs/plan-check.md): did the group actually plan? POST
// /api/trips/{id}/plan/check reads the stored Plan draft, the trip, and the
// Avalanche.org layer, and answers plancheck.Result. Nothing is stored. It
// sits behind requireTripAccess, so anyone on the trip can run it, and
// behind requirePlanCheck (Options.PlanCheck).
//
// The rules always answer. The text check (Options.PlanText, Workers AI)
// answers when it can; when it can't, the result says so with
// text_checked false, and the request still succeeds.

// Each check is one cheap Workers AI call; this keeps one person from
// spending the backend's daily budget (internal/workersai).
const planChecksPerHour = 30

// planCheckTimeout bounds the whole check, the text check included.
const planCheckTimeout = 20 * time.Second

func (s *Server) requirePlanCheck(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.opts.PlanCheck {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) postPlanCheck(w http.ResponseWriter, r *http.Request) {
	if ok, wait := s.planChecks.Take(currentUserID(r).String()); !ok {
		w.Header().Set("Retry-After", fmt.Sprint(int(math.Ceil(wait.Seconds()))))
		writeError(w, http.StatusTooManyRequests, "too many plan checks; try again later")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), planCheckTimeout)
	defer cancel()

	trip := currentTrip(r)
	in, err := s.planCheckInput(ctx, trip)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load the plan")
		return
	}
	writeJSON(w, http.StatusOK, plancheck.Check(ctx, in, s.opts.PlanText, time.Now()))
}

func (s *Server) planCheckInput(ctx context.Context, trip db.Trip) (plancheck.Input, error) {
	var in plancheck.Input
	plan, err := s.q.GetPlanByTrip(ctx, trip.ID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// No draft yet: every required field reads as missing.
	case err != nil:
		return in, err
	default:
		in.Form = plancheck.ParseForm(plan.Draft)
	}

	_, err = s.q.GetTripRoute(ctx, db.GetTripRouteParams{TripID: trip.ID, Kind: db.RouteKindPlanned})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return in, err
	default:
		in.Trip.HasPlannedRoute = true
	}

	switch {
	case trip.StateOther != nil:
		in.Trip.Place = *trip.StateOther
	case trip.State != nil:
		in.Trip.Place = usStateNames[*trip.State]
	}
	if trip.StartDate.Valid {
		in.Trip.Date = trip.StartDate.Time.Format("2006-01-02")
	}
	center, zone := "", ""
	if trip.AvalancheCenter != nil {
		center = *trip.AvalancheCenter
	}
	if trip.AvalancheZone != nil {
		zone = *trip.AvalancheZone
	}
	in.Trip.Center = center

	if center == "" {
		in.RatingSkipped = "The trip has no avalanche center."
		return in, nil
	}
	// The ratings are today's. Today is on the zone's clock, which
	// RatingFrom reads from the layer; a day either side of UTC's today
	// covers every US zone, so other days skip the fetch.
	if !nearToday(in.Trip.Date, time.Now()) {
		in.RatingSkipped = "The trip isn't today, so today's rating doesn't apply."
		return in, nil
	}
	// The same cached layer the Conditions map and Plan's card read. While
	// Avalanche.org is down (and the last copy is too old), the rule is
	// skipped rather than the check failing.
	layer, err := s.avalanche.Layer(ctx)
	if err != nil {
		in.RatingSkipped = "The avalanche center's ratings didn't load."
		return in, nil
	}
	in.Rating, in.RatingSkipped = plancheck.RatingFrom(layer, center, zone, in.Trip.Date, time.Now())
	return in, nil
}

// nearToday says whether date ("2006-01-02") is within a day of now's UTC
// date.
func nearToday(date string, now time.Time) bool {
	d, err := time.Parse("2006-01-02", date)
	if err != nil {
		return false
	}
	today := now.UTC().Truncate(24 * time.Hour)
	diff := d.Sub(today)
	return diff >= -24*time.Hour && diff <= 24*time.Hour
}
