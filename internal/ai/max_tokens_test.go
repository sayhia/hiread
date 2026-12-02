package ai

import "testing"

func TestClampMaxTokens(t *testing.T) {
	for _, tc := range []struct {
		in   int
		want int
	}{
		{0, minMaxTokens},
		{255, minMaxTokens},
		{256, 256},
		{1024, 1024},
		{4096, 4096},
		{8192, 8192},
		{32768, 32768},
		{32769, maxMaxTokens},
		{1 << 20, maxMaxTokens},
	} {
		if got := clampMaxTokens(tc.in); got != tc.want {
			t.Errorf("clampMaxTokens(%d) = %d, want %d", tc.in, got, tc.want)
		}
	}
}
