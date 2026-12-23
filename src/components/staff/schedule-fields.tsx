"use client";
import { Field, Select } from "@/components/ui/field";
import { TimeInput } from "@/components/ui/time-input";
import { Choice, Text, field } from "@/components/inventory/common";

const fmt = (d: string) => d.split("-").reverse().join("/");
type Entry = { id: string; name: string };
export interface PlanEdit {
  modal: string;
  person: string;
  date: string;
  id: string;
  start: string;
}
type PlanRow = {
  id: string;
  employeeId: string;
  day: string;
  sheet: unknown;
  shift: { name: string };
};
export function ScheduleFields({
  modal,
  person,
  date,
  id,
  start,
  active,
  shifts,
  rows,
  name,
}: PlanEdit & {
  active: Entry[];
  shifts: Entry[];
  rows: PlanRow[];
  name: (id: string) => string | undefined;
}) {
  const current = rows.find((r) => r.id === id);
  return (
    <>
      {modal === "shift" && (
        <>
          <Text label="Tên ca" name="name" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Giờ bắt đầu">
              <TimeInput name="start" defaultValue="08:00" required />
            </Field>
            <Field label="Giờ kết thúc">
              <TimeInput name="end" defaultValue="17:00" required />
            </Field>
          </div>
          <Text name="breakMin" label="Nghỉ giữa ca (phút)" numeric="money" value={60} />
          <Text name="window" label="Cho chấm trước và sau ca (phút)" numeric="money" value={60} />
        </>
      )}
      {modal === "copy" && (
        <p>
          Chép toàn bộ lịch làm tuần trước sang tuần bắt đầu {fmt(start)}? Lịch có ca trùng sẽ được
          giữ nguyên.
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
    </>
  );
}

export function submitSchedule(
  f: FormData,
  { modal, person, date, id, start }: PlanEdit,
  run: (o: unknown) => Promise<boolean>,
) {
  const get = (k: string) => field(f, k),
    n = (k: string) => Number(get(k));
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
  return Promise.resolve(false);
}
