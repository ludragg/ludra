package realtime

import (
	"encoding/base64"
	"encoding/json"
	"strings"

	"ludra/internal/protocol"
)

const (
	maxSignalSize    = 16 << 10
	largeStateSize   = 1 << 10
	maxPreviewLength = 14_000
	previewPrefix    = "data:image/jpeg;base64,"
)

var signalKinds = map[protocol.SignalKind]bool{
	protocol.SignalKind_SIGNAL_KIND_OFFER:         true,
	protocol.SignalKind_SIGNAL_KIND_ANSWER:        true,
	protocol.SignalKind_SIGNAL_KIND_CANDIDATE:     true,
	protocol.SignalKind_SIGNAL_KIND_STATE:         true,
	protocol.SignalKind_SIGNAL_KIND_STREAM_OFFER:  true,
	protocol.SignalKind_SIGNAL_KIND_STREAM_ANSWER: true,
}

func (s *session) relaySignal(req *protocol.CallSignal) *protocol.ServerFrame {
	if !s.guard.signals.Allow(s.user.Id) {
		return tooManyRequests()
	}
	if !signalKinds[req.Kind] || len(req.Payload) > maxSignalSize {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid signal")
	}
	if req.Kind == protocol.SignalKind_SIGNAL_KIND_STATE && len(req.Payload) > largeStateSize &&
		!s.guard.largeSignals.Allow(s.user.Id) {
		return tooManyRequests()
	}

	forwarded := callSignalFrame(&protocol.CallSignal{CallId: req.CallId, Kind: req.Kind, Payload: req.Payload, PeerId: s.user.Id})

	if req.PeerId == "*" && req.Kind == protocol.SignalKind_SIGNAL_KIND_STATE {
		for _, other := range s.rooms.others(req.CallId, s) {
			other.offer(forwarded)
		}
		var state struct {
			Muted    *bool    `json:"muted"`
			Deafened bool     `json:"deafened"`
			Sharing  bool     `json:"sharing"`
			Direct   *bool    `json:"direct"`
			Preview  *string  `json:"preview"`
			Camera   string   `json:"camera"`
			Viewers  []string `json:"viewers"`
		}
		if json.Unmarshal([]byte(req.Payload), &state) != nil {
			return ackFrame()
		}
		if state.Preview != nil && validPreview(*state.Preview) {
			s.sharePreview(req.CallId, *state.Preview)
		}
		if state.Muted != nil {
			voice := voiceState{muted: *state.Muted, deafened: state.Deafened, sharing: state.Sharing, camera: state.Camera != "", viewers: state.Viewers}
			conversationID, changed := s.rooms.setVoice(req.CallId, s, voice, state.Direct)
			if changed && s.guard.voiceChanges.Allow(s.user.Id) {
				s.announceRoom(conversationID)
			}
		}
		return ackFrame()
	}

	other := s.rooms.peer(req.CallId, s, req.PeerId)
	if other == nil {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_NOT_FOUND, "call not found")
	}
	other.offer(forwarded)
	return ackFrame()
}

func validPreview(image string) bool {
	if len(image) > maxPreviewLength || !strings.HasPrefix(image, previewPrefix) {
		return false
	}
	_, err := base64.StdEncoding.DecodeString(image[len(previewPrefix):])
	return err == nil
}

func (s *session) displace() {
	holder, conversationID := s.rooms.holder(s.user.Id)
	if holder == nil {
		return
	}
	if _, found := s.rooms.leave(holder); !found {
		return
	}
	if holder != s {
		holder.reply(groupCallUpdatedFrame(conversationID, nil))
	}
	s.announceRoom(conversationID)
}

func (s *session) endDirectCall(otherID string) {
	if conversationID := s.rooms.endPair(s.user.Id, otherID); conversationID != "" {
		s.hub.publish([]string{s.user.Id, otherID}, groupCallUpdatedFrame(conversationID, nil), nil)
	}
}

func (s *session) iceServers(userID string) ([]*protocol.IceServer, error) {
	server, err := s.relay.Credentials(userID)
	if err != nil {
		return nil, err
	}
	return []*protocol.IceServer{{Urls: server.URLs, Username: server.Username, Credential: server.Credential}}, nil
}
