"use client";
import { useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { useCookie } from "@/lib/client/clock";
import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

export function DeviceName() {
  const cookieDevice = useCookie("poscrm_device");
  const [deviceOverride, setDevice] = useState<string | null>(null);
  const device = deviceOverride ?? cookieDevice;
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [deviceDraft, setDeviceDraft] = useState("");

  function saveDevice() {
    const name = deviceDraft.trim().slice(0, 60);
    document.cookie = `poscrm_device=${encodeURIComponent(name)}; path=/; max-age=${60 * 60 * 24 * 3650}; samesite=lax`;
    setDevice(name);
    setDeviceOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-[13px] font-medium hover:bg-current/5"
        onClick={() => {
          setDeviceDraft(device);
          setDeviceOpen(true);
        }}
      >
        <MonitorSmartphone size={16} />
        {device || "Đặt tên thiết bị"}
      </button>{" "}
      <Dialog
        open={deviceOpen}
        onClose={() => setDeviceOpen(false)}
        size="sm"
        title="Tên thiết bị này"
        description="Tên hiện trong nhật ký thao tác, ví dụ Thu ngân 1, Máy quản lý."
        footer={
          <>
            <Button onClick={() => setDeviceOpen(false)}>Hủy</Button>
            <Button variant="primary" onClick={saveDevice}>
              Lưu
            </Button>
          </>
        }
      >
        <Input
          aria-label="Tên thiết bị"
          value={deviceDraft}
          onChange={(e) => setDeviceDraft(e.target.value)}
          placeholder="Thu ngân 1"
          maxLength={60}
        />
      </Dialog>
    </>
  );
}
