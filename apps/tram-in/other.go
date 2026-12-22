//go:build !windows

package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"syscall"
)

// Phần thay thế để chạy thử và kiểm thử trên máy lập trình. Bản dùng ở quán là bản Windows.

func seal(b []byte) ([]byte, error)   { return b, nil }
func unseal(b []byte) ([]byte, error) { return b, nil }

func windowsPrinters() []device { return []device{} }

func sendWindows(context.Context, string, []byte) error {
	return errors.New("Máy này không phải Windows nên không in được máy in USB")
}

func isRefused(err error) bool { return errors.Is(err, syscall.ECONNREFUSED) }
func isUnreachable(err error) bool {
	return errors.Is(err, syscall.EHOSTUNREACH) || errors.Is(err, syscall.ENETUNREACH) || errors.Is(err, syscall.EHOSTDOWN)
}

func setupUpdater(*updater) {}

func runPlatform([]string) {
	fmt.Fprintln(os.Stderr, "Trạm in dùng trên Windows. Chạy thử trên máy này: tram-in chay")
	os.Exit(2)
}
