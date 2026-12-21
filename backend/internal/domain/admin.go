package domain

// AdminUser is one account as the admin console sees it: account data and
// counts only, never the name or content of an event or inventory.
type AdminUser struct {
	ID          int64  `json:"id"`
	Email       string `json:"email"`
	Name        string `json:"name"`
	CreatedAt   string `json:"createdAt"`
	LastLoginAt string `json:"lastLoginAt"`
	IsAdmin     bool   `json:"isAdmin"`
	Status      string `json:"status"`
	Events      int    `json:"events"`
	Inventories int    `json:"inventories"`
	// SharedEvents counts owned events with at least one member;
	// SharedWith counts the distinct people those events are shared with.
	SharedEvents int `json:"sharedEvents"`
	SharedWith   int `json:"sharedWith"`
	// MemberOf counts other people's events this account belongs to.
	MemberOf int `json:"memberOf"`
	Sessions int `json:"sessions"`
}

// SignupEmail is one entry on the sign-up list. AddedBy is the adding
// admin's email, or empty when the server seeded it.
type SignupEmail struct {
	Email   string `json:"email"`
	AddedAt string `json:"addedAt"`
	AddedBy string `json:"addedBy"`
}

// AuditEntry is one row of the audit log. A deleted account keeps its id
// and loses its email, so ActorEmail/SubjectEmail can be empty beside an id.
type AuditEntry struct {
	ID            int64  `json:"id"`
	At            string `json:"at"`
	ActorUserID   *int64 `json:"actorUserId,omitempty"`
	ActorEmail    string `json:"actorEmail"`
	Kind          string `json:"kind"`
	SubjectUserID *int64 `json:"subjectUserId,omitempty"`
	SubjectEmail  string `json:"subjectEmail"`
	IP            string `json:"ip"`
}

// Audit kinds. The sign-in kinds are those an admin filter calls
// "sign-ins"; every other kind is an admin action.
const (
	AuditSignedIn         = "signed_in"
	AuditSignedUp         = "signed_up"
	AuditRefusedSuspended = "refused_suspended"
	AuditRefusedNotListed = "refused_not_listed"
	AuditSuspended        = "suspended"
	AuditReactivated      = "reactivated"
	AuditDeletedAccount   = "deleted_account"
	// AuditDeletedOwnAccount is a person deleting themselves, from the account
	// page or by declining the terms on a new account (Slice 61).
	AuditDeletedOwnAccount = "deleted_own_account"
	AuditOpenedSignup      = "opened_signup"
	AuditClosedSignup      = "closed_signup"
	AuditListAdded         = "list_added"
	AuditListRemoved       = "list_removed"
	AuditListSeeded        = "list_seeded"
)

// Account statuses and sign-up modes.
const (
	StatusActive    = "active"
	StatusSuspended = "suspended"
	SignupOpen      = "open"
	SignupClosed    = "closed"
)
