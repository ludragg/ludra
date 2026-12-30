package account

import (
	"context"
	"errors"
	"log/slog"
	"strings"

	"github.com/jackc/pgx/v5"

	"ludra/internal/database"
)

func (s *Service) RequestEmailChange(ctx context.Context, userID, email, password, locale string) error {
	email = strings.TrimSpace(email)
	if !validEmail(email) {
		return ErrInvalidEmail
	}
	if err := s.confirmPassword(ctx, userID, password); err != nil {
		return err
	}

	user, err := s.queries.GetUser(ctx, userID)
	if err != nil {
		return err
	}
	if strings.EqualFold(email, user.Email) {
		return ErrSameEmail
	}

	_, err = s.queries.GetUserByEmail(ctx, email)
	if err == nil {
		return ErrEmailTaken
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}

	return s.deliverCode(ctx, user, PurposeChangeEmail, locale, email, email)
}

func (s *Service) ConfirmEmailChange(ctx context.Context, userID, sessionID, code, locale string) (string, error) {
	user, err := s.queries.GetUser(ctx, userID)
	if err != nil {
		return "", err
	}
	email, err := s.checkCode(ctx, user.ID, PurposeChangeEmail, code)
	if err != nil {
		return "", err
	}
	if err := s.queries.SetEmail(ctx, database.SetEmailParams{ID: user.ID, Email: email}); err != nil {
		return "", uniqueViolation(err)
	}
	if err := s.queries.DeleteUserCodes(ctx, user.ID); err != nil {
		slog.Error("delete codes after email change", "error", err)
	}
	if err := s.queries.DeleteOtherSessions(ctx, database.DeleteOtherSessionsParams{UserID: user.ID, ID: sessionID}); err != nil {
		slog.Error("revoke sessions after email change", "error", err)
	}

	notice := emailChangedMessage(locale, user.Username, maskEmail(email))
	if err := s.mailer.Send(ctx, user.Email, notice.subject, notice.body); err != nil {
		slog.Error("send email change notice", "error", err)
	}
	return email, nil
}
