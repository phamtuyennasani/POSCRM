"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/field";
import { usePos } from "@/components/pos/pos-app";
import type { OrderLine, CatalogProduct } from "@/components/pos/types";
import { Modal } from "@/components/inventory/common";
import { P } from "@/modules/auth/permissions";
import { apiFetch } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { fromSec, second } from "@/modules/extensions/time";
import { ClockReadout, useClock } from "./clock";
export function Seats({ product, close }: { product: CatalogProduct; close: () => void }) {
  const { addItems, order } = usePos();
  const [busy, set] = useState(false);
  return (
    <Modal
      title={product.name}
      close={close}
      busy={busy}
      label="Thêm vé"
      submit={async (f) => {
        set(true);
        try {
          return await addItems([{ productId: product.id, quantity: Number(f.get("quantity")) }]);
        } finally {
          set(false);
        }
      }}
    >
      <Field label="Số khách">
        <Input
          data-autofocus
          name="quantity"
          type="number"
          min={1}
          max={500}
          required
          defaultValue={order?.guestCount || 1}
        />
      </Field>
    </Modal>
  );
}
function local(t: number) {
  const d = fromSec(t);
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
export function ServiceControls({ line }: { line: OrderLine }) {
  const { mutate, can, catalog, order, kitchenScreen } = usePos();
  const { timer, buffet } = line,
    now = useClock();
  const [index, choose] = useState<number | null>(null),
    [busy, set] = useState(false);
  const left = buffet ? Math.ceil((Date.parse(buffet.expiresAt) / 1000 - now) / 60) : 0;
  const span = index == null ? null : timer?.spans[index];
  async function send(op: string, extra: object = {}) {
    if (!order || busy) return false;
    set(true);
    try {
      return !!(await mutate((o) =>
        apiFetch("/api/pos/services", {
          method: "POST",
          body: { orderId: o.id, version: o.version, itemId: line.id, op, ...extra },
          idempotencyKey: newKey("service"),
        }),
      ));
    } finally {
      set(false);
    }
  }
  return (
    <section className="mb-3 space-y-2 rounded-xl border border-line bg-sunk p-3 text-sm">
      <strong>{line.name}</strong>
      {timer && (
        <>
          <ClockReadout timer={timer} />
          <div className="flex flex-wrap gap-2">
            {can(P.ORDER) && (
              <Button disabled={busy} onClick={() => void send(timer.running ? "pause" : "resume")}>
                {timer.running ? "Tạm dừng" : "Tiếp tục"}
              </Button>
            )}
            {can(P.PRICE_EDIT) && (
              <Button disabled={busy} onClick={() => choose(timer.spans.length - 1)}>
                Chỉnh giờ
              </Button>
            )}
          </div>
          {span && (
            <Modal
              key={index}
              title="Chỉnh thời gian"
              close={() => choose(null)}
              busy={busy}
              submit={async (f) =>
                send("change", {
                  index,
                  reason: f.get("reason"),
                  start: second(new Date(String(f.get("start")))),
                  end: f.get("end") ? second(new Date(String(f.get("end")))) : undefined,
                })
              }
            >
              <div className="flex flex-wrap gap-2">
                {timer.spans.map((s, i) => (
                  <Button key={i} disabled={index === i} onClick={() => choose(i)}>
                    Đoạn {i + 1}
                  </Button>
                ))}
              </div>
              <Field label="Bắt đầu">
                <Input
                  type="datetime-local"
                  required
                  name="start"
                  step="1"
                  defaultValue={local(span.start)}
                />
              </Field>
              <Field label="Kết thúc">
                <Input
                  type="datetime-local"
                  required={span.end != null}
                  name="end"
                  step="1"
                  defaultValue={span.end == null ? "" : local(span.end)}
                />
              </Field>
              <Field label="Lý do chỉnh giờ">
                <Input required name="reason" maxLength={255} />
              </Field>
            </Modal>
          )}
        </>
      )}
      {buffet && now > 0 && (
        <>
          <p className={left <= 10 ? "font-bold text-danger-800" : ""}>
            {line.quantity} khách · {buffet.rounds} lượt ·{" "}
            {left <= 0 ? "Đã hết giờ" : "Còn " + left + " phút"}
          </p>
          {can(P.ORDER) && (
            <Button variant="primary" disabled={busy || left <= 0} onClick={() => choose(0)}>
              Gọi lượt {buffet.rounds + 1}
            </Button>
          )}
          {index !== null && (
            <Modal
              title="Gọi món trong vé"
              label={kitchenScreen ? "Gửi bếp" : "Chốt món"}
              close={() => choose(null)}
              busy={busy}
              submit={async (f) =>
                send("round", {
                  parts: Array.from(f.entries()).flatMap(([key, q]) => {
                    const [productId, variantId] = key.split("/");
                    return Number(q) > 0 ? [{ productId, variantId, quantity: Number(q) }] : [];
                  }),
                })
              }
            >
              {buffet.limits.map((g) => (
                <div className="space-y-2" key={g.categoryId}>
                  <strong>
                    {catalog.categories.find((c) => c.id === g.categoryId)?.name} · tối đa {g.limit}{" "}
                    phần
                  </strong>
                  {catalog.products
                    .filter(
                      (p) =>
                        p.categoryId === g.categoryId &&
                        p.kind === "NORMAL" &&
                        !p.soldOut &&
                        !p.byWeight,
                    )
                    .flatMap((p) =>
                      p.variants.length
                        ? p.variants.map((v) => ({
                            id: p.id + "/" + v.id,
                            name: p.name + " · " + v.name,
                          }))
                        : [{ id: p.id, name: p.name }],
                    )
                    .map((p) => (
                      <label key={p.id} className="grid grid-cols-[1fr_90px] items-center gap-2">
                        {p.name}
                        <Input type="number" name={p.id} min={0} max={g.limit} placeholder="0" />
                      </label>
                    ))}
                </div>
              ))}
            </Modal>
          )}
        </>
      )}
    </section>
  );
}
