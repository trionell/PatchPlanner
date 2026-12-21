package domain

import "testing"

func TestMultiLineWidth(t *testing.T) {
	into := func(shape string) OutputCable {
		return OutputCable{FromKind: "device", FromID: 1, ToKind: "stage_multi", ToID: 9, ToPort: 2, Shape: shape}
	}
	from := func(shape string) OutputCable {
		return OutputCable{FromKind: "stage_multi", FromID: 9, FromPort: 2, ToKind: "device", ToID: 1, Shape: shape}
	}
	cases := []struct {
		name   string
		cables []OutputCable
		want   string
	}{
		{"no cable", nil, LineUnset},
		{"a cable on another line", []OutputCable{{ToKind: "stage_multi", ToID: 9, ToPort: 3}}, LineUnset},
		{"a cable on another multi", []OutputCable{{ToKind: "stage_multi", ToID: 8, ToPort: 2, Shape: "stereo"}}, LineUnset},
		{"a plain cable in", []OutputCable{into("")}, LineMono},
		{"a plain cable out", []OutputCable{from("")}, LineMono},
		{"a stereo cable in", []OutputCable{into("stereo")}, LineStereo},
		{"a stereo cable out", []OutputCable{from("stereo")}, LineStereo},
		{"a Y leaving the line", []OutputCable{from("y")}, LineStereo},
		{"a Y leg landing on the line", []OutputCable{into("y")}, LineMono},
	}
	for _, c := range cases {
		if got := MultiLineWidth(c.cables, 9, 2); got != c.want {
			t.Errorf("%s: width %q, want %q", c.name, got, c.want)
		}
	}
}
