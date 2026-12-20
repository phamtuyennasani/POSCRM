"use client";
import { useConfirm } from "@/components/ui/confirm";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Field, Select, Textarea } from "@/components/ui/field";
import { Tabs, Grid, useCommand, field } from "@/components/inventory/common";
import { names, samples, ownerEvent } from "@/modules/messages/shared";
import type { messageView } from "@/modules/messages/service";
type Data = Awaited<ReturnType<typeof messageView>>;
type Event = keyof typeof names;
const url = "/api/admin/messages";
const label: Record<string, string> = {
  PENDING: "Đang chờ",
  RETRYING: "Đang thử lại",
  RUNNING: "Đang gửi",
  FAILED: "Gửi lỗi",
  DONE: "Đã gửi",
};
export function Messages({ d }: { d: Data }) {
  const ask = useConfirm();
  const [tab, set] = useState(0),
    [channel, via] = useState("EMAIL"),
    [group, choose] = useState("");
  const { save, busy } = useCommand();
  const manual = d.templates.find((t) => t.event === "BULK" && t.channel === channel);
  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={["Khách hàng", "Tin nhắn"]}
        title="Tin nhắn"
        description="Zalo theo sự kiện, SMS và email theo nhóm khách."
      />
      <Tabs
        items={["Tin tự động", "Gửi theo nhóm", "Lịch sử gửi", "Cảnh báo cho chủ quán"]}
        tab={tab}
        set={(t) => {
          if (t === 1 && channel === "ZALO") via("EMAIL");
          set(t);
        }}
      />
      {!d.ready && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Chưa kết nối dịch vụ gửi tin. Bạn có thể soạn và lưu mẫu. Chưa gửi tin ra ngoài.
        </p>
      )}
      {tab === 0 || tab === 3 ? (
        <Card className="space-y-3 p-5">
          {tab === 3 && (
            <Field label="Kênh cảnh báo">
              <Select value={channel} onChange={(e) => via(e.target.value)}>
                <option>EMAIL</option>
                <option>SMS</option>
                <option>ZALO</option>
              </Select>
            </Field>
          )}
          <Grid labels={["Sự kiện", "Kênh", "Mẫu tin", "Đang dùng", ""]}>
            {(Object.keys(names) as Event[])
              .filter((event) => event !== "BULK" && ownerEvent(event) === (tab === 3))
              .map((event) => {
                const ch = tab === 3 ? channel : "ZALO",
                  t = d.templates.find((r) => r.event === event && r.channel === ch);
                const form = ch + "-" + event;
                return (
                  <tr key={form}>
                    <td className="font-semibold">{names[event]}</td>
                    <td>{ch}</td>
                    <td className="w-1/2">
                      <form
                        id={form}
                        className="space-y-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          await save(
                            {
                              op: "template",
                              event,
                              channel: ch,
                              body: field(f, "body"),
                              destination: field(f, "destination"),
                              enabled: f.has("enabled"),
                            },
                            url,
                          );
                        }}
                      >
                        <Textarea
                          className="min-h-20"
                          aria-label={names[event]}
                          name="body"
                          defaultValue={t?.body ?? samples[event]}
                          required
                          maxLength={1500}
                        />
                        {tab === 3 && (
                          <Input
                            name="destination"
                            aria-label={"Người nhận " + names[event]}
                            placeholder={
                              ch === "EMAIL" ? "Email chủ quán" : "Số điện thoại chủ quán"
                            }
                            defaultValue={t?.destination ?? ""}
                          />
                        )}
                      </form>
                    </td>
                    <td>
                      <label>
                        <input
                          type="checkbox"
                          form={form}
                          defaultChecked={!!t?.enabled}
                          disabled={!d.ready && !t?.enabled}
                          name="enabled"
                          aria-label={"Bật " + names[event]}
                        />
                      </label>
                    </td>
                    <td>
                      <Button type="submit" form={form} disabled={busy}>
                        Lưu
                      </Button>
                    </td>
                  </tr>
                );
              })}
          </Grid>
          <p className="text-sm text-muted">
            Giữ nguyên các trường trong ngoặc nhọn để tự điền dữ liệu khi gửi.
          </p>
        </Card>
      ) : tab === 1 ? (
        <Card className="p-5">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                body = field(f, "body");
              if ((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "template") {
                await save({ op: "template", event: "BULK", body, channel, enabled: false }, url);
                return;
              }
              if (
                await ask({
                  title: "Gửi tin nhắn cho khách?",
                  message: `Gửi qua ${channel} đến các khách đã chọn bằng dịch vụ đã cấu hình.`,
                  action: "Gửi tin",
                })
              )
                await save(
                  {
                    op: "send",
                    body,
                    channel,
                    customers: group ? [] : f.getAll("customer"),
                    group: group || undefined,
                  },
                  url,
                );
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kênh gửi">
                <Select
                  value={channel === "ZALO" ? "EMAIL" : channel}
                  onChange={(e) => via(e.target.value)}
                >
                  <option>EMAIL</option>
                  <option>SMS</option>
                </Select>
              </Field>
              <Field label="Người nhận">
                <Select value={group} onChange={(e) => choose(e.target.value)}>
                  <option value="">Tự chọn khách</option>
                  {d.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {!group && (
              <div className="grid max-h-52 grid-cols-1 gap-2 overflow-y-auto p-1.5 sm:grid-cols-2">
                {d.customers.map((c) => (
                  <label
                    key={c.id}
                    className="flex min-w-0 items-center gap-2 text-sm wrap-anywhere"
                  >
                    <input
                      type="checkbox"
                      name="customer"
                      value={c.id}
                      disabled={channel === "EMAIL" && !c.email}
                    />
                    {c.name} · {channel === "EMAIL" ? (c.email ?? "Thiếu email") : c.phone}
                  </label>
                ))}
              </div>
            )}
            <Field label="Mẫu tin">
              <Textarea
                name="body"
                key={channel}
                defaultValue={manual?.body ?? samples.BULK}
                required
                maxLength={1500}
                className="min-h-32"
              />
            </Field>
            <div className="flex gap-3">
              <Button type="submit" value="template" disabled={busy}>
                Lưu mẫu
              </Button>
              <Button type="submit" variant="primary" disabled={busy || !d.ready}>
                Gửi tin
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <Card className="p-5">
          <Grid labels={["Thời điểm", "Sự kiện", "Kênh", "Người nhận", "Nội dung", "Trạng thái"]}>
            {d.logs.map((m) => (
              <tr key={m.id}>
                <td>{new Date(m.createdAt).toLocaleString("vi-VN")}</td>
                <td>{names[m.event as Event]}</td>
                <td>{m.channel}</td>
                <td>{m.destination}</td>
                <td>{m.body}</td>
                <td>
                  {m.sentAt ? "Đã gửi" : label[m.job?.status ?? "PENDING"]} · {m.job?.attempts ?? 0}{" "}
                  lần
                </td>
              </tr>
            ))}
          </Grid>
          {!d.logs.length && <p className="p-3 text-sm text-subtle">Chưa có tin nhắn nào.</p>}
        </Card>
      )}
    </div>
  );
}
