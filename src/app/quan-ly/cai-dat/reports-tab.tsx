"use client";

import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { useBranchLink } from "@/lib/client/branch-scope";
import type { SettingsMap } from "@/modules/settings/registry";
import { RATE_MIN_COUNT } from "@/modules/reports/ops-shared";

// Tab "Báo cáo": ngưỡng của trang Dấu hiệu bất thường (2.10.3, quyết định 90)
export function ReportsTab({
  s,
  set,
}: {
  s: SettingsMap;
  set: <K extends keyof SettingsMap>(k: K, v: SettingsMap[K]) => void;
}) {
  const link = useBranchLink();
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card className="pb-5">
        <CardHeader
          title="Dấu hiệu bất thường"
          description={
            <>
              Từ mức nào thì liệt kê ở trang{" "}
              <Link
                href={link("/quan-ly/bao-cao/bat-thuong")}
                className="font-semibold text-brand-700"
              >
                Dấu hiệu bất thường
              </Link>
              . Đổi xong, các kỳ cũ cũng tính lại theo mức mới. Lưu bằng nút Lưu ở trên cùng.
            </>
          }
        />
        <div className="mt-4 grid gap-4 px-5 sm:grid-cols-2">
          <Field label="In tạm tính từ (lần)" hint="Một đơn in từ ngần này lần">
            <Input
              type="number"
              min={2}
              max={20}
              value={s["anomaly.provisionalPrints"]}
              onChange={(e) => set("anomaly.provisionalPrints", Number(e.target.value))}
            />
          </Field>
          <Field label="Đơn mở quá (giờ)" hint="Từ lúc mở tới lúc thu đủ tiền">
            <Input
              type="number"
              min={0.5}
              max={24}
              step={0.5}
              value={s["anomaly.openMinutes"] / 60}
              onChange={(e) => set("anomaly.openMinutes", Math.round(Number(e.target.value) * 60))}
            />
          </Field>
          <Field
            label="Tỷ lệ hủy món, giảm giá gấp (lần)"
            hint={`So một người với phần còn lại của quán, có từ ${RATE_MIN_COUNT} lần trở lên`}
          >
            <Input
              type="number"
              min={1.5}
              max={20}
              step={0.5}
              value={s["anomaly.rateTimes"]}
              onChange={(e) => set("anomaly.rateTimes", Number(e.target.value))}
            />
          </Field>
        </div>
      </Card>
    </div>
  );
}
