package history

import (
	"context"
	"slices"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"ludra/internal/database"
	"ludra/internal/music"
)

const (
	topRead    = 10
	videosKept = 30
)

const topTTL = 5 * time.Minute

type Service struct {
	queries *database.Queries

	mu         sync.Mutex
	top        []music.TrackInfo
	topExpires time.Time
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{queries: database.New(pool)}
}

func (s *Service) CountPlay(ctx context.Context, userID string, track music.TrackInfo) error {
	return s.queries.CountMusicPlay(ctx, database.CountMusicPlayParams{
		UserID:          userID,
		VideoID:         track.VideoID,
		Title:           track.Title,
		Author:          track.Author,
		DurationSeconds: int32(track.DurationSeconds),
		Live:            track.Live,
	})
}

func (s *Service) SaveVideo(ctx context.Context, userID string, track music.TrackInfo) error {
	err := s.queries.SaveVideoHistory(ctx, database.SaveVideoHistoryParams{
		UserID:          userID,
		VideoID:         track.VideoID,
		Title:           track.Title,
		Author:          track.Author,
		DurationSeconds: int32(track.DurationSeconds),
		Live:            track.Live,
	})
	if err != nil {
		return err
	}
	return s.queries.PruneVideoHistory(ctx, database.PruneVideoHistoryParams{UserID: userID, Limit: videosKept})
}

func (s *Service) TopMusic(ctx context.Context) ([]music.TrackInfo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Now().Before(s.topExpires) {
		return slices.Clone(s.top), nil
	}
	rows, err := s.queries.ListTopMusic(ctx, topRead)
	if err != nil {
		return nil, err
	}
	tracks := make([]music.TrackInfo, len(rows))
	for i, row := range rows {
		tracks[i] = track(row.VideoID, row.Title, row.Author, row.DurationSeconds, row.Live)
	}
	s.top, s.topExpires = tracks, time.Now().Add(topTTL)
	return slices.Clone(tracks), nil
}

func (s *Service) UserTopMusic(ctx context.Context, userID string) ([]music.TrackInfo, error) {
	rows, err := s.queries.ListUserTopMusic(ctx, database.ListUserTopMusicParams{UserID: userID, Limit: topRead})
	if err != nil {
		return nil, err
	}
	tracks := make([]music.TrackInfo, len(rows))
	for i, row := range rows {
		tracks[i] = track(row.VideoID, row.Title, row.Author, row.DurationSeconds, row.Live)
	}
	return tracks, nil
}

func (s *Service) Videos(ctx context.Context, userID string) ([]music.TrackInfo, error) {
	rows, err := s.queries.ListVideoHistory(ctx, database.ListVideoHistoryParams{UserID: userID, Limit: videosKept})
	if err != nil {
		return nil, err
	}
	tracks := make([]music.TrackInfo, len(rows))
	for i, row := range rows {
		tracks[i] = track(row.VideoID, row.Title, row.Author, row.DurationSeconds, row.Live)
	}
	return tracks, nil
}

func track(videoID, title, author string, duration int32, live bool) music.TrackInfo {
	return music.TrackInfo{
		VideoID:         videoID,
		Title:           title,
		Author:          author,
		DurationSeconds: uint32(duration),
		Live:            live,
	}
}
