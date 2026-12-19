"use client";

import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { useCommand } from "@/components/inventory/common";
import type { shopDesk } from "@/modules/extensions/shop";
export function ShopDesk({ config, code }: Awaited<ReturnType<typeof shopDesk>>) {
  const { busy, save } = useCommand();
  return (
    <div className="space-y-5">
      <PageHeader
        title="Đặt món nội bộ"
        description="Dùng trong mạng quán. Thu ngân đọc mã xác nhận cho khách qua điện thoại. Không gửi SMS."
      />
      <Card>
        <CardHeader
          title="Trang của quán"
          actions={
            <a
              className="font-semibold text-brand-700"
              href={"/dat-mon?cn=" + encodeURIComponent(code)}
              target="_blank"
              rel="noreferrer"
            >
              Mở trang đặt món
            </a>
          }
        />
        <form
          className="max-w-2xl space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void save(
              { ...Object.fromEntries(f), enabled: !!f.get("enabled"), pause: !!f.get("pause") },
              "/api/admin/dat-mon",
            );
          }}
        >
          <Field label="Giới thiệu quán">
            <textarea
              className="w-full rounded-xl border border-line p-3"
              name="intro"
              maxLength={500}
              defaultValue={config.intro}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Mở nhận đơn">
              <Input type="time" required name="start" defaultValue={config.start} />
            </Field>
            <Field label="Ngừng nhận">
              <Input type="time" required name="end" defaultValue={config.end} />
            </Field>
          </div>
          <p className="text-sm text-subtle">
            Đặt hai mốc bằng nhau để nhận cả ngày. Giá chưa tính phí giao hàng.
          </p>
          <label className="block">
            <input type="checkbox" name="enabled" defaultChecked={config.enabled} /> Mở trang đặt
            món trong mạng nội bộ
          </label>
          <label className="block">
            <input type="checkbox" name="pause" defaultChecked={config.pause} /> Tạm ngưng nhận đơn
            mới
          </label>
          <Button variant="primary" type="submit" loading={busy}>
            Lưu thiết lập
          </Button>
        </form>
      </Card>
    </div>
  );
}
