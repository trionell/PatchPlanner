package db

import (
	"database/sql"
	"encoding/json"
	"fmt"

	"github.com/trionell/patchplanner/internal/domain"
)

// Connector profiles are stored as JSON (migration 059): read, copied and
// compared whole, never queried into.

func scanProfile(raw sql.NullString) (*domain.ConnectorProfile, error) {
	if !raw.Valid || raw.String == "" {
		return nil, nil
	}
	var p domain.ConnectorProfile
	if err := json.Unmarshal([]byte(raw.String), &p); err != nil {
		return nil, fmt.Errorf("decode profile: %w", err)
	}
	normalizeProfile(&p)
	return &p, nil
}

func profileValue(p *domain.ConnectorProfile) (sql.NullString, error) {
	if p == nil {
		return sql.NullString{}, nil
	}
	normalizeProfile(p)
	raw, err := json.Marshal(p)
	if err != nil {
		return sql.NullString{}, fmt.Errorf("encode profile: %w", err)
	}
	return sql.NullString{String: string(raw), Valid: true}, nil
}

// normalizeProfile makes empty sides empty arrays, so the JSON the client
// compares has one shape.
func normalizeProfile(p *domain.ConnectorProfile) {
	if p.Inputs == nil {
		p.Inputs = []domain.JackRun{}
	}
	if p.Outputs == nil {
		p.Outputs = []domain.JackRun{}
	}
	if p.Links == nil {
		p.Links = []domain.JackRun{}
	}
	if p.Routes == nil {
		p.Routes = []domain.Route{}
	}
}

// ErrInvalidProfile wraps a profile that fails validation, so a handler can
// answer 400 with its reason.
type ErrInvalidProfile struct{ Reason string }

func (e ErrInvalidProfile) Error() string { return "invalid profile: " + e.Reason }

// decodeProfilePatch reads a patch's profile key: JSON null clears it, a
// profile replaces it after validation.
func decodeProfilePatch(raw json.RawMessage) (*domain.ConnectorProfile, error) {
	if string(raw) == "null" {
		return nil, nil
	}
	var p domain.ConnectorProfile
	if err := json.Unmarshal(raw, &p); err != nil {
		return nil, ErrInvalidProfile{Reason: err.Error()}
	}
	if err := p.Validate(); err != nil {
		return nil, ErrInvalidProfile{Reason: err.Error()}
	}
	return &p, nil
}

// The count and connector columns of a placed box are derived from its
// profile whenever one is written, so every port-range check that reads
// them keeps working.

func applyOutputDeviceProfile(d *domain.OutputDevice) {
	if d.Profile == nil {
		return
	}
	p := d.Profile
	d.InputPortCount, d.InputConnectorType = p.PortCount(domain.SideIn), p.FirstConnector(domain.SideIn)
	d.OutputPortCount, d.OutputConnectorType = p.PortCount(domain.SideOut), p.FirstConnector(domain.SideOut)
	d.LinkPortCount, d.LinkConnectorType = p.PortCount(domain.SideLink), p.FirstConnector(domain.SideLink)
}

func applyInputDeviceProfile(d *domain.InputDevice) {
	if d.Profile == nil {
		return
	}
	p := d.Profile
	d.InputPortCount, d.InputConnectorType = p.PortCount(domain.SideIn), p.FirstConnector(domain.SideIn)
	d.OutputPortCount, d.OutputConnectorType = p.PortCount(domain.SideOut), p.FirstConnector(domain.SideOut)
	d.LinkPortCount, d.LinkConnectorType = p.PortCount(domain.SideLink), p.FirstConnector(domain.SideLink)
}

func applyStageboxProfile(sb *domain.Stagebox) {
	if sb.Profile == nil {
		return
	}
	sb.InputCount = sb.Profile.PortCount(domain.SideIn)
	sb.OutputCount = sb.Profile.PortCount(domain.SideOut)
}

// A box stored before profiles reads as the profile the signal walks used
// to guess for it.

func ensureOutputDeviceProfile(d *domain.OutputDevice) {
	if d.Profile == nil {
		p := domain.SynthesizeProfile(domain.ProfileKindDevice, d.InputPortCount, d.InputConnectorType, d.OutputPortCount, d.OutputConnectorType, d.LinkPortCount, d.LinkConnectorType)
		d.Profile = &p
	}
}

func ensureInputDeviceProfile(d *domain.InputDevice) {
	if d.Profile == nil {
		p := domain.SynthesizeProfile(domain.ProfileKindDevice, d.InputPortCount, d.InputConnectorType, d.OutputPortCount, d.OutputConnectorType, d.LinkPortCount, d.LinkConnectorType)
		d.Profile = &p
	}
}

func ensureStageboxProfile(sb *domain.Stagebox) {
	if sb.Profile == nil {
		p := domain.SynthesizeProfile(domain.ProfileKindStagebox, sb.InputCount, "xlr", sb.OutputCount, "xlr", 0, "")
		sb.Profile = &p
	}
}
