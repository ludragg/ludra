package realtime

import (
	"context"
	"image"
	"slices"
	"time"

	"ludra/internal/imaging"
	"ludra/internal/protocol"
)

const maxStillBytes = 64 << 10

var badgeOrder = []struct {
	name  string
	badge protocol.Badge
}{
	{"pioneer", protocol.Badge_BADGE_PIONEER},
	{"developer", protocol.Badge_BADGE_DEVELOPER},
	{"bug_hunter", protocol.Badge_BADGE_BUG_HUNTER},
	{"alpha", protocol.Badge_BADGE_ALPHA},
}

type imageUpload struct {
	kind    protocol.ProfileImageKind
	total   int
	data    []byte
	still   []byte
	crop    image.Rectangle
	started time.Time
}

func (s *session) dropUpload() {
	if s.upload != nil {
		s.upload = nil
		s.guard.uploads.Release("")
	}
}

func (s *session) expireUpload() {
	if s.upload != nil && time.Since(s.upload.started) > uploadTimeout {
		s.dropUpload()
	}
}

func (s *session) getProfile(ctx context.Context, req *protocol.GetProfile) *protocol.ServerFrame {
	return s.profile(ctx, req.UserId)
}

func (s *session) setBio(ctx context.Context, req *protocol.SetBio) *protocol.ServerFrame {
	if err := s.account.SetBio(ctx, s.user.Id, req.Bio); err != nil {
		return failed(err)
	}
	return s.profile(ctx, s.user.Id)
}

func (s *session) removeBanner(ctx context.Context) *protocol.ServerFrame {
	if !s.guard.avatarChanges.Allow(s.user.Id) {
		return tooManyRequests()
	}
	if err := s.account.RemoveBanner(ctx, s.user.Id); err != nil {
		return failed(err)
	}
	return s.profile(ctx, s.user.Id)
}

func (s *session) setProfileImage(ctx context.Context, req *protocol.SetProfileImage) *protocol.ServerFrame {
	if req.Offset == 0 {
		s.dropUpload()
		known := req.Kind == protocol.ProfileImageKind_PROFILE_IMAGE_KIND_PHOTO ||
			req.Kind == protocol.ProfileImageKind_PROFILE_IMAGE_KIND_BANNER
		if !known || req.Total == 0 || req.Total > imaging.MaxAnimationBytes || len(req.Still) > maxStillBytes {
			return invalidUpload()
		}
		if !s.guard.avatarChanges.Allow(s.user.Id) || !s.guard.uploads.Acquire("") {
			return tooManyRequests()
		}
		s.upload = &imageUpload{
			kind:    req.Kind,
			total:   int(req.Total),
			data:    make([]byte, 0, req.Total),
			still:   req.Still,
			crop:    cropArea(req.Crop),
			started: time.Now(),
		}
	}

	upload := s.upload
	if upload == nil || upload.kind != req.Kind || int(req.Offset) != len(upload.data) ||
		len(req.Data) == 0 || len(req.Data) > upload.total-len(upload.data) {
		s.dropUpload()
		return invalidUpload()
	}
	upload.data = append(upload.data, req.Data...)
	if len(upload.data) < upload.total {
		return ackFrame()
	}

	s.dropUpload()
	if upload.kind == protocol.ProfileImageKind_PROFILE_IMAGE_KIND_BANNER {
		if err := s.account.SetBanner(ctx, s.user.Id, upload.data, upload.crop); err != nil {
			return failed(err)
		}
	} else {
		avatar, err := s.account.SetAnimatedAvatar(ctx, s.user.Id, upload.data, upload.still, upload.crop)
		if err != nil {
			return failed(err)
		}
		s.updateAvatar(avatar)
	}
	return s.profile(ctx, s.user.Id)
}

func (s *session) profile(ctx context.Context, userID string) *protocol.ServerFrame {
	row, err := s.account.Profile(ctx, userID)
	if err != nil {
		return failed(err)
	}

	user := &protocol.User{Id: row.ID, Username: row.Username, Avatar: row.Avatar}
	shown, err := s.seesPresence(ctx, row.ID)
	if err != nil {
		return failed(err)
	}
	if shown {
		show(user, s.hub.presence(row.ID))
		playing, err := s.allowedBy(ctx, row.ID, s.hub.audience(row.ID))
		if err != nil {
			return failed(err)
		}
		if playing {
			applyActivity(user, s.hub.activityOf(row.ID))
		}
	}

	profile := &protocol.Profile{
		User:      user,
		Bio:       row.Bio,
		Banner:    row.Banner,
		Animation: row.Animation,
	}
	if err := s.applyConnections(ctx, profile, row.ID, row.ConnectionsVisibility, row.GithubLogin); err != nil {
		return failed(err)
	}
	for _, entry := range badgeOrder {
		if slices.Contains(row.Badges, entry.name) {
			profile.Badges = append(profile.Badges, entry.badge)
		}
	}
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_ProfileData{ProfileData: &protocol.ProfileData{Profile: profile}},
	}
}

func (s *session) applyConnections(
	ctx context.Context,
	profile *protocol.Profile,
	ownerID string,
	visibility string,
	githubLogin string,
) error {
	if githubLogin == "" && s.steam == nil {
		return nil
	}
	shown, err := s.allowedBy(ctx, ownerID, visibility)
	if err != nil || !shown {
		return err
	}
	if githubLogin != "" {
		profile.Github = githubLogin
	}
	if s.steam != nil {
		steamProfile, err := s.steam.Profile(ctx, ownerID)
		if err != nil {
			return err
		}
		profile.Steam = toSteamProfile(steamProfile)
		if profile.Steam != nil && s.games != nil {
			wall, err := s.games.Wall(ctx, ownerID)
			if err != nil {
				return err
			}
			if wall != nil && ownerID != s.user.Id {
				if slices.Contains(wall.HiddenStatsGames, "730") {
					profile.Steam.Cs2 = nil
				}
				publicWall := *wall
				publicWall.HiddenStatsGames = nil
				profile.GameWall = toProtoGameWall(&publicWall)
			} else {
				profile.GameWall = toProtoGameWall(wall)
			}
		}
	}
	return nil
}

func (s *session) seesPresence(ctx context.Context, ownerID string) (bool, error) {
	if ownerID == s.user.Id {
		return true, nil
	}
	blocked, err := s.friends.HasBlocked(ctx, ownerID, s.user.Id)
	if err != nil || blocked {
		return false, err
	}
	audience, err := s.account.PresenceIDs(ctx, ownerID)
	return slices.Contains(audience, s.user.Id), err
}

func cropArea(crop *protocol.ImageCrop) image.Rectangle {
	x, y := int(crop.GetX()), int(crop.GetY())
	return image.Rect(x, y, x+int(crop.GetWidth()), y+int(crop.GetHeight()))
}

func invalidUpload() *protocol.ServerFrame {
	return errorFrame(protocol.ErrorCode_ERROR_CODE_INVALID_REQUEST, "invalid image upload")
}
