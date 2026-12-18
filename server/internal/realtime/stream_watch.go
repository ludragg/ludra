package realtime

import (
	"context"
	"time"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

const (
	streamCheckEvery   = time.Minute
	streamCheckTimeout = 20 * time.Second
	streamMissesToEnd  = 2
)

func (g *Gateway) WatchStreams(ctx context.Context) {
	ticker := time.NewTicker(streamCheckEvery)
	defer ticker.Stop()
	misses := map[string]int{}
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			misses = g.endOfflineStreams(ctx, misses)
		}
	}
}

func (g *Gateway) endOfflineStreams(ctx context.Context, misses map[string]int) map[string]int {
	playing := g.videoRooms.streamsPlaying()
	next := map[string]int{}
	if len(playing) == 0 {
		return next
	}
	ids := make([]string, 0, len(playing))
	for _, track := range playing {
		ids = append(ids, track.VideoId)
	}
	ctx, cancel := context.WithTimeout(ctx, streamCheckTimeout)
	defer cancel()
	live := g.music.StillLive(ctx, ids)
	for conversationID, track := range playing {
		onAir, known := live[track.VideoId]
		if !known || onAir {
			continue
		}
		count := misses[track.ItemId] + 1
		if count < streamMissesToEnd {
			next[track.ItemId] = count
			continue
		}
		g.videoRooms.endStream(conversationID, track.ItemId)
	}
	return next
}

func (m *musicRooms) streamsPlaying() map[string]*protocol.MusicTrack {
	m.mu.Lock()
	defer m.mu.Unlock()
	playing := map[string]*protocol.MusicTrack{}
	for conversationID, room := range m.rooms {
		if room.current != nil && room.phase == protocol.MusicPhase_MUSIC_PHASE_PLAYING && music.IsStreamID(room.current.VideoId) {
			playing[conversationID] = cloneTrack(room.current)
		}
	}
	return playing
}

func (m *musicRooms) endStream(conversationID, itemID string) {
	defer m.watchTrack(conversationID)()
	m.mu.Lock()
	room := m.rooms[conversationID]
	if room == nil || room.current == nil || room.current.ItemId != itemID {
		m.mu.Unlock()
		return
	}
	room.notice = ""
	m.advanceLocked(room)
	state := m.snapshotLocked(room)
	m.mu.Unlock()

	if m.onChange != nil {
		m.onChange(conversationID, state)
	}
}
