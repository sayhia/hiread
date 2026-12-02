package fonts

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAssetMiddlewareDoesNotMarkFontsImmutable(t *testing.T) {
	dir := t.TempDir()
	fontsDir := filepath.Join(dir, "fonts")
	if err := os.MkdirAll(fontsDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(fontsDir, "face.woff2"), []byte("wOF2"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	h := AssetMiddleware(dir)(http.NotFoundHandler())
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/userfonts/face.woff2", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	cc := rec.Header().Get("Cache-Control")
	if cc == "" || strings.Contains(strings.ToLower(cc), "immutable") {
		t.Fatalf("font still hard-cached after in-place updates: %q", cc)
	}
	if got := rec.Header().Get("Content-Type"); got != "font/woff2" {
		t.Errorf("content-type = %q, want font/woff2", got)
	}
}
