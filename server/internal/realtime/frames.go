package realtime

import (
	"google.golang.org/protobuf/types/known/timestamppb"

	"ludra/internal/account"
	"ludra/internal/chat"
	"ludra/internal/database"
	"ludra/internal/music"
	"ludra/internal/protocol"
)

func errorFrame(code protocol.ErrorCode, message string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_Error{
			Error: &protocol.Error{Code: code, Message: message},
		},
	}
}

func loggedInFrame(user *protocol.User, session account.Session) *protocol.ServerFrame {
	loggedIn := &protocol.LoggedIn{
		User:      user,
		Token:     session.Token,
		Email:     session.Email,
		TwoFactor: session.TwoFactor,

		ConnectionsVisibility: visibilityOf(session.ConnectionsVisibility),
		ActivityVisibility:    visibilityOf(session.ActivityVisibility),
	}
	if session.Renamed != nil {
		loggedIn.UsernameChangedAt = timestamppb.New(*session.Renamed)
	}
	return &protocol.ServerFrame{Payload: &protocol.ServerFrame_LoggedIn{LoggedIn: loggedIn}}
}

func twoFactorRequiredFrame(email string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_TwoFactorRequired{
			TwoFactorRequired: &protocol.TwoFactorRequired{Email: email},
		},
	}
}

func passwordChangedFrame() *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_PasswordChanged{PasswordChanged: &protocol.PasswordChanged{}},
	}
}

func twoFactorChangedFrame(enabled bool) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_TwoFactorChanged{
			TwoFactorChanged: &protocol.TwoFactorChanged{Enabled: enabled},
		},
	}
}

func userUpdatedFrame(user *protocol.User) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_UserUpdated{
			UserUpdated: &protocol.UserUpdated{User: user},
		},
	}
}

func verificationRequiredFrame(email string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_VerificationRequired{
			VerificationRequired: &protocol.VerificationRequired{Email: email},
		},
	}
}

func codeSentFrame() *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_CodeSent{CodeSent: &protocol.CodeSent{}},
	}
}

func loggedOutFrame() *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_LoggedOut{LoggedOut: &protocol.LoggedOut{}},
	}
}

func conversationOpenedFrame(conversation *protocol.Conversation) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ConversationOpened{
			ConversationOpened: &protocol.ConversationOpened{Conversation: conversation},
		},
	}
}

func conversationListFrame(list []*protocol.Conversation) *protocol.ServerFrame {

	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ConversationList{
			ConversationList: &protocol.ConversationList{Conversations: list},
		},
	}
}

func messageHistoryFrame(conversationID string, messages []database.ListMessagesRow, extras map[string][]database.MessageFile, hasMore bool) *protocol.ServerFrame {
	list := make([]*protocol.Message, len(messages))
	for i, row := range messages {
		list[i] = named(toMessage(row.Message), row.SenderName, row.TargetName)
		withExtraFiles(list[i], extras[row.Message.ID])
		if row.PhotoID != nil {
			list[i].Image = imageRef(chat.Image{ID: *row.PhotoID, Width: *row.PhotoWidth, Height: *row.PhotoHeight})
			list[i].Image.Expired = row.PhotoExpired != nil && *row.PhotoExpired
		}
		if row.StoredID != nil && list[i].File != nil {
			list[i].File.Id = *row.StoredID
			list[i].File.Expired = row.StoredExpired != nil && *row.StoredExpired
		}
		if row.ThumbID != nil && list[i].Preview != nil {
			list[i].Preview.Image = imageRef(chat.Image{ID: *row.ThumbID, Width: *row.ThumbWidth, Height: *row.ThumbHeight})
		}
	}

	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MessageHistory{
			MessageHistory: &protocol.MessageHistory{ConversationId: conversationID, Messages: list, HasMore: hasMore},
		},
	}
}

func withExtraFiles(message *protocol.Message, extras []database.MessageFile) {
	if message.File == nil {
		return
	}
	message.Files = []*protocol.FileRef{message.File}
	for _, extra := range extras {
		message.Files = append(message.Files, &protocol.FileRef{
			Name:     extra.Name,
			Size:     uint64(extra.Size),
			Mime:     extra.Mime,
			Direct:   true,
			Censored: extra.Censored,
		})
	}
}

func messageCreatedFrame(message *protocol.Message) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MessageCreated{
			MessageCreated: &protocol.MessageCreated{Message: message},
		},
	}
}

func presenceChangedFrame(userID string, presence protocol.Presence) *protocol.ServerFrame {
	shown, away := wirePresence(presence)
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_PresenceChanged{
			PresenceChanged: &protocol.PresenceChanged{UserId: userID, Presence: shown, Away: away},
		},
	}
}

func activityChangedFrame(userID string, state activityState) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ActivityChanged{
			ActivityChanged: &protocol.ActivityChanged{UserId: userID, Name: state.name, Icon: state.icon},
		},
	}
}

func friendListFrame(friends []*protocol.Friend) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_FriendList{
			FriendList: &protocol.FriendList{Friends: friends},
		},
	}
}

func friendUpdatedFrame(friend *protocol.Friend) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_FriendUpdated{
			FriendUpdated: &protocol.FriendUpdated{Friend: friend},
		},
	}
}

func blockedListFrame(users []*protocol.User) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_BlockedList{
			BlockedList: &protocol.BlockedList{Users: users},
		},
	}
}

func friendRemovedFrame(userID string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_FriendRemoved{
			FriendRemoved: &protocol.FriendRemoved{UserId: userID},
		},
	}
}

func callSignalFrame(signal *protocol.CallSignal) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_CallSignal{CallSignal: signal},
	}
}

func messageUpdatedFrame(message *protocol.Message) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MessageUpdated{MessageUpdated: &protocol.MessageUpdated{Message: message}},
	}
}

func messageDeletedFrame(deletion chat.Deletion, messageID string) *protocol.ServerFrame {
	deleted := &protocol.MessageDeleted{ConversationId: deletion.ConversationID, MessageId: messageID}
	if deletion.Last != nil {
		deleted.LastMessage = named(toMessage(deletion.Last.Message), deletion.Last.SenderName, deletion.Last.TargetName)
	}
	return &protocol.ServerFrame{Payload: &protocol.ServerFrame_MessageDeleted{MessageDeleted: deleted}}
}

func conversationUpdatedFrame(conversation *protocol.Conversation) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ConversationUpdated{
			ConversationUpdated: &protocol.ConversationUpdated{Conversation: conversation},
		},
	}
}

func conversationRemovedFrame(conversationID string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ConversationRemoved{
			ConversationRemoved: &protocol.ConversationRemoved{ConversationId: conversationID},
		},
	}
}

func groupCallJoinedFrame(callID, conversationID string, ice []*protocol.IceServer, participants []string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GroupCallJoined{GroupCallJoined: &protocol.GroupCallJoined{
			CallId:         callID,
			ConversationId: conversationID,
			IceServers:     ice,
			ParticipantIds: participants,
		}},
	}
}

func groupCallUpdatedFrame(conversationID string, call *protocol.GroupCall) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GroupCallUpdated{
			GroupCallUpdated: &protocol.GroupCallUpdated{ConversationId: conversationID, Call: call},
		},
	}
}

func groupCallRingingFrame(conversationID string, starter *protocol.User) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GroupCallRinging{
			GroupCallRinging: &protocol.GroupCallRinging{ConversationId: conversationID, Starter: starter},
		},
	}
}

func streamPreviewFrame(conversationID, userID, image string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_StreamPreview{
			StreamPreview: &protocol.StreamPreview{ConversationId: conversationID, UserId: userID, Image: image},
		},
	}
}

func musicResultsFrame(results []*protocol.MusicSearchResult, playlist bool) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MusicResults{
			MusicResults: &protocol.MusicResults{Results: results, Playlist: playlist},
		},
	}
}

func musicStateFrame(state *protocol.MusicRoomState) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MusicState{
			MusicState: &protocol.MusicState{State: state},
		},
	}
}

func musicHistoryFrame(top, mine []music.TrackInfo) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MusicHistoryData{
			MusicHistoryData: &protocol.MusicHistoryData{Top: searchResults(top), Mine: searchResults(mine)},
		},
	}
}

func videoStateFrame(state *protocol.MusicRoomState) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_VideoState{
			VideoState: &protocol.MusicState{State: state},
		},
	}
}

func musicThumbDataFrame(videoID string, data []byte, mime string) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MusicThumbData{
			MusicThumbData: &protocol.MusicThumbData{VideoId: videoID, Data: data, Mime: mime},
		},
	}
}

func musicLyricsFrame(itemID string, lyrics music.Lyrics) *protocol.ServerFrame {
	lines := make([]*protocol.MusicLyricsLine, len(lyrics.Lines))
	for i, line := range lyrics.Lines {
		lines[i] = &protocol.MusicLyricsLine{StartMs: line.StartMs, Text: line.Text}
	}
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_MusicLyricsData{
			MusicLyricsData: &protocol.MusicLyricsData{ItemId: itemID, Lines: lines, Synced: lyrics.Synced},
		},
	}
}

func ackFrame() *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_Ack{Ack: &protocol.Ack{}},
	}
}

func ackFrameWithTime(serverTimeMs int64) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_Ack{Ack: &protocol.Ack{ServerTimeMs: serverTimeMs}},
	}
}

func toUser(user database.User) *protocol.User {
	return &protocol.User{Id: user.ID, Username: user.Username, Avatar: user.Avatar}
}

func toConversation(conversation chat.Conversation) *protocol.Conversation {
	result := &protocol.Conversation{
		Id:   conversation.ID,
		Peer: toUser(conversation.Peer),
		Kind: protocol.ConversationKind_CONVERSATION_KIND_DIRECT,
	}
	if conversation.LastMessage != nil {
		result.LastMessage = toMessage(*conversation.LastMessage)
	}
	return result
}

var callOutcomes = map[string]protocol.CallOutcome{
	"completed": protocol.CallOutcome_CALL_OUTCOME_COMPLETED,
	"declined":  protocol.CallOutcome_CALL_OUTCOME_DECLINED,
	"missed":    protocol.CallOutcome_CALL_OUTCOME_MISSED,
	"ongoing":   protocol.CallOutcome_CALL_OUTCOME_ONGOING,
}

func named(message *protocol.Message, sender string, target *string) *protocol.Message {
	message.SenderName = sender
	if target != nil {
		message.TargetName = *target
	}
	return message
}

func toGroupConversation(group chat.Group, call *protocol.GroupCall) *protocol.Conversation {
	members := make([]*protocol.User, len(group.Members))
	for i, member := range group.Members {
		members[i] = toUser(member)
	}

	result := &protocol.Conversation{
		Id:      group.ID,
		Kind:    protocol.ConversationKind_CONVERSATION_KIND_GROUP,
		Name:    group.Name,
		OwnerId: group.OwnerID,
		Avatar:  group.Avatar,
		Members: members,
		Call:    call,
	}
	if group.LastMessage != nil {
		result.LastMessage = named(toMessage(*group.LastMessage), group.LastSenderName, group.LastTargetName)
	}
	return result
}

var replyKinds = map[string]protocol.MessageKind{
	"text":  protocol.MessageKind_MESSAGE_KIND_TEXT,
	"image": protocol.MessageKind_MESSAGE_KIND_IMAGE,
	"file":  protocol.MessageKind_MESSAGE_KIND_FILE,
	"voice": protocol.MessageKind_MESSAGE_KIND_FILE,
}

var messageEvents = map[string]protocol.MessageEvent{
	"member_added":   protocol.MessageEvent_MESSAGE_EVENT_MEMBER_ADDED,
	"member_removed": protocol.MessageEvent_MESSAGE_EVENT_MEMBER_REMOVED,
	"member_left":    protocol.MessageEvent_MESSAGE_EVENT_MEMBER_LEFT,
	"owner_changed":  protocol.MessageEvent_MESSAGE_EVENT_OWNER_CHANGED,
	"group_renamed":  protocol.MessageEvent_MESSAGE_EVENT_GROUP_RENAMED,
	"photo_changed":  protocol.MessageEvent_MESSAGE_EVENT_PHOTO_CHANGED,
	"photo_removed":  protocol.MessageEvent_MESSAGE_EVENT_PHOTO_REMOVED,
}

func toMessage(message database.Message) *protocol.Message {
	result := &protocol.Message{
		Id:             message.ID,
		ConversationId: message.ConversationID,
		SenderId:       message.SenderID,
		Content:        message.Content,
		SentAt:         timestamppb.New(message.CreatedAt),
		Kind:           protocol.MessageKind_MESSAGE_KIND_TEXT,
	}
	if message.EditedAt != nil {
		result.EditedAt = timestamppb.New(*message.EditedAt)
	}
	if message.ReplyTo != nil && message.ReplySenderID != nil && message.ReplyKind != nil {
		result.Reply = &protocol.ReplyRef{
			MessageId: *message.ReplyTo,
			SenderId:  *message.ReplySenderID,
			Kind:      replyKinds[*message.ReplyKind],
			Excerpt:   text(message.ReplyExcerpt),
			Voice:     *message.ReplyKind == "voice",
		}
	}

	if message.Kind == "event" {
		result.Kind = protocol.MessageKind_MESSAGE_KIND_EVENT
		if message.Event != nil {
			result.Event = messageEvents[*message.Event]
		}
		if message.TargetID != nil {
			result.TargetId = *message.TargetID
		}
	}

	if message.Kind == "image" {
		result.Kind = protocol.MessageKind_MESSAGE_KIND_IMAGE
	}

	if message.Kind == "file" {
		result.Kind = protocol.MessageKind_MESSAGE_KIND_FILE
		result.File = &protocol.FileRef{
			Name:     text(message.FileName),
			Mime:     text(message.FileMime),
			Direct:   message.FileDirect,
			Censored: message.FileCensored,
		}
		if message.FileSize != nil {
			result.File.Size = uint64(*message.FileSize)
		}
	}

	if message.PreviewUrl != nil && message.PreviewTitle != nil {
		result.Preview = &protocol.LinkPreview{
			Url:         *message.PreviewUrl,
			Site:        text(message.PreviewSite),
			Title:       *message.PreviewTitle,
			Description: text(message.PreviewDescription),
		}
	}

	if message.Kind == "call" {
		result.Kind = protocol.MessageKind_MESSAGE_KIND_CALL
		if message.CallOutcome != nil {
			result.CallOutcome = callOutcomes[*message.CallOutcome]
		}
		if message.CallDuration != nil {
			result.CallDuration = uint32(*message.CallDuration)
		}
	}
	return result
}
