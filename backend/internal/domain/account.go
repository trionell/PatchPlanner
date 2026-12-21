package domain

// Acceptance is one answer to the accept step: both documents' versions and
// when.
type Acceptance struct {
	TermsVersion   int    `json:"termsVersion"`
	PrivacyVersion int    `json:"privacyVersion"`
	AcceptedAt     string `json:"acceptedAt"`
}

// AccountSummary is what /account shows a person about their own account,
// and what the delete confirm names.
type AccountSummary struct {
	User        User        `json:"user"`
	Acceptance  *Acceptance `json:"acceptance"`
	Events      int         `json:"events"`
	Inventories int         `json:"inventories"`
	// SharedWith counts the distinct people the shared events are shared with.
	SharedWith   int           `json:"sharedWith"`
	MemberOf     int           `json:"memberOf"`
	SharedEvents []SharedEvent `json:"sharedEvents"`
	// CanDelete is false for an admin: no admin acts on an admin, self included.
	CanDelete bool `json:"canDelete"`
}

// SharedEvent is an owned event with members, named in the delete confirm
// because deleting it takes their access too.
type SharedEvent struct {
	ID        int64          `json:"id"`
	Name      string         `json:"name"`
	StartDate string         `json:"startDate"`
	Members   []SharedMember `json:"members"`
}

type SharedMember struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Role  string `json:"role"`
}
