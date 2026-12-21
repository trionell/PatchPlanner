package db

import (
	"database/sql"
	"errors"
	"fmt"

	"github.com/trionell/patchplanner/internal/domain"
)

// AcceptTerms records one answer to the accept step. Earlier rows are kept.
func AcceptTerms(database *sql.DB, userID int64, termsVersion, privacyVersion int) error {
	if _, err := database.Exec(`INSERT INTO terms_acceptances (user_id, terms_version, privacy_version) VALUES (?, ?, ?)`,
		userID, termsVersion, privacyVersion); err != nil {
		return fmt.Errorf("accept terms: %w", err)
	}
	return nil
}

// LatestAcceptance returns nil when the account has never accepted.
func LatestAcceptance(database *sql.DB, userID int64) (*domain.Acceptance, error) {
	var a domain.Acceptance
	err := database.QueryRow(`SELECT terms_version, privacy_version, accepted_at FROM terms_acceptances
		WHERE user_id = ? ORDER BY id DESC LIMIT 1`, userID).Scan(&a.TermsVersion, &a.PrivacyVersion, &a.AcceptedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("latest acceptance: %w", err)
	}
	return &a, nil
}

// ListAcceptances returns every acceptance, oldest first, for the export.
func ListAcceptances(database *sql.DB, userID int64) ([]domain.Acceptance, error) {
	rows, err := database.Query(`SELECT terms_version, privacy_version, accepted_at FROM terms_acceptances
		WHERE user_id = ? ORDER BY id`, userID)
	if err != nil {
		return nil, fmt.Errorf("list acceptances: %w", err)
	}
	defer rows.Close()
	out := make([]domain.Acceptance, 0)
	for rows.Next() {
		var a domain.Acceptance
		if err := rows.Scan(&a.TermsVersion, &a.PrivacyVersion, &a.AcceptedAt); err != nil {
			return nil, fmt.Errorf("scan acceptance: %w", err)
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// NeedsAcceptance is the gate's test: no acceptance, or one older than the
// versions in force.
func NeedsAcceptance(a *domain.Acceptance, termsInForce, privacyInForce int) bool {
	if a == nil {
		return termsInForce > 0 || privacyInForce > 0
	}
	return a.TermsVersion < termsInForce || a.PrivacyVersion < privacyInForce
}
