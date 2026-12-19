"use client";
import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { hhmm } from "@/modules/staff/pay";
import { Field, Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
type Shift = { id: string; name: string; day: string; start: number; end: number; action: string };
export default function Clock() {
  const [rows, set] = useState<Shift[]>([]),
    [note, msg] = useState(""),
    [busy, wait] = useState(false);
  return (
    <main className="grid min-h-dvh place-items-center bg-soft px-4">
      <form
        className="w-full max-w-md space-y-4 rounded-3xl border border-line bg-white p-6"
        onChange={() => {
          set([]);
          msg("");
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const f = e.currentTarget,
            b = new FormData(f),
            id = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") || undefined;
          const action = rows.find((r) => r.id === id)?.action ?? "IN";
          wait(true);
          try {
            const data = await apiFetch<{ rows: Shift[] }>("/api/clock", {
              body: {
                username: b.get("user"),
                pin: b.get("pin"),
                source: location.search.includes("qr=1") ? "QR" : "PIN",
                id,
                action,
              },
              idempotencyKey: newKey(),
            });
            if (id) {
              msg(action === "IN" ? "Đã chấm vào ca" : "Đã chấm ra ca");
              set([]);
              f.reset();
            } else {
              set(data.rows);
              msg(data.rows.length ? "Chọn ca cần chấm" : "Chưa có ca trong lịch");
            }
          } catch (e) {
            msg(errorMessage(e));
          } finally {
            wait(false);
          }
        }}
      >
        <p className="font-bold text-brand-700">PosCRM</p>
        <h1 className="text-2xl font-bold">Chấm công tại quán</h1>
        <Field label="Tên đăng nhập">
          <Input name="user" autoComplete="off" required />
        </Field>
        <Field label="PIN cá nhân">
          <Input
            name="pin"
            type="password"
            inputMode="numeric"
            pattern="[0-9]{4}"
            required
            maxLength={4}
            autoComplete="off"
          />
        </Field>
        {!rows.length && (
          <Button className="w-full" variant="primary" loading={busy} type="submit">
            Xem ca làm việc
          </Button>
        )}
        <p role="status" className="text-sm font-semibold text-brand-800">
          {note}
        </p>
        {rows.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-2 text-sm">
            <span>
              {r.name} · {r.day}
              <br />
              {hhmm(r.start)} – {hhmm(r.end)}
            </span>
            <Button
              value={r.id}
              type="submit"
              disabled={busy || r.action === "DONE"}
              variant="primary"
            >
              {r.action === "DONE" ? "Đã chấm" : r.action === "IN" ? "Vào ca" : "Ra ca"}
            </Button>
          </div>
        ))}
        <a className="block text-center text-sm text-brand-700" href="/dang-nhap">
          Về đăng nhập
        </a>
      </form>
    </main>
  );
}
