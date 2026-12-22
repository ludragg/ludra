package account

import (
	"context"
	"errors"
	"image"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"ludra/internal/database"
	"ludra/internal/ids"
	"ludra/internal/imaging"
)

const (
	maxBioLength         = 100
	animatedAvatarPrefix = "a-"
)

const (
	PhotoImage  = "photo"
	BannerImage = "banner"
)

const (
	VisibilityPublic  = "public"
	VisibilityFriends = "friends"
	VisibilityPrivate = "private"
)

func (s *Service) SetConnectionsVisibility(ctx context.Context, userID, visibility string) error {
	return s.queries.SetConnectionsVisibility(ctx, database.SetConnectionsVisibilityParams{
		ID:                    userID,
		ConnectionsVisibility: visibility,
	})
}

func (s *Service) SetActivityVisibility(
	ctx context.Context,
	userID, visibility string,
	onlyIfUnset bool,
) (string, error) {
	return s.queries.SetActivityVisibility(ctx, database.SetActivityVisibilityParams{
		ID:          userID,
		Visibility:  visibility,
		OnlyIfUnset: onlyIfUnset,
	})
}

func activityVisibility(stored *string) string {
	if stored == nil {
		return VisibilityFriends
	}
	return *stored
}

func (s *Service) Profile(ctx context.Context, userID string) (database.GetProfileRow, error) {
	if !ids.Valid(userID) {
		return database.GetProfileRow{}, ErrProfileNotFound
	}
	profile, err := s.queries.GetProfile(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return database.GetProfileRow{}, ErrProfileNotFound
	}
	return profile, err
}

func (s *Service) SetBio(ctx context.Context, userID, bio string) error {
	bio, ok := cleanBio(bio)
	if !ok {
		return ErrInvalidBio
	}
	return s.queries.SetBio(ctx, database.SetBioParams{ID: userID, Bio: bio})
}

func (s *Service) SetAnimatedAvatar(
	ctx context.Context,
	userID string,
	animation, still []byte,
	crop image.Rectangle,
) (string, error) {
	if !imaging.ValidPhotoAnimation(animation) || !imaging.ValidAvatar(still) {
		return "", ErrInvalidAvatar
	}
	animation, err := cropped(ctx, animation, crop)
	if err != nil {
		return "", ErrInvalidAvatar
	}
	version, err := imaging.Version()
	if err != nil {
		return "", err
	}

	version = animatedAvatarPrefix + version

	if err := s.queries.SaveAvatar(ctx, database.SaveAvatarParams{UserID: userID, Image: still}); err != nil {
		return "", err
	}
	if err := s.saveProfileImage(ctx, userID, PhotoImage, animation); err != nil {
		return "", err
	}
	if err := s.queries.SetAnimatedAvatar(ctx, database.SetAnimatedAvatarParams{ID: userID, Version: version}); err != nil {
		return "", err
	}
	return version, nil
}

func (s *Service) SetBanner(ctx context.Context, userID string, banner []byte, crop image.Rectangle) error {
	if !imaging.ValidBanner(banner) {
		return ErrInvalidBanner
	}
	banner, err := cropped(ctx, banner, crop)
	if err != nil {
		return ErrInvalidBanner
	}
	version, err := imaging.Version()
	if err != nil {
		return err
	}

	if err := s.saveProfileImage(ctx, userID, BannerImage, banner); err != nil {
		return err
	}
	return s.queries.SetBanner(ctx, database.SetBannerParams{ID: userID, Banner: version})
}

func (s *Service) RemoveBanner(ctx context.Context, userID string) error {
	if err := s.queries.SetBanner(ctx, database.SetBannerParams{ID: userID, Banner: ""}); err != nil {
		return err
	}
	return s.queries.DeleteProfileImage(ctx, database.DeleteProfileImageParams{UserID: userID, Kind: BannerImage})
}

func (s *Service) ProfileImage(ctx context.Context, userID, kind string) ([]byte, error) {
	image, err := s.queries.GetProfileImage(ctx, database.GetProfileImageParams{UserID: userID, Kind: kind})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrAvatarNotFound
	}
	return image, err
}

func (s *Service) saveProfileImage(ctx context.Context, userID, kind string, image []byte) error {
	return s.queries.SaveProfileImage(ctx, database.SaveProfileImageParams{UserID: userID, Kind: kind, Image: image})
}

func cropped(ctx context.Context, animation []byte, area image.Rectangle) ([]byte, error) {
	if area.Empty() {
		return animation, nil
	}
	return imaging.CropAnimation(ctx, animation, area)
}

func cleanBio(bio string) (string, bool) {
	bio = strings.Join(strings.Fields(bio), " ")
	valid := utf8.RuneCountInString(bio) <= maxBioLength && !strings.ContainsFunc(bio, func(r rune) bool {
		return unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r)
	})
	return bio, valid
}
