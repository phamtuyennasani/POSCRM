"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bookings } from "@/components/crm/bookings";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { businessDay } from "@/lib/business-day";
import { apiFetch, errorMessage } from "@/lib/client/api";
import type { schedule } from "@/modules/crm/reservations";
import { usePos } from "./pos-app";

type Schedule = Awaited<ReturnType<typeof schedule>>;

export default function BookingDialog({
  initialDay,
  close,
}: {
  initialDay: string;
  close: () => void;
}) {
  const { selectOrder, reloadFloor, reloadShift } = usePos();
  const [data, setData] = useState<Schedule | null>(null);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const refresh = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    void apiFetch<Schedule>("/api/reservations", { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
  }, []);
  useEffect(() => {
    refresh();
    return () => request.current?.abort();
  }, [refresh]);

  if (data && !error)
    return (
      <Bookings
        data={data}
        today={businessDay(new Date(), "00:00")}
        canOrder
        canPay
        pos={{
          initialDay,
          close,
          refresh,
          onSaved(orderId) {
            void reloadFloor();
            void reloadShift();
            if (orderId) {
              close();
              selectOrder(orderId, { toMenu: true });
            } else {
              refresh();
            }
          },
        }}
      />
    );
  return (
    <Dialog open title="Lịch hẹn" size="xl" onClose={close}>
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl bg-danger-50 p-3 text-sm text-danger-700"
        >
          {error}
          <Button onClick={refresh}>Thử lại</Button>
        </div>
      ) : (
        <p role="status" className="py-6 text-center text-sm text-subtle">
          Đang tải lịch đặt bàn…
        </p>
      )}
    </Dialog>
  );
}
