package realtime

import (
	"context"

	"ludra/internal/gamepage"
	"ludra/internal/protocol"
)

func (s *session) getGameDetails(ctx context.Context, req *protocol.GetGameDetails) *protocol.ServerFrame {
	if s.pages == nil {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_UNAVAILABLE, "game details unavailable")
	}
	details, err := s.pages.Details(ctx, req.GetId(), req.GetLocale())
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
	if s.pages == nil {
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
		meta, err := s.pages.TrailerMeta(ctx, req.GetId(), int(req.GetIndex()))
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
	data, err := s.pages.TrailerSegment(ctx, req.GetId(), int(req.GetIndex()), req.GetTrack(), int(req.GetSegment()))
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

func toProtoGameDetails(d *gamepage.Details) *protocol.GameDetails {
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
