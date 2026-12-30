package realtime

import (
	"context"
	"strings"
	"time"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

const lookupTimeout = 12 * time.Second

func (s *session) inMusicCall() bool {
	return s.rooms.inRoom(s)
}

func (s *session) hearsMusic(id string) bool {
	return s.rooms.hasMember(id, s)
}

func (s *session) musicSessions(id string) []*session {
	return s.rooms.sessionsOf(id)
}

func isVideo(media protocol.MusicMedia) bool {
	return media == protocol.MusicMedia_MUSIC_MEDIA_VIDEO
}

func (s *session) mediaRooms(media protocol.MusicMedia) *musicRooms {
	if isVideo(media) {
		return s.videoRooms
	}
	return s.musicRooms
}

func mediaFrame(media protocol.MusicMedia, state *protocol.MusicRoomState) *protocol.ServerFrame {
	if isVideo(media) {
		return videoStateFrame(state)
	}
	return musicStateFrame(state)
}

func (s *session) musicSearch(ctx context.Context, req *protocol.MusicSearch) *protocol.ServerFrame {
	if !s.inMusicCall() {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	ctx, cancel := context.WithTimeout(ctx, lookupTimeout)
	defer cancel()
	query := strings.TrimSpace(req.Query)
	if query == "" {
		return musicResultsFrame(nil, false)
	}
	musicOnly := !isVideo(req.Media)
	if link, ok := music.ExtractSpotify(query); ok {
		if !musicOnly {
			return musicResultsFrame(nil, false)
		}
		tracks, rejected := s.spotifyTracks(ctx, link)
		if rejected != nil {
			return rejected
		}
		return musicResultsFrame(searchResults(tracks), link.List())
	}
	if link, ok := music.ExtractPlaylist(query); ok {
		tracks, rejected := s.playlistTracks(ctx, link, musicOnly)
		if rejected == nil {
			return musicResultsFrame(searchResults(tracks), true)
		}
		if music.ExtractVideoID(query) == "" {
			return rejected
		}
	}
	if music.ExtractStream(query) != "" {
		if !s.guard.allowMusicResolve(s.user.Id) {
			return tooManyRequests()
		}
	} else if videoID := music.ExtractVideoID(query); videoID != "" {
		if !s.music.IsCachedTrack(videoID) && !s.guard.allowMusicResolve(s.user.Id) {
			return tooManyRequests()
		}
	} else if !s.music.IsCachedSearch(query, musicOnly) {
		if !s.guard.allowMusicSearch(s.user.Id) {
			return tooManyRequests()
		}
	}
	search := s.music.Search
	if !musicOnly {
		search = s.music.SearchVideos
	}
	results, err := search(ctx, query)
	if err != nil {
		return failed(err)
	}
	return musicResultsFrame(searchResults(results), false)
}

func searchResults(tracks []music.TrackInfo) []*protocol.MusicSearchResult {
	list := make([]*protocol.MusicSearchResult, len(tracks))
	for i, item := range tracks {
		list[i] = &protocol.MusicSearchResult{
			VideoId:         item.VideoID,
			Title:           item.Title,
			Author:          item.Author,
			DurationSeconds: item.DurationSeconds,
			Unplayable:      item.Unplayable,
			AgeRestricted:   item.AgeRestricted,
			Live:            item.Live,
		}
	}
	return list
}

func (s *session) playlistTracks(ctx context.Context, link music.PlaylistLink, musicOnly bool) ([]music.TrackInfo, *protocol.ServerFrame) {
	if !s.music.IsCachedPlaylist(link, musicOnly) && (!s.guard.musicLists.Allow(s.user.Id) || !s.guard.allowMusicResolve(s.user.Id)) {
		return nil, tooManyRequests()
	}
	tracks, err := s.music.Playlist(ctx, link, musicOnly)
	if err != nil {
		return nil, failed(err)
	}
	return tracks, nil
}

func (s *session) spotifyTracks(ctx context.Context, link music.SpotifyLink) ([]music.TrackInfo, *protocol.ServerFrame) {
	if !s.music.IsCachedSpotify(link) && (!s.guard.musicLists.Allow(s.user.Id) || !s.guard.allowMusicResolve(s.user.Id) || !s.guard.allowMusicSearch(s.user.Id)) {
		return nil, tooManyRequests()
	}
	tracks, err := s.music.Spotify(ctx, link)
	if err != nil {
		return nil, failed(err)
	}
	return tracks, nil
}

func (s *session) musicAddList(ctx context.Context, req *protocol.MusicAddList) *protocol.ServerFrame {
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	ctx, cancel := context.WithTimeout(ctx, lookupTimeout)
	defer cancel()
	var tracks []music.TrackInfo
	var rejected *protocol.ServerFrame
	if spotify, ok := music.ExtractSpotify(req.Link); ok && !isVideo(req.Media) {
		tracks, rejected = s.spotifyTracks(ctx, spotify)
	} else if link, ok := music.ExtractPlaylist(req.Link); ok {
		tracks, rejected = s.playlistTracks(ctx, link, !isVideo(req.Media))
	} else {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid playlist link")
	}
	if rejected != nil {
		return rejected
	}
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	if len(tracks) == 0 {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_NOT_FOUND, "playlist has no playable tracks")
	}
	state, ok := s.mediaRooms(req.Media).addAll(req.ConversationId, tracks, s.user.Id)
	if !ok {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_QUOTA_EXCEEDED, "queue is full")
	}
	s.broadcastMedia(req.Media, req.ConversationId, state)
	return mediaFrame(req.Media, state)
}

func (s *session) musicThumb(ctx context.Context, req *protocol.MusicThumb) *protocol.ServerFrame {
	ctx, cancel := context.WithTimeout(ctx, lookupTimeout)
	defer cancel()
	if music.IsStreamID(req.VideoId) {
		if !s.seesVideo(ctx, req.VideoId) && !(s.inMusicCall() && s.music.KnownStream(req.VideoId)) {
			return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
		}
	} else if !s.inMusicCall() && !s.seesVideo(ctx, req.VideoId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	if !s.music.IsCachedThumb(req.VideoId) && !s.guard.thumbFetches.Allow(s.user.Id) {
		return tooManyRequests()
	}
	data, mime, err := s.music.Thumbnail(ctx, req.VideoId)
	if err != nil {
		return failed(err)
	}
	return musicThumbDataFrame(req.VideoId, data, mime)
}

func (s *session) seesVideo(ctx context.Context, videoID string) bool {
	for _, conversationID := range s.videoRooms.showingIn(videoID) {
		if member, err := s.chat.IsMember(ctx, conversationID, s.user.Id); err == nil && member {
			return true
		}
	}
	return false
}

func (s *session) musicLyrics(ctx context.Context, requestID uint32, req *protocol.MusicLyrics) *protocol.ServerFrame {
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	track, ok := s.musicRooms.currentTrack(req.ConversationId, req.ItemId)
	if !ok {
		return musicLyricsFrame(req.ItemId, music.Lyrics{})
	}
	go func() {
		var frame *protocol.ServerFrame
		if lyrics, err := s.music.Lyrics(ctx, track); err != nil {
			frame = failed(err)
		} else {
			frame = musicLyricsFrame(req.ItemId, lyrics)
		}
		frame.RequestId = requestID
		s.reply(frame)
	}()
	return nil
}

func (s *session) musicAdd(ctx context.Context, req *protocol.MusicAdd) *protocol.ServerFrame {
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	stream := music.IsStreamID(req.VideoId)
	if !music.ValidVideoID(req.VideoId) && !(stream && isVideo(req.Media)) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid video id")
	}
	if !s.music.IsCachedTrack(req.VideoId) && !s.guard.allowMusicResolve(s.user.Id) {
		return tooManyRequests()
	}
	ctx, cancel := context.WithTimeout(ctx, lookupTimeout)
	defer cancel()
	info, err := s.music.Resolve(ctx, req.VideoId)
	if err != nil {
		return failed(err)
	}
	if info.Unplayable {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "track cannot be embedded")
	}
	if !isVideo(req.Media) && !s.music.IsMusic(ctx, info) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "video is not music")
	}
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	state, ok := s.mediaRooms(req.Media).add(req.ConversationId, info, s.user.Id)
	if !ok {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_QUOTA_EXCEEDED, "queue is full")
	}
	s.broadcastMedia(req.Media, req.ConversationId, state)
	return mediaFrame(req.Media, state)
}

func (s *session) musicRemove(req *protocol.MusicRemove) *protocol.ServerFrame {
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	rooms := s.mediaRooms(req.Media)
	var state *protocol.MusicRoomState
	var changed bool
	if req.All {
		state, changed = rooms.clear(req.ConversationId)
	} else {
		state, changed = rooms.remove(req.ConversationId, req.ItemId)
	}
	if changed {
		s.broadcastMedia(req.Media, req.ConversationId, state)
	}
	return mediaFrame(req.Media, state)
}

func (s *session) musicControl(req *protocol.MusicControl) *protocol.ServerFrame {
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	var state *protocol.MusicRoomState
	var changed bool
	rooms := s.mediaRooms(req.Media)
	switch req.Action {
	case protocol.MusicAction_MUSIC_ACTION_MOVE:
		state, changed = rooms.move(req.ConversationId, req.ItemId, int(req.Position))
	case protocol.MusicAction_MUSIC_ACTION_SEEK:
		if !isVideo(req.Media) {
			return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "music cannot be sought")
		}
		state, changed = rooms.seek(req.ConversationId, req.ItemId, req.Position)
	case protocol.MusicAction_MUSIC_ACTION_UNPLAYABLE:
		if track, ok := rooms.currentTrack(req.ConversationId, req.ItemId); ok && music.IsStreamID(track.VideoID) {
			go s.recheckStream(rooms, req.ConversationId, req.ItemId, track.VideoID)
		}
		state, changed = rooms.control(req.ConversationId, req.Action, req.ItemId)
	default:
		state, changed = rooms.control(req.ConversationId, req.Action, req.ItemId)
	}
	if changed {
		switch req.Action {
		case protocol.MusicAction_MUSIC_ACTION_PAUSE, protocol.MusicAction_MUSIC_ACTION_PLAY, protocol.MusicAction_MUSIC_ACTION_SEEK:
			state.ActorName = s.user.Username
			state.ActorAction = req.Action
		}
		s.broadcastMedia(req.Media, req.ConversationId, state)
	}
	return mediaFrame(req.Media, state)
}

func (s *session) recheckStream(rooms *musicRooms, conversationID, itemID, videoID string) {
	ctx, cancel := context.WithTimeout(context.Background(), streamCheckTimeout)
	defer cancel()
	if s.music.StreamOffline(ctx, videoID) {
		rooms.endStream(conversationID, itemID)
	}
}

func (s *session) musicListen(req *protocol.MusicListen) *protocol.ServerFrame {
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	state := s.mediaRooms(req.Media).setListening(req.ConversationId, s, req.Listening)
	if state == nil {
		return mediaFrame(req.Media, &protocol.MusicRoomState{ConversationId: req.ConversationId})
	}
	s.broadcastMedia(req.Media, req.ConversationId, state)
	if isVideo(req.Media) && s.rooms.exists(req.ConversationId) {
		s.announceRoom(req.ConversationId)
	}
	return mediaFrame(req.Media, state)
}

func (s *session) musicReady(req *protocol.MusicReady) *protocol.ServerFrame {
	if !s.hearsMusic(req.ConversationId) {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_FORBIDDEN, "join a call first")
	}
	state, changed := s.mediaRooms(req.Media).markReady(req.ConversationId, s, req.ItemId)
	if state == nil {
		return ackFrame()
	}
	if changed {
		s.broadcastMedia(req.Media, req.ConversationId, state)
	}
	return mediaFrame(req.Media, state)
}

func (s *session) broadcastMedia(media protocol.MusicMedia, conversationID string, state *protocol.MusicRoomState) {
	replyAll(s.musicSessions(conversationID), mediaFrame(media, state), s)
}
