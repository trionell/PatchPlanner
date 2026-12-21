package legal

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// The mirror under docs/ must equal legal/ at the repository root, file for
// file. Run `make sync-legal` when this fails.
func TestMirrorMatchesLegalDirectory(t *testing.T) {
	canonical := filepath.Join("..", "..", "..", "legal")
	entries, err := os.ReadDir(canonical)
	if err != nil {
		t.Fatalf("read legal/: %v", err)
	}
	seen := map[string]bool{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".md") || e.Name() == "README.md" {
			continue
		}
		seen[e.Name()] = true
		want, err := os.ReadFile(filepath.Join(canonical, e.Name()))
		if err != nil {
			t.Fatal(err)
		}
		got, err := docsFS.ReadFile("docs/" + e.Name())
		if err != nil {
			t.Errorf("%s is in legal/ but not in the server's copy: run make sync-legal", e.Name())
			continue
		}
		if !bytes.Equal(got, want) {
			t.Errorf("%s differs from legal/: run make sync-legal", e.Name())
		}
	}
	mirrored, err := docsFS.ReadDir("docs")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range mirrored {
		if !seen[e.Name()] {
			t.Errorf("docs/%s is not in legal/: run make sync-legal", e.Name())
		}
	}
}

func TestLoadRealDocuments(t *testing.T) {
	docs, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if got := docs[Terms].Title; got != "Terms of Service" {
		t.Errorf("terms title = %q", got)
	}
	if got := docs[Privacy].Title; got != "Privacy Policy" {
		t.Errorf("privacy title = %q", got)
	}
	for name, d := range docs {
		if d.Version < 1 || d.Effective.IsZero() {
			t.Errorf("%s: version %d effective %v", name, d.Version, d.Effective)
		}
		if strings.Contains(d.Body, "<!--") || strings.Contains(d.Body, "**Version") {
			t.Errorf("%s: body keeps the comment or the version line", name)
		}
	}
}

const sample = `<!-- a note to self -->
# Terms of Service

**Version 2 · Effective 2027-02-01**

Body text.
`

const sampleChanges = `## Version 1

- Old.

## Version 2

- Accounts may own at most 200 events.
- We give 60 days' notice,
  not 30.
`

func TestParse(t *testing.T) {
	d, err := Parse(Terms, sample, sampleChanges)
	if err != nil {
		t.Fatal(err)
	}
	if d.Version != 2 || d.Effective.Format("2006-01-02") != "2027-02-01" || d.Body != "Body text." {
		t.Fatalf("parsed %+v", d)
	}
	want := []string{"Accounts may own at most 200 events.", "We give 60 days' notice, not 30."}
	if strings.Join(d.Changes, "|") != strings.Join(want, "|") {
		t.Errorf("changes = %q", d.Changes)
	}
}

func TestParseRefusesAMissingVersionLine(t *testing.T) {
	if _, err := Parse(Terms, "# Terms\n\nVersion 2, effective soon\n", ""); err == nil {
		t.Fatal("parsed a document without a version line")
	}
	if _, err := Parse(Terms, "**Version 1 · Effective 2026-12-21**\n", ""); err == nil {
		t.Fatal("parsed a document without a title")
	}
}

func TestInForce(t *testing.T) {
	d, err := Parse(Terms, sample, "")
	if err != nil {
		t.Fatal(err)
	}
	if got := d.InForce(time.Date(2027, 1, 31, 23, 59, 0, 0, time.UTC)); got != 1 {
		t.Errorf("the day before: in force %d, want 1", got)
	}
	if got := d.InForce(time.Date(2027, 2, 1, 0, 0, 0, 0, time.UTC)); got != 2 {
		t.Errorf("on the day: in force %d, want 2", got)
	}
}
