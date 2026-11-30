package realtime

import (
	"ludra/internal/account"
	"ludra/internal/protocol"
)

func chosenPresence(status account.Status) protocol.Presence {
	switch {
	case status.Invisible:
		return protocol.Presence_PRESENCE_INVISIBLE
	case status.Busy:
		return protocol.Presence_PRESENCE_BUSY
	case status.Away:
		return protocol.Presence_PRESENCE_AWAY
	default:
		return protocol.Presence_PRESENCE_ONLINE
	}
}

func requestedStatus(presence protocol.Presence) (account.Status, bool) {
	switch presence {
	case protocol.Presence_PRESENCE_ONLINE:
		return account.Status{}, true
	case protocol.Presence_PRESENCE_INVISIBLE:
		return account.Status{Invisible: true}, true
	case protocol.Presence_PRESENCE_BUSY:
		return account.Status{Busy: true}, true
	case protocol.Presence_PRESENCE_AWAY:
		return account.Status{Away: true}, true
	default:
		return account.Status{}, false
	}
}

func wirePresence(presence protocol.Presence) (protocol.Presence, bool) {
	if presence == protocol.Presence_PRESENCE_AWAY {
		return protocol.Presence_PRESENCE_ONLINE, true
	}
	return presence, false
}

func show(user *protocol.User, presence protocol.Presence) {
	user.Presence, user.Away = wirePresence(presence)
}
