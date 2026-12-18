package realtime

import (
	"context"
	"errors"
	"slices"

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

func (s *session) setActivityVisibility(
	ctx context.Context,
	req *protocol.SetActivityVisibility,
) *protocol.ServerFrame {
	stored, known := visibilities[req.Visibility]
	if !known {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid visibility")
	}
	effective, err := s.account.SetActivityVisibility(ctx, s.user.Id, stored, req.OnlyIfUnset)
	if err != nil {
		return failed(err)
	}
	s.hub.setAudience(s.user.Id, effective)
	if s.hub.ownActivity(s.user.Id).name != "" {
		if err := s.refreshActivityAudience(ctx); err != nil {
			return failed(err)
		}
	}

	reply := &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ActivityVisibilityChanged{
			ActivityVisibilityChanged: &protocol.ActivityVisibilityChanged{Visibility: visibilityOf(effective)},
		},
	}
	s.hub.publish([]string{s.user.Id}, reply, s)
	return reply
}

func (s *session) refreshActivityAudience(ctx context.Context) error {
	everyone, err := s.account.PresenceIDs(ctx, s.user.Id)
	if err != nil {
		return err
	}
	viewers, err := s.activityViewers(ctx)
	if err != nil {
		return err
	}
	excluded := slices.DeleteFunc(everyone, func(id string) bool { return slices.Contains(viewers, id) })
	s.hub.publish(viewers, activityChangedFrame(s.user.Id, s.hub.activityOf(s.user.Id)), nil)
	s.hub.publish(excluded, activityChangedFrame(s.user.Id, activityState{}), nil)
	return nil
}

func (s *session) activityViewers(ctx context.Context) ([]string, error) {
	switch s.hub.audience(s.user.Id) {
	case account.VisibilityPublic:
		return s.account.PresenceIDs(ctx, s.user.Id)
	case account.VisibilityFriends:
		return s.friendIDs(ctx)
	}
	return nil, nil
}

func (s *session) friendIDs(ctx context.Context) ([]string, error) {
	list, err := s.friends.List(ctx, s.user.Id)
	if err != nil {
		return nil, err
	}
	var result []string
	for _, friend := range list {
		if friend.State == friends.Accepted {
			result = append(result, friend.ID)
		}
	}
	return result, nil
}

func (s *session) allowedBy(ctx context.Context, ownerID, visibility string) (bool, error) {
	switch {
	case ownerID == s.user.Id || visibility == account.VisibilityPublic:
		return true, nil
	case visibility != account.VisibilityFriends:
		return false, nil
	}

	lookup := s.checkFriend
	if lookup == nil {
		lookup = s.friends.Get
	}
	_, err := lookup(ctx, s.user.Id, ownerID)
	if errors.Is(err, friends.ErrNotFriends) {
		return false, nil
	}
	return err == nil, err
}
