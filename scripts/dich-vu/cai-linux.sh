#!/bin/bash
# Cài PosCRM chạy như dịch vụ systemd trên Linux (1B.7.3). Chạy trong thư mục PosCRM:
#   sudo bash scripts/dich-vu/cai-linux.sh          cài và chạy
#   sudo bash scripts/dich-vu/cai-linux.sh --go     gỡ
#   bash scripts/dich-vu/cai-linux.sh --xem         chỉ in nội dung cài
set -euo pipefail
UNIT="/etc/systemd/system/poscrm.service"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUN_USER="${SUDO_USER:-$(id -un)}"
NODE="$(command -v node || true)"

if [[ "${1:-}" == "--go" ]]; then
  systemctl disable --now poscrm 2>/dev/null || true
  rm -f "$UNIT"
  systemctl daemon-reload
  echo "Đã gỡ dịch vụ poscrm."
  exit 0
fi
if [[ -z "$NODE" ]]; then
  echo "Không thấy lệnh node. Cài Node.js theo README.md rồi chạy lại." >&2
  exit 1
fi

render() {
  cat <<UNIT
[Unit]
Description=PosCRM ban hang
After=network-online.target mysql.service mysqld.service
Wants=network-online.target

[Service]
User=${RUN_USER}
WorkingDirectory=${ROOT}
Environment=PATH=$(dirname "$NODE"):/usr/local/bin:/usr/bin:/bin
ExecStart=${NODE} ${ROOT}/scripts/dich-vu/chay.mjs
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
UNIT
}

if [[ "${1:-}" == "--xem" ]]; then
  render
  exit 0
fi
if [[ $EUID -ne 0 ]]; then
  echo "Cần quyền quản trị: sudo bash scripts/dich-vu/cai-linux.sh" >&2
  exit 1
fi
render >"$UNIT"
systemctl daemon-reload
systemctl enable --now poscrm
echo "Đã cài dịch vụ poscrm, chạy bằng tài khoản ${RUN_USER}. Xem: systemctl status poscrm"
