#!/bin/bash
# Cài PosCRM chạy như dịch vụ trên macOS (1B.7.3): tự chạy khi bật máy (không cần đăng nhập),
# tự chạy lại khi bị tắt do lỗi. Chạy trong thư mục PosCRM:
#   sudo bash scripts/dich-vu/cai-macos.sh          cài và chạy
#   sudo bash scripts/dich-vu/cai-macos.sh --go     gỡ
#   bash scripts/dich-vu/cai-macos.sh --xem         chỉ in nội dung cài, không đổi gì
set -euo pipefail
LABEL="vn.poscrm.server"
PLIST="/Library/LaunchDaemons/${LABEL}.plist"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUN_USER="${SUDO_USER:-$(id -un)}"
NODE="$(command -v node || true)"
MYSQL_BIN="$(dirname "$(command -v mysqldump || echo /opt/homebrew/bin/mysqldump)")"

if [[ "${1:-}" == "--go" ]]; then
  launchctl bootout "system/${LABEL}" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Đã gỡ dịch vụ ${LABEL}."
  exit 0
fi
if [[ -z "$NODE" ]]; then
  echo "Không thấy lệnh node. Cài Node.js theo README.md rồi chạy lại." >&2
  exit 1
fi

render() {
  cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>UserName</key><string>${RUN_USER}</string>
  <key>WorkingDirectory</key><string>${ROOT}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE}</string>
    <string>${ROOT}/scripts/dich-vu/chay.mjs</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(dirname "$NODE"):${MYSQL_BIN}:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${ROOT}/logs/launchd.log</string>
  <key>StandardErrorPath</key><string>${ROOT}/logs/launchd.log</string>
</dict>
</plist>
PLIST
}

if [[ "${1:-}" == "--xem" ]]; then
  render
  exit 0
fi
if [[ $EUID -ne 0 ]]; then
  echo "Cần quyền quản trị: sudo bash scripts/dich-vu/cai-macos.sh" >&2
  exit 1
fi
if [[ ! -f "${ROOT}/.next/BUILD_ID" ]]; then
  echo "Chưa build. Chạy pnpm build trước." >&2
  exit 1
fi
mkdir -p "${ROOT}/logs"
chown "$RUN_USER" "${ROOT}/logs"
render >"$PLIST"
chmod 644 "$PLIST"
plutil -lint "$PLIST" >/dev/null
launchctl bootout "system/${LABEL}" 2>/dev/null || true
launchctl bootstrap system "$PLIST"
echo "Đã cài dịch vụ ${LABEL}, chạy bằng tài khoản ${RUN_USER}."
echo "Kiểm tra: curl -s http://127.0.0.1:${PORT:-3000}/api/health"
echo "Nhật ký: ${ROOT}/logs/may-chu.log"
