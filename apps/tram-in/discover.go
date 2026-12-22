package main

import (
	"context"
	"net"
	"net/netip"
	"sort"
	"sync"
	"time"
)

const printerPort = 9100

// findPrinters tìm máy in đã cài trong Windows và máy in mạng mở cổng 9100. Chỉ thử mở kết nối, không gửi
// gì, vì máy in văn phòng cũng dùng cổng này và sẽ in ra giấy bất cứ thứ gì nhận được.
func findPrinters(ctx context.Context) []device {
	out := windowsPrinters()
	return append(out, scanLAN(ctx, localTargets(), printerPort)...)
}

// localTargets là các địa chỉ cùng mạng với máy này, mỗi card mạng tối đa một dải 254 địa chỉ.
func localTargets() []netip.Addr {
	var out []netip.Addr
	seen := map[netip.Prefix]bool{}
	ifaces, _ := net.Interfaces()
	for _, i := range ifaces {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			p, err := netip.ParsePrefix(a.String())
			if err != nil || !p.Addr().Is4() || !p.Addr().IsPrivate() {
				continue
			}
			net24 := netip.PrefixFrom(p.Addr(), max(p.Bits(), 24)).Masked()
			if seen[net24] || net24.Bits() > 30 {
				continue
			}
			seen[net24] = true
			for ip := net24.Addr().Next(); net24.Contains(ip.Next()); ip = ip.Next() {
				if ip != p.Addr() {
					out = append(out, ip)
				}
			}
		}
	}
	return out
}

func scanLAN(ctx context.Context, targets []netip.Addr, port uint16) []device {
	var mu sync.Mutex
	var found []netip.Addr
	var wg sync.WaitGroup
	slots := make(chan struct{}, 64)
	for _, ip := range targets {
		if ctx.Err() != nil {
			break
		}
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			dialer := net.Dialer{Timeout: 600 * time.Millisecond}
			c, err := dialer.DialContext(ctx, "tcp4", netip.AddrPortFrom(ip, port).String())
			if err != nil {
				return
			}
			c.Close()
			mu.Lock()
			found = append(found, ip)
			mu.Unlock()
		})
	}
	wg.Wait()
	sort.Slice(found, func(a, b int) bool { return found[a].Less(found[b]) })
	out := make([]device, 0, len(found))
	for _, ip := range found {
		out = append(out, device{Kind: "lan", Name: ip.String(), Host: ip.String(), Port: int(port), Detail: "Máy in mạng"})
	}
	return out
}
