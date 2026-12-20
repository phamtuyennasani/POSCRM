"use client";
import { useRef, useState, useEffect } from "react";
import Image from "next/image";
import { Camera, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { newKey } from "@/lib/client/key";
import { MAX_JPEG, PHOTO_DAYS } from "@/modules/staff/clock-shared";

function CameraView({ take }: { take: (photo: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true,
      stream: MediaStream | undefined;
    const stop = () => {
      stream?.getTracks().forEach((t) => t.stop());
    };
    const hide = () => {
      if (document.hidden) {
        live = false;
        stop();
        setError("Camera đã tắt khi bạn rời màn hình. Hãy mở lại để chụp ảnh.");
      }
    };
    document.addEventListener("visibilitychange", hide);
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 } },
        audio: false,
      })
      .then(async (s) => {
        stream = s;
        if (!live || !video.current) {
          stop();
          return;
        }
        video.current.srcObject = s;
        await video.current.play();
        if (live) setReady(true);
      })
      .catch(() => {
        stop();
        if (live)
          setError(
            "Không mở được camera. Cho phép trang dùng camera, tắt ứng dụng đang dùng camera rồi thử lại.",
          );
      });
    return () => {
      live = false;
      stop();
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  function capture() {
    const el = video.current;
    if (!el || el.readyState < 2 || !(el.srcObject as MediaStream)?.active)
      return setError("Camera chưa sẵn sàng. Hãy thử lại.");
    const size = Math.min(el.videoWidth, el.videoHeight);
    const c = document.createElement("canvas");
    c.width = c.height = Math.min(480, size);
    const ctx = c.getContext("2d");
    if (size < 180 || !ctx) return setError("Độ phân giải thấp. Hãy kiểm tra camera.");
    ctx.drawImage(
      el,
      (el.videoWidth - size) / 2,
      (el.videoHeight - size) / 2,
      size,
      size,
      0,
      0,
      c.width,
      c.height,
    );
    const photo = c.toDataURL("image/jpeg", 0.84).split(",")[1];
    if (!photo || photo.length > Math.ceil(MAX_JPEG / 3) * 4)
      return setError("Ảnh chưa đạt yêu cầu. Hãy chụp lại.");
    take(photo);
  }
  return error ? (
    <p role="alert" className="text-sm text-danger-700">
      {error}
    </p>
  ) : (
    <>
      <video
        aria-label="Camera trước"
        ref={video}
        autoPlay
        muted
        playsInline
        className="mx-auto aspect-square max-h-[38dvh] w-auto max-w-full -scale-x-100 rounded-2xl bg-ink object-cover"
      />
      <Button className="w-full" variant="primary" size="lg" disabled={!ready} onClick={capture}>
        <Camera size={18} /> {ready ? "Chụp ảnh" : "Đang mở camera…"}
      </Button>
    </>
  );
}

export function ClockCamera({
  label,
  busy,
  onConfirm,
  onBack,
}: {
  label: string;
  busy: boolean;
  onConfirm: (photo: string, requestId: string) => void;
  onBack: () => void;
}) {
  const [shot, setShot] = useState<{ photo: string; key: string } | null>(null);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        {shot ? "Kiểm tra ảnh trước khi xác nhận." : "Nhìn thẳng camera, giữ khuôn mặt đủ sáng."}{" "}
        Ảnh lưu tại quán {PHOTO_DAYS} ngày để quản lý đối chiếu công.
      </p>
      {shot ? (
        <>
          <Image
            unoptimized
            width={480}
            height={480}
            alt="Ảnh vừa chụp"
            src={"data:image/jpeg;base64," + shot.photo}
            className="mx-auto aspect-square max-h-[38dvh] w-auto max-w-full rounded-2xl"
          />
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            loading={busy}
            onClick={() => onConfirm(shot.photo, shot.key)}
          >
            Xác nhận {label.toLowerCase()}
          </Button>
        </>
      ) : (
        <CameraView take={(photo) => setShot({ photo, key: newKey("clock") })} />
      )}
      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy} onClick={onBack}>
          Quay lại
        </Button>
        {shot && (
          <Button className="flex-1" disabled={busy} onClick={() => setShot(null)}>
            <RefreshCw size={16} />
            Chụp lại
          </Button>
        )}
      </div>
    </div>
  );
}
