package realtime

import (
	"context"

	"ludra/internal/games"
	"ludra/internal/protocol"
)

func (s *session) searchGames(ctx context.Context, req *protocol.SearchGames) *protocol.ServerFrame {
	if s.games == nil {
		return &protocol.ServerFrame{
			Payload: &protocol.ServerFrame_GameResults{
				GameResults: &protocol.GameResults{Status: protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_UNAVAILABLE},
			},
		}
	}
	status, results, err := s.games.SearchLibrary(ctx, s.user.Id, req.GetQuery())
	if err != nil {
		return failed(err)
	}
	items := make([]*protocol.GameEntry, len(results))
	for i, item := range results {
		items[i] = &protocol.GameEntry{
			Id:              item.ID,
			Name:            item.Name,
			PlaytimeMinutes: item.PlaytimeMinutes,
		}
	}
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GameResults{
			GameResults: &protocol.GameResults{
				Games:  items,
				Status: toProtoLibraryStatus(status),
			},
		},
	}
}

func (s *session) setGameWall(ctx context.Context, req *protocol.SetGameWall) *protocol.ServerFrame {
	if s.games == nil {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_UNAVAILABLE, "game wall unavailable")
	}
	if err := s.games.Save(ctx, s.user.Id, fromProtoGameWall(req.GetWall())); err != nil {
		return failed(err)
	}
	return s.profile(ctx, s.user.Id)
}

func (s *session) getGameDetails(ctx context.Context, req *protocol.GetGameDetails) *protocol.ServerFrame {
	if s.games == nil {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_UNAVAILABLE, "game details unavailable")
	}
	details, err := s.games.Details(ctx, req.GetId(), req.GetLocale())
	if err != nil {
		return failed(err)
	}
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GameDetailsData{
			GameDetailsData: &protocol.GameDetailsData{
				Details: toProtoGameDetails(details),
			},
		},
	}
}

func (s *session) getGameTrailer(ctx context.Context, requestID uint32, req *protocol.GetGameTrailer) *protocol.ServerFrame {
	if s.games == nil {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_UNAVAILABLE, "game trailers unavailable")
	}
	sem := s.trailerSem
	if sem == nil {
		return s.trailerFrame(ctx, req)
	}
	go func() {
		select {
		case sem <- struct{}{}:
		case <-ctx.Done():
			return
		}
		defer func() { <-sem }()

		frame := s.trailerFrame(ctx, req)
		if ctx.Err() != nil {
			return
		}
		frame.RequestId = requestID
		s.reply(frame)
	}()
	return nil
}

func (s *session) trailerFrame(ctx context.Context, req *protocol.GetGameTrailer) *protocol.ServerFrame {
	if req.GetTrack() == "" {
		meta, err := s.games.TrailerMeta(ctx, req.GetId(), int(req.GetIndex()))
		if err != nil {
			return failed(err)
		}
		return &protocol.ServerFrame{
			Payload: &protocol.ServerFrame_GameTrailerData{
				GameTrailerData: &protocol.GameTrailerData{
					VideoMime:    meta.VideoMime,
					AudioMime:    meta.AudioMime,
					DurationMs:   meta.DurationMS,
					SegmentMs:    meta.SegmentMS,
					SegmentCount: meta.SegmentCount,
					FallbackMp4:  meta.FallbackMP4,
				},
			},
		}
	}
	data, err := s.games.TrailerSegment(ctx, req.GetId(), int(req.GetIndex()), req.GetTrack(), int(req.GetSegment()))
	if err != nil {
		return failed(err)
	}
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GameTrailerData{
			GameTrailerData: &protocol.GameTrailerData{
				Data: data,
			},
		},
	}
}

func toProtoGameDetails(d *games.Details) *protocol.GameDetails {
	if d == nil {
		return nil
	}
	out := &protocol.GameDetails{
		Id:              d.ID,
		Name:            d.Name,
		Description:     d.Description,
		About:           d.About,
		Genres:          d.Genres,
		Developers:      d.Developers,
		Publishers:      d.Publishers,
		ReleaseDate:     d.ReleaseDate,
		Windows:         d.Windows,
		Mac:             d.Mac,
		Linux:           d.Linux,
		Playstation:     d.PlayStation,
		Xbox:            d.Xbox,
		NintendoSwitch:  d.NintendoSwitch,
		Website:         d.Website,
		StoreUrl:        d.StoreURL,
		CurrentPlayers:  d.CurrentPlayers,
		MetacriticScore: d.MetacriticScore,
		ReviewLanguage:  d.ReviewLanguage,
		HasHero:         d.HasHero,
		ScreenshotCount: d.ScreenshotCount,
	}
	if len(d.Links) > 0 {
		out.Links = make([]*protocol.GameLink, len(d.Links))
		for i, link := range d.Links {
			out.Links[i] = &protocol.GameLink{Kind: link.Kind, Url: link.URL}
		}
	}
	if len(d.Trailers) > 0 {
		out.Trailers = make([]*protocol.GameTrailer, len(d.Trailers))
		for i, tr := range d.Trailers {
			out.Trailers[i] = &protocol.GameTrailer{Name: tr.Name}
		}
	}
	if d.ReviewsAll != nil {
		out.ReviewsAll = &protocol.GameReviewSummary{
			Label:           d.ReviewsAll.Label,
			Count:           d.ReviewsAll.Count,
			PercentPositive: d.ReviewsAll.PercentPositive,
			Score:           d.ReviewsAll.Score,
		}
	}
	if d.ReviewsLanguage != nil {
		out.ReviewsLanguage = &protocol.GameReviewSummary{
			Label:           d.ReviewsLanguage.Label,
			Count:           d.ReviewsLanguage.Count,
			PercentPositive: d.ReviewsLanguage.PercentPositive,
			Score:           d.ReviewsLanguage.Score,
		}
	}
	if len(d.Similar) > 0 {
		out.Similar = make([]*protocol.GameEntry, len(d.Similar))
		for i, item := range d.Similar {
			out.Similar[i] = &protocol.GameEntry{Id: item.ID, Name: item.Name}
		}
	}
	return out
}

func toProtoLibraryStatus(status games.LibraryStatus) protocol.GameLibraryStatus {
	switch status {
	case games.LibraryOK:
		return protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_OK
	case games.LibraryNotLinked:
		return protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_NOT_LINKED
	case games.LibraryPrivate:
		return protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_PRIVATE
	default:
		return protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_UNAVAILABLE
	}
}

func fromProtoGameWall(wall *protocol.GameWall) games.Wall {
	if wall == nil {
		return games.Wall{}
	}
	var out games.Wall
	if fav := wall.Favorite; fav != nil {
		out.Favorite = &games.Favorite{
			ID:   fav.Id,
			Name: fav.Name,
			Note: fav.Note,
			Tags: fav.Tags,
		}
	}
	if len(wall.Liked) > 0 {
		out.Liked = make([]games.Entry, len(wall.Liked))
		for i, item := range wall.Liked {
			out.Liked[i] = games.Entry{ID: item.GetId(), Name: item.GetName()}
		}
	}
	if len(wall.HiddenStatsGames) > 0 {
		out.HiddenStatsGames = append([]string(nil), wall.HiddenStatsGames...)
	}
	return out
}

func toProtoGameWall(wall *games.Wall) *protocol.GameWall {
	if wall == nil || (wall.Favorite == nil && len(wall.Liked) == 0 && len(wall.HiddenStatsGames) == 0) {
		return nil
	}
	out := &protocol.GameWall{}
	if wall.Favorite != nil {
		out.Favorite = &protocol.FavoriteGame{
			Id:   wall.Favorite.ID,
			Name: wall.Favorite.Name,
			Note: wall.Favorite.Note,
			Tags: wall.Favorite.Tags,
		}
	}
	if len(wall.Liked) > 0 {
		out.Liked = make([]*protocol.GameEntry, len(wall.Liked))
		for i, item := range wall.Liked {
			out.Liked[i] = &protocol.GameEntry{Id: item.ID, Name: item.Name}
		}
	}
	if len(wall.HiddenStatsGames) > 0 {
		out.HiddenStatsGames = append([]string(nil), wall.HiddenStatsGames...)
	}
	return out
}
