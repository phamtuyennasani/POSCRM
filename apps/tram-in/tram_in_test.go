package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for until := time.Now().Add(5 * time.Second); time.Now().Before(until); time.Sleep(5 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("chờ mãi không thấy: %s", what)
}

// quan là máy chủ giả: giao phiếu trong hàng, ghi lại kết quả.
type quan struct {
	mu      sync.Mutex
	queue   []ticket
	results []result
	holding [][]string
	devices []device
	scan    bool
	revoked bool
	down    bool // rớt mạng: mọi lời gọi đều đứt
	*httptest.Server
}

func newQuan(t *testing.T) *quan {
	q := &quan{}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/tram-in/ghep", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Code string }
		json.NewDecoder(r.Body).Decode(&in)
		if in.Code != "K7PM-4QXT" {
			w.WriteHeader(404)
			w.Write([]byte(`{"error":{"code":"NOT_FOUND","message":"Mã ghép không đúng hoặc đã hết hạn."}}`))
			return
		}
		w.Write([]byte(`{"key":"khoa-moi","agent":"Quầy","branch":"Chi nhánh Quận 3"}`))
	})
	mux.HandleFunc("POST /api/tram-in/lay", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Holding []string }
		json.NewDecoder(r.Body).Decode(&in)
		q.mu.Lock()
		q.holding = append(q.holding, in.Holding)
		q.mu.Unlock()
		for i := 0; i < 20; i++ { // giữ kết nối một lúc như máy chủ thật
			if r.Context().Err() != nil {
				return // trạm đã ngắt, đừng giao phiếu vào kết nối đứt
			}
			q.mu.Lock()
			if q.revoked {
				q.mu.Unlock()
				w.WriteHeader(401)
				w.Write([]byte(`{"error":{"code":"AGENT_REVOKED","message":"Trạm in này đã bị gỡ."}}`))
				return
			}
			if len(q.queue) > 0 || q.scan {
				out := pollReply{Tickets: q.queue, Scan: q.scan, Agent: "Quầy", Branch: "Chi nhánh Quận 3"}
				q.queue, q.scan = nil, false
				q.mu.Unlock()
				json.NewEncoder(w).Encode(out)
				return
			}
			q.mu.Unlock()
			time.Sleep(5 * time.Millisecond)
		}
		json.NewEncoder(w).Encode(pollReply{Agent: "Quầy", Branch: "Chi nhánh Quận 3"})
	})
	mux.HandleFunc("POST /api/tram-in/ket-qua", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Results []result }
		json.NewDecoder(r.Body).Decode(&in)
		q.mu.Lock()
		q.results = append(q.results, in.Results...)
		q.mu.Unlock()
		w.Write([]byte(`{"ok":true}`))
	})
	mux.HandleFunc("POST /api/tram-in/may-in", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Devices []device }
		json.NewDecoder(r.Body).Decode(&in)
		q.mu.Lock()
		q.devices = in.Devices
		q.mu.Unlock()
		w.Write([]byte(`{"ok":true}`))
	})
	q.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q.mu.Lock()
		down := q.down
		q.mu.Unlock()
		if down {
			panic(http.ErrAbortHandler)
		}
		mux.ServeHTTP(w, r)
	}))
	t.Cleanup(q.Close)
	return q
}

func (q *quan) give(ts ...ticket) {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.queue = append(q.queue, ts...)
}
func (q *quan) got(key string) (n int, last result) {
	q.mu.Lock()
	defer q.mu.Unlock()
	for _, r := range q.results {
		if r.Key == key {
			n, last = n+1, r
		}
	}
	return
}
func (q *quan) set(f func()) { q.mu.Lock(); defer q.mu.Unlock(); f() }

// mayIn là máy in giả: ghi lại từng phiếu nhận được.
type mayIn struct {
	mu    sync.Mutex
	pages []string
	fail  error
	delay time.Duration
}

func (m *mayIn) send(_ context.Context, p printer, data []byte) error {
	time.Sleep(m.delay)
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail != nil {
		return m.fail
	}
	m.pages = append(m.pages, p.ID+":"+string(data))
	return nil
}
func (m *mayIn) count() int { m.mu.Lock(); defer m.mu.Unlock(); return len(m.pages) }

func startAgent(t *testing.T, dir string, q *quan, m *mayIn) (*agent, func()) {
	t.Helper()
	s, err := openStore(filepath.Join(dir, "cau-hinh.json"))
	check(t, err)
	if s.Get().Key == "" && q != nil {
		check(t, s.Set(Config{Server: q.URL, Key: "khoa"}))
	}
	j, err := openJournal(filepath.Join(dir, "phieu.jsonl"))
	check(t, err)
	a := newAgent(s, j, openLog(filepath.Join(dir, "nhat-ky.log")))
	a.send = m.send
	a.scan = func(context.Context) []device { return []device{{Kind: "lan", Name: "192.168.1.50"}} }
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { a.Run(ctx); j.Close(); close(done) }()
	var once sync.Once
	stop := func() { once.Do(func() { cancel(); <-done; a.log.Close() }) }
	t.Cleanup(stop)
	return a, stop
}

func phieu(key, printerID string) ticket {
	return ticket{Key: key, Title: "Phiếu " + key, Printer: printer{ID: printerID, Name: "Máy " + printerID}, Data: []byte(key)}
}

func TestInRoiBaoKetQua(t *testing.T) {
	q, m := newQuan(t), &mayIn{}
	a, _ := startAgent(t, t.TempDir(), q, m)
	q.give(phieu("A:0", "bep"), phieu("B:0", "bar"))
	eventually(t, "hai phiếu báo xong", func() bool {
		n1, r1 := q.got("A:0")
		n2, r2 := q.got("B:0")
		return n1 == 1 && n2 == 1 && r1.OK && r2.OK
	})
	eventually(t, "trạng thái đang nối", func() bool { return a.Status().State == stOnline })
	if s := a.Status(); s.Branch != "Chi nhánh Quận 3" || len(s.Recent) != 2 {
		t.Fatalf("trạng thái sai: %+v", s)
	}
}

func TestMayInLoiThiBaoLoiVaInLaiDuoc(t *testing.T) {
	q, m := newQuan(t), &mayIn{fail: errors.New("Máy in hết giấy")}
	startAgent(t, t.TempDir(), q, m)
	q.give(phieu("A:0", "bep"))
	eventually(t, "báo lỗi", func() bool { _, r := q.got("A:0"); return r.Error == "Máy in hết giấy" && !r.OK })
	m.mu.Lock()
	m.fail = nil
	m.mu.Unlock()
	q.give(phieu("A:0", "bep")) // máy chủ cho thử lại, cùng mã
	eventually(t, "in lại được", func() bool { _, r := q.got("A:0"); return r.OK })
	if m.count() != 1 {
		t.Fatalf("in %d lần", m.count())
	}
}

func TestKhongRoDaInChuaThiKhongInLai(t *testing.T) {
	q, m := newQuan(t), &mayIn{fail: unsureError{"Windows không cho biết"}}
	startAgent(t, t.TempDir(), q, m)
	q.give(phieu("A:0", "bep"))
	eventually(t, "báo không rõ", func() bool { _, r := q.got("A:0"); return r.Unsure && !r.OK && r.Error != "" })
	m.mu.Lock()
	m.fail = nil
	m.mu.Unlock()
	q.give(phieu("A:0", "bep"))
	eventually(t, "báo lại lần hai", func() bool { n, _ := q.got("A:0"); return n == 2 })
	if m.count() != 0 {
		t.Fatal("tự in lại phiếu có thể đã ra giấy")
	}
}

// T8B.2 ở phía trạm: rớt mạng đúng lúc in xong, nối lại và được giao lại đúng phiếu đó.
func TestRotMangLucInXongKhongInHaiLan(t *testing.T) {
	q, m := newQuan(t), &mayIn{delay: 50 * time.Millisecond}
	a, _ := startAgent(t, t.TempDir(), q, m)
	q.give(phieu("A:0", "bep"))
	eventually(t, "đang in", func() bool { return a.journal.State("A:0") == printing })
	q.set(func() { q.down = true })
	eventually(t, "in xong", func() bool { return m.count() == 1 })
	eventually(t, "thấy mất kết nối", func() bool { return a.Status().State == stOffline })
	q.set(func() { q.down = false })
	q.give(phieu("A:0", "bep"))
	eventually(t, "báo đã in", func() bool { _, r := q.got("A:0"); return r.OK })
	time.Sleep(50 * time.Millisecond)
	if m.count() != 1 {
		t.Fatalf("in %d lần", m.count())
	}
	eventually(t, "không còn giữ phiếu đã báo xong", func() bool {
		q.mu.Lock()
		defer q.mu.Unlock()
		return len(q.holding[len(q.holding)-1]) == 0
	})
}

func TestKhoiDongLaiVanNhoPhieuDaIn(t *testing.T) {
	q, m, dir := newQuan(t), &mayIn{}, t.TempDir()
	_, stop := startAgent(t, dir, q, m)
	q.give(phieu("A:0", "bep"))
	eventually(t, "in xong", func() bool { n, _ := q.got("A:0"); return n == 1 })
	stop()
	// Máy tắt đột ngột giữa lúc in một phiếu khác
	j, err := openJournal(filepath.Join(dir, "phieu.jsonl"))
	check(t, err)
	check(t, j.Begin("B:0", "Phiếu B", "Bếp"))
	j.Close()

	startAgent(t, dir, q, m)
	eventually(t, "báo không rõ đã in chưa", func() bool { _, r := q.got("B:0"); return r.Unsure && !r.OK })
	q.give(phieu("A:0", "bep"), phieu("B:0", "bep"), phieu("B:1", "bep"))
	eventually(t, "lượt mới của B được in", func() bool { _, r := q.got("B:1"); return r.OK })
	eventually(t, "A được báo lại", func() bool { n, r := q.got("A:0"); return n == 2 && r.OK })
	if m.count() != 2 {
		t.Fatalf("in %d lần, phải là A:0 và B:1: %v", m.count(), m.pages)
	}
}

func TestMayInChamKhongChanMayKhac(t *testing.T) {
	q := newQuan(t)
	var mu sync.Mutex
	var order []string
	a, _ := startAgent(t, t.TempDir(), nil, &mayIn{})
	a.send = func(_ context.Context, p printer, data []byte) error {
		if p.ID == "cham" {
			time.Sleep(150 * time.Millisecond)
		}
		mu.Lock()
		defer mu.Unlock()
		order = append(order, string(data))
		return nil
	}
	check(t, a.store.Set(Config{Server: q.URL, Key: "khoa"}))
	a.reconnect()
	q.give(phieu("1:0", "cham"))
	time.Sleep(30 * time.Millisecond)
	q.give(phieu("2:0", "cham"), phieu("3:0", "nhanh"))
	eventually(t, "đủ ba phiếu", func() bool { n, _ := q.got("2:0"); return n == 1 })
	mu.Lock()
	defer mu.Unlock()
	if strings.Join(order, " ") != "3:0 1:0 2:0" {
		t.Fatalf("thứ tự sai: %v", order)
	}
}

func TestGhepBiGoRoiGhepLai(t *testing.T) {
	q, m, dir := newQuan(t), &mayIn{}, t.TempDir()
	s, err := openStore(filepath.Join(dir, "cau-hinh.json"))
	check(t, err)
	j, err := openJournal(filepath.Join(dir, "phieu.jsonl"))
	check(t, err)
	a := newAgent(s, j, openLog(filepath.Join(dir, "nk.log")))
	a.send, a.scan = m.send, func(context.Context) []device { return []device{{Kind: "windows", Name: "XP-80C"}} }
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { a.Run(ctx); close(done) }()
	defer func() { cancel(); <-done; j.Close(); a.log.Close() }()
	eventually(t, "chưa ghép", func() bool { return a.Status().State == stUnpaired })
	if err := a.Pair(ctx, q.URL, "SAI"); err == nil || !strings.Contains(err.Error(), "hết hạn") {
		t.Fatalf("mã sai phải báo rõ: %v", err)
	}
	q.set(func() { q.scan = true })
	check(t, a.Pair(ctx, q.URL+"/dang-nhap", "K7PM-4QXT"))
	eventually(t, "nối được", func() bool { return a.Status().State == stOnline })
	eventually(t, "gửi máy in tìm thấy", func() bool {
		q.mu.Lock()
		defer q.mu.Unlock()
		return len(q.devices) == 1 && q.devices[0].Name == "XP-80C"
	})
	again, err := openStore(filepath.Join(dir, "cau-hinh.json"))
	check(t, err)
	if again.Get().Key != "khoa-moi" || again.Get().Server != q.URL {
		t.Fatalf("mở lại không còn cấu hình: %+v", again.Get())
	}
	// Ai dùng máy này cũng mở được trang của trạm: đang ghép thì không cho đổi sang nơi khác.
	other := newQuan(t)
	if err := a.Pair(ctx, other.URL, "K7PM-4QXT"); err == nil || a.store.Get().Server != q.URL {
		t.Fatalf("đang ghép mà vẫn đổi được sang nơi khác: %v", err)
	}
	q.set(func() { q.revoked = true })
	eventually(t, "biết đã bị gỡ", func() bool { return a.Status().State == stRevoked })
	check(t, a.Pair(ctx, other.URL, "K7PM-4QXT"))
	eventually(t, "nối sang nơi mới", func() bool { return a.Status().State == stOnline })
}

func TestDiaChiQuan(t *testing.T) {
	good := map[string]string{
		"tenquan.vn":                     "https://tenquan.vn",
		" https://TenQuan.vn/dang-nhap ": "https://tenquan.vn",
		"http://192.168.1.10:3000":       "http://192.168.1.10:3000",
	}
	for in, want := range good {
		if got, err := cleanServer(in); err != nil || got != want {
			t.Errorf("%q -> %q, %v", in, got, err)
		}
	}
	for _, in := range []string{"", "http://tenquan.vn", "ftp://tenquan.vn", "https://a:b@tenquan.vn", "http://8.8.8.8"} {
		if got, err := cleanServer(in); err == nil {
			t.Errorf("%q phải bị từ chối, lại được %q", in, got)
		}
	}
}

func TestInMayLAN(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	check(t, err)
	defer l.Close()
	got := make(chan []byte, 1)
	go func() {
		c, err := l.Accept()
		if err != nil {
			return
		}
		c.Write([]byte{0x12}) // máy in gửi trạng thái về giữa chừng
		b, _ := io.ReadAll(c)
		c.Close()
		got <- b
	}()
	port := l.Addr().(*net.TCPAddr).Port
	data := bytes.Repeat([]byte("PosCRM"), 40_000)
	if err := sendLAN(context.Background(), "127.0.0.1", port, data); err == nil {
		t.Fatal("ngoài lúc thử, không được gửi tới 127.0.0.1")
	}
	t.Setenv("TRAM_IN_THU", "1")
	check(t, sendLAN(context.Background(), "127.0.0.1", port, data))
	if b := <-got; !bytes.Equal(b, data) {
		t.Fatalf("máy in nhận %d byte, gửi %d", len(b), len(data))
	}
	l.Close()
	if err := sendLAN(context.Background(), "127.0.0.1", port, data); err == nil || !strings.Contains(err.Error(), "từ chối kết nối") {
		t.Fatalf("máy tắt phải báo rõ: %v", err)
	}
	for ip, want := range map[string]bool{"192.168.1.50": true, "10.0.0.9": true, "8.8.8.8": false, "::ffff:1.1.1.1": false, "fe80::1": true} {
		if allowedPrinter(netip.MustParseAddr(ip)) != want {
			t.Errorf("%s: phải là %v", ip, want)
		}
	}
}

func TestTimMayInMang(t *testing.T) {
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	check(t, err)
	defer l.Close()
	port := uint16(l.Addr().(*net.TCPAddr).Port)
	found := scanLAN(context.Background(), []netip.Addr{netip.MustParseAddr("127.0.0.1")}, port)
	if len(found) != 1 || found[0].Host != "127.0.0.1" || found[0].Port != int(port) {
		t.Fatalf("không tìm thấy: %+v", found)
	}
	for _, ip := range localTargets() {
		if !ip.IsPrivate() {
			t.Fatalf("dò ra ngoài mạng quán: %s", ip)
		}
	}
}

func TestTrangTrenMayNay(t *testing.T) {
	a, _ := startAgent(t, t.TempDir(), newQuan(t), &mayIn{})
	h := localHandler("127.0.0.1:17600", a)
	do := func(method, path, host, header string) int {
		r := httptest.NewRequest(method, path, strings.NewReader(`{}`))
		r.Host = host
		if header != "" {
			r.Header.Set("X-Tram-In", header)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	cases := []struct {
		method, path, host, header string
		want                       int
	}{
		{"GET", "/", "127.0.0.1:17600", "", 200},
		{"GET", "/api/trang-thai", "localhost:17600", "", 200},
		{"GET", "/api/trang-thai", "trang-la.vn:17600", "", 403}, // tên miền lạ trỏ về máy này
		{"POST", "/api/ghep", "127.0.0.1:17600", "", 403},        // trang web khác gửi biểu mẫu tới
		{"POST", "/api/ghep", "127.0.0.1:17600", "1", 422},       // đang ghép thì không đổi được
		{"GET", "/khac", "127.0.0.1:17600", "", 404},
	}
	for _, c := range cases {
		if got := do(c.method, c.path, c.host, c.header); got != c.want {
			t.Errorf("%s %s %s: %d, phải là %d", c.method, c.host, c.path, got, c.want)
		}
	}
}

func TestCapNhat(t *testing.T) {
	pub, key, _ := ed25519.GenerateKey(nil)
	exe := []byte("MZ bản mới")
	sum := sha256.Sum256(exe)
	sign := func(r release) *release {
		r.Signature = base64.StdEncoding.EncodeToString(ed25519.Sign(key, r.message()))
		return &r
	}
	good := release{Version: "9.0.0", Sha256: hex.EncodeToString(sum[:]), Size: int64(len(exe))}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.Write(exe) }))
	defer srv.Close()
	publicKey = base64.StdEncoding.EncodeToString(pub)
	defer func() { publicKey = "" }()

	try := func(r *release) string {
		dir := t.TempDir()
		applied := make(chan string, 1)
		u := &updater{badFile: filepath.Join(dir, "ban-loi.txt"), dir: dir, apply: func(p string, r release) error {
			b, _ := os.ReadFile(p)
			applied <- r.Version + string(b)
			return nil
		}}
		a, _ := startAgent(t, dir, newQuan(t), &mayIn{})
		u.consider(context.Background(), a, Config{Server: srv.URL}, r)
		eventually(t, "xong lượt cập nhật", func() bool { u.mu.Lock(); defer u.mu.Unlock(); return !u.running })
		select {
		case s := <-applied:
			return s
		default:
			return ""
		}
	}
	if got := try(sign(good)); got != "9.0.0MZ bản mới" {
		t.Errorf("bản đúng phải được cài: %q", got)
	}
	forged := *sign(good)
	forged.Version = "9.9.9"
	if try(&forged) != "" {
		t.Error("sửa số phiên bản mà vẫn cài")
	}
	wrong := good
	wrong.Sha256 = strings.Repeat("0", 64)
	if try(sign(wrong)) != "" {
		t.Error("tệp không khớp mà vẫn cài")
	}
	old := good
	old.Version = "0.0.0"
	if try(sign(old)) != "" {
		t.Error("không được hạ bản")
	}
}

func TestBanMoiKhongChayThiQuayVeBanCu(t *testing.T) {
	dir := t.TempDir()
	exe, next := filepath.Join(dir, "TramIn.exe"), filepath.Join(dir, "TramIn.moi")
	check(t, os.WriteFile(exe, []byte("cũ"), 0o600))
	check(t, os.WriteFile(next, []byte("mới"), 0o600))
	check(t, swapExe(exe, next, release{Version: version}))
	read := func() string { b, _ := os.ReadFile(exe); return string(b) }
	if read() != "mới" {
		t.Fatal("chưa thay bản mới")
	}
	u := &updater{badFile: filepath.Join(dir, "ban-loi.txt")}
	for i := 1; i <= 3; i++ {
		if back, err := u.checkSwap(exe); back || err != nil {
			t.Fatalf("lần %d: %v %v", i, back, err)
		}
	}
	if back, err := u.checkSwap(exe); !back || err != nil || read() != "cũ" {
		t.Fatalf("phải quay về bản cũ: %v %v %q", back, err, read())
	}
	if bad, _ := os.ReadFile(u.badFile); string(bad) != version {
		t.Fatal("chưa nhớ bản lỗi")
	}

	check(t, os.WriteFile(next, []byte("mới 2"), 0o600))
	check(t, swapExe(exe, next, release{Version: version}))
	settleSwap(exe)
	for i := 0; i < 5; i++ {
		if back, _ := u.checkSwap(exe); back {
			t.Fatal("bản đã chạy ổn không được quay lại")
		}
	}
}

func TestSoPhieuHongDongCuoi(t *testing.T) {
	path := filepath.Join(t.TempDir(), "so.jsonl")
	check(t, os.WriteFile(path, []byte(`{"k":"A:0","s":"xong","t":1,"b":true}`+"\n"+`{"k":"B:0","s":"loi","t":1}`+"\n"+`{"k":"C:0","s":"xo`), 0o600))
	j, err := openJournal(path)
	check(t, err)
	defer j.Close()
	if j.State("A:0") != "" { // cũ và đã báo: bỏ khỏi sổ
		t.Error("phiếu cũ chưa được dọn")
	}
	if p := j.Pending(); len(p) != 1 || p[0].Key != "B:0" {
		t.Errorf("phải còn đúng phiếu chưa báo: %+v", p)
	}
}

func TestSoPhienBan(t *testing.T) {
	if !newer("1.10.0", "1.9.9") || newer("1.0.0", "1.0.0") || newer("1.0", "1.0.1") {
		t.Error("so phiên bản sai")
	}
}
