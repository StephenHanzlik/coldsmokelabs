package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
)

// Community: trips people have shared, and the public side of their
// profiles. Everything here needs a signed-in user, and nothing here ever
// includes an email address.

type communityAuthor struct {
	ID        uuid.UUID `json:"id"`
	Username  string    `json:"username"`
	AvatarURL *string   `json:"avatar_url"`
	IsTest    bool      `json:"is_test"`
}

type communityTrip struct {
	ID              uuid.UUID            `json:"id"`
	Code            string               `json:"code"`
	Author          communityAuthor      `json:"author"`
	Title           string               `json:"title"`
	State           *string              `json:"state"`
	AvalancheCenter *string              `json:"avalanche_center"`
	StateOther      *string              `json:"state_other"`
	StartTime       *string              `json:"start_time"`
	Status          db.TripStatus        `json:"status"`
	StartDate       *string              `json:"start_date"`
	EndDate         *string              `json:"end_date"`
	SharedAt        string               `json:"shared_at"`
	Zone            string               `json:"zone"`
	Danger          string               `json:"danger"`
	Party           *int32               `json:"party"`
	Problems        json.RawMessage      `json:"problems"`
	Excerpt         string               `json:"excerpt"`
	PlannedRoute    json.RawMessage      `json:"planned_route"`
	RecordedRoute   json.RawMessage      `json:"recorded_route"`
	Observations    []db.Observation     `json:"observations"`
	SnowTests       []db.SnowProfileTest `json:"snow_tests"`
}

// avatarURL is where a user's photo is served, versioned so a new upload
// shows at once; nil when they have none.
func avatarURL(username string, updated pgtype.Timestamptz) *string {
	if !updated.Valid {
		return nil
	}
	u := fmt.Sprintf("/api/users/%s/avatar?v=%d", url.PathEscape(username), updated.Time.UnixMilli())
	return &u
}

func dateString(d pgtype.Date) *string {
	if !d.Valid {
		return nil
	}
	s := d.Time.Format("2006-01-02")
	return &s
}

// listCommunityTrips lists shared, submitted trips, each with its routes and
// field record: everything the Community table and its reports draw. Four
// queries in all, however many trips.
func (s *Server) listCommunityTrips(w http.ResponseWriter, r *http.Request) {
	var author *string
	if a := r.URL.Query().Get("author"); a != "" {
		author = &a
	}
	rows, err := s.q.ListSharedTrips(r.Context(), author)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list shared trips")
		return
	}
	ids := make([]uuid.UUID, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
	}

	routes, err := s.q.ListRoutesForTrips(r.Context(), ids)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load routes")
		return
	}
	observations, err := s.q.ListObservationsForTrips(r.Context(), ids)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load observations")
		return
	}
	tests, err := s.q.ListSnowTestsForTrips(r.Context(), ids)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load snow tests")
		return
	}

	out := make([]communityTrip, len(rows))
	byID := make(map[uuid.UUID]*communityTrip, len(rows))
	for i, row := range rows {
		out[i] = communityTrip{
			ID:   row.ID,
			Code: shareCode(row.Number),
			Author: communityAuthor{
				ID:        row.AuthorID,
				Username:  row.AuthorUsername,
				AvatarURL: avatarURL(row.AuthorUsername, row.AuthorAvatarUpdatedAt),
				IsTest:    row.AuthorIsTest,
			},
			Title:           row.Title,
			State:           row.State,
			AvalancheCenter: row.AvalancheCenter,
			StateOther:      row.StateOther,
			StartTime:       row.StartTime,
			Status:          row.Status,
			StartDate:       dateString(row.StartDate),
			EndDate:         dateString(row.EndDate),
			SharedAt:        row.SharedAt.Time.UTC().Format(time.RFC3339),
			Zone:            row.Zone,
			Danger:          row.Danger,
			Party:           row.Party,
			Problems:        defaultJSON(row.Problems, "[]"),
			Excerpt:         row.Excerpt,
			PlannedRoute:    json.RawMessage("null"),
			RecordedRoute:   json.RawMessage("null"),
			Observations:    []db.Observation{},
			SnowTests:       []db.SnowProfileTest{},
		}
		byID[row.ID] = &out[i]
	}
	for _, rt := range routes {
		if t := byID[rt.TripID]; t != nil {
			if rt.Kind == db.RouteKindRecorded {
				t.RecordedRoute = rt.Geojson
			} else {
				t.PlannedRoute = rt.Geojson
			}
		}
	}
	for _, o := range observations {
		if t := byID[o.TripID]; t != nil {
			t.Observations = append(t.Observations, o)
		}
	}
	for _, st := range tests {
		if t := byID[st.TripID]; t != nil {
			t.SnowTests = append(t.SnowTests, st)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

type publicProfile struct {
	ID          uuid.UUID `json:"id"`
	Username    string    `json:"username"`
	City        *string   `json:"city"`
	State       *string   `json:"state"`
	AvatarURL   *string   `json:"avatar_url"`
	CreatedAt   string    `json:"created_at"`
	IsTest      bool      `json:"is_test"`
	SharedTrips int64     `json:"shared_trips"`
}

func (s *Server) getPublicProfile(w http.ResponseWriter, r *http.Request) {
	username := chi.URLParam(r, "username")
	p, err := s.q.GetPublicProfile(r.Context(), username)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "no one has that username")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to load profile")
		return
	}
	writeJSON(w, http.StatusOK, publicProfile{
		ID:          p.ID,
		Username:    p.Username,
		City:        p.City,
		State:       p.State,
		AvatarURL:   avatarURL(p.Username, p.AvatarUpdatedAt),
		CreatedAt:   p.CreatedAt.Time.UTC().Format(time.RFC3339),
		IsTest:      p.IsTest,
		SharedTrips: p.SharedTrips,
	})
}

func (s *Server) getUserAvatar(w http.ResponseWriter, r *http.Request) {
	a, err := s.q.GetAvatarByUsername(r.Context(), chi.URLParam(r, "username"))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "no profile image")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to load image")
		return
	}
	writeAvatar(w, a)
}

// writeAvatar serves a stored, already re-encoded avatar.
func writeAvatar(w http.ResponseWriter, a db.UserAvatar) {
	h := w.Header()
	h.Set("Content-Type", a.ContentType)
	h.Set("Content-Length", strconv.Itoa(len(a.Data)))
	// Private: it's behind a session, so shared caches mustn't keep it. The
	// URL carries a version, so a day's caching never shows a stale image.
	h.Set("Cache-Control", "private, max-age=86400")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(a.Data)
}
