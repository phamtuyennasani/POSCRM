"use client";
import { useConfirm } from "@/components/ui/confirm";
import { PageHeader } from "@/components/admin/page-header";
import Link from "next/link";
import { Card, Empty } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Grid, useCommand } from "@/components/inventory/common";
import { QrLink } from "@/components/staff/qr-link";
import type { pendingRequests } from "@/modules/guest/requests";
import type { GuestPolicy } from "@/generated/prisma/client";
import { useBranchLink } from "@/lib/client/branch-scope";
import { useId, useRef, useState } from "react";
export const labels: Record<string, string> = {
  PENDING: "Chờ xác nhận",
  EXPIRED: "Đã hết hạn",
  ACCEPTED: "Đã xác nhận",
  REJECTED: "Đã bỏ",
  HANDLED: "Đã xử lý",
};
const settings = {
  enabled: "Cho khách gọi món bằng QR",
  autoSend: "Gửi thẳng vào bếp, bỏ bước xác nhận",
  booking: "Khách tự đặt bàn",
  invoice: "In mã nhập hóa đơn trên tạm tính",
  voice: "Đọc số tiền qua loa thu ngân",
  autoPay: "Tự thu và in khi báo có khớp",
};
type Pair = { id: string; name: string };
export function QrAdmin({
  p,
  tables,
  items,
  rows,
  book,
  base,
  credit,
  gateway,
}: {
  p: GuestPolicy | null;
  tables: (Pair & { area: string; path: string })[];
  items: Pair[];
  rows: Awaited<ReturnType<typeof pendingRequests>>;
  book: string;
  base: string;
  credit: boolean;
  gateway: boolean;
}) {
  const ask = useConfirm();
  const { save, busy } = useCommand();
  const link = useBranchLink();
  // Xem gộp thì trang có nhiều biểu mẫu cài đặt, mỗi chi nhánh một cái
  const formId = useId();
  const rotate = useRef<HTMLInputElement>(null);
  const [search, set] = useState("");
  const areas = [...new Set(tables.map((t) => t.area))];
  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={["Quán", "Gọi món bằng QR"]}
        title="Gọi món bằng QR"
        description="Tối đa 10 yêu cầu mỗi bàn trong một giờ. Yêu cầu chưa xác nhận tự hết hạn sau 15 phút."
        actions={
          <>
            <Button onClick={() => window.print()}>In mã bàn</Button>
            <Button form={formId} type="submit" variant="primary" loading={busy}>
              Lưu cài đặt
            </Button>
          </>
        }
      />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(320px,0.8fr)_1.5fr]">
        <form
          id={formId}
          className="space-y-4 print:hidden"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const n = (k: string) => (f.get(k) ? Number(f.get(k)) : null);
            const d = {
              ...Object.fromEntries(Object.keys(settings).map((k) => [k, f.has(k)])),
              lat: n("lat"),
              lng: n("lng"),
              radius: n("radius") ?? 0,
              rotate: f.has("rotate"),
              hidden: f.getAll("hidden"),
            };
            if (
              d.rotate &&
              !(await ask({
                title: "Đổi mã QR của quán?",
                message: `Mã bàn và đường dẫn đặt bàn cũ sẽ hết hiệu lực. Các yêu cầu đang chờ sẽ bị hủy.`,
                action: "Đổi mã",
                danger: true,
              }))
            )
              return;
            if ((await save({ op: "settings", d }, "/api/guest-desk")) && rotate.current)
              rotate.current.checked = false;
          }}
        >
          <Card className="space-y-4 p-5">
            <h2 className="font-bold">Cài đặt</h2>
            {(Object.keys(settings) as (keyof typeof settings)[]).map((k) => (
              <label
                key={k}
                className="flex items-center justify-between gap-3 text-sm font-medium"
              >
                {settings[k]}
                <input
                  type="checkbox"
                  name={k}
                  disabled={(k === "autoPay" && !credit) || (k === "invoice" && !base)}
                  defaultChecked={!!p?.[k]}
                />
              </label>
            ))}
            {gateway ? (
              <p className="text-xs text-subtle">
                Tiền về đang do cổng báo tiền (Pay2S, SePay) báo. Bật tắt tự ghi thu ở Cài đặt chung
                → Thanh toán.
              </p>
            ) : (
              !credit && (
                <p className="text-xs text-subtle">
                  Chưa cấu hình dịch vụ báo có. Thu ngân vẫn xác nhận chuyển khoản bằng tay.
                </p>
              )
            )}
            {!base && (
              <p className="text-xs text-subtle">
                Mã bàn dùng địa chỉ đang mở. Cần cấu hình địa chỉ quán trước khi in QR nhập thông
                tin hóa đơn.
              </p>
            )}
            <Field label="Bán kính gọi món (m), nhập 0 để tắt">
              <Input name="radius" type="number" min={0} max={5000} defaultValue={p?.radius ?? 0} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Vĩ độ">
                <Input type="number" name="lat" step="any" defaultValue={p?.lat ?? ""} />
              </Field>
              <Field label="Kinh độ">
                <Input type="number" name="lng" step="any" defaultValue={p?.lng ?? ""} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-danger-700">
              <input ref={rotate} name="rotate" type="checkbox" />
              Đổi toàn bộ mã khi lưu
            </label>
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="font-bold">Ẩn món trên thực đơn QR</h2>
            <Input placeholder="Tìm món" value={search} onChange={(e) => set(e.target.value)} />
            <div className="max-h-64 space-y-2 overflow-auto p-1.5">
              {items.map((i) => (
                <label
                  key={i.id}
                  className={
                    i.name.toLowerCase().includes(search.toLowerCase())
                      ? "flex items-center gap-2 text-sm"
                      : "hidden"
                  }
                >
                  <input
                    type="checkbox"
                    name="hidden"
                    value={i.id}
                    defaultChecked={(p?.hidden as string[] | undefined)?.includes(i.id)}
                  />
                  {i.name}
                </label>
              ))}
            </div>
          </Card>
          {p?.booking && (
            <Card className="p-5">
              <h2 className="font-bold">Đặt bàn trực tuyến</h2>
              <QrLink path={book} title="Đặt bàn" />
            </Card>
          )}
        </form>
        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <h2 className="mb-3 font-bold">Mã QR từng bàn</h2>
            {!p?.enabled && (
              <p className="mb-4 text-sm text-subtle">
                Thực đơn QR đang tắt. Lưu cài đặt trước khi thử mã.
              </p>
            )}
            {!tables.length && (
              <Empty title="Chi nhánh này chưa có bàn">
                <Link href={link("/quan-ly/ban")} className="font-semibold text-brand-700">
                  Thêm khu vực và bàn
                </Link>
              </Empty>
            )}
            {areas.map((area) => {
              const list = tables.filter((t) => t.area === area);
              return (
                <section key={area} className="mt-5 first-of-type:mt-0">
                  <h3 className="mb-2 text-sm font-semibold">
                    {area} <span className="font-normal text-subtle">· {list.length} bàn</span>
                  </h3>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(162px,1fr))] gap-3">
                    {list.map((t) => (
                      <div
                        className="break-inside-avoid rounded-xl border border-line p-3 text-center [&_a]:justify-center [&_div]:justify-center [&_a]:flex-wrap print:[&_a]:text-[0px]"
                        key={t.id}
                      >
                        <b className="mb-1 block text-[15px]">{t.name}</b>
                        <QrLink path={t.path} title={t.name} />
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </Card>
          <Card className="space-y-3 p-4 print:hidden">
            <h2 className="font-bold">Yêu cầu gần đây</h2>
            <Grid labels={["Giờ", "Bàn", "Yêu cầu", "Trạng thái"]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.created).toLocaleTimeString("vi-VN")}</td>
                  <td>{r.tableName}</td>
                  <td>
                    {r.kind === "CALL"
                      ? "Gọi nhân viên"
                      : r.kind === "BILL"
                        ? "Thanh toán"
                        : r.lines.map((l, i) => (
                            <p key={i}>
                              {l.quantity} × {l.name} {l.reason && " · Bỏ vì " + l.reason}
                            </p>
                          ))}
                  </td>
                  <td>{labels[r.status]}</td>
                </tr>
              ))}
            </Grid>
            {!rows.length && <p className="text-sm text-subtle">Chưa có yêu cầu.</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
