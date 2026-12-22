package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"time"
)

// ticket là một phiếu máy chủ giao: lệnh ESC/POS đã dựng sẵn và máy in cần gửi tới.
type ticket struct {
	Key     string  `json:"key"`
	Title   string  `json:"title"`
	Printer printer `json:"printer"`
	Data    []byte  `json:"data"` // base64 trong JSON
}

type printer struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Windows string `json:"windows"`
	Host    string `json:"host"`
	Port    int    `json:"port"`
}

type device struct {
	Kind   string `json:"kind"` // lan, windows
	Name   string `json:"name"`
	Host   string `json:"host"`
	Port   int    `json:"port"`
	Detail string `json:"detail"`
}

type pollReply struct {
	Tickets []ticket `json:"tickets"`
	Scan    bool     `json:"scan"`
	Agent   string   `json:"agent"`
	Branch  string   `json:"branch"`
	Release *release `json:"release"`
}

type apiError struct {
	Status  int
	Code    string
	Message string
}

func (e *apiError) Error() string { return e.Message }

func revoked(err error) bool {
	var e *apiError
	return errors.As(err, &e) && e.Code == "AGENT_REVOKED"
}

const maxReply = 64 << 20

var client = &http.Client{
	Transport: &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 15 * time.Second}).DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ForceAttemptHTTP2:     true,
		MaxIdleConnsPerHost:   4,
		IdleConnTimeout:       60 * time.Second,
		ResponseHeaderTimeout: 40 * time.Second,
	},
	// Địa chỉ của quán không chuyển hướng. Bị chuyển hướng là sai địa chỉ hoặc wifi bắt đăng nhập.
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func call(ctx context.Context, cfg Config, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, cfg.Server+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "TramIn/"+version)
	if cfg.Key != "" {
		req.Header.Set("Authorization", "TramIn "+cfg.Key)
	}
	res, err := client.Do(req)
	if err != nil {
		return friendly(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		var e struct {
			Error struct{ Code, Message string } `json:"error"`
		}
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
		if json.Unmarshal(raw, &e) != nil || e.Error.Message == "" {
			e.Error.Message = fmt.Sprintf("Máy chủ trả lời mã %d. Kiểm tra lại địa chỉ của quán.", res.StatusCode)
		}
		return &apiError{res.StatusCode, e.Error.Code, e.Error.Message}
	}
	if w, ok := out.(io.Writer); ok {
		_, err := io.Copy(w, io.LimitReader(res.Body, maxReply))
		return err
	}
	if out == nil {
		_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, maxReply))
		return nil
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, maxReply)).Decode(out); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return errors.New("Máy chủ trả lời không đúng. Kiểm tra lại địa chỉ của quán.")
	}
	return nil
}

// friendly đổi lỗi mạng sang câu người đứng quầy hiểu được, giữ lỗi gốc cho nhật ký.
func friendly(err error) error {
	var dns *net.DNSError
	var timeout net.Error
	text := "Không gọi được máy chủ của quán"
	switch {
	case errors.As(err, &dns):
		text = "Không tìm thấy địa chỉ của quán. Kiểm tra internet và địa chỉ đã nhập"
	case errors.As(err, &timeout) && timeout.Timeout():
		text = "Máy chủ của quán không trả lời. Kiểm tra internet"
	}
	return fmt.Errorf("%s (%w)", text, err)
}

func pair(ctx context.Context, server, code, computer string) (Config, error) {
	base, err := cleanServer(server)
	if err != nil {
		return Config{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var r struct{ Key, Agent, Branch string }
	in := map[string]string{"code": code, "computer": cut(computer, 100), "version": version}
	if err := call(ctx, Config{Server: base}, http.MethodPost, "/api/tram-in/ghep", in, &r); err != nil {
		return Config{}, err
	}
	if r.Key == "" {
		return Config{}, errors.New("Máy chủ trả lời không đúng. Kiểm tra lại địa chỉ của quán.")
	}
	return Config{Server: base, Key: r.Key, Agent: r.Agent, Branch: r.Branch}, nil
}
