package realtime

import (
	"context"

	"ludra/internal/protocol"
)

func (s *session) startEmailChange(ctx context.Context, req *protocol.StartEmailChange) *protocol.ServerFrame {
	if !s.guard.passwordChecks.Allow(s.user.Id) || !s.guard.allowCodeSend(s.ip, req.Email) || !s.guard.allowBulkMail() {
		return tooManyRequests()
	}
	if err := s.account.RequestEmailChange(ctx, s.user.Id, req.Email, req.Password, req.Locale); err != nil {
		return failed(err)
	}
	return codeSentFrame()
}

func (s *session) confirmEmailChange(ctx context.Context, req *protocol.ConfirmEmailChange) *protocol.ServerFrame {
	if !s.guard.emailCodeChecks.Allow(s.user.Id) {
		return tooManyRequests()
	}
	email, err := s.account.ConfirmEmailChange(ctx, s.user.Id, s.sessionID, req.Code, req.Locale)
	if err != nil {
		return failed(err)
	}

	reply := &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_EmailChanged{EmailChanged: &protocol.EmailChanged{Email: email}},
	}
	s.hub.disconnect(s.user.Id, s)
	return reply
}
