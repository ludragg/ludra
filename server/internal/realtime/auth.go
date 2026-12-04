package realtime

import (
	"context"
	"time"

	"ludra/internal/account"
	"ludra/internal/protocol"
)

var purposes = map[protocol.CodePurpose]account.Purpose{
	protocol.CodePurpose_CODE_PURPOSE_VERIFY_EMAIL:   account.PurposeVerifyEmail,
	protocol.CodePurpose_CODE_PURPOSE_RESET_PASSWORD: account.PurposeResetPassword,
}

func (s *session) signIn(start func() (account.Outcome, error)) *protocol.ServerFrame {
	if s.user != nil {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "already logged in")
	}

	outcome, err := start()
	if err != nil {
		return failed(err)
	}
	if outcome.PendingEmail != "" {
		return verificationRequiredFrame(outcome.PendingEmail)
	}
	if outcome.Challenge != nil {
		s.challenge = outcome.Challenge
		s.expires = time.Now().Add(challengeTimeout)
		return twoFactorRequiredFrame(outcome.Challenge.Hint())
	}

	session := outcome.Session
	chosen := chosenPresence(session.Status)

	s.sessionID = session.ID
	s.user = &protocol.User{Id: session.UserID, Username: session.Username, Avatar: session.Avatar}
	show(s.user, chosen)
	s.conn.SetReadLimit(signedInFrameSize)
	appeared := s.hub.register(s.user.Id, s, chosen)
	s.hub.setAudience(s.user.Id, session.ActivityVisibility)
	if appeared {
		s.announce(s.hub.presence(s.user.Id))
	}
	applyActivity(s.user, s.hub.ownActivity(session.UserID))
	if incoming := s.calls.ringing(s.user.Id); incoming != nil {
		s.later = append(s.later, incoming)
	}
	return loggedInFrame(s.user, session)
}

func (s *session) sendCode(ctx context.Context, req *protocol.SendCode) *protocol.ServerFrame {
	purpose, ok := purposes[req.Purpose]
	if !ok {
		return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid purpose")
	}
	if err := s.account.SendCode(ctx, req.Email, purpose, req.Locale); err != nil {
		return failed(err)
	}
	return codeSentFrame()
}

func (s *session) logout(ctx context.Context) *protocol.ServerFrame {
	if err := s.account.Logout(ctx, s.sessionID); err != nil {
		return failed(err)
	}
	s.signOut()
	return loggedOutFrame()
}

func (s *session) signOut() {
	if s.user == nil {
		return
	}
	s.calls.leave(s)
	s.leaveRoom()
	vanished, delta := s.hub.unregister(s.user.Id, s)
	if vanished {
		s.announce(protocol.Presence_PRESENCE_OFFLINE)
	} else {
		if delta.visibleChanged {
			s.announceActivity(delta.visible)
		}
		if delta.ownChanged {
			s.hub.publish([]string{s.user.Id}, activityChangedFrame(s.user.Id, delta.own), s)
		}
	}
	s.user = nil
	s.upload = nil
	s.sessionID = ""
	s.conn.SetReadLimit(maxFrameSize)
	s.expires = time.Now().Add(authTimeout)
}
