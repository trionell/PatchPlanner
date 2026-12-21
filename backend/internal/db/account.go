package db

import (
	"database/sql"
	"fmt"

	"github.com/trionell/patchplanner/internal/domain"
)

// GetAccountSummary is the account page's and the delete confirm's view of
// a person's own account. Unlike the admin's counts it names the shared
// events and their members: the reader owns them and already sees them.
func GetAccountSummary(database *sql.DB, user domain.User) (domain.AccountSummary, error) {
	s := domain.AccountSummary{User: user, CanDelete: !user.IsAdmin, SharedEvents: []domain.SharedEvent{}}
	acceptance, err := LatestAcceptance(database, user.ID)
	if err != nil {
		return s, err
	}
	s.Acceptance = acceptance
	err = database.QueryRow(`SELECT
			(SELECT COUNT(*) FROM events WHERE owner_user_id = ?),
			(SELECT COUNT(*) FROM inventories WHERE owner_user_id = ?),
			(SELECT COUNT(DISTINCT m.user_id) FROM events e JOIN event_memberships m ON m.event_id = e.id WHERE e.owner_user_id = ?),
			(SELECT COUNT(*) FROM event_memberships WHERE user_id = ?)`,
		user.ID, user.ID, user.ID, user.ID).Scan(&s.Events, &s.Inventories, &s.SharedWith, &s.MemberOf)
	if err != nil {
		return s, fmt.Errorf("account counts: %w", err)
	}

	rows, err := database.Query(`
		SELECT e.id, e.name, COALESCE(e.start_date, ''), u.name, u.email, m.role
		FROM events e
		JOIN event_memberships m ON m.event_id = e.id
		JOIN users u ON u.id = m.user_id
		WHERE e.owner_user_id = ?
		ORDER BY COALESCE(e.start_date, '') = '', e.start_date, e.id,
			CASE m.role WHEN 'contributor' THEN 1 ELSE 2 END, u.name COLLATE NOCASE, u.email`, user.ID)
	if err != nil {
		return s, fmt.Errorf("shared events: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var name, start string
		var member domain.SharedMember
		if err := rows.Scan(&id, &name, &start, &member.Name, &member.Email, &member.Role); err != nil {
			return s, fmt.Errorf("scan shared event: %w", err)
		}
		if n := len(s.SharedEvents); n == 0 || s.SharedEvents[n-1].ID != id {
			s.SharedEvents = append(s.SharedEvents, domain.SharedEvent{ID: id, Name: name, StartDate: start})
		}
		last := &s.SharedEvents[len(s.SharedEvents)-1]
		last.Members = append(last.Members, member)
	}
	return s, rows.Err()
}

// DeletedOnDecline says whether declining the terms deletes the account: one
// that never accepted, is not an admin, and owns and belongs to nothing. That
// is a new account, or one from before Slice 61 with nothing in it; any other
// account is kept for its owner to come back to.
func DeletedOnDecline(database *sql.DB, user domain.User) (bool, error) {
	if user.IsAdmin {
		return false, nil
	}
	var held int
	err := database.QueryRow(`SELECT
			(SELECT COUNT(*) FROM terms_acceptances WHERE user_id = ?) +
			(SELECT COUNT(*) FROM events WHERE owner_user_id = ?) +
			(SELECT COUNT(*) FROM inventories WHERE owner_user_id = ?) +
			(SELECT COUNT(*) FROM event_memberships WHERE user_id = ?)`,
		user.ID, user.ID, user.ID, user.ID).Scan(&held)
	if err != nil {
		return false, fmt.Errorf("check decline: %w", err)
	}
	return held == 0, nil
}
