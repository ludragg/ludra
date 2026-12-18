package realtime

import (
	"context"

	"google.golang.org/protobuf/types/known/timestamppb"

	"ludra/internal/github"
	"ludra/internal/protocol"
	"ludra/internal/steam"
)

var githubErrors = map[github.Problem]protocol.GitHubError{
	github.Expired:       protocol.GitHubError_GIT_HUB_ERROR_EXPIRED,
	github.Denied:        protocol.GitHubError_GIT_HUB_ERROR_DENIED,
	github.AlreadyLinked: protocol.GitHubError_GIT_HUB_ERROR_ALREADY_LINKED,
	github.Failed:        protocol.GitHubError_GIT_HUB_ERROR_FAILED,
}

var steamErrors = map[steam.Problem]protocol.SteamError{
	steam.Expired:       protocol.SteamError_STEAM_ERROR_EXPIRED,
	steam.Denied:        protocol.SteamError_STEAM_ERROR_DENIED,
	steam.AlreadyLinked: protocol.SteamError_STEAM_ERROR_ALREADY_LINKED,
	steam.Failed:        protocol.SteamError_STEAM_ERROR_FAILED,
}

var steamStatsStatuses = map[steam.StatsStatus]protocol.SteamStatsStatus{
	steam.StatusLoading:     protocol.SteamStatsStatus_STEAM_STATS_STATUS_LOADING,
	steam.StatusOK:          protocol.SteamStatsStatus_STEAM_STATS_STATUS_OK,
	steam.StatusPrivate:     protocol.SteamStatsStatus_STEAM_STATS_STATUS_PRIVATE,
	steam.StatusNoGame:      protocol.SteamStatsStatus_STEAM_STATS_STATUS_NO_GAME,
	steam.StatusNoStats:     protocol.SteamStatsStatus_STEAM_STATS_STATUS_NO_STATS,
	steam.StatusUnavailable: protocol.SteamStatsStatus_STEAM_STATS_STATUS_UNAVAILABLE,
}

func (s *session) getConnections(ctx context.Context) *protocol.ServerFrame {
	var (
		ghState github.State
		stState steam.State
		err     error
	)
	if s.github != nil {
		ghState, err = s.github.State(ctx, s.user.Id)
		if err != nil {
			return failed(err)
		}
	}
	if s.steam != nil {
		stState, err = s.steam.State(ctx, s.user.Id)
		if err != nil {
			return failed(err)
		}
	}
	return connectionsFrame(ghState, stState)
}

func (s *session) githubConnections(
	ctx context.Context,
	action func(ctx context.Context, userID string) (github.State, error),
) *protocol.ServerFrame {
	ghState, err := action(ctx, s.user.Id)
	if err != nil {
		return failed(err)
	}
	var stState steam.State
	if s.steam != nil {
		stState, err = s.steam.State(ctx, s.user.Id)
		if err != nil {
			return failed(err)
		}
	}
	return connectionsFrame(ghState, stState)
}

func (s *session) steamConnections(
	ctx context.Context,
	action func(ctx context.Context, userID string) (steam.State, error),
) *protocol.ServerFrame {
	if s.steam == nil {
		return failed(steam.ErrUnavailable)
	}
	stState, err := action(ctx, s.user.Id)
	if err != nil {
		return failed(err)
	}
	var ghState github.State
	if s.github != nil {
		ghState, err = s.github.State(ctx, s.user.Id)
		if err != nil {
			return failed(err)
		}
	}
	return connectionsFrame(ghState, stState)
}

func connectionsFrame(gh github.State, st steam.State) *protocol.ServerFrame {
	connections := &protocol.Connections{
		GithubAvailable: gh.Available,
		GithubError:     githubErrors[gh.Problem],
		SteamAvailable:  st.Available,
		SteamError:      steamErrors[st.Problem],
	}
	if gh.Link != nil {
		connections.Github = &protocol.GitHubConnection{
			Login:     gh.Link.Login,
			Developer: gh.Link.Developer,
			BugHunter: gh.Link.BugHunter,
			Pioneer:   gh.Link.Pioneer,
		}
	}
	if gh.Code != nil {
		connections.GithubCode = &protocol.GitHubCode{
			UserCode:        gh.Code.UserCode,
			VerificationUrl: gh.Code.URL,
		}
	}
	if st.Link != nil {
		connections.Steam = &protocol.SteamConnection{
			PersonaName: st.Link.PersonaName,
			ProfileUrl:  st.Link.ProfileURL,
			StatsStatus: steamStatsStatuses[st.Link.StatsStatus],
		}
	}
	if st.Pending != nil {
		connections.SteamPending = &protocol.SteamPending{
			AuthUrl: st.Pending.AuthURL,
		}
	}
	return &protocol.ServerFrame{Payload: &protocol.ServerFrame_Connections{Connections: connections}}
}

func toSteamProfile(profile *steam.Profile) *protocol.SteamProfile {
	if profile == nil {
		return nil
	}
	return &protocol.SteamProfile{
		PersonaName: profile.PersonaName,
		ProfileUrl:  profile.ProfileURL,
		Cs2:         toSteamStats(profile.CS2),
	}
}

func toSteamStats(stats steam.Stats) *protocol.SteamStats {
	result := &protocol.SteamStats{
		Status:          steamStatsStatuses[stats.Status],
		Kd:              stats.KD,
		HeadshotPercent: stats.HeadshotPercent,
		Matches:         stats.Matches,
		WinPercent:      stats.WinPercent,
		Hours:           stats.Hours,
		Stale:           stats.Stale,
		Kills:           stats.Kills,
		Deaths:          stats.Deaths,
		Headshots:       stats.Headshots,
		MatchesWon:      stats.MatchesWon,
		MatchesLost:     stats.MatchesLost,
		Damage:          stats.Damage,
		Rounds:          stats.Rounds,
		RoundsWon:       stats.RoundsWon,
		Adr:             stats.ADR,
		AccuracyPercent: stats.AccuracyPercent,
		Mvps:            stats.MVPs,
	}
	for _, weapon := range stats.Weapons {
		result.Weapons = append(result.Weapons, &protocol.SteamWeaponStat{
			Id:              weapon.ID,
			Name:            weapon.Name,
			Kills:           weapon.Kills,
			AccuracyPercent: weapon.AccuracyPercent,
		})
	}
	for _, entry := range stats.Maps {
		result.Maps = append(result.Maps, &protocol.SteamMapStat{
			Id:         entry.ID,
			Name:       entry.Name,
			Rounds:     entry.Rounds,
			Wins:       entry.Wins,
			WinPercent: entry.WinPercent,
		})
	}
	if stats.UpdatedAt != nil {
		result.UpdatedAt = timestamppb.New(*stats.UpdatedAt)
	}
	return result
}
