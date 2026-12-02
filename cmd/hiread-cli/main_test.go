package main

import (
	"bytes"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"hiread/internal/books"
)

func TestReadImportFileAcceptsNormalBook(t *testing.T) {
	path := filepath.Join(t.TempDir(), "book.txt")
	want := []byte("A small book.")
	if err := os.WriteFile(path, want, 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	got, err := readImportFile(path)
	if err != nil {
		t.Fatalf("readImportFile: %v", err)
	}
	if string(got) != string(want) {
		t.Fatalf("readImportFile = %q, want %q", got, want)
	}
}

func TestReadImportFileRejectsOversizedFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "large.pdf")
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	// A sparse file exercises the preflight limit without allocating 200 MiB.
	if err := os.Truncate(path, books.MaxImportBytes+1); err != nil {
		t.Fatalf("Truncate: %v", err)
	}
	if _, err := readImportFile(path); !errors.Is(err, errFileTooLarge) {
		t.Fatalf("expected file-too-large error, got %v", err)
	}
}

func TestCLIExitCodeHelper(t *testing.T) {
	if os.Getenv("HIREAD_CLI_HELPER") != "1" {
		return
	}
	for i, arg := range os.Args {
		if arg == "--" {
			os.Args = append([]string{"hiread-cli"}, os.Args[i+1:]...)
			main()
			os.Exit(0)
		}
	}
	t.Fatal("helper process missing -- separator")
}

func TestCLIExitCodes(t *testing.T) {
	dir := t.TempDir()
	tests := []struct {
		name string
		args []string
		want int
	}{
		{name: "no command", want: 2},
		{name: "unknown command", args: []string{"bogus"}, want: 2},
		{name: "missing toc id", args: []string{"toc"}, want: 2},
		{name: "invalid toc id", args: []string{"toc", "not-a-number"}, want: 2},
		{name: "missing search query", args: []string{"search"}, want: 2},
		{name: "missing import path", args: []string{"import"}, want: 2},
		{name: "invalid flag", args: []string{"list", "-limit", "not-a-number"}, want: 2},
		{name: "runtime failure", args: []string{"toc", "999"}, want: 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			args := append([]string{"-test.run=^TestCLIExitCodeHelper$", "--", "-data", dir}, tt.args...)
			cmd := exec.Command(os.Args[0], args...)
			cmd.Env = append(os.Environ(), "HIREAD_CLI_HELPER=1")
			var stdout, stderr bytes.Buffer
			cmd.Stdout = &stdout
			cmd.Stderr = &stderr
			err := cmd.Run()
			code := 0
			if err != nil {
				var exitErr *exec.ExitError
				if !errors.As(err, &exitErr) {
					t.Fatalf("run helper: %v", err)
				}
				code = exitErr.ExitCode()
			}
			if code != tt.want {
				t.Fatalf("exit code = %d, want %d; stderr=%s", code, tt.want, stderr.String())
			}
			if stdout.Len() != 0 {
				t.Fatalf("error path wrote stdout: %q", stdout.String())
			}
			if stderr.Len() == 0 {
				t.Fatal("error path did not write stderr")
			}
		})
	}
}
