"use client";
import { buttonClass } from "@/components/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateInput } from "@/components/admin/date-input";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { PageHeader } from "@/components/admin/page-header";
import { Card, Empty } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { TimeInput } from "@/components/ui/time-input";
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
import { ScheduleFields, submitSchedule } from "./schedule-fields";
import { ClockBoard, DevicePanel, ProofButton } from "./clock-admin";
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
/** Lùi, tới theo tuần (lịch làm việc) hoặc theo ngày (chấm công), giữ chi nhánh đang lọc. */
export function RosterNav({ start, time }: { start: string; time: boolean }) {
  const path = usePathname(),
    link = useBranchLink();
  const to = (n: number) => link(path + "?day=" + addDays(start, n * (time ? 1 : 7)));
  return (
    <>
      <a href={to(-1)} className={buttonClass()}>
        <ChevronLeft size={16} aria-hidden />
        {time ? "Ngày" : "Tuần"} trước
      </a>
      <a className={buttonClass()} href={link(path)}>
        Hôm nay
      </a>
      <a href={to(1)} className={buttonClass()}>
        {time ? "Ngày" : "Tuần"} sau
        <ChevronRight size={16} aria-hidden />
      </a>
    </>
  );
}
export function RosterView({
  d,
  time,
  today,
  origin,
}: {
  d: Roster;
  time: boolean;
  today: string;
  origin: string;
}) {
  const { start, end, staff, shifts, rows, qrAttendanceEnabled } = d;
  const [modal, set] = useState(""),
    [person, choose] = useState(""),
    [date, onDate] = useState(start),
    [id, pick] = useState(""),
    [selected, select] = useState<string[]>([]);
  const { save, busy } = useCommand();
  const { place } = useBranchScope(),
    link = useBranchLink();
  const run = (o: unknown) => save(o, "/api/admin/staff");
  const name = (id: string) => staff.find((s) => s.id === id)?.name;
  const active = staff.filter((e) => !e.leftOn);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const current = rows.find((r) => r.id === id);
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
            <RosterNav start={start} time={time} />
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
              matrix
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
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card className="space-y-3 p-5">
              <h2 className="font-bold">Ca làm việc</h2>
              <Grid numeric={[3]} labels={["Ca", "Giờ làm", "Được chấm công", "Nghỉ giữa ca"]}>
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
                numeric={[5, 6, 7]}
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
                  ...(qrAttendanceEnabled ? ["Đối chiếu"] : []),
                ]}
              >
                {visible.map((r) => {
                  const t = attendance(r);
                  return (
                    <tr key={r.id}>
                      <td>
                        <label>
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
                        </label>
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
                      {qrAttendanceEnabled && (
                        <td>
                          <ProofButton
                            proofs={r.proofs}
                            name={(name(r.employeeId) ?? "Nhân viên") + " · " + r.shift.name}
                            manual={r.sheet?.source === "MANUAL"}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </Grid>
              {!visible.length && (
                <Empty title="Chưa có ca trong ngày">
                  <a className="text-brand-700" href={link("/quan-ly/lich-lam-viec?day=" + start)}>
                    Xếp lịch làm việc
                  </a>
                </Empty>
              )}
            </Card>
            <div className="space-y-4">
              {qrAttendanceEnabled && (
                <>
                  <Card className="space-y-3 p-5">
                    <ClockBoard origin={origin} />
                  </Card>
                  <Card className="space-y-3 p-5">
                    <DevicePanel />
                  </Card>
                </>
              )}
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
          hint={place}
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
            if (modal !== "mark") return submitSchedule(f, { modal, person, date, id, start }, run);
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
                <DateInput name="joined" required defaultValue={today} />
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
          <ScheduleFields {...{ modal, person, date, id, start, active, shifts, rows, name }} />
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
                    <TimeInput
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
