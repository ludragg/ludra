package realtime

import (
	"crypto/rand"
	"encoding/hex"
	"slices"
	"sort"
	"sync"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"ludra/internal/protocol"
)

type room struct {
	id             string
	conversationID string
	sessions       map[*session]string
	absent         map[string]bool
	startedAt      time.Time
	messageID      string
	alone          *time.Timer
	ringing        map[string]bool
	ringTimer      *time.Timer
	voice          map[string]voiceState
	direct         map[string]bool
	previews       map[string]string
	forwarded      map[string]time.Time
	pair           []string
	limit          time.Duration
	metAt          time.Time
	declined       bool
	recovered      bool
}

type recoveredCall struct {
	messageID string
	startedAt time.Time
	group     bool
}

func (c *room) result() (string, time.Duration) {
	switch {
	case c.pair == nil:
		return "completed", time.Since(c.startedAt)
	case !c.metAt.IsZero():
		return "completed", time.Since(c.metAt)
	case c.declined:
		return "declined", 0
	default:
		return "missed", 0
	}
}

func newRoom(id, conversationID string) *room {
	return &room{
		id:             id,
		conversationID: conversationID,
		sessions:       make(map[*session]string),
		absent:         make(map[string]bool),
		ringing:        make(map[string]bool),
		voice:          make(map[string]voiceState),
		direct:         make(map[string]bool),
		previews:       make(map[string]string),
		forwarded:      make(map[string]time.Time),
		startedAt:      time.Now(),
		limit:          aloneTimeout,
	}
}

func (c *room) empty() bool {
	return len(c.sessions) == 0 && len(c.absent) == 0
}

func (c *room) members() []string {
	members := make([]string, 0, len(c.sessions)+len(c.absent))
	for _, userID := range c.sessions {
		members = append(members, userID)
	}
	for userID := range c.absent {
		members = append(members, userID)
	}
	sort.Strings(members)
	return members
}

func (c *room) forget(userID string) {
	delete(c.voice, userID)
	delete(c.direct, userID)
	delete(c.previews, userID)
	delete(c.forwarded, userID)
}

func (c *room) stopTimers() {
	if c.ringTimer != nil {
		c.ringTimer.Stop()
	}
	if c.alone != nil {
		c.alone.Stop()
		c.alone = nil
	}
}

type voiceState struct {
	muted    bool
	deafened bool
	sharing  bool
	camera   bool
	viewers  []string
}

func (v voiceState) equal(other voiceState) bool {
	return v.muted == other.muted && v.deafened == other.deafened && v.sharing == other.sharing &&
		v.camera == other.camera && slices.Equal(v.viewers, other.viewers)
}

func (v voiceState) normalized() voiceState {
	if !v.sharing {
		v.viewers = nil
		return v
	}
	viewers := slices.Clone(v.viewers)
	slices.Sort(viewers)
	viewers = slices.Compact(viewers)
	v.viewers = viewers[:min(len(viewers), maxViewers)]
	return v
}

const (
	aloneTimeout       = 3 * time.Hour
	recoveryGrace      = time.Minute
	directAloneTimeout = 5 * time.Minute
	ringTimeout        = 30 * time.Second
	alonePreviewEvery  = 55 * time.Second
	maxViewers         = 16
)

type roomFinisher func(conversationID, messageID, outcome string, duration time.Duration)
type roomLeaveHandler func(conversationID string, s *session, empty bool)

type rooms struct {
	finish         roomFinisher
	onLeave        roomLeaveHandler
	announce       func(conversationID string)
	mu             sync.Mutex
	closed         bool
	byID           map[string]*room
	byConversation map[string]*room
	byUser         map[string]*room
	recovering     map[string]recoveredCall
}

func newRooms(finish roomFinisher, onLeave roomLeaveHandler) *rooms {
	return &rooms{
		finish:         finish,
		onLeave:        onLeave,
		announce:       func(string) {},
		byID:           make(map[string]*room),
		byConversation: make(map[string]*room),
		byUser:         make(map[string]*room),
		recovering:     make(map[string]recoveredCall),
	}
}

func (r *rooms) recoverable(conversationID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	_, ok := r.recovering[conversationID]
	return ok
}

func (r *rooms) holder(userID string) (*session, string) {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byUser[userID]
	if current == nil {
		return nil, ""
	}
	for s, id := range current.sessions {
		if id == userID {
			return s, current.conversationID
		}
	}
	return nil, ""
}

func (r *rooms) reclaim(conversationID string, s *session, direct bool) *session {
	r.mu.Lock()
	userID := s.user.Id
	current := r.byConversation[conversationID]
	if current == nil || r.byUser[userID] != current {
		r.mu.Unlock()
		return nil
	}
	var previous *session
	for held, id := range current.sessions {
		if id == userID {
			previous = held
			break
		}
	}
	if previous == nil {
		r.mu.Unlock()
		return nil
	}
	delete(current.sessions, previous)
	current.sessions[s] = userID
	delete(current.direct, userID)
	if direct {
		current.direct[userID] = true
	}
	onLeave := r.onLeave
	r.mu.Unlock()

	if onLeave != nil && previous != s {
		onLeave(conversationID, previous, false)
	}
	return previous
}

func (r *rooms) join(conversationID string, s *session, direct bool) (*room, bool, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	userID := s.user.Id
	if r.closed || r.byUser[userID] != nil {
		return nil, false, false
	}

	current := r.byConversation[conversationID]
	created := current == nil
	if created {
		id := make([]byte, 16)
		rand.Read(id)
		current = newRoom(hex.EncodeToString(id), conversationID)
		if call, ok := r.recovering[conversationID]; ok {
			delete(r.recovering, conversationID)
			current.startedAt = call.startedAt
			current.messageID = call.messageID
			current.recovered = true
			if !call.group && time.Since(call.startedAt) > ringTimeout {
				current.metAt = call.startedAt
			}
		}
		r.byID[current.id] = current
		r.byConversation[conversationID] = current
	}

	delete(current.absent, userID)
	current.sessions[s] = userID
	r.byUser[userID] = current
	delete(current.direct, userID)
	if direct {
		current.direct[userID] = true
	}
	delete(current.ringing, userID)
	if len(current.sessions) == 2 && current.metAt.IsZero() {
		current.metAt = time.Now()
	}
	r.watchAlone(current)
	return current, created, true
}

func (r *rooms) pairUp(roomID string, members []string) {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byID[roomID]
	if current == nil {
		return
	}
	current.pair = slices.Clone(members)
	current.limit = directAloneTimeout
	if current.alone != nil {
		current.alone.Stop()
		current.alone = nil
	}
	r.watchAlone(current)
}

func (r *rooms) endPair(userID, otherID string) string {
	r.mu.Lock()
	var found *room
	for _, current := range r.byID {
		if slices.Contains(current.pair, userID) && slices.Contains(current.pair, otherID) {
			found = current
			break
		}
	}
	if found == nil {
		r.mu.Unlock()
		return ""
	}
	clear(found.ringing)
	clear(found.absent)
	members := make([]*session, 0, len(found.sessions))
	for s := range found.sessions {
		members = append(members, s)
	}
	for _, s := range members {
		r.leaveLocked(found, s)
	}
	if len(members) == 0 {
		r.removeLocked(found)
	}
	r.mu.Unlock()

	if r.onLeave != nil {
		if len(members) == 0 {
			r.onLeave(found.conversationID, nil, true)
		}
		for index, s := range members {
			r.onLeave(found.conversationID, s, index == len(members)-1)
		}
	}
	r.finishIfEmpty(found, true)
	return found.conversationID
}

func (r *rooms) decline(conversationID, userID string) bool {
	if !r.unring(conversationID, userID) {
		return false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if current := r.byConversation[conversationID]; current != nil {
		current.declined = true
	}
	return true
}

func (r *rooms) attachMessage(roomID, messageID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byID[roomID]
	if current == nil {
		return false
	}
	current.messageID = messageID
	return true
}

func (r *rooms) outcome(current *room) (string, time.Duration) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return current.result()
}

func (r *rooms) roomOfLocked(s *session) *room {
	if s.user != nil {
		current := r.byUser[s.user.Id]
		if current == nil {
			return nil
		}
		if _, ok := current.sessions[s]; ok {
			return current
		}
		return nil
	}
	for _, current := range r.byID {
		if _, ok := current.sessions[s]; ok {
			return current
		}
	}
	return nil
}

func (r *rooms) leave(s *session) (string, bool) {
	r.mu.Lock()
	found := r.roomOfLocked(s)
	if found == nil {
		r.mu.Unlock()
		return "", false
	}

	empty := r.leaveLocked(found, s)
	r.mu.Unlock()

	if r.onLeave != nil {
		r.onLeave(found.conversationID, s, empty)
	}
	r.finishIfEmpty(found, empty)
	return found.conversationID, true
}

func (r *rooms) leaveLocked(found *room, s *session) bool {
	found.forget(found.sessions[s])
	delete(r.byUser, found.sessions[s])
	delete(found.sessions, s)
	empty := found.empty()
	if empty {
		r.removeLocked(found)
	}
	r.watchAlone(found)
	return empty
}

func (r *rooms) removeLocked(found *room) {
	delete(r.byID, found.id)
	delete(r.byConversation, found.conversationID)
	found.stopTimers()
}

func (r *rooms) finishIfEmpty(found *room, empty bool) {
	if empty && found.messageID != "" {
		outcome, duration := found.result()
		r.finish(found.conversationID, found.messageID, outcome, duration)
	}
}

func (r *rooms) setVoice(roomID string, from *session, state voiceState, direct *bool) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byID[roomID]
	if current == nil {
		return "", false
	}
	userID, ok := current.sessions[from]
	if !ok {
		return "", false
	}
	state = state.normalized()
	changed := !current.voice[userID].equal(state)
	current.voice[userID] = state
	if !state.sharing {
		delete(current.previews, userID)
		delete(current.forwarded, userID)
	}
	if direct != nil && current.direct[userID] != *direct {
		changed = true
		if *direct {
			current.direct[userID] = true
		} else {
			delete(current.direct, userID)
		}
	}
	if !changed {
		return "", false
	}
	return current.conversationID, true
}

func (r *rooms) setPreview(roomID string, from *session, image string) (string, map[string]bool, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byID[roomID]
	if current == nil {
		return "", nil, false
	}
	userID, ok := current.sessions[from]
	if !ok || !current.voice[userID].sharing {
		return "", nil, false
	}
	current.previews[userID] = image
	if len(current.sessions) == 1 {
		if time.Since(current.forwarded[userID]) < alonePreviewEvery {
			return "", nil, false
		}
		current.forwarded[userID] = time.Now()
	}
	inside := make(map[string]bool, len(current.sessions))
	for _, id := range current.sessions {
		inside[id] = true
	}
	return current.conversationID, inside, true
}

func (r *rooms) previewsOf(conversationID string) map[string]string {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byConversation[conversationID]
	if current == nil {
		return nil
	}
	result := make(map[string]string, len(current.previews))
	for id, image := range current.previews {
		result[id] = image
	}
	return result
}

func (r *rooms) exists(conversationID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.byConversation[conversationID] != nil
}

func (r *rooms) unring(conversationID, userID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byConversation[conversationID]
	if current == nil || !current.ringing[userID] {
		return false
	}
	delete(current.ringing, userID)
	if len(current.ringing) == 0 && current.ringTimer != nil {
		current.ringTimer.Stop()
	}
	return true
}

func (r *rooms) ring(roomID string, userIDs []string, expired func()) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if current := r.byID[roomID]; current != nil {
		r.ringLocked(current, userIDs, expired)
	}
}

func (r *rooms) ringLocked(current *room, userIDs []string, expired func()) {
	for _, userID := range userIDs {
		if r.byUser[userID] != current {
			current.ringing[userID] = true
		}
	}
	if len(current.ringing) == 0 {
		return
	}
	current.ringTimer = time.AfterFunc(ringTimeout, func() {
		r.mu.Lock()
		pending := r.byID[current.id] == current && len(current.ringing) > 0
		clear(current.ringing)
		r.mu.Unlock()
		if pending {
			expired()
		}
	})
}

func (r *rooms) watchAlone(current *room) {
	if len(current.sessions) != 1 || len(current.absent) > 0 {
		if current.alone != nil {
			current.alone.Stop()
			current.alone = nil
		}
		return
	}
	if current.alone == nil {
		var timer *time.Timer
		timer = time.AfterFunc(current.limit, func() { r.endAlone(current, timer) })
		current.alone = timer
	}
}

func (r *rooms) endAlone(current *room, timer *time.Timer) {
	r.mu.Lock()
	if r.byID[current.id] != current || current.alone != timer || len(current.sessions) != 1 || len(current.absent) > 0 {
		r.mu.Unlock()
		return
	}
	current.alone = nil
	var lone *session
	for s := range current.sessions {
		lone = s
	}
	empty := r.leaveLocked(current, lone)
	r.mu.Unlock()

	if r.onLeave != nil {
		r.onLeave(current.conversationID, lone, empty)
	}
	r.finishIfEmpty(current, empty)
	lone.reply(groupCallUpdatedFrame(current.conversationID, nil))
	lone.announceRoom(current.conversationID)
}

func (r *rooms) hasMember(conversationID string, s *session) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byConversation[conversationID]
	if current == nil {
		return false
	}
	_, ok := current.sessions[s]
	return ok
}

func (r *rooms) inRoom(s *session) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	return r.roomOfLocked(s) != nil
}

func (r *rooms) usersOf(conversationID string) []string {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byConversation[conversationID]
	if current == nil {
		return nil
	}
	list := make([]string, 0, len(current.sessions))
	for _, userID := range current.sessions {
		list = append(list, userID)
	}
	slices.Sort(list)
	return slices.Compact(list)
}

func (r *rooms) sessionsOf(conversationID string) []*session {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byConversation[conversationID]
	if current == nil {
		return nil
	}
	list := make([]*session, 0, len(current.sessions))
	for s := range current.sessions {
		list = append(list, s)
	}
	return list
}

func (r *rooms) sessionOf(conversationID, userID string) *session {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byConversation[conversationID]
	if current == nil {
		return nil
	}
	for s, id := range current.sessions {
		if id == userID {
			return s
		}
	}
	return nil
}

func (r *rooms) peer(roomID string, from *session, userID string) *session {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byID[roomID]
	if current == nil {
		return nil
	}
	if _, ok := current.sessions[from]; !ok {
		return nil
	}
	for s, id := range current.sessions {
		if id == userID && s != from {
			return s
		}
	}
	return nil
}

func (r *rooms) others(roomID string, from *session) []*session {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byID[roomID]
	if current == nil {
		return nil
	}
	if _, ok := current.sessions[from]; !ok {
		return nil
	}

	result := make([]*session, 0, len(current.sessions))
	for s := range current.sessions {
		if s != from {
			result = append(result, s)
		}
	}
	return result
}

func (r *rooms) state(conversationID string) *protocol.GroupCall {
	r.mu.Lock()
	defer r.mu.Unlock()

	current := r.byConversation[conversationID]
	if current == nil {
		if call, ok := r.recovering[conversationID]; ok {
			return &protocol.GroupCall{StartedAt: timestamppb.New(call.startedAt)}
		}
		return nil
	}

	participants := current.members()
	ringing := make([]string, 0, len(current.ringing))
	for id := range current.ringing {
		ringing = append(ringing, id)
	}
	sort.Strings(ringing)
	var muted, deafened, sharing, direct, camera []string
	var watched []*protocol.StreamViewers
	for _, id := range participants {
		if current.direct[id] {
			direct = append(direct, id)
		}
		state := current.voice[id]
		if state.muted {
			muted = append(muted, id)
		}
		if state.deafened {
			deafened = append(deafened, id)
		}
		if state.sharing {
			sharing = append(sharing, id)
		}
		if viewers := present(state.viewers, participants, id); len(viewers) > 0 {
			watched = append(watched, &protocol.StreamViewers{SharerId: id, ViewerIds: viewers})
		}
		if state.camera {
			camera = append(camera, id)
		}
	}
	return &protocol.GroupCall{Id: current.id, ParticipantIds: participants, StartedAt: timestamppb.New(current.startedAt), RingingIds: ringing, MutedIds: muted, DeafenedIds: deafened, SharingIds: sharing, DirectIds: direct, CameraIds: camera, StreamViewers: watched}
}

func present(viewers, participants []string, sharerID string) []string {
	var result []string
	for _, viewer := range viewers {
		if _, found := slices.BinarySearch(participants, viewer); found && viewer != sharerID {
			result = append(result, viewer)
		}
	}
	return result
}
