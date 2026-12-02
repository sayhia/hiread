package services

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestFontRedirectPolicyRejectsNonHTTPS(t *testing.T) {
	for _, tc := range []struct {
		name    string
		url     string
		wantErr bool
	}{
		{"http redirect rejected", "http://example.invalid/f.woff2", true},
		{"https redirect allowed", "https://example.com/f.woff2", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req, err := http.NewRequest(http.MethodGet, tc.url, nil)
			if err != nil {
				t.Fatalf("request: %v", err)
			}
			got := fontRedirectPolicy(req, nil)
			if (got != nil) != tc.wantErr {
				t.Fatalf("policy(%s) = %v, wantErr=%v", tc.url, got, tc.wantErr)
			}
		})
	}
}

func TestFontClientRejectsRedirectDowngrade(t *testing.T) {
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://example.invalid/f.woff2", http.StatusFound)
	}))
	defer target.Close()

	client := &http.Client{Timeout: 5 * time.Second}
	client.CheckRedirect = fontRedirectPolicy
	req, err := http.NewRequest(http.MethodGet, target.URL, nil)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	resp, err := client.Do(req)
	if resp != nil {
		defer resp.Body.Close()
	}
	if err == nil {
		t.Fatal("client followed a non-HTTPS redirect")
	}
}
