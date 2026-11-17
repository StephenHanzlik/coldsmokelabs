package geo

import "testing"

func TestParseBBox(t *testing.T) {
	b, err := ParseBBox("-105.9, 39.7,-105.7,39.9")
	if err != nil || b != (BBox{West: -105.9, South: 39.7, East: -105.7, North: 39.9}) {
		t.Fatalf("got %+v, %v", b, err)
	}
	for _, bad := range []string{"", "1,2,3", "a,b,c,d", "-105,39,-106,40", "-105,40,-104,39", "-181,0,0,1", "0,-91,1,0", "NaN,0,1,1"} {
		if _, err := ParseBBox(bad); err == nil {
			t.Errorf("%q should be refused", bad)
		}
	}
	if !b.Contains(39.8, -105.8) || b.Contains(40, -105.8) {
		t.Fatal("contains")
	}
}
