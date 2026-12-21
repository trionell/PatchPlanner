// Package legal serves the terms of service and the privacy policy. The files
// under legal/ at the repository root are canonical; docs/ is a mirror that
// `make sync-legal` refreshes, because go:embed cannot reach outside the
// module. legal_test.go fails while the two differ.
package legal

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"regexp"
	"strconv"
	"strings"
	"time"
)

//go:embed docs
var docsFS embed.FS

// The two documents, by the name the API and the client use.
const (
	Terms   = "terms"
	Privacy = "privacy"
)

var fileNames = map[string]string{
	Terms:   "terms-of-service",
	Privacy: "privacy-policy",
}

// Document is one parsed text. Body is the markdown after the version line,
// comments removed. Changes is the change note for Version, if one exists.
type Document struct {
	Name      string
	Title     string
	Version   int
	Effective time.Time
	Body      string
	Changes   []string
}

// InForce is the version a person must have accepted on day now: this one
// from its effective date, the one before it until then. A version deployed
// ahead of its date is served and can be accepted, but stops nobody.
func (d Document) InForce(now time.Time) int {
	if now.UTC().Before(d.Effective) {
		return d.Version - 1
	}
	return d.Version
}

var (
	comment     = regexp.MustCompile(`(?s)<!--.*?-->`)
	versionLine = regexp.MustCompile(`^\*\*Version (\d+) · Effective (\d{4}-\d{2}-\d{2})\*\*$`)
)

// Parse reads one document and its optional change note. It refuses a text
// without a title or a readable version line, so a malformed edit fails the
// test suite and the server's start rather than serving version 0.
func Parse(name, text, changes string) (Document, error) {
	doc := Document{Name: name}
	lines := strings.Split(strings.TrimSpace(comment.ReplaceAllString(text, "")), "\n")
	i := 0
	for ; i < len(lines) && strings.TrimSpace(lines[i]) == ""; i++ {
	}
	if i == len(lines) || !strings.HasPrefix(lines[i], "# ") {
		return doc, fmt.Errorf("%s: the first line is not a '# ' title", name)
	}
	doc.Title = strings.TrimSpace(strings.TrimPrefix(lines[i], "# "))
	for i++; i < len(lines) && strings.TrimSpace(lines[i]) == ""; i++ {
	}
	if i == len(lines) {
		return doc, fmt.Errorf("%s: no version line", name)
	}
	m := versionLine.FindStringSubmatch(strings.TrimSpace(lines[i]))
	if m == nil {
		return doc, fmt.Errorf("%s: %q is not a version line like **Version 1 · Effective 2026-12-21**", name, lines[i])
	}
	doc.Version, _ = strconv.Atoi(m[1])
	effective, err := time.Parse("2006-01-02", m[2])
	if err != nil {
		return doc, fmt.Errorf("%s: effective date: %w", name, err)
	}
	doc.Effective = effective
	doc.Body = strings.TrimSpace(strings.Join(lines[i+1:], "\n"))
	doc.Changes = changeNote(changes, doc.Version)
	return doc, nil
}

// changeNote returns the "- " items under "## Version N".
func changeNote(text string, version int) []string {
	heading := fmt.Sprintf("## Version %d", version)
	var items []string
	in := false
	for _, line := range strings.Split(comment.ReplaceAllString(text, ""), "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "## ") {
			in = trimmed == heading
			continue
		}
		if !in {
			continue
		}
		switch {
		case strings.HasPrefix(trimmed, "- "):
			items = append(items, strings.TrimPrefix(trimmed, "- "))
		case trimmed != "" && len(items) > 0:
			// A wrapped item continues on an indented line.
			items[len(items)-1] += " " + trimmed
		}
	}
	return items
}

// Load parses both embedded documents.
func Load() (map[string]Document, error) {
	return load(docsFS)
}

func load(fsys fs.FS) (map[string]Document, error) {
	out := make(map[string]Document, len(fileNames))
	for name, file := range fileNames {
		text, err := fs.ReadFile(fsys, "docs/"+file+".md")
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", file, err)
		}
		changes, err := fs.ReadFile(fsys, "docs/"+file+".changes.md")
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return nil, fmt.Errorf("read %s changes: %w", file, err)
		}
		doc, err := Parse(name, string(text), string(changes))
		if err != nil {
			return nil, err
		}
		out[name] = doc
	}
	return out, nil
}

// Set is the loaded pair, the form the API and the gate hold.
type Set struct {
	Terms   Document
	Privacy Document
}

// MustLoad is for the server's start: a text that does not parse is a
// deploy error, not a request error.
func MustLoad() Set {
	docs, err := Load()
	if err != nil {
		panic(err)
	}
	return Set{Terms: docs[Terms], Privacy: docs[Privacy]}
}

// Get returns a document by its API name.
func (s Set) Get(name string) (Document, bool) {
	switch name {
	case Terms:
		return s.Terms, true
	case Privacy:
		return s.Privacy, true
	}
	return Document{}, false
}

// InForce returns the terms and privacy versions an account must have
// accepted on day now.
func (s Set) InForce(now time.Time) (terms, privacy int) {
	return s.Terms.InForce(now), s.Privacy.InForce(now)
}
