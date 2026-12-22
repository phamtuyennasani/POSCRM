package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"net"
	"net/http"
	"time"
)

//go:embed trang.html
var page []byte

type status struct {
	Version  string   `json:"version"`
	State    string   `json:"state"`
	Problem  string   `json:"problem"`
	Since    int64    `json:"since"`
	Server   string   `json:"server"`
	Agent    string   `json:"agent"`
	Branch   string   `json:"branch"`
	Scanning bool     `json:"scanning"`
	Devices  []device `json:"devices"`
	Recent   []entry  `json:"recent"`
	Log      []string `json:"log"`
}

func (a *agent) Status() status {
	cfg := a.store.Get()
	a.mu.Lock()
	defer a.mu.Unlock()
	return status{
		Version: version, State: a.state, Problem: a.problem, Since: a.since.UnixMilli(),
		Server: cfg.Server, Agent: cfg.Agent, Branch: cfg.Branch,
		Scanning: a.scanning, Devices: append([]device{}, a.devices...),
		Recent: a.journal.Recent(20), Log: a.log.Recent(80),
	}
}

// serveLocal mở trang trạng thái, chỉ nghe trên chính máy này.
func serveLocal(ctx context.Context, addr string, a *agent, log *logFile) {
	srv := &http.Server{Addr: addr, Handler: localHandler(addr, a), ReadHeaderTimeout: 5 * time.Second}
	go func() {
		<-ctx.Done()
		srv.Close()
	}()
	warned := false
	for ctx.Err() == nil {
		l, err := net.Listen("tcp", addr)
		if err != nil {
			if !warned {
				log.Printf("Chưa mở được trang trạng thái ở %s: %v", addr, err)
				warned = true
			}
			pause(ctx, 10*time.Second, nil)
			continue
		}
		_ = srv.Serve(l)
		return
	}
}

func localHandler(addr string, a *agent) http.Handler {
	_, port, _ := net.SplitHostPort(addr)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'")
		w.Write(page)
	})
	mux.HandleFunc("GET /api/trang-thai", func(w http.ResponseWriter, _ *http.Request) { reply(w, a.Status(), nil) })
	mux.HandleFunc("POST /api/ghep", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Server, Code string }
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&in) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		reply(w, map[string]bool{"ok": true}, a.Pair(r.Context(), in.Server, in.Code))
	})
	// Trang web lạ mở trong trình duyệt trên máy này không gọi được: phải đúng tên máy (chặn mượn tên miền trỏ
	// về 127.0.0.1) và có tiêu đề riêng (trình duyệt không cho trang khác tự gắn).
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "127.0.0.1:"+port && r.Host != "localhost:"+port {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Header.Get("X-Tram-In") != "1" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}

func reply(w http.ResponseWriter, v any, err error) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if err != nil {
		w.WriteHeader(http.StatusUnprocessableEntity)
		v = map[string]string{"error": err.Error()}
	}
	_ = json.NewEncoder(w).Encode(v)
}
