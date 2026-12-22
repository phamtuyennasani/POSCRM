package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"strconv"
	"time"
)

func sendTicket(ctx context.Context, p printer, data []byte) error {
	if len(data) == 0 {
		return errors.New("Phiếu không có nội dung")
	}
	if p.Windows != "" {
		return sendWindows(ctx, p.Windows, data)
	}
	return sendLAN(ctx, p.Host, p.Port, data)
}

// allowedPrinter chỉ cho gửi tới máy trong mạng nội bộ: máy chủ có bị chiếm cũng không dùng trạm để gọi ra
// nơi khác được. TRAM_IN_THU=1 cho phép 127.0.0.1 khi chạy thử.
func allowedPrinter(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.IsPrivate() || ip.IsLinkLocalUnicast() || (ip.IsLoopback() && os.Getenv("TRAM_IN_THU") == "1")
}

func sendLAN(ctx context.Context, host string, port int, data []byte) error {
	name := net.JoinHostPort(host, strconv.Itoa(port))
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return fmt.Errorf("Không tìm thấy máy in %s trong mạng", host)
	}
	if !allowedPrinter(ips[0]) {
		return fmt.Errorf("Địa chỉ máy in %s không nằm trong mạng của quán", host)
	}
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", net.JoinHostPort(ips[0].String(), strconv.Itoa(port)))
	if err != nil {
		return fmt.Errorf("Máy in %s %s", name, dialReason(err))
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
	if _, err := conn.Write(data); err != nil {
		return fmt.Errorf("Gửi phiếu tới máy in %s bị đứt giữa chừng", name)
	}
	// Báo hết dữ liệu rồi chờ máy in đóng kết nối. Đóng ngay khi máy in còn gửi trạng thái về có thể làm mất
	// phần cuối phiếu.
	if t, ok := conn.(*net.TCPConn); ok {
		_ = t.CloseWrite()
	}
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, _ = io.Copy(io.Discard, conn)
	return nil
}

func dialReason(err error) string {
	var t net.Error
	switch {
	case isRefused(err):
		return "từ chối kết nối (máy in tắt hoặc sai cổng)"
	case isUnreachable(err):
		return "không tìm thấy trong mạng (kiểm tra dây mạng, địa chỉ IP)"
	case errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &t) && t.Timeout()):
		return "không phản hồi sau 5 giây"
	}
	return "lỗi: " + err.Error()
}
