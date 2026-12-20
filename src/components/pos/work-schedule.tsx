"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { WeekPlan } from "@/app/api/pos/roster/route";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/card";
import { Modal } from "@/components/inventory/common";
import { ScheduleFields, submitSchedule, type PlanEdit } from "@/components/staff/schedule-fields";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { toast } from "@/components/ui/toast";
import { formatDayKey } from "@/lib/format";
import { hhmm } from "@/modules/staff/pay";
import { addDays } from "@/modules/reports/shared";
import { useDeskData } from "./use-desk-data";

const title = {
  shift: "Tạo ca làm việc",
  copy: "Sao chép tuần trước",
  assign: "Xếp ca",
  change: "Đổi ca, làm thay",
};
const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const endpoint = "/api/pos/roster";
type Edit = PlanEdit & { modal: keyof typeof title; requestId: string };
export function WorkSchedule({ revision, refresh }: { revision: number; refresh: () => void }) {
  const [day, navigate] = useState("");
  const [editing, edit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const result = useDeskData<WeekPlan>(endpoint + (day ? "?day=" + day : ""), revision);
  if (!result) return <p role="status">Đang tải lịch làm việc…</p>;
  if (!result.data) return <p role="alert">{result.error}</p>;
  const { start, end, staff, shifts, today } = result.data;
  const name = (id: string) => staff.find((e) => e.id === id)?.name;
  const shiftNames = shifts.map((s) => ({
    ...s,
    name: s.name + " · " + hhmm(s.start) + "–" + hhmm(s.end) + (s.end >= 1440 ? " (+1 ngày)" : ""),
  }));
  const rows = result.data.rows.map((r) => ({
    ...r,
    sheet: r.locked,
    shift: shifts.find((s) => s.id === r.shiftId) ?? { name: "Ca làm" },
  }));
  const days = weekdays.map((_, i) => addDays(start, i));
  const available = (e: WeekPlan["staff"][number], d: string) =>
    e.joined <= d && (!e.leftOn || e.leftOn > d);
  function open(modal: Edit["modal"], person = "", date = start, id = "") {
    edit({ modal, person, date, id, start, requestId: newKey("plan") });
  }
  async function save(body: unknown) {
    if (!editing || busy) return false;
    setBusy(true);
    try {
      await apiFetch(endpoint, { body, idempotencyKey: editing.requestId });
      toast.success("Đã lưu lịch làm việc");
      refresh();
      return true;
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center justify-between gap-1 max-sm:w-full">
          <Button
            className="size-11 p-0"
            aria-label="Tuần trước"
            onClick={() => navigate(addDays(start, -7))}
          >
            <ChevronLeft size={16} />
          </Button>
          <b className="num text-center text-[13px] sm:px-2 sm:text-sm">
            {formatDayKey(start)} – {formatDayKey(end)}
          </b>
          <Button
            className="size-11 p-0"
            aria-label="Tuần sau"
            onClick={() => navigate(addDays(start, 7))}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
        <Button className="max-sm:w-full" variant="ghost" onClick={() => navigate("")}>
          Hôm nay
        </Button>
        <div className="ml-auto grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto [&_button]:h-auto [&_button]:min-h-11 [&_button]:px-2 [&_button]:py-2 [&_button]:whitespace-normal sm:[&_button]:px-4">
          <Button onClick={() => open("copy")} disabled={!staff.length}>
            Sao chép tuần trước
          </Button>
          <Button variant="primary" onClick={() => open("shift")}>
            <Plus size={16} />
            Tạo ca làm việc
          </Button>
        </div>
      </div>
      {!staff.length ? (
        <Empty title="Chưa có nhân viên trong tuần">
          Chủ quán thêm hồ sơ nhân viên tại trang Quản lý để bắt đầu xếp lịch.
        </Empty>
      ) : (
        <div className="thin-scroll max-h-[52dvh] min-w-0 overflow-auto rounded-ctl border border-line">
          <table
            aria-label="Lịch làm việc trong tuần"
            className="w-full min-w-[660px] table-fixed text-sm"
          >
            <thead className="sticky top-0 z-10 bg-soft text-[13px] text-muted">
              <tr className="border-b border-line">
                <th
                  scope="col"
                  className="sticky left-0 w-[116px] bg-soft py-3 pl-3 text-left font-semibold lg:w-[138px]"
                >
                  Nhân viên
                </th>
                {days.map((d, i) => (
                  <th
                    scope="col"
                    key={d}
                    className={
                      d === today ? "bg-brand-50 py-2 font-bold text-brand-800" : "py-2 font-medium"
                    }
                  >
                    {weekdays[i]} {formatDayKey(d).slice(0, 5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staff.map((e) => (
                <tr key={e.id} className="border-b border-line-soft last:border-0">
                  <th scope="row" className="sticky left-0 bg-white p-3 text-left font-normal">
                    <b>{e.name}</b>
                    <p className="text-xs text-muted">{e.title}</p>
                  </th>
                  {days.map((d) => (
                    <td key={d} className={d === today ? "bg-brand-50 px-1 py-2" : "px-1 py-2"}>
                      <div className="flex min-w-0 flex-col items-stretch gap-1 xl:flex-row xl:flex-wrap xl:items-center">
                        {rows
                          .filter((r) => r.employeeId === e.id && r.day === d)
                          .map((r) => (
                            <button
                              key={r.id}
                              disabled={r.locked}
                              title={r.locked ? "Đã chấm công" : "Đổi hoặc bỏ ca"}
                              className="min-h-11 min-w-0 flex-1 rounded-lg bg-brand-100 px-1 text-xs font-semibold text-brand-900 hover:bg-brand-200 disabled:bg-sunk disabled:text-muted"
                              onClick={() => open("change", e.id, d, r.id)}
                            >
                              {r.shift.name}
                            </button>
                          ))}
                        {available(e, d) && (
                          <button
                            type="button"
                            aria-label={"Xếp ca " + e.name + " " + d}
                            disabled={!shifts.length}
                            title="Xếp ca"
                            className="grid min-h-11 min-w-11 place-items-center rounded-lg text-subtle only:w-full hover:bg-sunk hover:text-brand-800 disabled:opacity-40"
                            onClick={() => open("assign", e.id, d)}
                          >
                            <Plus size={17} aria-hidden />
                          </button>
                        )}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {shiftNames.map((s) => (
          <span className="rounded-lg bg-sunk px-3 py-2 text-sm text-muted" key={s.id}>
            {s.name}
          </span>
        ))}
        {!shifts.length && (
          <p className="text-sm text-muted">Tạo ca làm việc trước khi xếp lịch cho nhân viên.</p>
        )}
      </div>
      {editing && (
        <Modal
          title={title[editing.modal]}
          busy={busy}
          close={() => edit(null)}
          submit={(f) => submitSchedule(f, editing, save)}
        >
          <ScheduleFields
            {...editing}
            name={name}
            rows={rows}
            shifts={shiftNames}
            active={staff.filter((e) => available(e, editing.date))}
          />
        </Modal>
      )}
    </div>
  );
}
