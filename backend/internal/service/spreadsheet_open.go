package service

import (
	"bytes"
	"strings"

	"github.com/xuri/excelize/v2"
)

// maxUnzippedSpreadsheet bounds how large an .xlsx may be once unpacked.
// excelize's own default is 16 GiB, so a 1 MiB upload that unpacks to
// gigabytes would be read into memory; a real price list unpacks to well
// under a megabyte.
const maxUnzippedSpreadsheet = 64 << 20

// openSpreadsheet is the only way this package opens a workbook. Every
// workbook it opens was uploaded by a user at some point, including the
// stored source of a price-list export.
func openSpreadsheet(data []byte) (*excelize.File, error) {
	return excelize.OpenReader(bytes.NewReader(data), excelize.Options{UnzipSizeLimit: maxUnzippedSpreadsheet})
}

// isUnzipSizeLimit reports whether err is excelize refusing a workbook for
// its unpacked size. excelize returns it as a plain formatted error, so the
// message is all there is to match.
func isUnzipSizeLimit(err error) bool {
	return err != nil && strings.Contains(err.Error(), "unzip size exceeds")
}
