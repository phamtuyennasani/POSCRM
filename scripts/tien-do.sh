#!/usr/bin/env bash
# Đếm tiến độ từ các ô đánh dấu trong docs/plans/GD*.md
# Cách dùng: bash scripts/tien-do.sh
set -euo pipefail
cd "$(dirname "$0")/.."

printf "%-34s %12s %12s %12s %12s %10s\n" "Giai đoạn" "Công việc" "KT tự động" "KT thủ công" "Nghiệm thu" "Cần từ bạn"
for f in docs/plans/GD*.md; do
  awk -v name="$(basename "$f" .md)" '
    /^- \[[ xX]\] / {
      done = ($0 ~ /^- \[[xX]\]/)
      rest = $0; sub(/^- \[[ xX]\] /, "", rest)
      split(rest, parts, " "); id = parts[1]
      if (id ~ /^T[0-9]/)      k = "T"
      else if (id ~ /^M[0-9]/) k = "M"
      else if (id ~ /^N[0-9]/) k = "N"
      else if (id ~ /^C[0-9]/) k = "C"
      else                     k = "W"
      total[k]++; if (done) ok[k]++
    }
    END {
      printf "%-34s %12s %12s %12s %12s %10s\n", name,
        (ok["W"]+0) "/" (total["W"]+0), (ok["T"]+0) "/" (total["T"]+0),
        (ok["M"]+0) "/" (total["M"]+0), (ok["N"]+0) "/" (total["N"]+0),
        (ok["C"]+0) "/" (total["C"]+0)
    }' "$f"
done
