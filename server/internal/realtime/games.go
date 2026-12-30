package realtime

import (
	"context"

	"ludra/internal/games"
	"ludra/internal/protocol"
)

var libraryStatuses = map[games.LibraryStatus]protocol.GameLibraryStatus{
	games.LibraryOK:          protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_OK,
	games.LibraryNotLinked:   protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_NOT_LINKED,
	games.LibraryPrivate:     protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_PRIVATE,
	games.LibraryUnavailable: protocol.GameLibraryStatus_GAME_LIBRARY_STATUS_UNAVAILABLE,
}

func (s *session) searchGames(ctx context.Context, userID string, req *protocol.SearchGames) *protocol.ServerFrame {
	status, results, err := s.games.SearchLibrary(ctx, userID, req.GetQuery())
	if err != nil {
		return failed(err)
	}
	items := make([]*protocol.GameEntry, len(results))
	for i, item := range results {
		items[i] = &protocol.GameEntry{
			Id:                 item.ID,
			Name:               item.Name,
			PlaytimeMinutes:    item.PlaytimeMinutes,
			AchievementsDone:   uint32(item.AchievementsDone),
			AchievementsTotal:  uint32(item.AchievementsTotal),
			AchievementsHidden: item.AchievementsHidden,
		}
	}
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GameResults{
			GameResults: &protocol.GameResults{Games: items, Status: libraryStatuses[status]},
		},
	}
}

func (s *session) setGameWall(ctx context.Context, req *protocol.SetGameWall) *protocol.ServerFrame {
	choices := make([]games.Choice, len(req.GetGames()))
	for i, game := range req.GetGames() {
		choices[i] = games.Choice{ID: game.GetId(), Art: game.GetArt()}
	}
	if err := s.games.Save(ctx, s.user.Id, choices); err != nil {
		return failed(err)
	}
	return s.profile(ctx, s.user.Id)
}

func (s *session) getGameArt(ctx context.Context, req *protocol.GetGameArt) *protocol.ServerFrame {
	return &protocol.ServerFrame{
		Payload: &protocol.ServerFrame_GameArtList{
			GameArtList: &protocol.GameArtList{Id: req.GetId(), Art: s.games.Art(ctx, req.GetId())},
		},
	}
}

func toProfileGames(list []games.Game) []*protocol.ProfileGame {
	result := make([]*protocol.ProfileGame, len(list))
	for i, game := range list {
		result[i] = &protocol.ProfileGame{
			Id:                 game.ID,
			Name:               game.Name,
			Art:                game.Art,
			Image:              game.Image,
			PlaytimeMinutes:    game.PlaytimeMinutes,
			AchievementsDone:   uint32(game.AchievementsDone),
			AchievementsTotal:  uint32(game.AchievementsTotal),
			AchievementsHidden: game.AchievementsHidden,
		}
	}
	return result
}
