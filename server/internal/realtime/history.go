package realtime

import (
	"context"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

const (
	topShown    = 5
	videosShown = 20
)

func (s *session) musicHistory(ctx context.Context, requestID uint32, req *protocol.MusicHistory) *protocol.ServerFrame {
	if !s.inMusicCall() {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	userID := s.user.Id
	go func() {
		frame := s.historyFrame(ctx, userID, req.Media)
		frame.RequestId = requestID
		s.reply(frame)
	}()
	return nil
}

func (s *session) historyFrame(ctx context.Context, userID string, media protocol.MusicMedia) *protocol.ServerFrame {
	if isVideo(media) {
		videos, err := s.history.Videos(ctx, userID)
		if err != nil {
			return failed(err)
		}
		return musicHistoryFrame(nil, s.onAir(ctx, videos, videosShown))
	}
	top, err := s.history.TopMusic(ctx)
	if err != nil {
		return failed(err)
	}
	mine, err := s.history.UserTopMusic(ctx, userID)
	if err != nil {
		return failed(err)
	}
	return musicHistoryFrame(s.onAir(ctx, top, topShown), s.onAir(ctx, mine, topShown))
}

func (s *session) onAir(ctx context.Context, tracks []music.TrackInfo, limit int) []music.TrackInfo {
	var lives []string
	for _, track := range tracks {
		if track.Live {
			lives = append(lives, track.VideoID)
		}
	}
	live := s.music.StillLive(ctx, lives)

	shown := make([]music.TrackInfo, 0, limit)
	for _, track := range tracks {
		if len(shown) < limit && (!track.Live || live[track.VideoID]) {
			shown = append(shown, track)
		}
	}
	return shown
}
