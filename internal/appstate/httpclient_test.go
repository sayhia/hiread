package appstate

import (
	"net/http"
	"testing"
	"time"
)

func TestBuildClientClampsTimeout(t *testing.T) {
	for _, tc := range []struct {
		in   int64
		want time.Duration
	}{
		{0, 5 * time.Second},
		{4, 5 * time.Second},
		{5, 5 * time.Second},
		{30, 30 * time.Second},
		{300, 300 * time.Second},
		{301, 300 * time.Second},
		{1 << 20, 300 * time.Second},
	} {
		if got := BuildClient(tc.in, "none").Timeout; got != tc.want {
			t.Errorf("BuildClient(%d).Timeout = %v, want %v", tc.in, got, tc.want)
		}
	}
}

func TestBuildClientProxyModes(t *testing.T) {
	transportOf := func(c *http.Client) *http.Transport {
		t.Helper()
		ua, ok := c.Transport.(*uaTransport)
		if !ok {
			t.Fatalf("transport = %T, want *uaTransport", c.Transport)
		}
		tr, ok := ua.base.(*http.Transport)
		if !ok {
			t.Fatalf("base transport = %T, want *http.Transport", ua.base)
		}
		return tr
	}

	// "none" must leave the transport without a proxy function, so a user who
	// turns the proxy off is not silently routed through HTTP(S)_PROXY.
	if p := transportOf(BuildClient(30, "none")).Proxy; p != nil {
		t.Error(`proxy "none" still has a Proxy func`)
	}

	// An explicit, valid proxy URL must be used verbatim.
	explicit := transportOf(BuildClient(30, "http://127.0.0.1:8080"))
	if explicit.Proxy == nil {
		t.Fatal("explicit proxy URL did not install a Proxy func")
	}
	req, err := http.NewRequest(http.MethodGet, "https://example.com", nil)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	u, err := explicit.Proxy(req)
	if err != nil || u == nil || u.Host != "127.0.0.1:8080" {
		t.Fatalf("explicit proxy = %v, %v", u, err)
	}

	// A malformed proxy value must fall back to the system proxy rather than
	// leaving the transport with no proxy at all.
	if p := transportOf(BuildClient(30, "http://")).Proxy; p == nil {
		t.Error("invalid proxy URL left Proxy nil instead of falling back")
	}
}

func TestUATransportFillsHeadersWithoutMutatingRequest(t *testing.T) {
	base := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if got := r.Header.Get("User-Agent"); got != UserAgent {
			t.Errorf("User-Agent = %q, want %q", got, UserAgent)
		}
		if got := r.Header.Get("Accept-Language"); got != AcceptLanguage {
			t.Errorf("Accept-Language = %q, want %q", got, AcceptLanguage)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: http.NoBody}, nil
	})
	req, err := http.NewRequest(http.MethodGet, "https://example.com", nil)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	if _, err := (&uaTransport{base: base}).RoundTrip(req); err != nil {
		t.Fatalf("RoundTrip: %v", err)
	}
	// The RoundTripper contract forbids mutating the caller's request; a
	// transport that did would leak headers into the caller's retries.
	if got := req.Header.Get("User-Agent"); got != "" {
		t.Errorf("original request mutated: User-Agent = %q", got)
	}
	if got := req.Header.Get("Accept-Language"); got != "" {
		t.Errorf("original request mutated: Accept-Language = %q", got)
	}
}

func TestUATransportKeepsCallerUserAgent(t *testing.T) {
	base := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if got := r.Header.Get("User-Agent"); got != "custom-agent" {
			t.Errorf("User-Agent = %q, want caller value", got)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: http.NoBody}, nil
	})
	req, err := http.NewRequest(http.MethodGet, "https://example.com", nil)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	req.Header.Set("User-Agent", "custom-agent")
	if _, err := (&uaTransport{base: base}).RoundTrip(req); err != nil {
		t.Fatalf("RoundTrip: %v", err)
	}
}

func TestDefaultClientMatchesBuiltClient(t *testing.T) {
	// The pre-settings client must carry the same UA transport as the one
	// settings installs later, otherwise the first requests of a session look
	// different to the server.
	for _, name := range []string{"default", "built"} {
		c := defaultClient()
		if name == "built" {
			c = BuildClient(30, "system")
		}
		if _, ok := c.Transport.(*uaTransport); !ok {
			t.Errorf("%s client transport = %T, want *uaTransport", name, c.Transport)
		}
		if c.Timeout != 30*time.Second {
			t.Errorf("%s client timeout = %v, want 30s", name, c.Timeout)
		}
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
