// App identity and update check.
//
// Hiread has no packaged update channel yet, so the honest middle ground is a
// real CHECK: ask the repository's release feed whether a newer version
// exists and point the user at the release page. The fetch goes through the
// app HTTP client (proxy settings apply) on the Go side — no CORS, no tokens.
// When a packaged updater lands this file grows the download/install half.

package services

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"

	"hiread/internal/apperr"
	"hiread/internal/appstate"
	"hiread/internal/db"
)

// appVersion is the running build's version. The release workflow overwrites
// this string before compiling; keep the default in sync with Info.plist.
var appVersion = "0.1.0"

// releaseAPI is the GitHub "latest release" endpoint for the app repository.
const releaseAPI = "https://api.github.com/repos/sayhia/hiread/releases/latest"

// AppInfo identifies this build — the About pane's version line and the
// "copy diagnostics" affordance (version + platform for bug reports).
type AppInfo struct {
	Version string `json:"version"`
	OS      string `json:"os"`
	Arch    string `json:"arch"`
}

// AppInfo returns the running build's identity.
func (s *SystemService) AppInfo() (*AppInfo, error) {
	return &AppInfo{Version: appVersion, OS: runtime.GOOS, Arch: runtime.GOARCH}, nil
}

// UpdateInfo is the result of an update check.
type UpdateInfo struct {
	Current    string `json:"current"`
	Latest     string `json:"latest"`
	ReleaseURL string `json:"releaseUrl"`
	HasUpdate  bool   `json:"hasUpdate"`
}

// CheckForUpdate asks the repository's release feed for the newest published
// version. A repository with no releases yet reports up-to-date rather than
// erroring — that is the normal state until the first packaged release.
func (s *SystemService) CheckForUpdate() (*UpdateInfo, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, releaseAPI, nil)
	if err != nil {
		return nil, apperr.Wrap("network", err)
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := s.app.HTTP().Do(req)
	if err != nil {
		return nil, apperr.Wrap("network", err)
	}
	defer resp.Body.Close()

	info := &UpdateInfo{Current: appVersion, Latest: appVersion}
	if resp.StatusCode == http.StatusNotFound {
		return info, nil // no releases published yet
	}
	if resp.StatusCode != http.StatusOK {
		return nil, apperr.Codef("network", "HTTP %d", resp.StatusCode)
	}
	var rel struct {
		TagName string `json:"tag_name"`
		HTMLURL string `json:"html_url"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&rel); err != nil {
		return nil, apperr.Wrap("network", err)
	}
	latest := strings.TrimPrefix(strings.TrimSpace(rel.TagName), "v")
	if latest == "" {
		return info, nil
	}
	info.Latest = latest
	info.ReleaseURL = rel.HTMLURL
	info.HasUpdate = versionLess(appVersion, latest)
	return info, nil
}

// versionLess reports whether a < b for dotted versions ("0.1.0" < "0.2.0").
// Segments compare numerically when both parse, as strings otherwise; a
// missing segment counts as zero ("1.2" == "1.2.0").
func versionLess(a, b string) bool {
	as, bs := strings.Split(a, "."), strings.Split(b, ".")
	n := max(len(as), len(bs))
	for i := 0; i < n; i++ {
		av, bv := "0", "0"
		if i < len(as) {
			av = as[i]
		}
		if i < len(bs) {
			bv = bs[i]
		}
		an, aerr := strconv.Atoi(av)
		bn, berr := strconv.Atoi(bv)
		if aerr == nil && berr == nil {
			if an != bn {
				return an < bn
			}
			continue
		}
		if av != bv {
			return av < bv
		}
	}
	return false
}

// InitUpdater wires the Wails in-app updater to this repository's GitHub
// Releases. Called once from main.go after application.New.
//
// v3.0.0 does not render the updater's own window yet ("Not yet wired in v1"),
// so the About pane drives the flow — Check, DownloadAndInstall, Restart — and
// shows progress from the wails:updater:* events itself.
func InitUpdater(state *appstate.State) error {
	app := application.Get()
	if app == nil {
		return apperr.Code("updaterUnavailable")
	}
	provider, err := github.New(github.Config{
		Repository: "sayhia/hiread",
		// The release workflow publishes SHA256SUMS.txt, so the download is
		// verified against it while streaming.
		ChecksumAsset: "SHA256SUMS.txt",
		// The default matcher looks for "darwin"/"arm64" in the asset name, but
		// this repo publishes Hiread-<ver>-macOS-AppleSilicon / -macOS-Intel,
		// so the default never finds a macOS build. Match our own naming.
		AssetMatcher: assetMatcher,
	})
	if err != nil {
		return apperr.Wrap("updater", err)
	}
	if err := app.Updater.Init(updater.Config{
		CurrentVersion: appVersion,
		Providers:      []updater.Provider{provider},
	}); err != nil {
		return err
	}
	go autoUpdateLoop(app, state)
	return nil
}

// autoUpdateLoop checks shortly after launch and then every six hours, and
// downloads in the background when the user allows it. It never restarts on
// its own: a reading session must not be interrupted, so the About pane offers
// the restart.
func autoUpdateLoop(app *application.App, state *appstate.State) {
	time.Sleep(10 * time.Second)
	for {
		if settingBool(state, "update_auto_check", true) {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			rel, err := app.Updater.Check(ctx)
			cancel()
			if err == nil && rel != nil && settingBool(state, "update_auto_download", true) {
				dlCtx, dlCancel := context.WithTimeout(context.Background(), 15*time.Minute)
				_ = app.Updater.DownloadAndInstall(dlCtx)
				dlCancel()
			}
		}
		time.Sleep(6 * time.Hour)
	}
}

// settingBool reads a boolean setting stored as "1"/"0" (SettingFlag).
func settingBool(state *appstate.State, key string, def bool) bool {
	v, err := db.GetSetting(context.Background(), state.DB.R, key)
	if err != nil || v == nil {
		return def
	}
	s := strings.TrimSpace(*v)
	if s == "" {
		return def
	}
	return s != "0" && s != "false"
}

// DownloadAndInstallUpdate runs a fresh check and, when a newer release
// exists, downloads and verifies it through the Wails updater. The staged
// payload is swapped in by RestartApp; returns the "noUpdate" code when the
// running build is already newest.
func (s *SystemService) DownloadAndInstallUpdate() error {
	app := application.Get()
	if app == nil {
		return apperr.Code("updaterUnavailable")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	rel, err := app.Updater.Check(ctx)
	if err != nil {
		return apperr.Wrap("updater", err)
	}
	if rel == nil {
		return apperr.Code("noUpdate")
	}
	return app.Updater.DownloadAndInstall(ctx)
}

// RestartApp hands the staged update to the updater helper, which waits for
// this process to exit, replaces the on-disk binary and relaunches. Errors
// with updater.ErrNotReady when nothing was staged.
func (s *SystemService) RestartApp() error {
	app := application.Get()
	if app == nil {
		return apperr.Code("updaterUnavailable")
	}
	return app.Updater.Restart(context.Background())
}

// assetMatcher picks the release asset for this machine from the names the
// release workflow publishes: Hiread-<ver>-macOS-{AppleSilicon,Intel}.dmg/.zip,
// Hiread-<ver>-linux-<arch>.* (AppImage preferred), and
// Hiread-<ver>-windows-<arch>-setup.exe / .zip.
//
// The provider's DefaultAssetMatcher requires the literal "darwin"/"arm64"
// tokens, which none of the macOS asset names contain, so it would report no
// macOS update at all.
func assetMatcher(_ updater.CheckRequest, assets []github.ReleaseAsset) int {
	lower := make([]string, len(assets))
	for i, a := range assets {
		lower[i] = strings.ToLower(a.Name)
	}
	find := func(need ...string) int {
		for i, name := range lower {
			match := true
			for _, token := range need {
				if !strings.Contains(name, token) {
					match = false
					break
				}
			}
			if match {
				return i
			}
		}
		return -1
	}

	switch runtime.GOOS {
	case "darwin":
		macArch := "applesilicon"
		if runtime.GOARCH == "amd64" {
			macArch = "intel"
		}
		// The updater only unpacks .zip / .tar.gz (detectArchive). A .dmg is not
		// an archive it can extract, so picking it would stage a disk image as
		// if it were the binary and the swap would leave the old build running.
		return find("macos", macArch, ".zip")
	case "windows":
		// Likewise skip the NSIS installer: only the .zip carries hiread.exe.
		return find("windows", runtime.GOARCH, ".zip")
	case "linux":
		// AppImage is a single self-contained executable, so replacing it in
		// place is exactly what the updater should do; tar.gz is the fallback.
		if i := find("linux", runtime.GOARCH, ".appimage"); i >= 0 {
			return i
		}
		return find("linux", runtime.GOARCH, ".tar.gz")
	}
	return -1
}
