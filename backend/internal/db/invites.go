package db

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/trionell/patchplanner/internal/domain"
)

// MaxLiveInvites is how many live links one event may hold (Slice 62).
const MaxLiveInvites = 20

// sqlTime is how invite times are stored and compared: UTC, the shape
// CURRENT_TIMESTAMP writes, so string order is time order.
const sqlTime = "2006-01-02 15:04:05"

func formatSQLTime(t time.Time) string { return t.UTC().Format(sqlTime) }

// ErrInviteCap is returned when an event already holds MaxLiveInvites.
var ErrInviteCap = errors.New("an event can hold at most 20 live links")

// inviteTokenPattern is the shape NewInviteToken makes: 16 random bytes,
// base64url without padding. Checked before a token reaches a query, a
// cookie or a redirect.
var inviteTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)

// ValidInviteToken reports whether token has the shape of one this server made.
func ValidInviteToken(token string) bool { return inviteTokenPattern.MatchString(token) }

// NewInviteToken returns a fresh token and the hash that is stored for it.
// 128 random bits cannot be guessed offline, so a plain SHA-256 is enough;
// a slow hash would buy nothing and lookup must be by equality.
func NewInviteToken() (token, hash string, err error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", "", fmt.Errorf("generate invite token: %w", err)
	}
	token = base64.RawURLEncoding.EncodeToString(raw)
	return token, HashInviteToken(token), nil
}

// HashInviteToken is the stored form of a token.
func HashInviteToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// MaskEmail hides the middle of an address, so a leaked link does not leak
// the email it is locked to: tomas@nybergsound.com → to•••@nybergsound.com.
func MaskEmail(email string) string {
	at := strings.LastIndex(email, "@")
	if at < 0 {
		return "•••"
	}
	local := []rune(email[:at])
	// Two characters, one for a short address, none for a one-character one:
	// never the whole local part.
	keep := 2
	if len(local) <= 2 {
		keep = len(local) - 1
	}
	return string(local[:keep]) + "•••" + email[at:]
}

// NewInvite is what a link is made from.
type NewInvite struct {
	EventID     int64
	Role        string
	LockedEmail string
	SingleUse   bool
	ExpiresAt   time.Time
	CreatedBy   int64
}

// liveWhere is the condition for a link that still lets someone in.
const liveWhere = `revoked_at IS NULL AND expires_at > ? AND (single_use = 0 OR use_count = 0)`

// CreateInvite stores a link and returns it with its token. The cap is counted
// in the same transaction as the insert, so two makers cannot both take the
// twentieth place.
func CreateInvite(database *sql.DB, in NewInvite, now time.Time) (domain.Invite, string, error) {
	token, hash, err := NewInviteToken()
	if err != nil {
		return domain.Invite{}, "", err
	}
	tx, err := database.Begin()
	if err != nil {
		return domain.Invite{}, "", fmt.Errorf("begin create invite: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var live int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM event_invites WHERE event_id = ? AND `+liveWhere, in.EventID, formatSQLTime(now)).Scan(&live); err != nil {
		return domain.Invite{}, "", fmt.Errorf("count live invites: %w", err)
	}
	if live >= MaxLiveInvites {
		return domain.Invite{}, "", ErrInviteCap
	}
	result, err := tx.Exec(`
		INSERT INTO event_invites (event_id, token_hash, role, locked_email, single_use, expires_at, created_by_user_id, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		in.EventID, hash, in.Role, nullString(NormalizeEmail(in.LockedEmail)), boolInt(in.SingleUse), formatSQLTime(in.ExpiresAt), in.CreatedBy, formatSQLTime(now))
	if err != nil {
		return domain.Invite{}, "", fmt.Errorf("insert invite: %w", err)
	}
	id, err := result.LastInsertId()
	if err != nil {
		return domain.Invite{}, "", fmt.Errorf("invite id: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return domain.Invite{}, "", fmt.Errorf("commit invite: %w", err)
	}
	invite, err := getInvite(database, `i.id = ?`, id)
	return invite, token, err
}

const inviteColumns = `i.id, i.role, COALESCE(i.locked_email, ''), i.single_use, i.use_count, i.expires_at,
	i.created_by_user_id, COALESCE(u.name, ''), i.created_at`

func scanInvite(row scanner) (domain.Invite, error) {
	var invite domain.Invite
	var createdBy sql.NullInt64
	if err := row.Scan(&invite.ID, &invite.Role, &invite.LockedEmail, &invite.SingleUse, &invite.UseCount, &invite.ExpiresAt,
		&createdBy, &invite.CreatedByName, &invite.CreatedAt); err != nil {
		return domain.Invite{}, err
	}
	invite.CreatedByUserID = int64PtrFromNull(createdBy)
	return invite, nil
}

func getInvite(database *sql.DB, where string, args ...any) (domain.Invite, error) {
	row := database.QueryRow(`SELECT `+inviteColumns+` FROM event_invites i LEFT JOIN users u ON u.id = i.created_by_user_id WHERE `+where, args...)
	invite, err := scanInvite(row)
	if err != nil {
		return domain.Invite{}, fmt.Errorf("get invite: %w", err)
	}
	return invite, nil
}

// ListLiveInvites returns an event's live links, newest first. Expired,
// revoked and used-up links are not listed: the person who used one is in
// People already.
func ListLiveInvites(database *sql.DB, eventID int64, now time.Time) ([]domain.Invite, error) {
	rows, err := database.Query(`SELECT `+inviteColumns+` FROM event_invites i LEFT JOIN users u ON u.id = i.created_by_user_id
		WHERE i.event_id = ? AND `+strings.ReplaceAll(liveWhere, "revoked_at", "i.revoked_at")+`
		ORDER BY i.id DESC`, eventID, formatSQLTime(now))
	if err != nil {
		return nil, fmt.Errorf("list invites: %w", err)
	}
	defer rows.Close()
	invites := make([]domain.Invite, 0)
	for rows.Next() {
		invite, err := scanInvite(rows)
		if err != nil {
			return nil, fmt.Errorf("scan invite: %w", err)
		}
		invites = append(invites, invite)
	}
	return invites, rows.Err()
}

// RevokeInvite turns a link off. The row is kept so its landing can say it
// was turned off. sql.ErrNoRows when the link is not this event's.
func RevokeInvite(database *sql.DB, eventID, inviteID int64, now time.Time) error {
	result, err := database.Exec(`UPDATE event_invites SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND event_id = ?`,
		formatSQLTime(now), inviteID, eventID)
	if err != nil {
		return fmt.Errorf("revoke invite: %w", err)
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// inviteRow is everything the landing and the join need about one link.
type inviteRow struct {
	id, eventID      int64
	role, lockedMail string
	singleUse        bool
	useCount         int
	expiresAt        string
	revoked          bool
	createdBy        sql.NullInt64
	inviterName      string
	event            domain.InviteEvent
}

func loadInviteByToken(q interface {
	QueryRow(string, ...any) *sql.Row
}, token string) (inviteRow, error) {
	var r inviteRow
	var revokedAt sql.NullString
	var start, end sql.NullString
	err := q.QueryRow(`
		SELECT i.id, i.event_id, i.role, COALESCE(i.locked_email, ''), i.single_use, i.use_count, i.expires_at, i.revoked_at,
			i.created_by_user_id, COALESCE(u.name, ''), e.name, e.start_date, e.end_date
		FROM event_invites i
		JOIN events e ON e.id = i.event_id
		LEFT JOIN users u ON u.id = i.created_by_user_id
		WHERE i.token_hash = ?`, HashInviteToken(token)).Scan(
		&r.id, &r.eventID, &r.role, &r.lockedMail, &r.singleUse, &r.useCount, &r.expiresAt, &revokedAt,
		&r.createdBy, &r.inviterName, &r.event.Name, &start, &end)
	if err != nil {
		return inviteRow{}, err
	}
	r.revoked = revokedAt.Valid
	r.event.ID = r.eventID
	r.event.StartDate = start.String
	r.event.EndDate = end.String
	return r, nil
}

// deadState is the link's own state, before who is asking: "" while live.
func (r inviteRow) deadState(now time.Time) string {
	switch {
	case r.revoked:
		return domain.InviteStateRevoked
	case r.expiresAt <= formatSQLTime(now):
		return domain.InviteStateExpired
	case r.singleUse && r.useCount > 0:
		return domain.InviteStateUsed
	}
	return ""
}

// PreviewInvite answers the landing page for token. user is nil for a
// signed-out visitor. A dead link names nothing about the event.
func PreviewInvite(database *sql.DB, token string, user *domain.User, now time.Time) (domain.InvitePreview, error) {
	preview := domain.InvitePreview{}
	if user != nil {
		preview.SignedInEmail = user.Email
	}
	if !ValidInviteToken(token) {
		preview.State = domain.InviteStateUnknown
		return preview, nil
	}
	r, err := loadInviteByToken(database, token)
	if errors.Is(err, sql.ErrNoRows) {
		preview.State = domain.InviteStateUnknown
		return preview, nil
	}
	if err != nil {
		return domain.InvitePreview{}, fmt.Errorf("load invite: %w", err)
	}
	// A member opening their own event's link is told so whatever the link's
	// state: the event is theirs to see anyway.
	if user != nil {
		role, found, err := GetEventRole(database, r.eventID, user.ID)
		if err != nil {
			return domain.InvitePreview{}, err
		}
		if found {
			event := r.event
			preview.State = domain.InviteStateMember
			preview.Event = &event
			preview.MemberRole = role
			return preview, nil
		}
	}
	if dead := r.deadState(now); dead != "" {
		preview.State = dead
		if dead == domain.InviteStateExpired {
			preview.ExpiresAt = r.expiresAt
		}
		return preview, nil
	}
	if r.lockedMail != "" {
		preview.LockedEmailMasked = MaskEmail(r.lockedMail)
		if user != nil {
			verified, err := emailVerified(database, user.ID)
			if err != nil {
				return domain.InvitePreview{}, err
			}
			if !verified || !strings.EqualFold(user.Email, r.lockedMail) {
				preview.State = domain.InviteStateWrongAccount
				return preview, nil
			}
		}
	}
	event := r.event
	preview.State = domain.InviteStateLive
	preview.Event = &event
	preview.Role = r.role
	preview.InviterName = r.inviterName
	preview.ExpiresAt = r.expiresAt
	return preview, nil
}

// InviteLockMismatch reports whether token names a live link locked to an
// email other than email, or to any email when Google did not verify it — the check that keeps a locked link from creating
// an account for anyone else (Slice 62). An unknown or dead link is no
// mismatch: it admits nobody anyway.
func emailVerified(database *sql.DB, userID int64) (bool, error) {
	var verified bool
	if err := database.QueryRow(`SELECT email_verified FROM users WHERE id = ?`, userID).Scan(&verified); err != nil {
		return false, fmt.Errorf("read email verified: %w", err)
	}
	return verified, nil
}

func InviteLockMismatch(database *sql.DB, token, email string, verified bool, now time.Time) (bool, error) {
	if !ValidInviteToken(token) {
		return false, nil
	}
	r, err := loadInviteByToken(database, token)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("load invite: %w", err)
	}
	return r.deadState(now) == "" && r.lockedMail != "" && (!verified || !strings.EqualFold(r.lockedMail, email)), nil
}

// JoinResult is what a join did: the event, and the state when it did not.
type JoinResult struct {
	EventID int64
	// State is domain.InviteStateLive when the account joined, and otherwise
	// the state the landing should show.
	State string
}

// JoinInvite makes user a member through token. The use is taken by one
// conditional UPDATE that is the transaction's **first** statement: it takes
// the write lock before any read lock, so a second join racing on a once link
// waits on the busy timeout instead of failing, then matches no row. Every
// condition — live, not a member, the lock's email verified and equal — is in
// that one statement. When it takes nothing, the landing's own read says why.
func JoinInvite(database *sql.DB, token string, user domain.User, now time.Time) (JoinResult, error) {
	if !ValidInviteToken(token) {
		return JoinResult{State: domain.InviteStateUnknown}, nil
	}
	tx, err := database.Begin()
	if err != nil {
		return JoinResult{}, fmt.Errorf("begin join: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var inviteID, eventID int64
	var role string
	var createdBy sql.NullInt64
	err = tx.QueryRow(`
		UPDATE event_invites SET use_count = use_count + 1
		WHERE token_hash = ? AND `+liveWhere+`
		  AND (locked_email IS NULL OR (
			locked_email = (SELECT email FROM users WHERE id = ?)
			AND (SELECT email_verified FROM users WHERE id = ?) = 1))
		  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.id = event_invites.event_id AND e.owner_user_id = ?)
		  AND NOT EXISTS (SELECT 1 FROM event_memberships m WHERE m.event_id = event_invites.event_id AND m.user_id = ?)
		RETURNING id, event_id, role, created_by_user_id`,
		HashInviteToken(token), formatSQLTime(now), user.ID, user.ID, user.ID, user.ID).Scan(&inviteID, &eventID, &role, &createdBy)
	if errors.Is(err, sql.ErrNoRows) {
		_ = tx.Rollback()
		preview, err := PreviewInvite(database, token, &user, now)
		if err != nil {
			return JoinResult{}, err
		}
		result := JoinResult{State: preview.State}
		if preview.Event != nil {
			result.EventID = preview.Event.ID
		}
		// Live by the read but refused by the write: it was used up between them.
		if result.State == domain.InviteStateLive {
			result.State = domain.InviteStateUsed
		}
		return result, nil
	}
	if err != nil {
		return JoinResult{}, fmt.Errorf("take invite: %w", err)
	}
	if _, err := tx.Exec(`INSERT INTO event_memberships (event_id, user_id, role, invited_by_user_id) VALUES (?, ?, ?, ?)`,
		eventID, user.ID, role, createdBy); err != nil {
		return JoinResult{}, fmt.Errorf("add member: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return JoinResult{}, fmt.Errorf("commit join: %w", err)
	}
	return JoinResult{EventID: eventID, State: domain.InviteStateLive}, nil
}
