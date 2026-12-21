package service

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"runtime"
	"strings"
	"testing"
)

// zipBomb builds a small archive with one sheet part that unpacks to size
// bytes. It is built here rather than committed: the bytes never exist on
// disk, and the size is visible in the test that uses it.
func zipBomb(t *testing.T, size int64) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	part, err := zw.Create("xl/worksheets/sheet1.xml")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.CopyN(part, zeroReader{}, size); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

type zeroReader struct{}

func (zeroReader) Read(p []byte) (int, error) {
	clear(p)
	return len(p), nil
}

func TestImportRefusesAWorkbookThatUnpacksTooLarge(t *testing.T) {
	bomb := zipBomb(t, 1<<30)
	if len(bomb) > 2<<20 {
		t.Fatalf("the test archive is %d bytes; it must fit under the upload limit to mean anything", len(bomb))
	}

	var before, after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)

	_, err := InventoryService{}.Import(1, "prices.xlsx", bytes.NewReader(bomb))

	runtime.ReadMemStats(&after)

	var validation ImportValidationError
	if !errors.As(err, &validation) {
		t.Fatalf("err = %v, want an ImportValidationError", err)
	}
	if !strings.Contains(validation.Error(), "too large") {
		t.Errorf("message = %q, want it to say the file is too large", validation.Error())
	}
	if grown := after.TotalAlloc - before.TotalAlloc; grown > 64<<20 {
		t.Errorf("allocated %d MiB refusing the file; it must be refused before unpacking", grown>>20)
	}
}
