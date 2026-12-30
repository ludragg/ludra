package realtime

import (
	"net"
	"strings"
	"time"

	"ludra/internal/limit"
	"ludra/internal/protocol"
)

const (
	maxConnectionsPerIP = 20
	authTimeout         = 30 * time.Second
	challengeTimeout    = 15 * time.Minute
	callInterval        = 5 * time.Second
	maxUploads          = 24
	uploadTimeout       = time.Minute
)

type guard struct {
	connections *limit.Counter
	uploads     *limit.Counter
	authByIP    *limit.Limiter
	logins      *limit.Limiter
	loginsFrom  *limit.Limiter
	codeChecks  *limit.Limiter
	checksFrom  *limit.Limiter
	codeSends   *limit.Limiter
	sendsFrom   *limit.Limiter
	twoFactor   *limit.Limiter
	signups     *limit.Limiter
	bulkMail    *limit.Limiter
	codesByIP   *limit.Limiter
	messages    *limit.Limiter
	openings    *limit.Limiter

	friendRequests      *limit.Limiter
	friendChanges       *limit.Limiter
	presenceChanges     *limit.Limiter
	activityChanges     *limit.Limiter
	passwordChecks      *limit.Limiter
	avatarChanges       *limit.Limiter
	callStarts          *limit.Limiter
	callCooldown        *limit.Limiter
	signals             *limit.Limiter
	groupChanges        *limit.Limiter
	roomStarts          *limit.Limiter
	groupStarts         *limit.Limiter
	voiceChanges        *limit.Limiter
	largeSignals        *limit.Limiter
	identityChanges     *limit.Limiter
	identityLookups     *limit.Limiter
	usernameChanges     *limit.Limiter
	images              *limit.Limiter
	imageReads          *limit.Limiter
	gifPreviews         *limit.Limiter
	reads               *limit.Limiter
	unfurls             *limit.Limiter
	musicLists          *limit.Limiter
	gifSearches         *limit.Limiter
	musicSearches       *limit.Limiter
	musicSearchesHourly *limit.Limiter
	musicResolves       *limit.Limiter
	musicResolvesHourly *limit.Limiter
	musicControls       *limit.Limiter
	thumbFetches        *limit.Limiter
	profileReads        *limit.Limiter
	bioChanges          *limit.Limiter
	githubLinks         *limit.Limiter
	steamLinks          *limit.Limiter
	gameSearches        *limit.Limiter
	gameWallChanges     *limit.Limiter
	gameDetails         *limit.Limiter
	gameTrailers        *limit.Limiter
	emailCodeChecks     *limit.Limiter
}

func newGuard() *guard {
	return &guard{
		connections: limit.NewCounter(maxConnectionsPerIP),
		uploads:     limit.NewCounter(maxUploads),
		authByIP:    limit.New(30, 10*time.Minute),
		logins:      limit.New(50, 15*time.Minute),
		loginsFrom:  limit.New(10, 15*time.Minute),
		codeChecks:  limit.New(30, time.Hour),
		checksFrom:  limit.New(10, time.Hour),
		codeSends:   limit.New(15, time.Hour),
		sendsFrom:   limit.New(5, time.Hour),
		twoFactor:   limit.New(10, time.Hour),
		signups:     limit.New(10, time.Hour),
		bulkMail:    limit.New(250, 24*time.Hour),
		codesByIP:   limit.New(10, time.Hour),
		messages:    limit.New(20, 10*time.Second),
		openings:    limit.New(30, time.Minute),

		friendRequests:      limit.New(20, time.Hour),
		friendChanges:       limit.New(60, time.Minute),
		presenceChanges:     limit.New(20, time.Minute),
		activityChanges:     limit.New(30, time.Minute),
		passwordChecks:      limit.New(10, 15*time.Minute),
		avatarChanges:       limit.New(10, 10*time.Minute),
		callStarts:          limit.New(10, time.Minute),
		callCooldown:        limit.New(1, callInterval),
		signals:             limit.New(100, 10*time.Second),
		groupChanges:        limit.New(30, 10*time.Minute),
		roomStarts:          limit.New(3, 5*time.Minute),
		groupStarts:         limit.New(10, 5*time.Minute),
		voiceChanges:        limit.New(10, 10*time.Second),
		largeSignals:        limit.New(6, 10*time.Second),
		identityChanges:     limit.New(20, time.Hour),
		identityLookups:     limit.New(60, time.Minute),
		usernameChanges:     limit.New(10, time.Hour),
		images:              limit.New(10, time.Minute),
		imageReads:          limit.New(1200, time.Minute),
		gifPreviews:         limit.New(300, time.Minute),
		reads:               limit.New(240, time.Minute),
		unfurls:             limit.New(20, time.Minute),
		musicLists:          limit.New(10, time.Hour),
		gifSearches:         limit.New(60, time.Minute),
		musicSearches:       limit.New(10, time.Minute),
		musicSearchesHourly: limit.New(30, time.Hour),
		musicResolves:       limit.New(10, time.Minute),
		musicResolvesHourly: limit.New(60, time.Hour),
		musicControls:       limit.New(60, time.Minute),
		thumbFetches:        limit.New(120, time.Minute),
		profileReads:        limit.New(120, time.Minute),
		bioChanges:          limit.New(20, 10*time.Minute),
		githubLinks:         limit.New(5, 10*time.Minute),
		steamLinks:          limit.New(5, 10*time.Minute),
		gameSearches:        limit.New(30, time.Minute),
		gameWallChanges:     limit.New(20, 10*time.Minute),
		gameDetails:         limit.New(60, time.Minute),
		gameTrailers:        limit.New(360, time.Minute),
		emailCodeChecks:     limit.New(10, time.Hour),
	}
}

func (g *guard) allowAuth(ip string) bool {
	return g.authByIP.Allow(ip)
}

func (g *guard) allowLogin(ip, login string) bool {
	key := normalize(login)
	return g.allowAuth(ip) && g.loginsFrom.Allow(ip+"|"+key) && g.logins.Allow(key)
}

func (g *guard) allowCodeCheck(ip, email string) bool {
	key := normalize(email)
	return g.allowAuth(ip) && g.checksFrom.Allow(ip+"|"+key) && g.codeChecks.Allow(key)
}

func (g *guard) allowTwoFactor(ip, userID string) bool {
	return g.allowAuth(ip) && g.twoFactor.Allow(ip+"|"+userID)
}

func (g *guard) allowCodeSend(ip, email string) bool {
	key := normalize(email)
	return g.codesByIP.Allow(ip) && g.sendsFrom.Allow(ip+"|"+key) && g.codeSends.Allow(key)
}

func (g *guard) allowMusicSearch(userID string) bool {
	return g.musicSearches.Allow(userID) && g.musicSearchesHourly.Allow(userID)
}

func (g *guard) allowMusicResolve(userID string) bool {
	return g.musicResolves.Allow(userID) && g.musicResolvesHourly.Allow(userID)
}

func (g *guard) allowSignup(ip string) bool {
	return g.allowAuth(ip) && g.signups.Allow(neighborhood(ip)) && g.bulkMail.Allow("")
}

func (g *guard) allowBulkMail() bool {
	return g.bulkMail.Allow("")
}

func limitKey(ip string) string {
	parsed := net.ParseIP(ip)
	if parsed == nil || parsed.To4() != nil {
		return ip
	}
	return parsed.Mask(net.CIDRMask(64, 128)).String() + "/64"
}

func neighborhood(ip string) string {
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return ip
	}
	if v4 := parsed.To4(); v4 != nil {
		return v4.Mask(net.CIDRMask(24, 32)).String() + "/24"
	}
	return parsed.Mask(net.CIDRMask(48, 128)).String() + "/48"
}

func normalize(value string) string {
	return strings.ToLower(strings.TrimSpace(value))
}

func tooManyRequests() *protocol.ServerFrame {
	return errorFrame(protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS, "too many requests")
}
