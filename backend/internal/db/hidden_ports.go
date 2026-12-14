package db

import (
	"database/sql"
	"fmt"

	"github.com/trionell/patchplanner/internal/domain"
)

// ListHiddenPorts returns every jack hidden on an event's two flow graphs.
func ListHiddenPorts(db *sql.DB, eventID int64) ([]domain.HiddenPort, error) {
	rows, err := db.Query(`SELECT graph, kind, ref_id, side, port FROM hidden_flow_ports WHERE event_id = ? ORDER BY graph, kind, ref_id, side, port`, eventID)
	if err != nil {
		return nil, fmt.Errorf("list hidden ports: %w", err)
	}
	defer rows.Close()
	ports := make([]domain.HiddenPort, 0)
	for rows.Next() {
		var port domain.HiddenPort
		if err := rows.Scan(&port.Graph, &port.Kind, &port.RefID, &port.Side, &port.Port); err != nil {
			return nil, fmt.Errorf("scan hidden port: %w", err)
		}
		ports = append(ports, port)
	}
	return ports, rows.Err()
}

// SetPortsHidden hides or shows the given jacks. A jack with a cable is skipped
// when hiding, in the statement that writes the mark, so a cable made a moment
// ago by somebody else cannot be missed.
func SetPortsHidden(db *sql.DB, eventID int64, ports []domain.HiddenPort, hidden bool) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("set hidden ports: %w", err)
	}
	defer tx.Rollback()
	for _, port := range ports {
		if !hidden {
			if err := clearHiddenPort(tx, port); err != nil {
				return err
			}
			continue
		}
		cables := "input_cables"
		if port.Graph == domain.GraphOutput {
			cables = "output_cables"
		}
		fromKind := port.Kind
		if port.Side == domain.PortLink {
			fromKind = "device_link"
		}
		_, err := tx.Exec(`INSERT OR IGNORE INTO hidden_flow_ports (event_id, graph, kind, ref_id, side, port)
			SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM `+cables+` WHERE
				(? AND from_kind = ? AND from_id = ? AND from_port = ?) OR (? AND to_kind = ? AND to_id = ? AND to_port = ?))`,
			eventID, port.Graph, port.Kind, port.RefID, port.Side, port.Port,
			port.Side != domain.PortIn, fromKind, port.RefID, port.Port,
			port.Side == domain.PortIn || port.Side == domain.PortBoth, port.Kind, port.RefID, port.Port)
		if err != nil {
			return fmt.Errorf("hide port: %w", err)
		}
	}
	return tx.Commit()
}

func clearHiddenPort(tx *sql.Tx, port domain.HiddenPort) error {
	_, err := tx.Exec(`DELETE FROM hidden_flow_ports WHERE graph = ? AND kind = ? AND ref_id = ? AND side = ? AND port = ?`,
		port.Graph, port.Kind, port.RefID, port.Side, port.Port)
	if err != nil {
		return fmt.Errorf("show port: %w", err)
	}
	return nil
}

// showCabledPorts clears the marks at a new cable's two ends, so a jack that was
// hidden stays in view when the cable is removed again.
func showCabledPorts(tx *sql.Tx, graph, fromKind string, fromID int64, fromPort int, toKind string, toID int64, toPort int) error {
	from := domain.HiddenPort{Graph: graph, Kind: fromKind, RefID: fromID, Side: domain.PortBoth, Port: fromPort}
	switch fromKind {
	case "device":
		from.Side = domain.PortOut
	case "device_link":
		from.Kind, from.Side = "device", domain.PortLink
	}
	to := domain.HiddenPort{Graph: graph, Kind: toKind, RefID: toID, Side: domain.PortBoth, Port: toPort}
	if toKind == "device" {
		to.Side = domain.PortIn
	}
	if err := clearHiddenPort(tx, from); err != nil {
		return err
	}
	return clearHiddenPort(tx, to)
}

// clearHiddenPortsOf forgets a deleted box's marks: SQLite can give its id to
// the next box made.
func clearHiddenPortsOf(tx *sql.Tx, graph, kind string, id int64) error {
	if _, err := tx.Exec(`DELETE FROM hidden_flow_ports WHERE graph = ? AND kind = ? AND ref_id = ?`, graph, kind, id); err != nil {
		return fmt.Errorf("clear hidden ports of %s %d: %w", kind, id, err)
	}
	return nil
}
