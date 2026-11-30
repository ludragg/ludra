package realtime

import (
	"context"
	"errors"

	"ludra/internal/account"
	"ludra/internal/friends"
	"ludra/internal/protocol"
)

var visibilities = map[protocol.Visibility]string{
	protocol.Visibility_VISIBILITY_PUBLIC:  account.VisibilityPublic,
	protocol.Visibility_VISIBILITY_FRIENDS: account.VisibilityFriends,
	protocol.Visibility_VISIBILITY_PRIVATE: account.VisibilityPrivate,
}

func visibilityOf(name string) protocol.Visibility {
	for visibility, stored := range visibilities {
		if stored == name {
			return visibility
		}
	}
	return protocol.Visibility_VISIBILITY_UNSPECIFIED
}

func (s *session) setConnectionsVisibility(
	ctx context.Context,
	req *protocol.SetConnectionsVisibility,
) *protocol.ServerFrame {
	stored, known := visibilities[req.Visibility]
	if !known {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid visibility")
	}
	if err := s.account.SetConnectionsVisibility(ctx, s.user.Id, stored); err != nil {
		return failed(err)
	}

	reply := &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ConnectionsVisibilityChanged{
			ConnectionsVisibilityChanged: &protocol.ConnectionsVisibilityChanged{Visibility: req.Visibility},
		},
	}
	s.hub.publish([]string{s.user.Id}, reply, s)
	return reply
}

func (s *session) sharesConnections(ctx context.Context, ownerID, visibility string) (bool, error) {
	switch {
	case ownerID == s.user.Id || visibility == account.VisibilityPublic:
		return true, nil
	case visibility != account.VisibilityFriends:
		return false, nil
	}

	_, err := s.friends.Get(ctx, s.user.Id, ownerID)
	if errors.Is(err, friends.ErrNotFriends) {
		return false, nil
	}
	return err == nil, err
}
