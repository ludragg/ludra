package chat

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"ludra/internal/database"
	"ludra/internal/ids"
)

type CallTarget struct {
	ID      string
	Members []string
	Direct  bool
}

func (s *Service) CallTarget(ctx context.Context, userID, conversationID string) (CallTarget, error) {
	if !ids.Valid(conversationID) {
		return CallTarget{}, ErrConversationNotFound
	}
	conversation, err := s.queries.GetConversation(ctx, conversationID)
	if errors.Is(err, pgx.ErrNoRows) {
		return CallTarget{}, ErrConversationNotFound
	}
	if err != nil {
		return CallTarget{}, err
	}
	if conversation.Kind == "group" {
		group, err := s.Group(ctx, userID, conversationID)
		if err != nil {
			return CallTarget{}, err
		}
		return CallTarget{ID: group.ID, Members: group.MemberIDs()}, nil
	}

	peer, err := s.queries.GetDirectPeer(ctx, database.GetDirectPeerParams{ConversationID: conversationID, UserID: userID})
	if errors.Is(err, pgx.ErrNoRows) {
		return CallTarget{}, ErrConversationNotFound
	}
	if err != nil {
		return CallTarget{}, err
	}
	if !peer.IsFriend {
		return CallTarget{}, ErrNotFriends
	}
	return CallTarget{ID: conversationID, Members: []string{userID, peer.UserID}, Direct: true}, nil
}

func (s *Service) StartCallMessage(ctx context.Context, conversationID, starterID string) (database.Message, error) {
	return s.queries.CreateCallMessage(ctx, database.CreateCallMessageParams{ConversationID: conversationID, SenderID: starterID})
}
