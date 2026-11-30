package realtime

import (
	"context"

	"ludra/internal/github"
	"ludra/internal/protocol"
)

var githubErrors = map[github.Problem]protocol.GitHubError{
	github.Expired:       protocol.GitHubError_GIT_HUB_ERROR_EXPIRED,
	github.Denied:        protocol.GitHubError_GIT_HUB_ERROR_DENIED,
	github.AlreadyLinked: protocol.GitHubError_GIT_HUB_ERROR_ALREADY_LINKED,
	github.Failed:        protocol.GitHubError_GIT_HUB_ERROR_FAILED,
}

func (s *session) connections(
	ctx context.Context,
	action func(ctx context.Context, userID string) (github.State, error),
) *protocol.ServerFrame {
	state, err := action(ctx, s.user.Id)
	if err != nil {
		return failed(err)
	}
	return connectionsFrame(state)
}

func connectionsFrame(state github.State) *protocol.ServerFrame {
	connections := &protocol.Connections{
		GithubAvailable: state.Available,
		GithubError:     githubErrors[state.Problem],
	}
	if state.Link != nil {
		connections.Github = &protocol.GitHubConnection{
			Login:     state.Link.Login,
			Developer: state.Link.Developer,
			BugHunter: state.Link.BugHunter,
			Pioneer:   state.Link.Pioneer,
		}
	}
	if state.Code != nil {
		connections.GithubCode = &protocol.GitHubCode{
			UserCode:        state.Code.UserCode,
			VerificationUrl: state.Code.URL,
		}
	}
	return &protocol.ServerFrame{Payload: &protocol.ServerFrame_Connections{Connections: connections}}
}
