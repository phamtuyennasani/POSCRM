"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, ScanLine, ShieldCheck } from "lucide-react";
import { LogoMark } from "@/components/ui/logo";
import { Field, Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/client/api";
import { hhmm } from "@/modules/staff/pay";
import type { ClockLookup, ClockShift } from "@/modules/staff/clock-shared";
import { openScan, type PhoneScan } from "./phone";
import { ClockCamera } from "./camera";

const actionName = (s: ClockShift) =>
  s.action === "DONE" ? "Đã chấm" : s.action === "IN" ? "Vào ca" : "Ra ca";
function ShiftInfo({ row }: { row: ClockShift }) {
  return (
    <div className="min-w-0">
      <b>{row.name}</b>
      <p className="mt-1 text-xs text-muted">
        {row.day.split("-").reverse().join("/")} · {hhmm(row.start)} – {hhmm(row.end)}
        {row.end >= 1440 ? " (+1 ngày)" : ""}
      </p>
    </div>
  );
}
function ScanForm({ scan, finish }: { scan: PhoneScan; finish: (message: string) => void }) {
  const [username, user] = useState(""),
    [pin, setPin] = useState("");
  const [status, setStatus] = useState<ClockLookup | null>(null);
  const [shift, select] = useState<ClockShift | null>(null);
  const [error, showError] = useState(""),
    [busy, wait] = useState(false),
    [seconds, left] = useState(() => Math.ceil((scan.until - Date.now()) / 1000));
  useEffect(() => {
    const timer = setInterval(
      () => left(Math.max(0, Math.ceil((scan.until - Date.now()) / 1000))),
      500,
    );
    return () => clearInterval(timer);
  }, [scan]);
  async function submit(photo?: string, requestId?: string) {
    if (busy) return;
    wait(true);
    showError("");
    try {
      if (shift && photo && requestId) {
        await scan.send(username, pin, { id: shift.id, action: shift.action, photo, requestId });
        finish("Đã chấm " + actionName(shift).toLowerCase() + " · " + shift.name);
      } else {
        const lookup = await scan.send<ClockLookup>(username, pin);
        setStatus(lookup);
      }
    } catch (e) {
      showError(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  if (!seconds && !busy)
    return (
      <p role="alert" className="text-sm text-warn-900">
        Lượt quét đã hết hạn. Quét mã QR mới tại quầy để tiếp tục.
      </p>
    );
  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-line pb-3 text-sm">
        <span className="inline-flex items-center gap-1.5 font-semibold text-brand-800">
          <ShieldCheck size={17} /> Đã quét mã tại quầy
        </span>
        <span className="inline-flex items-center gap-1 text-muted tabular-nums">
          <Clock3 size={15} /> {seconds} giây
        </span>
      </div>
      {!status ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="Tên đăng nhập">
            <Input
              name="user"
              autoComplete="off"
              autoCapitalize="none"
              required
              value={username}
              onChange={(e) => user(e.target.value)}
            />
          </Field>
          <Field label="PIN cá nhân">
            <Input
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              autoComplete="off"
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </Field>
          <p className="text-sm text-muted">
            Lần đầu sử dụng, hệ thống gửi yêu cầu duyệt thiết bị này cho quản lý. Hãy dùng trình
            duyệt thường trên điện thoại cá nhân.
          </p>
          <Button type="submit" size="lg" className="w-full" variant="primary" loading={busy}>
            Xem ca làm việc
          </Button>
        </form>
      ) : status.pending ? (
        <>
          <h2 className="text-lg font-semibold">Chờ quản lý duyệt thiết bị</h2>
          <div className="rounded-xl bg-brand-50 px-4 py-4 text-center text-brand-900">
            <div className="text-sm">Mã đối chiếu của {username}</div>
            <strong className="font-mono text-2xl tracking-wider">{status.code}</strong>
          </div>
          <p className="text-sm text-muted">
            Đưa điện thoại cho quản lý đối chiếu mã. Nếu hết thời gian, hãy quét mã mới sau khi được
            duyệt.
          </p>
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            loading={busy}
            onClick={() => void submit()}
          >
            Kiểm tra lại
          </Button>
        </>
      ) : shift ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <ShiftInfo row={shift} />
            <b className="text-brand-800">{actionName(shift)}</b>
          </div>
          <ClockCamera
            label={actionName(shift)}
            busy={busy}
            onConfirm={(photo, id) => void submit(photo, id)}
            onBack={() => {
              select(null);
              showError("");
            }}
          />
        </>
      ) : (
        <>
          <div>
            <h2 className="text-lg font-semibold">Chọn ca cần chấm</h2>
            <p className="text-sm text-muted">
              {username} · Thiết bị {status.code}
            </p>
          </div>
          {!status.rows.length && <p>Chưa có ca trong lịch. Liên hệ quản lý để xếp ca.</p>}
          {status.rows.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 border-t border-line pt-3 text-sm"
            >
              <ShiftInfo row={r} />
              <Button
                variant="primary"
                disabled={r.action === "DONE"}
                onClick={() => {
                  select(r);
                  showError("");
                }}
              >
                {actionName(r)}
              </Button>
            </div>
          ))}
          <p className="text-sm text-muted">
            Khi chọn ca, bạn sẽ cần mở camera trước và chụp ảnh để xác nhận.
          </p>
        </>
      )}
      {error && (
        <div role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger-700">
          {error}
        </div>
      )}
    </>
  );
}

export default function Clock() {
  const [scan, setScan] = useState<PhoneScan | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "help" | "error" | "done">("loading");
  const [note, msg] = useState("");
  useEffect(() => {
    let serial = 0;
    const read = async () => {
      const id = ++serial;
      setScan(null);
      const code = location.hash.slice(1);
      if (!code) {
        setState("help");
        return;
      }
      // Mã nằm sau # nên không gửi trong URL tới máy chủ. Xóa ngay khỏi lịch sử trang.
      history.replaceState(history.state, "", location.pathname);
      setState("loading");
      try {
        const s = await openScan(code);
        if (serial === id) {
          setScan(s);
          setState("ready");
        }
      } catch (e) {
        if (serial === id) {
          msg(errorMessage(e));
          setState("error");
        }
      }
    };
    const timer = setTimeout(read, 0);
    window.addEventListener("hashchange", read);
    return () => {
      serial++;
      clearTimeout(timer);
      window.removeEventListener("hashchange", read);
    };
  }, []);
  return (
    <main className="grid min-h-dvh place-items-center bg-soft px-4 py-6">
      <section className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-white p-5 shadow-lift sm:p-6">
        <div className="flex items-center gap-2 font-semibold text-ink">
          <LogoMark dark size={32} /> PosCRM
        </div>
        <h1 className="text-2xl font-bold">Chấm công tại quán</h1>
        {state === "loading" && <p role="status">Đang kiểm tra mã và thiết bị…</p>}
        {state === "ready" && scan && (
          <ScanForm
            key={scan.until}
            scan={scan}
            finish={(message) => {
              setScan(null);
              setState("done");
              msg(message);
            }}
          />
        )}
        {state === "done" && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl bg-brand-50 p-4 font-semibold text-brand-800"
          >
            <CheckCircle2 size={22} />
            {note}
          </div>
        )}
        {state === "error" && (
          <p role="alert" className="text-danger-700">
            {note}
          </p>
        )}
        {state === "help" && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 text-lg font-semibold text-brand-800">
              <ScanLine size={24} />
              Quét QR đang hiển thị tại quầy
            </div>
            <p>
              Dùng camera điện thoại cá nhân trong mạng quán. Mở đường dẫn vừa quét, nhập tên đăng
              nhập và PIN rồi chọn ca.
            </p>
            <p className="text-sm text-muted">
              Cần quét mã mới và chụp ảnh cho từng lượt vào, ra. Mã cũ đã in không còn dùng được.
            </p>
          </div>
        )}
        {state === "done" && (
          <p className="text-sm text-muted">
            Bạn có thể đóng trang. Hãy quét mã mới ở lượt tiếp theo.
          </p>
        )}
        <a className="block text-center text-sm font-semibold text-brand-700" href="/dang-nhap">
          Về đăng nhập
        </a>
      </section>
    </main>
  );
}
