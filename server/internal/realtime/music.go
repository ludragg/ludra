package realtime

import (
	"context"
	"strings"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

func (s *session) musicSearch(ctx context.Context, req *protocol.MusicSearch) *protocol.ServerFrame {
	if !s.rooms.inRoom(s) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join the group call first")
	}
	query := strings.TrimSpace(req.Query)
	if query == "" {
		return musicResultsFrame(nil)
	}
	if videoID := music.ExtractVideoID(query); videoID != "" {
		if !s.music.IsCachedTrack(videoID) && !s.guard.allowMusicResolve(s.user.Id) {
			return tooManyRequests()
		}
	} else if !s.music.IsCachedSearch(query) {
		if !s.guard.allowMusicSearch(s.user.Id) {
			return tooManyRequests()
		}
	}
	results, err := s.music.Search(ctx, query)
	if err != nil {
		return failed(err)
	}
	list := make([]*protocol.MusicSearchResult, len(results))
	for i, item := range results {
		list[i] = &protocol.MusicSearchResult{
			VideoId:         item.VideoID,
			Title:           item.Title,
			Author:          item.Author,
			DurationSeconds: item.DurationSeconds,
			Unplayable:      item.Unplayable,
		}
	}
	return musicResultsFrame(list)
}

func (s *session) musicThumb(ctx context.Context, req *protocol.MusicThumb) *protocol.ServerFrame {
	if !s.rooms.inRoom(s) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join the group call first")
	}
	data, mime, err := s.music.Thumbnail(ctx, req.VideoId)
	if err != nil {
		return failed(err)
	}
	return musicThumbDataFrame(req.VideoId, data, mime)
}

func (s *session) musicAdd(ctx context.Context, req *protocol.MusicAdd) *protocol.ServerFrame {
	if !s.rooms.hasMember(req.ConversationId, s) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join the group call first")
	}
	if !music.ValidVideoID(req.VideoId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid video id")
	}
	if !s.music.IsCachedTrack(req.VideoId) && !s.guard.allowMusicResolve(s.user.Id) {
		return tooManyRequests()
	}
	info, err := s.music.Resolve(ctx, req.VideoId)
	if err != nil {
		return failed(err)
	}
	if info.Unplayable {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "track cannot be embedded")
	}
	state, ok := s.musicRooms.add(req.ConversationId, info, s.user.Id, s.user.Username)
	if !ok {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_QUOTA_EXCEEDED, "queue is full")
	}
	s.broadcastMusic(req.ConversationId, state, s)
	return musicStateFrame(state)
}

func (s *session) musicRemove(req *protocol.MusicRemove) *protocol.ServerFrame {
	if !s.rooms.hasMember(req.ConversationId, s) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join the group call first")
	}
	state, changed := s.musicRooms.remove(req.ConversationId, req.ItemId)
	if changed {
		s.broadcastMusic(req.ConversationId, state, s)
	}
	return musicStateFrame(state)
}

func (s *session) musicControl(req *protocol.MusicControl) *protocol.ServerFrame {
	if !s.rooms.hasMember(req.ConversationId, s) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join the group call first")
	}
	state, changed := s.musicRooms.control(req.ConversationId, req.Action, req.ItemId)
	if changed {
		s.broadcastMusic(req.ConversationId, state, s)
	}
	return musicStateFrame(state)
}

func (s *session) musicListen(req *protocol.MusicListen) *protocol.ServerFrame {
	if !s.rooms.hasMember(req.ConversationId, s) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join the group call first")
	}
	state := s.musicRooms.setListening(req.ConversationId, s, req.Listening)
	s.broadcastMusic(req.ConversationId, state, s)
	return musicStateFrame(state)
}

func (s *session) musicReady(req *protocol.MusicReady) *protocol.ServerFrame {
	if !s.rooms.hasMember(req.ConversationId, s) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join the group call first")
	}
	state, changed := s.musicRooms.markReady(req.ConversationId, s, req.ItemId)
	if state == nil {
		return ackFrame()
	}
	if changed {
		s.broadcastMusic(req.ConversationId, state, s)
	}
	return musicStateFrame(state)
}

func (s *session) broadcastMusic(conversationID string, state *protocol.MusicRoomState, skip *session) {
	frame := musicStateFrame(state)
	for _, member := range s.rooms.sessionsOf(conversationID) {
		if member != skip {
			member.reply(frame)
		}
	}
}
