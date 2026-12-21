.PHONY: build sync-glyphs sync-legal

# CGO is off so the binary is all Go: with it on, the build machine's C toolchain links
# its own startup code in, and that can need a newer CPU than the server has.
build:
	cd frontend && npm run build
	rm -rf backend/cmd/dist
	cp -r frontend/dist backend/cmd/dist
	cd backend && CGO_ENABLED=0 go build -o patchplanner ./cmd

# The stage plot's glyphs are one description with two renderers — the canvas
# and the PDF. The frontend copy is canonical, because that is where a glyph is
# authored and looked at. A Go test fails while the two differ, so this is how
# the mirror is brought back into line after editing a shape.
sync-glyphs:
	cp frontend/src/lib/stagePlotGlyphs.json backend/internal/service/plotglyph/glyphs.json

# The legal texts are canonical in legal/ (see legal/README.md); the server embeds
# a copy, and a Go test fails while the two differ.
sync-legal:
	rm -f backend/internal/legal/docs/*.md
	find legal -maxdepth 1 -name '*.md' ! -name README.md -exec cp {} backend/internal/legal/docs/ \;
