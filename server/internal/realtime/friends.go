package realtime

import (
	"context"
	"strings"
	"unicode"

	"ludra/internal/friends"
	"ludra/internal/protocol"
)

const maxActivityLength = 80

var friendStates = map[friends.State]protocol.FriendState{
	friends.Accepted: protocol.FriendState_FRIEND_STATE_ACCEPTED,
	friends.Incoming: protocol.FriendState_FRIEND_STATE_INCOMING,
	friends.Outgoing: protocol.FriendState_FRIEND_STATE_OUTGOING,
}

func (s *session) friend(friend friends.Friend) *protocol.Friend {
	user := &protocol.User{
		Id:       friend.ID,
		Username: friend.Username,
		Avatar:   friend.Avatar,
		Presence: protocol.Presence_PRESENCE_OFFLINE,
	}
	if friend.State == friends.Accepted {
		show(user, s.hub.presence(friend.ID))
		user.Activity = s.hub.activityOf(friend.ID)
	}
	return &protocol.Friend{User: user, State: friendStates[friend.State]}
}

func (s *session) listFriends(ctx context.Context) *protocol.ServerFrame {
	list, err := s.friends.List(ctx, s.user.Id)
	if err != nil {
		return failed(err)
	}

	result := make([]*protocol.Friend, len(list))
	for i, friend := range list {
		result[i] = s.friend(friend)
	}
	return friendListFrame(result)
}

func (s *session) addFriend(ctx context.Context, req *protocol.AddFriend) *protocol.ServerFrame {
	friend, err := s.friends.Add(ctx, s.user.Id, req.Username)
	if err != nil {
		return failed(err)
	}

	mirror := friends.Incoming
	if friend.State == friends.Accepted {
		mirror = friends.Accepted
	}
	return s.relate(friend, mirror)
}

func (s *session) acceptFriend(ctx context.Context, req *protocol.AcceptFriend) *protocol.ServerFrame {
	friend, err := s.friends.Accept(ctx, s.user.Id, req.UserId)
	if err != nil {
		return failed(err)
	}
	return s.relate(friend, friends.Accepted)
}

func (s *session) removeFriend(ctx context.Context, req *protocol.RemoveFriend) *protocol.ServerFrame {
	if err := s.friends.Remove(ctx, s.user.Id, req.UserId); err != nil {
		return failed(err)
	}

	reply := friendRemovedFrame(req.UserId)
	s.hub.publish([]string{s.user.Id}, reply, s)
	s.hub.publish([]string{req.UserId}, friendRemovedFrame(s.user.Id), nil)
	return reply
}

func (s *session) blockUser(ctx context.Context, req *protocol.BlockUser) *protocol.ServerFrame {
	if !s.guard.friendChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}
	if err := s.friends.Block(ctx, s.user.Id, req.UserId); err != nil {
		return failed(err)
	}

	s.calls.endBetween(s, req.UserId)
	s.hub.publish([]string{s.user.Id}, friendRemovedFrame(req.UserId), nil)
	s.hub.publish([]string{req.UserId}, friendRemovedFrame(s.user.Id), nil)
	reply := s.listBlocked(ctx)
	s.hub.publish([]string{s.user.Id}, reply, s)
	return reply
}

func (s *session) unblockUser(ctx context.Context, req *protocol.UnblockUser) *protocol.ServerFrame {
	if !s.guard.friendChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}
	if err := s.friends.Unblock(ctx, s.user.Id, req.UserId); err != nil {
		return failed(err)
	}

	reply := s.listBlocked(ctx)
	s.hub.publish([]string{s.user.Id}, reply, s)
	return reply
}

func (s *session) listBlocked(ctx context.Context) *protocol.ServerFrame {
	list, err := s.friends.ListBlocked(ctx, s.user.Id)
	if err != nil {
		return failed(err)
	}

	users := make([]*protocol.User, len(list))
	for i, blocked := range list {
		users[i] = &protocol.User{Id: blocked.ID, Username: blocked.Username, Avatar: blocked.Avatar}
	}
	return blockedListFrame(users)
}

func (s *session) relate(friend friends.Friend, mirror friends.State) *protocol.ServerFrame {
	reply := friendUpdatedFrame(s.friend(friend))
	other := friendUpdatedFrame(s.friend(friends.Friend{ID: s.user.Id, Username: s.user.Username, Avatar: s.user.Avatar, State: mirror}))

	s.hub.publish([]string{s.user.Id}, reply, s)
	s.hub.publish([]string{friend.ID}, other, nil)
	return reply
}

func (s *session) setPresence(ctx context.Context, req *protocol.SetPresence) *protocol.ServerFrame {
	status, ok := requestedStatus(req.Presence)
	if !ok {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid presence")
	}

	if err := s.account.SetStatus(ctx, s.user.Id, status); err != nil {
		return failed(err)
	}
	statusChanged, visibleActivity, activityChanged := s.hub.setStatus(s.user.Id, req.Presence)
	if statusChanged {
		s.announce(s.hub.presence(s.user.Id))
	}
	if activityChanged {
		s.announceActivity(visibleActivity)
	}

	reply := presenceChangedFrame(s.user.Id, req.Presence)
	s.hub.publish([]string{s.user.Id}, reply, s)
	return reply
}

func (s *session) setActivity(req *protocol.SetActivity) *protocol.ServerFrame {
	name := sanitizeActivity(req.Name)
	delta := s.hub.setActivity(s.user.Id, s, name)
	if delta.visibleChanged {
		s.announceActivity(delta.visible)
	}

	reply := activityChangedFrame(s.user.Id, delta.own)
	if delta.ownChanged {
		s.hub.publish([]string{s.user.Id}, reply, s)
	}
	return reply
}

func sanitizeActivity(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	space := false
	for _, r := range raw {
		if unicode.IsControl(r) || unicode.IsSpace(r) {
			if b.Len() > 0 {
				space = true
			}
			continue
		}
		if space {
			b.WriteByte(' ')
			space = false
		}
		b.WriteRune(r)
	}
	runes := []rune(b.String())
	if len(runes) > maxActivityLength {
		return strings.TrimSpace(string(runes[:maxActivityLength]))
	}
	return string(runes)
}
