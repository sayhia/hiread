package services

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestReadReadingImportFileAcceptsNormalSettings(t *testing.T) {
	path := filepath.Join(t.TempDir(), "reading.json")
	want := []byte(`{"readerSize":21}`)
	if err := os.WriteFile(path, want, 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	got, err := readReadingImportFile(path)
	if err != nil {
		t.Fatalf("readReadingImportFile: %v", err)
	}
	if string(got) != string(want) {
		t.Fatalf("readReadingImportFile = %q, want %q", got, want)
	}
}

func TestReadReadingImportFileRejectsOversizedFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "large.json")
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	// Sparse storage keeps the test cheap while exercising the size guard.
	if err := os.Truncate(path, maxReadingImportBytes+1); err != nil {
		t.Fatalf("Truncate: %v", err)
	}
	if _, err := readReadingImportFile(path); !errors.Is(err, errReadingImportTooLarge) {
		t.Fatalf("expected too-large error, got %v", err)
	}
}
