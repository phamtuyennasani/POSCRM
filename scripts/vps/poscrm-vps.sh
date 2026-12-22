#!/bin/bash
# Cài và chăm sóc PosCRM trên VPS Ubuntu 26.04 (8A.7). Mỗi quán một VPS, một tên miền.
#   sudo bash scripts/vps/poscrm-vps.sh cai-dat quan.vn   cài mới, chạy trong thư mục mã nguồn
#   sudo bash scripts/vps/poscrm-vps.sh cap-nhat          lên bản mới, chạy trong thư mục mã nguồn của bản mới
# Cài xong thì gõ gọn hơn:
#   sudo poscrm trang-thai        đang chạy bản nào, chứng chỉ, sao lưu, cổng đang mở
#   sudo poscrm quay-lai          về bản trước khi bản mới có lỗi
#   sudo poscrm chu-quan          đặt mật khẩu mạnh cho chủ quán
#   sudo poscrm sao-luu-ngoai     khai báo nơi giữ bản sao lưu ngoài VPS rồi gửi thử
#   sudo poscrm khoi-phuc <file>  nạp bản sao lưu (hoặc ngoai:<tên bản>), dùng cả khi chuyển từ máy cũ
set -euo pipefail

BASE="${POSCRM_BASE:-/opt/poscrm}"
RUN_USER=poscrm
APP_PORT=3000
NODE_MAJOR=26
ENV_FILE="$BASE/.env"
CURRENT="$BASE/hien-tai"
# Có tệp này là đã cài trọn vẹn. Cài dở (rớt mạng, bấm nhầm Ctrl+C) thì chạy lại cai-dat được.
DONE="$BASE/.da-cai-xong"
UNIT=/etc/systemd/system/poscrm.service
SOURCE="$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() {
  printf '\n\033[31mDừng: %s\033[0m\n' "$*" >&2
  exit 1
}
need_root() { [[ $EUID -eq 0 ]] || fail "cần quyền quản trị, thêm sudo ở đầu lệnh"; }
need_install() { [[ -f "$DONE" ]] || fail "máy này chưa cài xong PosCRM, chạy cai-dat trước"; }
secret() { openssl rand -hex 32; }
# Chạy bằng tài khoản riêng của phần mềm, không chạy bằng root
as_app() { runuser -u "$RUN_USER" -- env HOME="$BASE" PATH="$PATH" "$@"; }
in_app() { (cd "$CURRENT" && as_app "$@"); }
env_value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | tr -d '"'; }
set_env() {
  local tmp
  tmp="$(mktemp "$BASE/.env.XXXXXX")"
  { grep -v "^$1=" "$ENV_FILE" || true; printf '%s="%s"\n' "$1" "$2"; } >"$tmp"
  chown "$RUN_USER:$RUN_USER" "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

wait_healthy() {
  local i
  for i in $(seq 1 40); do
    if curl -fsS -m 3 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

# ── Cài gói và siết máy chủ ──

check_machine() {
  # shellcheck disable=SC1091
  . /etc/os-release
  [[ "${ID:-}" == "ubuntu" && "${VERSION_ID:-}" == "26.04" ]] ||
    fail "bộ cài này dành cho Ubuntu 26.04 (có sẵn MySQL 8.4), máy đang là ${PRETTY_NAME:-không rõ}"
  local busy
  busy="$(ss -Hltnp '( sport = :80 or sport = :443 )' | grep -v caddy || true)"
  [[ -z "$busy" ]] || fail "cổng 80 hoặc 443 đang có phần mềm khác dùng. PosCRM cần VPS riêng."
}

install_packages() {
  say "Cài MySQL, Caddy, rclone, tường lửa"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get install -yq ca-certificates curl gnupg mysql-server caddy rclone ufw unattended-upgrades openssl
  if [[ "$(node -v 2>/dev/null | sed 's/^v\([0-9]*\).*/\1/')" != "$NODE_MAJOR" ]]; then
    say "Cài Node.js $NODE_MAJOR"
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
    echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_$NODE_MAJOR.x nodistro main" >/etc/apt/sources.list.d/nodesource.list
    # Gói nodejs của Ubuntu có số bản lớn hơn, không ghim thì apt cài nhầm
    printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 1001\n' >/etc/apt/preferences.d/nodejs
    apt-get update -q
    apt-get install -yq nodejs
  fi
  local pnpm_version
  pnpm_version="$(sed -n 's/.*"packageManager": *"pnpm@\([0-9.]*\)".*/\1/p' "$SOURCE/package.json")"
  npm install -g "pnpm@${pnpm_version:?không đọc được bản pnpm trong package.json}" >/dev/null
}

secure_machine() {
  say "Đặt múi giờ, bộ nhớ đệm, tường lửa"
  timedatectl set-timezone Asia/Ho_Chi_Minh
  # Đóng gói phần mềm cần khoảng 2 GB. VPS nhỏ thì thêm bộ nhớ đệm trên ổ đĩa.
  if [[ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -lt 3500 && -z "$(swapon --show)" ]]; then
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi
  # MySQL chỉ nghe ngay trên VPS
  printf '[mysqld]\nbind-address = 127.0.0.1\nmysqlx = 0\n' >/etc/mysql/mysql.conf.d/zz-poscrm.cnf
  systemctl restart mysql
  # Cho phép cổng SSH đang dùng trước khi bật tường lửa, kẻo tự khóa mình ở ngoài
  local port
  for port in $(sshd -T 2>/dev/null | awk '$1=="port"{print $2}'); do ufw allow "$port/tcp" >/dev/null; done
  ufw allow OpenSSH >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
  ufw default deny incoming >/dev/null
  ufw --force enable >/dev/null
  dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true
}

create_config() {
  local domain="$1" password
  id "$RUN_USER" >/dev/null 2>&1 || useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin "$RUN_USER"
  install -d -o "$RUN_USER" -g "$RUN_USER" -m 750 "$BASE" "$BASE/ban" "$BASE/sao-luu"
  if [[ -f "$ENV_FILE" ]]; then
    set_env POS_STAFF_HOST "$domain"
    return
  fi
  say "Tạo cơ sở dữ liệu và mã khóa riêng của quán"
  password="$(secret)"
  mysql --protocol=socket -uroot <<SQL
CREATE DATABASE IF NOT EXISTS poscrm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'poscrm'@'localhost';
ALTER USER 'poscrm'@'localhost' IDENTIFIED BY '$password';
GRANT ALL PRIVILEGES ON \`poscrm%\`.* TO 'poscrm'@'localhost';
SQL
  umask 077
  cat >"$ENV_FILE" <<CONF
# Cấu hình của quán trên VPS. Không gửi tệp này cho ai.
DB_CONNECTION=mysql
DB_HOST=localhost
DB_PORT=3306
DB_DATABASE=poscrm
DB_USERNAME=poscrm
DB_PASSWORD="$password"
APP_SECRET="$(secret)"
APP_TIMEZONE="Asia/Ho_Chi_Minh"
BACKUP_DIR="$BASE/sao-luu"
POS_STAFF_HOST="$domain"
POS_EDGE_SECRET="$(secret)"
BACKUP_KEY="$(secret)"
BACKUP_REMOTE=""
RCLONE_CONFIG="$BASE/rclone.conf"
POS_QR_ATTENDANCE_ENABLED=false
POS_CUSTOMER_DEBT_ENABLED=false
POS_PREPAID_CARD_ENABLED=false
CONF
  umask 022
  chown "$RUN_USER:$RUN_USER" "$ENV_FILE"
}

write_gateway() {
  local domain="$1" edge
  edge="$(env_value POS_EDGE_SECRET)"
  umask 027
  cat >/etc/caddy/Caddyfile <<CADDY
# Cổng vào HTTPS của quán, chứng chỉ tự gia hạn. Tạo bởi scripts/vps/poscrm-vps.sh.
$domain {
	@nen not path /api/events
	encode @nen zstd gzip
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		-Server
	}
	request_body {
		max_size 12MB
	}
	reverse_proxy 127.0.0.1:$APP_PORT {
		header_up X-Pos-Edge "$edge"
		header_up X-Forwarded-Proto https
		header_up -Forwarded
		header_up -X-Real-Ip
		header_up -Cf-Connecting-Ip
		header_up -X-Pos-External
	}
}
CADDY
  umask 022
  chown root:caddy /etc/caddy/Caddyfile
  chmod 640 /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || fail "cấu hình cổng vào chưa đúng, kiểm tra tên miền $domain"
}

write_service() {
  cat >"$UNIT" <<SERVICE
[Unit]
Description=PosCRM
After=network-online.target mysql.service
Wants=network-online.target

[Service]
User=$RUN_USER
WorkingDirectory=$CURRENT
Environment=PATH=/usr/local/bin:/usr/bin:/bin
Environment=PORT=$APP_PORT
Environment=POS_BIND=127.0.0.1
Environment=HOME=$BASE
Environment=RCLONE_CONFIG=$BASE/rclone.conf
ExecStart=/usr/bin/node $CURRENT/scripts/dich-vu/chay.mjs
Restart=always
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$BASE

[Install]
WantedBy=multi-user.target
SERVICE
  systemctl daemon-reload
}

# ── Bản phần mềm: mỗi bản một thư mục, "hien-tai" trỏ tới bản đang chạy ──

NEW=""
# Bản hỏng không được nằm lại, kẻo "quay-lai" chọn nhầm
drop_new() { rm -rf "${NEW:?}"; }
build_release() {
  NEW="$BASE/ban/$(date +%Y%m%d-%H%M%S)"
  say "Chép mã nguồn và đóng gói vào $NEW (vài phút)"
  install -d -o "$RUN_USER" -g "$RUN_USER" -m 750 "$NEW"
  # Chọn theo tên ở ngoài cùng. Lọc bằng --exclude của tar dễ bỏ nhầm thư mục trùng tên nằm sâu bên trong.
  (
    cd "$SOURCE"
    find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name '.next*' ! -name .git ! -name '.env*' \
      ! -name backups ! -name tmp ! -name logs ! -name apps ! -name output -print0 | tar --null -T - -cf -
  ) | tar -C "$NEW" -xf -
  # Trong apps chỉ cần bộ cài Trạm in để các chi nhánh tải về
  if [[ -d "$SOURCE/apps/tram-in/phat-hanh" ]]; then
    install -d "$NEW/apps/tram-in"
    cp -R "$SOURCE/apps/tram-in/phat-hanh" "$NEW/apps/tram-in/"
  fi
  ln -s "$ENV_FILE" "$NEW/.env"
  chown -R -h "$RUN_USER:$RUN_USER" "$NEW"
  (cd "$NEW" && as_app pnpm install --frozen-lockfile && as_app pnpm build) || {
    drop_new
    fail "đóng gói không thành công. Bản đang chạy vẫn giữ nguyên."
  }
}

point_to() { ln -sfn "$1" "$CURRENT.moi" && mv -Tf "$CURRENT.moi" "$CURRENT"; }

keep_recent() {
  # Giữ 3 bản gần nhất để quay lại, không xóa bản đang chạy
  local dir now
  now="$(readlink -f "$CURRENT")"
  find "$BASE/ban" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +4 | while read -r dir; do
    [[ "$dir" == "$now" ]] || rm -rf "${dir:?}"
  done
}

backup_now() { in_app pnpm backup; }

# ── Lệnh ──

cmd_install() {
  need_root
  local domain="${1:-}"
  domain="$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]')"
  [[ "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || fail "ghi tên miền của quán, ví dụ: cai-dat quan.vn"
  [[ ! -f "$DONE" ]] || fail "máy này đã cài. Dùng cap-nhat để lên bản mới."
  check_machine
  install_packages
  secure_machine
  create_config "$domain"
  build_release
  say "Tạo bảng dữ liệu"
  (cd "$NEW" && as_app pnpm db:deploy && as_app pnpm db:seed)
  point_to "$NEW"
  ln -sf "$CURRENT/scripts/vps/poscrm-vps.sh" /usr/local/bin/poscrm
  chmod +x "$NEW/scripts/vps/poscrm-vps.sh"
  # Đặt mật khẩu và tắt tài khoản mẫu trước khi mở cổng vào từ internet
  set_owner --moi
  write_service
  systemctl enable --now poscrm
  wait_healthy || fail "phần mềm chưa chạy. Xem lỗi: journalctl -u poscrm -n 50"
  write_gateway "$domain"
  systemctl restart caddy
  touch "$DONE"
  say "Xong. Mở https://$domain trên trình duyệt, đăng nhập bằng tài khoản chủ quán."
  cat <<NOTE

Cất hai mã dưới đây ở nơi KHÁC VPS này (giấy, trình quản lý mật khẩu). VPS hỏng mà mất mã sao lưu là không
mở được bản sao lưu ngoài. Mất mã phần mềm thì phải in lại mã QR dán bàn.

  Mã sao lưu (BACKUP_KEY):   $(env_value BACKUP_KEY)
  Mã phần mềm (APP_SECRET):  $(env_value APP_SECRET)

Việc tiếp theo:
  sudo poscrm sao-luu-ngoai     khai báo nơi giữ bản sao ngoài VPS
  sudo poscrm khoi-phuc <file>  nếu chuyển dữ liệu từ máy đang dùng
NOTE
  check_domain "$domain"
}

check_domain() {
  if curl -fsS -m 15 --retry 4 --retry-delay 5 --retry-all-errors "https://$1/api/health" >/dev/null 2>&1; then
    echo "Kiểm tra https://$1: chạy tốt."
  else
    echo "Chưa mở được https://$1. Kiểm tra tên miền đã trỏ về VPS này chưa, chờ vài phút rồi chạy: sudo poscrm trang-thai"
  fi
}

cmd_update() {
  need_root
  need_install
  [[ "$SOURCE" != "$(readlink -f "$CURRENT")" ]] || fail "chạy lệnh này trong thư mục mã nguồn của bản mới"
  build_release
  say "Sao lưu dữ liệu trước khi nâng cấp"
  backup_now || fail "chưa sao lưu được nên không nâng cấp"
  local old
  old="$(readlink -f "$CURRENT")"
  say "Cập nhật bảng dữ liệu và chuyển sang bản mới"
  systemctl stop poscrm
  if ! (cd "$NEW" && as_app pnpm db:deploy); then
    systemctl start poscrm
    drop_new
    fail "cập nhật bảng dữ liệu lỗi. Đã chạy lại bản cũ; báo người hỗ trợ trước khi thử tiếp."
  fi
  chmod +x "$NEW/scripts/vps/poscrm-vps.sh"
  point_to "$NEW"
  write_service
  systemctl start poscrm
  if ! wait_healthy; then
    point_to "$old"
    systemctl restart poscrm
    drop_new
    fail "bản mới không chạy được, đã tự quay về bản cũ. Xem lỗi: journalctl -u poscrm -n 80"
  fi
  write_gateway "$(env_value POS_STAFF_HOST)"
  systemctl reload caddy
  keep_recent
  say "Đã lên bản mới. Có lỗi thì chạy: sudo poscrm quay-lai"
}

cmd_rollback() {
  need_root
  need_install
  local now previous
  now="$(readlink -f "$CURRENT")"
  previous="$(find "$BASE/ban" -mindepth 1 -maxdepth 1 -type d | sort -r | awk -v now="$now" '$0 < now' | head -1)"
  [[ -n "$previous" ]] || fail "không còn bản cũ nào để quay về"
  point_to "$previous"
  systemctl restart poscrm
  wait_healthy || fail "bản cũ cũng không chạy. Xem lỗi: journalctl -u poscrm -n 80"
  say "Đang chạy bản $(basename "$previous"). Dữ liệu bán hàng giữ nguyên."
}

cmd_owner() {
  need_root
  need_install
  set_owner
}

set_owner() {
  local user pass again
  say "Đặt mật khẩu cho chủ quán"
  read -rp "Tên đăng nhập của chủ quán [minh]: " user
  while true; do
    read -rsp "Mật khẩu mới (ít nhất 12 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt): " pass
    echo
    read -rsp "Nhập lại: " again
    echo
    [[ "$pass" == "$again" ]] || { echo "Hai lần nhập không giống nhau."; continue; }
    # Mật khẩu đi qua đường ống, không hiện trong danh sách tiến trình
    if printf '%s' "$pass" | in_app pnpm exec tsx scripts/vps/chu-quan.ts "${user:-minh}" "$@"; then return 0; fi
  done
}

cmd_offsite() {
  need_root
  need_install
  local name remote
  touch "$BASE/rclone.conf"
  chown "$RUN_USER:$RUN_USER" "$BASE/rclone.conf"
  chmod 600 "$BASE/rclone.conf"
  say "Bước 1: đăng nhập nơi giữ bản sao (Google Drive, S3, máy khác…). Chọn n, đặt tên là saoluu, rồi làm theo hướng dẫn."
  as_app env RCLONE_CONFIG="$BASE/rclone.conf" rclone config
  read -rp "Bước 2: tên vừa đặt [saoluu]: " name
  read -rp "Thư mục giữ bản sao [poscrm]: " remote
  remote="${name:-saoluu}:${remote:-poscrm}"
  set_env BACKUP_REMOTE "$remote"
  local held answer
  held="$(in_app pnpm restore -- --ngoai)" || fail "chưa đọc được nơi giữ bản sao, kiểm tra lại bước 1"
  if printf '%s' "$held" | grep -q 'poscrm_.*\.enc'; then
    # Dựng lại VPS hỏng: gửi ngay thì bản trống của máy mới nằm trên cùng, dễ nạp nhầm
    printf '%s\n\n' "$held"
    echo "Nơi này đã có sẵn các bản sao ở trên."
    echo "- Đang dựng lại VPS mới: nhấn Enter để dừng ở đây, rồi chạy sudo poscrm khoi-phuc ngoai:<tên bản>"
    read -rp "- Vẫn là VPS đang bán hàng: gõ GUI để gửi thêm bản mới. " answer
    [[ "$answer" == "GUI" ]] || return 0
  fi
  systemctl restart poscrm
  say "Bước 3: gửi thử"
  backup_now
  in_app pnpm restore -- --ngoai || fail "chưa gửi được, kiểm tra lại bước 1"
}

cmd_restore() {
  need_root
  need_install
  local file="${1:-}"
  [[ -n "$file" ]] || { in_app pnpm restore; return; }
  if [[ "$file" != ngoai:* ]]; then
    file="$(readlink -f "$file")"
    [[ -f "$file" ]] || fail "không thấy tệp $1"
    # Tài khoản poscrm không đọc được thư mục của người khác nên chép vào thư mục sao lưu trước
    if [[ "$file" != "$BASE/sao-luu/"* ]]; then
      install -o "$RUN_USER" -g "$RUN_USER" -m 600 "$file" "$BASE/sao-luu/"
      file="$BASE/sao-luu/$(basename "$file")"
    fi
  fi
  echo "Lệnh này thay TOÀN BỘ dữ liệu đang có trên VPS bằng bản sao lưu. Dữ liệu đang có được sao lưu trước."
  local answer
  read -rp "Gõ KHOI PHUC để tiếp tục: " answer
  [[ "$answer" == "KHOI PHUC" ]] || fail "chưa làm gì"
  systemctl stop poscrm
  if ! in_app pnpm restore -- "$file" --db "$(env_value DB_DATABASE)" --yes || ! in_app pnpm db:deploy; then
    fail "khôi phục chưa xong nên phần mềm đang dừng. Xem lỗi ở trên rồi chạy lại lệnh."
  fi
  systemctl start poscrm
  wait_healthy || fail "phần mềm chưa chạy lại. Xem lỗi: journalctl -u poscrm -n 50"
  say "Xong. So Mã đối chiếu ở trên với máy cũ (pnpm doi-chieu)."
  echo "Tài khoản đi theo dữ liệu vừa nạp. Chạy sudo poscrm chu-quan nếu mật khẩu chủ quán ở máy cũ còn ngắn."
}

cmd_status() {
  need_root
  need_install
  local domain
  domain="$(env_value POS_STAFF_HOST)"
  echo "Bản đang chạy: $(basename "$(readlink -f "$CURRENT")")"
  (systemctl is-active poscrm caddy mysql || true) | paste -sd' ' - | awk '{print "Phần mềm: " $1 " · Cổng vào: " $2 " · MySQL: " $3}'
  echo "Bản sao trên VPS mới nhất: $(find "$BASE/sao-luu" -name 'poscrm_*.sql.gz' -printf '%f\n' | sort | tail -1)"
  echo "Bản sao ngoài VPS: $(env_value BACKUP_REMOTE | sed 's/^$/chưa khai báo, chạy sudo poscrm sao-luu-ngoai/')"
  echo "Cổng nghe từ internet (chỉ nên có SSH, 80, 443):"
  ss -Hltn | awk '$4 !~ /^(127\.|\[::1\])/{print "  " $4}' | sort -u
  df -h "$BASE" | awk 'NR==2{print "Ổ đĩa còn trống: " $4 " trên " $2}'
  check_domain "$domain"
}

case "${1:-}" in
  cai-dat) shift; cmd_install "$@" ;;
  cap-nhat) cmd_update ;;
  quay-lai) cmd_rollback ;;
  chu-quan) cmd_owner ;;
  sao-luu-ngoai) cmd_offsite ;;
  khoi-phuc) shift; cmd_restore "$@" ;;
  trang-thai) cmd_status ;;
  *) sed -n '2,11p' "$(readlink -f "$0")" | sed 's/^# \{0,1\}//' ;;
esac
