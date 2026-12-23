"use client";

import { PageHeader } from "@/components/admin/page-header";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/field";
import { TimeInput } from "@/components/ui/time-input";
import { useCommand } from "@/components/inventory/common";
import type { shopDesk } from "@/modules/extensions/shop";
export function ShopDesk({ config, code }: Awaited<ReturnType<typeof shopDesk>>) {
  const { busy, save } = useCommand();
  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={["Thực đơn", "Đặt món online"]}
        title="Đặt món online"
        description="Khách đặt trên địa chỉ của quán. Thu ngân đọc mã xác nhận cho khách qua điện thoại. Không gửi SMS."
      />
      <Card>
        <CardHeader
          title="Trang của quán"
          actions={
            <a
              className={buttonClass()}
              href={"/dat-mon?cn=" + encodeURIComponent(code)}
              target="_blank"
              rel="noreferrer"
            >
              Mở trang đặt món
            </a>
          }
        />
        <form
          className="space-y-4 p-5"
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
            <Textarea name="intro" maxLength={500} defaultValue={config.intro} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Mở nhận đơn">
              <TimeInput required name="start" defaultValue={config.start} />
            </Field>
            <Field label="Ngừng nhận">
              <TimeInput required name="end" defaultValue={config.end} />
            </Field>
          </div>
          <p className="text-sm text-subtle">
            Đặt hai mốc bằng nhau để nhận cả ngày. Giá chưa tính phí giao hàng.
          </p>
          <label>
            <input type="checkbox" name="enabled" defaultChecked={config.enabled} /> Mở trang đặt
            món cho khách
          </label>
          <label>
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
