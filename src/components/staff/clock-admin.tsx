"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { Camera, Check, Expand, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchUrl } from "@/lib/client/branch-scope";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { CLOCK_STEP, PHOTO_DAYS, type ClockDeviceRow } from "@/modules/staff/clock-shared";
import type { roster } from "@/modules/staff/service";

const url = "/api/admin/staff/clock";

function Board({ large = false, origin }: { large?: boolean; origin: string }) {
  const [src, image] = useState(""),
    [note, message] = useState(""),
    [warn, warning] = useState("");
  const [seconds, left] = useState(0);
  const apiFetch = useBranchApi();
  useEffect(() => {
    let timer: number | undefined,
      stop = false,
      until = 0;
    const update = async () => {
      if (stop) return;
      const started = Date.now();
      if (started >= until) image("");
      try {
        const { code, remaining } = await apiFetch<{ code: string; remaining: number }>(
          url + "?qr=1",
        );
        const address = new URL("/cham-ca", origin || location.origin);
        address.hash = code;
        const png = await QRCode.toDataURL(address.href, {
          width: 640,
          margin: 3,
          errorCorrectionLevel: "M",
        });
        if (stop) return;
        until = started + remaining;
        warning(
          address.protocol !== "https:" ||
            ["localhost", "127.0.0.1", "[::1]"].includes(address.hostname)
            ? "Để quét bằng điện thoại, mở trang quản lý bằng địa chỉ https của quán."
            : "",
        );
        message("");
        if (until > Date.now()) {
          left(Math.ceil((until - Date.now()) / 1000));
          image(png);
        }
      } catch (e) {
        if (stop) return;
        image("");
        message(errorMessage(e));
        until = Date.now() + 5000;
      }
      timer = window.setTimeout(update, Math.max(100, until - Date.now() + 60));
    };
    timer = window.setTimeout(update, 0);
    const ticker = window.setInterval(() => {
      const ms = until - Date.now();
      left(Math.max(0, Math.ceil(ms / 1000)));
      if (ms <= 0) image("");
    }, 250);
    return () => {
      stop = true;
      window.clearInterval(ticker);
      window.clearTimeout(timer);
    };
  }, [origin, apiFetch]);
  return (
    <div className="space-y-3 text-center">
      <div
        className={
          (large ? "max-w-[min(62dvh,430px)]" : "max-w-[214px]") +
          " mx-auto grid aspect-square place-items-center overflow-hidden rounded-xl border border-line bg-white"
        }
      >
        {src ? (
          <Image
            src={src}
            unoptimized
            width={640}
            height={640}
            alt="QR chấm công tại quầy"
            className="w-full"
          />
        ) : (
          <p role="status" className="p-3 text-sm text-muted">
            {note || "Đang đổi mã…"}
          </p>
        )}
      </div>
      <div className="mx-auto max-w-xs space-y-2">
        <span className="text-sm text-muted">
          {src ? (
            <>
              Đổi mã sau <b className="num text-brand-800">{seconds} giây</b>
            </>
          ) : (
            "Chờ mã mới"
          )}
        </span>
        <div className="h-1 overflow-hidden rounded bg-sunk">
          <div
            className="h-full bg-brand-700 transition-[width]"
            style={{ width: (src ? (seconds * 100000) / CLOCK_STEP : 0) + "%" }}
          />
        </div>
      </div>
      {warn && <p className="text-left text-xs leading-relaxed text-warn-900">{warn}</p>}
    </div>
  );
}

export function ClockBoard({ origin }: { origin: string }) {
  const [large, expand] = useState(false);
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">QR chấm công</h2>
        <Button onClick={() => expand(true)}>
          <Expand size={15} />
          Phóng to
        </Button>
      </div>
      {!large ? (
        <Board origin={origin} />
      ) : (
        <Dialog
          open
          title="Chấm công tại quầy"
          onClose={() => expand(false)}
          size="md"
          description="Dùng điện thoại cá nhân quét mã mới cho mỗi lượt vào hoặc ra."
        >
          <Board origin={origin} large />
        </Dialog>
      )}
      <p className="text-sm leading-relaxed text-muted">
        Quét bằng camera điện thoại, nhập PIN rồi chụp ảnh. Mỗi lượt quét có hiệu lực trong 2 phút.
      </p>
    </>
  );
}

export function DevicePanel() {
  const router = useRouter();
  const [devices, show] = useState<ClockDeviceRow[]>([]);
  const [error, notify] = useState("");
  const [confirm, ask] = useState<{ row: ClockDeviceRow; approve: boolean } | null>(null);
  const [busy, wait] = useState(false);
  const [refresh, reload] = useState(0);
  const apiFetch = useBranchApi();
  useEffect(() => {
    let live = true;
    let timer: number;
    async function load() {
      try {
        const rows = await apiFetch<ClockDeviceRow[]>(url);
        if (live) {
          show(rows);
          notify("");
        }
      } catch (e) {
        if (live) notify(errorMessage(e));
      }
      if (live) timer = window.setTimeout(load, 10000);
    }
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [refresh, apiFetch]);
  const pending = devices.filter((d) => d.state === "PENDING");
  const sorted = [...pending, ...devices.filter((d) => d.state === "APPROVED")];
  async function decide() {
    if (!confirm || busy) return;
    wait(true);
    try {
      await apiFetch(url, { body: { id: confirm.row.id, approve: confirm.approve } });
      toast.success(confirm.approve ? "Đã duyệt thiết bị" : "Đã thu hồi thiết bị");
      reload((i) => i + 1);
      ask(null);
    } catch (e) {
      notify(errorMessage(e));
      ask(null);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Thiết bị cá nhân</h2>
        <Button
          aria-label="Làm mới thiết bị và bảng công"
          title="Làm mới"
          onClick={() => {
            reload((i) => i + 1);
            router.refresh();
          }}
        >
          <RefreshCw size={15} />
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger-700">
          {error}
        </p>
      )}
      {pending.length > 0 && (
        <p role="status" className="text-sm font-medium text-warn-900">
          {pending.length} máy chờ duyệt
        </p>
      )}
      {sorted.length === 0 && (
        <p className="text-sm text-muted">
          Khi nhân viên quét mã và nhập PIN lần đầu, yêu cầu duyệt sẽ hiện ở đây.
        </p>
      )}
      <ul className="thin-scroll max-h-80 divide-y divide-line overflow-y-auto">
        {sorted.map((d) => (
          <li key={d.id} className="space-y-2 py-3 first:pt-0">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {d.state === "PENDING" ? (
                <Smartphone size={17} />
              ) : (
                <ShieldCheck size={17} className="text-brand-700" />
              )}
              <span className="min-w-0 wrap-anywhere">{d.name}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <b className="font-mono text-sm text-ink-2">{d.code}</b>
              <Button size="sm" variant="ghost" onClick={() => ask({ row: d, approve: false })}>
                {d.state === "PENDING" ? "Từ chối" : "Thu hồi"}
              </Button>
              {d.state === "PENDING" && (
                <Button size="sm" variant="primary" onClick={() => ask({ row: d, approve: true })}>
                  Duyệt
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {confirm && (
        <Dialog
          open
          onClose={() => {
            if (!busy) ask(null);
          }}
          title={confirm.approve ? "Duyệt thiết bị chấm công" : "Thu hồi quyền chấm công"}
          footer={
            <>
              <Button disabled={busy} onClick={() => ask(null)}>
                Hủy
              </Button>
              <Button
                loading={busy}
                variant={confirm.approve ? "primary" : "danger-solid"}
                onClick={() => void decide()}
              >
                {confirm.approve ? (
                  <>
                    <Check size={16} />
                    Đã đối chiếu, duyệt máy
                  </>
                ) : (
                  "Xác nhận thu hồi"
                )}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p>{confirm.row.name}</p>
            <p className="rounded-xl bg-soft p-4 text-center font-mono text-xl font-semibold tracking-widest">
              {confirm.row.code}
            </p>
            <p className="text-sm text-muted">
              {confirm.approve
                ? "Đối chiếu tên nhân viên và mã trên điện thoại trước mặt bạn. Chỉ duyệt khi cả hai khớp."
                : "Máy này sẽ mất quyền chấm vào và ra ca. Các lượt đã ghi nhận được giữ nguyên."}
            </p>
          </div>
        </Dialog>
      )}
    </>
  );
}

type Proof = Awaited<ReturnType<typeof roster>>["rows"][number]["proofs"][number];
function ProofPicture({ proof }: { proof: Proof }) {
  const [failed, fail] = useState(false);
  const scoped = useBranchUrl();
  return (
    <figure className="min-w-0 space-y-2">
      <figcaption className="font-semibold">
        {proof.action === "IN" ? "Vào ca" : "Ra ca"} · {proof.time}
      </figcaption>
      {failed || !proof.available ? (
        <p className="rounded-lg bg-soft p-4 text-sm text-muted">
          {!proof.available ? "Đã hết hạn lưu ảnh" : "Không tải được ảnh. Thử làm mới bảng công."}
        </p>
      ) : (
        <Image
          src={scoped(url + "/" + proof.id)}
          unoptimized
          width={480}
          height={480}
          className="w-full rounded-xl"
          onError={() => fail(true)}
          alt={proof.action === "IN" ? "Ảnh vào ca" : "Ảnh ra ca"}
        />
      )}
      <p className="text-xs text-muted">Thiết bị {proof.deviceCode}</p>
    </figure>
  );
}
export function ProofButton({
  proofs,
  name,
  manual,
}: {
  proofs: Proof[];
  name: string;
  manual: boolean;
}) {
  const [open, show] = useState(false);
  return (
    <div className="space-y-1">
      {manual && <span className="block text-xs text-warn-900">Thủ công</span>}
      {!!proofs.length && (
        <Button size="sm" aria-label={"Xem ảnh chấm công của " + name} onClick={() => show(true)}>
          <Camera size={15} />
          {proofs.length} ảnh
        </Button>
      )}
      {!manual && !proofs.length && "—"}
      {open && (
        <Dialog
          open
          size="lg"
          title={name}
          description={"Ảnh lưu " + PHOTO_DAYS + " ngày. Mỗi lần mở ảnh đều được ghi nhật ký."}
          onClose={() => show(false)}
        >
          {manual && (
            <p className="mb-3 text-sm text-warn-900">
              Quản lý đã sửa công. Dưới đây là ảnh và giờ ghi nhận ban đầu.
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {proofs.map((p) => (
              <ProofPicture key={p.id} proof={p} />
            ))}
          </div>
        </Dialog>
      )}
    </div>
  );
}
