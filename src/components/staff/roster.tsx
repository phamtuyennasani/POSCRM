"use client";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, Empty } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import {
  Grid,
  Stats,
  Modal,
  Text,
  Choice,
  useCommand,
  field,
  money,
} from "@/components/inventory/common";
import type { roster } from "@/modules/staff/service";
import { hhmm, attendance } from "@/modules/staff/pay";
import { addDays } from "@/modules/reports/shared";
import { QrLink } from "./qr-link";
type Roster = Awaited<ReturnType<typeof roster>>;
const actions: Record<string, string> = {
  employee: "Hồ sơ nhân viên",
  leave: "Cho nghỉ việc",
  shift: "Ca làm việc",
  assign: "Xếp ca",
  change: "Đổi ca, làm thay",
  mark: "Chấm công",
  copy: "Sao chép tuần trước",
};
const status: Record<string, string> = {
  WORK: "Đi làm",
  PAID: "Nghỉ có lương",
  UNPAID: "Nghỉ không lương",
};
const fmt = (d: string) => d.split("-").reverse().join("/");
const week = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
export function RosterView({ d, time, today }: { d: Roster; time: boolean; today: string }) {
  const { start, end, staff, shifts, rows } = d;
  const [modal, set] = useState(""),
    [person, choose] = useState(""),
    [date, onDate] = useState(start),
    [id, pick] = useState(""),
    [selected, select] = useState<string[]>([]);
  const { save, busy } = useCommand();
  const run = (o: unknown) => save(o, "/api/admin/staff");
  const name = (id: string) => staff.find((s) => s.id === id)?.name;
  const active = staff.filter((e) => !e.leftOn);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const current = rows.find((r) => r.id === id);
  const nav = (n: number) => "?day=" + addDays(start, n * (time ? 1 : 7));
  function open(m: string, e = "", day = start, s = "") {
    choose(e);
    onDate(day);
    pick(s);
    set(m);
  }
  const title = time ? "Chấm công" : "Lịch làm việc";
  const visible = rows.filter((r) => r.day === start);
  const selectedIds = selected.filter((id) => visible.some((r) => r.id === id));
  return (
    <div className="space-y-5">
      <PageHeader
        title={title}
        crumbs={["Nhân viên", title]}
        description={time ? fmt(start) : "Tuần " + fmt(start) + " – " + fmt(end)}
        actions={
          <>
            <a href={nav(-1)} className="p-2 text-sm text-brand-700">
              ← {time ? "Ngày" : "Tuần"} trước
            </a>
            <a className="rounded-lg border border-line bg-white px-3 py-2 text-sm" href="?">
              Hôm nay
            </a>
            <a href={nav(1)} className="p-2 text-sm text-brand-700">
              {time ? "Ngày" : "Tuần"} sau →
            </a>
            {time ? (
              <Button variant="primary" disabled={!visible.length} onClick={() => open("mark")}>
                Chấm công hàng loạt
              </Button>
            ) : (
              <>
                <Button onClick={() => open("employee")}>+ Nhân viên</Button>
                <Button onClick={() => open("copy")}>Sao chép tuần trước</Button>
                <Button variant="primary" onClick={() => open("shift")}>
                  + Ca làm việc
                </Button>
              </>
            )}
          </>
        }
      />
      {!time ? (
        <>
          <Card className="p-4">
            <Grid
              labels={["Nhân viên", ...days.map((day, i) => week[i] + " " + fmt(day).slice(0, 5))]}
            >
              {staff.map((e) => (
                <tr key={e.id}>
                  <td>
                    <button
                      onClick={() => open("leave", e.id)}
                      className="text-left font-semibold text-brand-950"
                    >
                      {e.name}
                    </button>
                    <div className="text-xs text-subtle">{e.leftOn ? "Đã nghỉ việc" : e.title}</div>
                  </td>
                  {days.map((day) => (
                    <td key={day}>
                      {rows
                        .filter((r) => r.employeeId === e.id && r.day === day)
                        .map((r) => (
                          <button
                            key={r.id}
                            onClick={() => open("change", e.id, day, r.id)}
                            className={
                              "my-1 block rounded-lg px-3 py-1.5 text-xs font-semibold " +
                              (r.shift.start < 720
                                ? "bg-brand-100 text-brand-900"
                                : r.shift.start >= 1020
                                  ? "bg-blue-50 text-blue-800"
                                  : "bg-amber-50 text-amber-900")
                            }
                          >
                            {r.shift.name}
                          </button>
                        ))}
                      {!e.leftOn && e.joined <= day ? (
                        <button
                          className="rounded-lg bg-sunk px-2 py-1 text-xs text-subtle hover:bg-brand-100"
                          aria-label={"Xếp ca " + e.name + " " + day}
                          disabled={!shifts.length}
                          onClick={() => open("assign", e.id, day)}
                        >
                          + Ca
                        </button>
                      ) : null}
                    </td>
                  ))}
                </tr>
              ))}
            </Grid>
            {!staff.length && (
              <Empty title="Chưa có hồ sơ nhân viên">
                Thêm nhân viên và ca làm việc để bắt đầu xếp lịch.
              </Empty>
            )}
          </Card>
          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="space-y-3 p-5">
              <h2 className="font-bold">Ca làm việc</h2>
              <Grid labels={["Ca", "Giờ làm", "Được chấm công", "Nghỉ giữa ca"]}>
                {shifts.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>
                      {hhmm(s.start)} – {hhmm(s.end)}
                      {s.end >= 1440 ? " (+1)" : ""}
                    </td>
                    <td>
                      {hhmm(s.start - s.window)} – {hhmm(s.end + s.window)}
                    </td>
                    <td>{s.breakMin} phút</td>
                  </tr>
                ))}
              </Grid>
            </Card>
            <Card className="space-y-3 p-5">
              <h2 className="font-bold">Đổi ca, làm thay</h2>
              <p className="text-sm text-subtle">
                Chọn một ca trên lịch để đổi người phụ trách. Chỉ đổi được các ca chưa chấm công.
              </p>
              {rows
                .filter((r) => !r.sheet)
                .slice(0, 6)
                .map((r) => (
                  <div key={r.id} className="flex items-center justify-between text-sm">
                    <span>
                      {name(r.employeeId)} · {r.shift.name} · {fmt(r.day)}
                    </span>
                    <Button size="sm" onClick={() => open("change", r.employeeId, r.day, r.id)}>
                      Đổi ca
                    </Button>
                  </div>
                ))}
            </Card>
          </div>
        </>
      ) : (
        <>
          <Stats
            rows={[
              [
                "Đang làm",
                visible.filter((r) => r.sheet?.status === "WORK" && r.sheet.departed === null)
                  .length,
              ],
              ["Đi muộn", visible.filter((r) => attendance(r).late).length],
              ["Nghỉ", visible.filter((r) => r.sheet && r.sheet.status !== "WORK").length],
              ["Làm thêm", visible.reduce((s, r) => s + attendance(r).overtime, 0) + " phút"],
            ]}
          />
          <div className="grid items-start gap-4 xl:grid-cols-[1fr_280px]">
            <Card className="min-w-0 p-3">
              <Grid
                labels={[
                  "",
                  "Nhân viên",
                  "Ca",
                  "Vào",
                  "Ra",
                  "Muộn",
                  "Về sớm",
                  "Thêm",
                  "Trạng thái",
                ]}
              >
                {visible.map((r) => {
                  const t = attendance(r);
                  return (
                    <tr key={r.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"Chọn " + name(r.employeeId)}
                          checked={selected.includes(r.id)}
                          onChange={(ev) =>
                            select(
                              ev.currentTarget.checked
                                ? [...selected, r.id]
                                : selected.filter((x) => x !== r.id),
                            )
                          }
                        />
                      </td>
                      <td className="font-semibold">{name(r.employeeId)}</td>
                      <td>{r.shift.name}</td>
                      <td>{hhmm(r.sheet?.arrived)}</td>
                      <td>{hhmm(r.sheet?.departed)}</td>
                      <td className="text-amber-800">{t.late ? t.late + "′" : "—"}</td>
                      <td>{t.early ? t.early + "′" : "—"}</td>
                      <td>{t.overtime ? t.overtime + "′" : "—"}</td>
                      <td>
                        <Button
                          size="sm"
                          variant={r.sheet ? "soft" : "outline"}
                          onClick={() => open("mark", r.employeeId, start, r.id)}
                        >
                          {r.sheet
                            ? r.sheet.status === "WORK" && r.sheet.departed === null
                              ? "Đang làm"
                              : status[r.sheet.status]
                            : "Chấm công"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </Grid>
              {!visible.length && (
                <Empty title="Chưa có ca trong ngày">
                  <a className="text-brand-700" href={"/quan-ly/lich-lam-viec?day=" + start}>
                    Xếp lịch làm việc
                  </a>
                </Empty>
              )}
            </Card>
            <div className="space-y-4">
              <Card className="space-y-3 p-5">
                <h2 className="font-bold">Chấm công bằng QR</h2>
                <QrLink path="/cham-ca?qr=1" title="Mã chấm công" />
                <p className="text-sm text-subtle">
                  Mở trang quản lý bằng địa chỉ mạng của quán trước khi in mã. Nhân viên dùng PIN cá
                  nhân để xác nhận.
                </p>
                <a className="font-semibold text-brand-700" href="/cham-ca">
                  Chấm công tại quầy →
                </a>
              </Card>
              <Card className="space-y-3 p-5">
                <h2 className="font-bold">Vi phạm và tiền phạt</h2>
                {visible
                  .filter((r) => r.sheet?.violation)
                  .map((r) => (
                    <p key={r.id} className="text-sm">
                      {name(r.employeeId)} · {r.sheet?.violation} · {money(r.sheet!.fine)}đ
                    </p>
                  ))}
                <p className="text-sm text-subtle">Ghi nhận theo từng dòng chấm công.</p>
              </Card>
            </div>
          </div>
        </>
      )}
      {modal && (
        <Modal
          title={actions[modal]}
          busy={busy}
          close={() => set("")}
          submit={async (f) => {
            const get = (k: string) => field(f, k),
              n = (k: string) => Number(get(k));
            if (modal === "employee")
              return run({
                op: modal,
                name: get("name"),
                title: get("title"),
                joined: get("joined"),
                userId: get("user") || null,
              });
            if (modal === "leave") return run({ op: modal, id: person });
            if (modal === "shift")
              return run({
                op: modal,
                name: get("name"),
                start: get("start"),
                end: get("end"),
                window: n("window"),
                breakMin: n("breakMin"),
              });
            if (modal === "copy") return run({ op: modal, start });
            if (modal === "assign")
              return run({
                op: modal,
                day: date,
                employeeId: person,
                shiftId: get("shift"),
                weeks: n("weeks"),
              });
            if (modal === "change") {
              const [kind, value] = get("target").split(":");
              return run({ op: modal, id, ...(value ? { [kind]: value } : {}) });
            }
            const ok = await run({
              op: "mark",
              ids: id
                ? [id]
                : selectedIds.length
                  ? selectedIds
                  : visible.filter((r) => !r.sheet).map((r) => r.id),
              status: get("status"),
              arrived: get("arrived") || undefined,
              departed: get("departed") || undefined,
              violation: get("violation"),
              fine: n("fine"),
            });
            if (ok) select([]);
            return ok;
          }}
        >
          {modal === "employee" && (
            <>
              <Text label="Họ tên" name="name" />
              <Text label="Chức danh" name="title" />
              <Field label="Ngày vào làm">
                <Input name="joined" type="date" required defaultValue={today} />
              </Field>
              <Field label="Tài khoản đăng nhập">
                <Select name="user">
                  <option value="">Chưa liên kết</option>
                  {d.users
                    .filter((u) => !staff.some((s) => s.userId === u.id))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName}
                      </option>
                    ))}
                </Select>
              </Field>
            </>
          )}
          {modal === "leave" && (
            <p>Cho {name(person)} nghỉ việc từ hôm nay và khóa đăng nhập tại chi nhánh?</p>
          )}
          {modal === "shift" && (
            <>
              <Text label="Tên ca" name="name" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Giờ bắt đầu">
                  <Input type="time" name="start" defaultValue="08:00" required />
                </Field>
                <Field label="Giờ kết thúc">
                  <Input type="time" name="end" defaultValue="17:00" required />
                </Field>
              </div>
              <Text name="breakMin" label="Nghỉ giữa ca (phút)" numeric="money" value={60} />
              <Text
                name="window"
                label="Cho chấm trước và sau ca (phút)"
                numeric="money"
                value={60}
              />
            </>
          )}
          {modal === "copy" && (
            <p>
              Chép toàn bộ lịch làm tuần trước sang tuần bắt đầu {fmt(start)}? Lịch có ca trùng sẽ
              được giữ nguyên.
            </p>
          )}
          {modal === "assign" && (
            <>
              <p>
                {name(person)} · {fmt(date)}
              </p>
              <Choice label="Ca" name="shift" items={shifts} />
              <Text
                label="Số tuần lặp lại, tính cả tuần này"
                name="weeks"
                numeric="money"
                value={1}
                max={52}
              />
            </>
          )}
          {modal === "change" && (
            <>
              <p>
                {name(person)} · {current?.shift.name} · {fmt(date)}
              </p>
              <Field label="Thay đổi">
                <Select required name="target" defaultValue="">
                  <option value="">Chọn người làm thay hoặc ca cần đổi</option>
                  {active
                    .filter((e) => e.id !== person)
                    .map((e) => (
                      <option key={e.id} value={"replace:" + e.id}>
                        {e.name} làm thay
                      </option>
                    ))}
                  {rows
                    .filter((r) => !r.sheet && r.employeeId !== person)
                    .map((r) => (
                      <option key={r.id} value={"swap:" + r.id}>
                        Đổi với {name(r.employeeId)} · {r.shift.name} · {fmt(r.day)}
                      </option>
                    ))}
                  <option value="remove">Bỏ ca</option>
                </Select>
              </Field>
            </>
          )}
          {modal === "mark" && (
            <>
              <p>
                {id
                  ? name(person) + " · " + current?.shift.name
                  : selectedIds.length
                    ? selectedIds.length + " ca đã chọn"
                    : "Tất cả ca chưa chấm"}{" "}
                · {fmt(start)}
              </p>
              <Choice
                label="Trạng thái"
                name="status"
                value={current?.sheet?.status}
                items={Object.entries(status).map(([id, name]) => ({ id, name }))}
              />
              <div className="grid grid-cols-2 gap-3">
                {["arrived", "departed"].map((k, i) => (
                  <Field key={k} label={i ? "Giờ ra" : "Giờ vào"}>
                    <Input
                      type="time"
                      name={k}
                      defaultValue={hhmm(
                        i ? current?.sheet?.departed : current?.sheet?.arrived,
                      ).replace("—", "")}
                    />
                  </Field>
                ))}
              </div>
              <p className="text-sm text-subtle">Để trống giờ khi chấm đúng lịch.</p>
              <Text
                name="violation"
                label="Loại vi phạm"
                optional
                value={current?.sheet?.violation}
              />
              <Text
                name="fine"
                label="Tiền phạt (đ)"
                numeric="money"
                value={current?.sheet?.fine ?? 0}
              />
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
