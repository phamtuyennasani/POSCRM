package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"sync"
	"time"
)

const (
	pollTimeout  = 40 * time.Second // máy chủ giữ kết nối tối đa 20 giây
	revokedPause = 5 * time.Minute
)

// Các trạng thái hiện trên trang của trạm và ở khay hệ thống.
const (
	stUnpaired = "chua-ghep"
	stTrying   = "dang-noi"
	stOnline   = "dang-noi-tot"
	stOffline  = "mat-ket-noi"
	stRevoked  = "da-go"
)

type sender func(ctx context.Context, p printer, data []byte) error

type agent struct {
	store   *store
	journal *journal
	log     *logFile
	updater *updater
	send    sender
	scan    func(ctx context.Context) []device

	mu       sync.Mutex
	state    string
	problem  string
	since    time.Time
	busy     map[string]bool        // phiếu đang gửi tới máy in
	locks    map[string]*sync.Mutex // mỗi máy in một phiếu một lúc
	scanning bool
	devices  []device
	lastWork time.Time
	restart  context.CancelFunc // cắt kết nối đang chờ khi vừa ghép

	paired  chan struct{}
	results chan struct{}
	jobs    sync.WaitGroup
}

func newAgent(s *store, j *journal, l *logFile) *agent {
	return &agent{
		store: s, journal: j, log: l, send: sendTicket, scan: findPrinters,
		state: stTrying, since: time.Now(),
		busy: map[string]bool{}, locks: map[string]*sync.Mutex{},
		paired: make(chan struct{}, 1), results: make(chan struct{}, 1),
	}
}

func poke(c chan struct{}) {
	select {
	case c <- struct{}{}:
	default:
	}
}

// pause chờ hết giờ, có tín hiệu, hoặc tới lúc dừng chương trình.
func pause(ctx context.Context, d time.Duration, signal <-chan struct{}) {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
	case <-t.C:
	case <-signal:
	}
}

func (a *agent) set(state string, err error) {
	problem := ""
	if err != nil {
		problem = err.Error()
	}
	a.mu.Lock()
	changed := a.state != state
	if changed {
		a.since = time.Now()
	}
	a.state, a.problem = state, problem
	a.mu.Unlock()
	if !changed {
		return
	}
	switch state {
	case stOnline:
		a.log.Printf("Đã nối với máy chủ")
	case stOffline:
		a.log.Printf("Mất kết nối: %s", problem)
	case stRevoked:
		a.log.Printf("Trạm đã bị gỡ trên trang Quản lý")
	}
}

func (a *agent) Run(ctx context.Context) {
	var loops sync.WaitGroup
	loops.Go(func() { a.pollLoop(ctx) })
	loops.Go(func() { a.reportLoop(ctx) })
	loops.Wait()
	// Phiếu đang gửi dở thì chờ gửi xong, để không phải hỏi thu ngân "có thể đã in".
	done := make(chan struct{})
	go func() { a.jobs.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
	}
}

func (a *agent) holding() []string {
	keys := []string{}
	// Xem phiếu đang gửi trước rồi mới xem sổ: phiếu xong đúng lúc này vẫn có mặt ở một trong hai nơi.
	a.mu.Lock()
	for k := range a.busy {
		keys = append(keys, k)
	}
	a.mu.Unlock()
	for _, r := range a.journal.Pending() {
		keys = append(keys, r.Key)
	}
	return keys
}

func (a *agent) pollLoop(ctx context.Context) {
	wait := time.Second
	for ctx.Err() == nil {
		cfg := a.store.Get()
		if cfg.Key == "" {
			a.set(stUnpaired, nil)
			pause(ctx, time.Hour, a.paired)
			wait = time.Second
			continue
		}
		pollCtx, cancel := context.WithTimeout(ctx, pollTimeout)
		a.mu.Lock()
		a.restart = cancel
		scanning := a.scanning
		a.mu.Unlock()
		var r pollReply
		err := call(pollCtx, cfg, http.MethodPost, "/api/tram-in/lay",
			map[string]any{"version": version, "holding": a.holding(), "scanning": scanning}, &r)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if a.store.Get().Key != cfg.Key {
			wait = time.Second // vừa ghép lại, kết quả này của lần ghép cũ
			continue
		}
		if revoked(err) {
			a.set(stRevoked, err)
			pause(ctx, revokedPause, a.paired)
			continue
		}
		if err != nil {
			a.set(stOffline, err)
			pause(ctx, wait, a.paired)
			wait = min(wait*2, 10*time.Second)
			continue
		}
		wait = time.Second
		a.set(stOnline, nil)
		if r.Agent != cfg.Agent || r.Branch != cfg.Branch {
			cfg.Agent, cfg.Branch = r.Agent, r.Branch
			_ = a.store.Set(cfg)
		}
		for _, t := range r.Tickets {
			a.take(ctx, t)
		}
		if r.Scan {
			a.startScan(ctx)
		}
		a.mu.Lock()
		steady := time.Since(a.since) > time.Minute
		a.mu.Unlock()
		if steady {
			a.updater.healthy()
		}
		a.updater.consider(ctx, a, cfg, r.Release)
	}
}

// take nhận một phiếu. Phiếu đã in rồi thì chỉ báo lại kết quả (8B.4).
func (a *agent) take(ctx context.Context, t ticket) {
	a.mu.Lock()
	busy := a.busy[t.Key]
	a.mu.Unlock()
	if busy {
		return
	}
	switch a.journal.State(t.Key) {
	case printed, unsure:
		a.journal.Again(t.Key)
		poke(a.results)
		return
	}
	a.mu.Lock()
	a.busy[t.Key] = true
	lock := a.locks[t.Printer.ID]
	if lock == nil {
		lock = &sync.Mutex{}
		a.locks[t.Printer.ID] = lock
	}
	a.mu.Unlock()
	a.jobs.Go(func() {
		lock.Lock()
		defer lock.Unlock()
		a.print(ctx, t)
	})
}

func (a *agent) print(ctx context.Context, t ticket) {
	if err := a.journal.Begin(t.Key, t.Title, t.Printer.Name); err != nil {
		a.log.Printf("Không ghi được sổ phiếu: %v", err)
	}
	// Đang tắt chương trình vẫn gửi nốt phiếu này.
	sendCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 60*time.Second)
	err := a.send(sendCtx, t.Printer, t.Data)
	cancel()
	if e := a.journal.Finish(t.Key, err); e != nil {
		a.log.Printf("Không ghi được sổ phiếu: %v", e)
	}
	if err != nil {
		a.log.Printf("Lỗi in %s ở %s: %v", t.Title, t.Printer.Name, err)
	} else {
		a.log.Printf("Đã in %s ở %s", t.Title, t.Printer.Name)
	}
	a.mu.Lock()
	delete(a.busy, t.Key)
	a.lastWork = time.Now()
	a.mu.Unlock()
	poke(a.results)
}

func (a *agent) reportLoop(ctx context.Context) {
	wait := time.Second
	for ctx.Err() == nil {
		rs := a.journal.Pending()
		cfg := a.store.Get()
		if len(rs) == 0 || cfg.Key == "" {
			pause(ctx, 30*time.Second, a.results)
			continue
		}
		sendCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		err := call(sendCtx, cfg, http.MethodPost, "/api/tram-in/ket-qua", map[string]any{"results": rs}, nil)
		cancel()
		if err != nil {
			pause(ctx, wait, nil)
			wait = min(wait*2, 10*time.Second)
			continue
		}
		wait = time.Second
		a.journal.Reported(rs)
	}
}

func (a *agent) startScan(ctx context.Context) {
	a.mu.Lock()
	if a.scanning {
		a.mu.Unlock()
		return
	}
	a.scanning = true
	a.mu.Unlock()
	go func() {
		found := a.scan(ctx)
		a.log.Printf("Tìm thấy %d máy in", len(found))
		sendCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		err := call(sendCtx, a.store.Get(), http.MethodPost, "/api/tram-in/may-in", map[string]any{"devices": found}, nil)
		cancel()
		if err != nil {
			a.log.Printf("Chưa gửi được danh sách máy in: %v", err)
			pause(ctx, 5*time.Second, nil) // máy chủ sẽ nhắc lại
		}
		a.mu.Lock()
		a.scanning, a.devices = false, found
		a.mu.Unlock()
	}()
}

// Pair ghép trạm với quán bằng mã một lần lấy ở trang Quản lý. Trang của trạm ai dùng máy tính này cũng mở
// được, nên trạm đang ghép thì không cho ghép sang nơi khác hay bỏ ghép ở đây.
func (a *agent) Pair(ctx context.Context, server, code string) error {
	a.mu.Lock()
	gone := a.state == stRevoked
	a.mu.Unlock()
	if a.store.Get().Key != "" && !gone {
		return errors.New("Trạm đang ghép với quán. Muốn ghép lại thì bấm Gỡ ở trang Quản lý trước.")
	}
	name, _ := os.Hostname()
	cfg, err := pair(ctx, server, code, name)
	if err != nil {
		return err
	}
	if err := a.store.Set(cfg); err != nil {
		return err
	}
	a.log.Printf("Đã ghép với %s, trạm %s, %s", cfg.Server, cfg.Agent, cfg.Branch)
	a.set(stTrying, nil)
	a.reconnect()
	return nil
}

func (a *agent) reconnect() {
	a.mu.Lock()
	cancel := a.restart
	a.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	poke(a.paired)
}

// idle: không in gì trong hai phút, cập nhật lúc này không làm chậm quán.
func (a *agent) idle() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.busy) == 0 && !a.scanning && time.Since(a.lastWork) > 2*time.Minute
}
