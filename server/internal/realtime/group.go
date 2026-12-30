package realtime

import (
	"context"
	"log/slog"

	"ludra/internal/chat"
	"ludra/internal/database"
	"ludra/internal/protocol"
)

func (s *session) groupConversation(group chat.Group) *protocol.Conversation {
	result := toGroupConversation(group, callState(s.rooms, s.musicRooms, s.videoRooms, group.ID))
	for _, member := range result.Members {
		show(member, s.hub.presence(member.Id))
		applyActivity(member, s.hub.publicActivityOf(member.Id))
	}
	return result
}

func callState(rooms *rooms, music, video *musicRooms, conversationID string) *protocol.GroupCall {
	call := rooms.state(conversationID)
	if call != nil {
		call.Music = music.summary(conversationID)
		call.Video = video.playing(conversationID)
		call.VideoViewerIds = video.viewers(conversationID)
	}
	return call
}

func (s *session) createGroup(ctx context.Context, req *protocol.CreateGroup) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}

	group, err := s.chat.CreateGroup(ctx, s.user.Id, req.Name, req.MemberIds)
	if err != nil {
		return failed(err)
	}

	reply := conversationUpdatedFrame(s.groupConversation(group))
	s.hub.publish(group.MemberIDs(), reply, s)
	return reply
}

func (s *session) addGroupMembers(ctx context.Context, req *protocol.AddGroupMembers) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}

	group, events, err := s.chat.AddMembers(ctx, s.user.Id, req.ConversationId, req.UserIds)
	if err != nil {
		return failed(err)
	}

	reply := conversationUpdatedFrame(s.groupConversation(group))
	s.hub.publish(group.MemberIDs(), reply, s)
	for _, event := range events {
		target := memberName(group, *event.TargetID)
		s.hub.publish(group.MemberIDs(), messageCreatedFrame(named(toMessage(event), s.user.Username, &target)), nil)
	}
	return reply
}

func (s *session) removeGroupMember(ctx context.Context, req *protocol.RemoveGroupMember) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}

	before, err := s.chat.Group(ctx, s.user.Id, req.ConversationId)
	if err != nil {
		return failed(err)
	}
	group, event, err := s.chat.RemoveMember(ctx, s.user.Id, req.ConversationId, req.UserId)
	if err != nil {
		return failed(err)
	}
	target := memberName(before, req.UserId)

	s.kickFromRoom(group.ID, req.UserId)
	s.hub.publish([]string{req.UserId}, conversationRemovedFrame(group.ID), nil)

	reply := conversationUpdatedFrame(s.groupConversation(group))
	s.hub.publish(group.MemberIDs(), reply, s)
	s.hub.publish(group.MemberIDs(), messageCreatedFrame(named(toMessage(event), s.user.Username, &target)), nil)
	return reply
}

func (s *session) leaveGroup(ctx context.Context, req *protocol.LeaveGroup) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}
	group, event, err := s.chat.LeaveGroup(ctx, s.user.Id, req.ConversationId)
	if err != nil {
		return failed(err)
	}

	s.kickFromRoom(group.ID, s.user.Id)
	reply := conversationRemovedFrame(group.ID)
	s.hub.publish([]string{s.user.Id}, reply, s)

	if event != nil {
		s.hub.publish(group.MemberIDs(), conversationUpdatedFrame(s.groupConversation(group)), nil)
		self := s.user.Username
		s.hub.publish(group.MemberIDs(), messageCreatedFrame(named(toMessage(*event), self, &self)), nil)
	}
	return reply
}

func (s *session) transferGroup(ctx context.Context, req *protocol.TransferGroup) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}

	group, event, err := s.chat.TransferOwner(ctx, s.user.Id, req.ConversationId, req.UserId)
	if err != nil {
		return failed(err)
	}

	reply := conversationUpdatedFrame(s.groupConversation(group))
	s.hub.publish(group.MemberIDs(), reply, s)
	target := memberName(group, req.UserId)
	s.hub.publish(group.MemberIDs(), messageCreatedFrame(named(toMessage(event), s.user.Username, &target)), nil)
	return reply
}

func (s *session) renameGroup(ctx context.Context, req *protocol.RenameGroup) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}

	group, event, err := s.chat.RenameGroup(ctx, s.user.Id, req.ConversationId, req.Name)
	if err != nil {
		return failed(err)
	}

	return s.groupChanged(group, event)
}

func (s *session) setGroupAvatar(ctx context.Context, req *protocol.SetGroupAvatar) *protocol.ServerFrame {
	if !s.guard.avatarChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}

	var image []byte
	if len(req.Image) > 0 {
		image = req.Image
	}
	group, event, err := s.chat.SetGroupAvatar(ctx, s.user.Id, req.ConversationId, image)
	if err != nil {
		return failed(err)
	}

	return s.groupChanged(group, event)
}

func (s *session) groupChanged(group chat.Group, event *database.Message) *protocol.ServerFrame {
	reply := conversationUpdatedFrame(s.groupConversation(group))
	s.hub.publish(group.MemberIDs(), reply, s)
	if event != nil {
		s.hub.publish(group.MemberIDs(), messageCreatedFrame(named(toMessage(*event), s.user.Username, nil)), nil)
	}
	return reply
}

func (s *session) deleteGroup(ctx context.Context, req *protocol.DeleteGroup) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}

	memberIDs, err := s.chat.DeleteGroup(ctx, s.user.Id, req.ConversationId)
	if err != nil {
		return failed(err)
	}

	for _, memberID := range memberIDs {
		s.kickFromRoom(req.ConversationId, memberID)
	}
	reply := conversationRemovedFrame(req.ConversationId)
	s.hub.publish(memberIDs, reply, s)
	return reply
}

func (s *session) joinGroupCall(ctx context.Context, req *protocol.JoinGroupCall) *protocol.ServerFrame {
	if !s.guard.callStarts.Allow(s.user.Id) {
		return tooManyRequests()
	}

	target, err := s.chat.CallTarget(ctx, s.user.Id, req.ConversationId)
	if err != nil {
		return failed(err)
	}
	if previous := s.rooms.reclaim(target.ID, s, req.Direct); previous != nil {
		if previous != s {
			previous.reply(groupCallUpdatedFrame(target.ID, nil))
		}
		return s.joinedRoom(target)
	}

	if !s.rooms.exists(target.ID) && !s.rooms.recoverable(target.ID) && !s.mayStartRoom(target) {
		return tooManyRequests()
	}

	s.displace()
	current, created, ok := s.rooms.join(target.ID, s, req.Direct)
	if !ok {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_UNAVAILABLE, "busy")
	}
	s.rooms.dropAbsent(func(conversationID, userID string) bool {
		return userID == s.user.Id && conversationID != target.ID
	})
	if created && target.Direct {
		s.rooms.pairUp(current.id, target.Members)
	}
	if _, err := s.chat.CallTarget(ctx, s.user.Id, target.ID); err != nil {
		s.leaveRoom()
		return failed(err)
	}

	if created && !current.recovered {
		me := &protocol.User{Id: s.user.Id, Username: s.user.Username, Avatar: s.user.Avatar}
		others := without(target.Members, s.user.Id)
		s.rooms.ring(current.id, others, func() { s.announceRoom(target.ID) })
		s.hub.publish(others, groupCallRingingFrame(target.ID, me), nil)
		s.logCall(ctx, current, target.ID, target.Members)
	}

	return s.joinedRoom(target)
}

func (s *session) mayStartRoom(target chat.CallTarget) bool {
	if target.Direct {
		return s.guard.callCooldown.Allow(s.user.Id)
	}
	return s.guard.roomStarts.Allow(target.ID+"|"+s.user.Id) && s.guard.groupStarts.Allow(target.ID)
}

func (s *session) joinedRoom(target chat.CallTarget) *protocol.ServerFrame {
	ice, err := s.iceServers(s.user.Id)
	if err != nil {
		return failed(err)
	}
	state := callState(s.rooms, s.musicRooms, s.videoRooms, target.ID)
	if state == nil {
		return failed(chat.ErrConversationNotFound)
	}
	s.hub.publish(target.Members, groupCallUpdatedFrame(target.ID, state), nil)
	if musicState := s.musicRooms.state(target.ID); musicState != nil && musicState.Phase != protocol.MusicPhase_MUSIC_PHASE_IDLE {
		s.later = append(s.later, musicStateFrame(musicState))
	}
	return groupCallJoinedFrame(state.Id, target.ID, ice, without(s.rooms.usersOf(target.ID), s.user.Id))
}

func (s *session) leaveGroupCall() *protocol.ServerFrame {
	s.leaveRoom()
	s.rooms.dropAbsent(func(_, userID string) bool { return userID == s.user.Id })
	return ackFrame()
}

func (s *session) declineGroupCall(req *protocol.DeclineGroupCall) *protocol.ServerFrame {
	if !s.guard.groupChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}
	if s.rooms.decline(req.ConversationId, s.user.Id) {
		s.announceRoom(req.ConversationId)
	}
	return ackFrame()
}

func (s *session) leaveRoom() {
	conversationID, found := s.rooms.leave(s)
	if !found {
		return
	}
	s.announceRoom(conversationID)
}

func (s *session) kickFromRoom(conversationID, userID string) {
	unrung := s.rooms.unring(conversationID, userID)
	s.rooms.dropAbsent(func(room, absent string) bool { return room == conversationID && absent == userID })
	member := s.rooms.sessionOf(conversationID, userID)
	if member != nil {
		if _, found := s.rooms.leave(member); found {
			member.reply(groupCallUpdatedFrame(conversationID, nil))
			unrung = true
		}
	}
	if unrung {
		s.announceRoom(conversationID)
	}
}

func (s *session) announceRoom(conversationID string) {
	ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
	defer cancel()

	members, err := s.chat.ParticipantIDs(ctx, conversationID)
	if err != nil {
		slog.Error("load group members", "error", err)
		return
	}
	s.hub.publish(members, groupCallUpdatedFrame(conversationID, callState(s.rooms, s.musicRooms, s.videoRooms, conversationID)), nil)
}

func (s *session) sharePreview(roomID, image string) {
	conversationID, inside, ok := s.rooms.setPreview(roomID, s, image)
	if !ok {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
	defer cancel()

	members, err := s.chat.ParticipantIDs(ctx, conversationID)
	if err != nil {
		slog.Error("load group members", "error", err)
		return
	}
	outside := make([]string, 0, len(members))
	for _, id := range members {
		if !inside[id] {
			outside = append(outside, id)
		}
	}
	s.hub.offer(outside, streamPreviewFrame(conversationID, s.user.Id, image))
}

func (s *session) logCall(ctx context.Context, current *room, conversationID string, members []string) {
	message, err := s.chat.StartCallMessage(ctx, conversationID, s.user.Id)
	if err != nil {
		slog.Error("start call message", "error", err)
		return
	}

	s.hub.publish(members, messageCreatedFrame(named(toMessage(message), s.user.Username, nil)), nil)
	if !s.rooms.attachMessage(current.id, message.ID) {
		outcome, duration := s.rooms.outcome(current)
		go s.rooms.finish(conversationID, message.ID, outcome, duration)
	}
}

func memberName(group chat.Group, userID string) string {
	for _, member := range group.Members {
		if member.ID == userID {
			return member.Username
		}
	}
	return ""
}

func without(values []string, exclude string) []string {
	result := make([]string, 0, len(values))
	for _, value := range values {
		if value != exclude {
			result = append(result, value)
		}
	}
	return result
}
