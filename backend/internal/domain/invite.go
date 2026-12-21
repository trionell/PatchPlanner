package domain

// The states a link's landing page answers with (Slice 62).
const (
	InviteStateLive         = "live"
	InviteStateMember       = "member"
	InviteStateExpired      = "expired"
	InviteStateRevoked      = "revoked"
	InviteStateUsed         = "used"
	InviteStateUnknown      = "unknown"
	InviteStateWrongAccount = "wrong_account"
)

// Invite is one live link as the Sharing drawer lists it. It never carries
// the token: only a hash is stored, so the address exists only in the
// response that made it.
type Invite struct {
	ID          int64  `json:"id"`
	Role        string `json:"role"`
	LockedEmail string `json:"lockedEmail,omitempty"`
	SingleUse   bool   `json:"singleUse"`
	UseCount    int    `json:"useCount"`
	ExpiresAt   string `json:"expiresAt"`
	// CreatedBy is nil once the maker's account is deleted.
	CreatedByUserID *int64 `json:"createdBy,omitempty"`
	CreatedByName   string `json:"createdByName,omitempty"`
	CreatedAt       string `json:"createdAt"`
}

// InviteCreated is the one response that carries the link.
type InviteCreated struct {
	Invite
	URL string `json:"url"`
}

// InvitePreview is what the landing page shows for a token. The event and the
// inviter are present only while the link still opens it (live, or a member
// opening their own event's link): a dead link says nothing about the event.
type InvitePreview struct {
	State             string       `json:"state"`
	Event             *InviteEvent `json:"event,omitempty"`
	Role              string       `json:"role,omitempty"`
	InviterName       string       `json:"inviterName,omitempty"`
	ExpiresAt         string       `json:"expiresAt,omitempty"`
	LockedEmailMasked string       `json:"lockedEmailMasked,omitempty"`
	MemberRole        string       `json:"memberRole,omitempty"`
	SignedInEmail     string       `json:"signedInEmail,omitempty"`
}

// InviteEvent is the little of an event a link's landing may show.
type InviteEvent struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	StartDate string `json:"startDate,omitempty"`
	EndDate   string `json:"endDate,omitempty"`
}
