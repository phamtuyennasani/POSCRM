"use client";
import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import { ShoppingBag, Clock3, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { DatePicker } from "@/components/ui/date-picker";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { formatVnd as vnd } from "@/lib/format";
import { matchesSearch } from "@/lib/text";
import type { storefront, track } from "@/modules/extensions/shop";
type Menu = Awaited<ReturnType<typeof storefront>>;
type Status = Awaited<ReturnType<typeof track>>;
type Item = Menu["items"][number];
type Line = {
  productId: string;
  variantId?: string;
  quantity: number;
  options: string[];
  name: string;
  price: number;
};
const labels: Record<string, string> = {
  VERIFY: "Chờ xác nhận điện thoại",
  PENDING: "Đã gửi tới thu ngân",
  EXPIRED: "Mã xác nhận đã hết hạn",
  ACCEPTED: "Bếp đang chuẩn bị",
  REJECTED: "Quán từ chối đơn",
  READY: "Món đã sẵn sàng",
  ON_ROUTE: "Đang giao",
  DONE: "Đã nhận món",
  CANCELLED: "Đã hủy",
};
const call = <T,>(body: unknown) => apiFetch<T>("/api/storefront", { body });
const card = "rounded-card border border-line bg-white p-4 shadow-xs";
function Transfer({ qr }: { qr: NonNullable<Status["qr"]> }) {
  const [src, set] = useState("");
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(qr.data, { margin: 3, width: 430 }).then((s) => {
      if (active) set(s);
    });
    return () => {
      active = false;
    };
  }, [qr.data]);
  return (
    <div className="text-center">
      {src && (
        <Image
          unoptimized
          className="mx-auto"
          src={src}
          width={215}
          height={215}
          alt="Mã chuyển khoản"
        />
      )}
      <b>{vnd(qr.amount)}</b> · {qr.content}
      <p>Đã chuyển khoản thì chờ thu ngân xác nhận.</p>
    </div>
  );
}
export default function Page() {
  const [menu, load] = useState<Menu>(),
    [dish, pick] = useState<Item>(),
    [cart, fill] = useState<Line[]>([]),
    [checkout, show] = useState(false),
    [lookup, find] = useState(false),
    [delivery, toggle] = useState(false),
    [busy, setBusy] = useState(false),
    [search, filter] = useState(""),
    [auth, setAuth] = useState<{ phone: string; token: string }>(),
    [status, change] = useState<Status>(),
    [error, msg] = useState("");
  const retry = useRef({ token: "", body: "" });
  const code = () => new URLSearchParams(location.search).get("cn") ?? "CN1";
  const key = () => "online-" + code();
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void call<Menu>({ op: "menu", code: code() })
        .then((m) => {
          if (alive) load(m);
        })
        .catch((e) => {
          if (alive) {
            msg(errorMessage(e));
            load(undefined);
          }
        });
    };
    refresh();
    const id = setInterval(refresh, 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  useEffect(() => {
    if (!auth) return;
    let active = true;
    const poll = () => {
      void call<Status>({ op: "status", ...auth })
        .then((r) => {
          if (active) change(r);
        })
        .catch((e) => {
          if (active) msg(errorMessage(e));
        });
    };
    poll();
    const id = setInterval(poll, 4000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [auth]);
  const total = cart.reduce((n, l) => n + l.quantity * l.price, 0);
  async function submit(f: FormData) {
    if (busy) return;
    setBusy(true);
    msg("");
    try {
      const phone = String(f.get("phone")).trim();
      if (lookup) {
        const a = { phone, token: String(f.get("token")).trim() };
        change(await call<Status>({ op: "status", ...a }));
        setAuth(a);
        find(false);
        return;
      }
      const body = {
        op: "send",
        code: code(),
        name: f.get("name"),
        address: f.get("address") ?? "",
        delivery,
        phone,
        pickupAt: new Date(String(f.get("at"))).toISOString(),
        prepaid: f.get("prepaid") === "yes",
        lines: cart,
      };
      const text = JSON.stringify(body);
      if (retry.current.body !== text) retry.current = { body: text, token: newKey("online") };
      const token = retry.current.token;
      await call({ ...body, token });
      setAuth({ phone, token });
      show(false);
      fill([]);
      retry.current.body = "";
      try {
        sessionStorage.setItem(key(), token);
      } catch {}
    } catch (e) {
      msg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const warning = error && (
    <p role="alert" className="rounded-xl bg-danger-50 p-3 text-danger-800">
      {error}
    </p>
  );
  return (
    <main className="min-h-dvh bg-page px-4 py-4 pb-32 text-ink sm:py-6 sm:pb-32">
      <div className="mx-auto max-w-4xl space-y-4">
        <header className="space-y-3 rounded-2xl bg-brand-900 p-5 text-white sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-lg font-semibold sm:text-2xl">{menu?.name ?? "Đặt món"}</h1>
            <button
              onClick={() => {
                find(true);
                msg("");
              }}
              className="min-h-10 rounded-ctl border border-white/40 px-3 text-sm font-medium hover:bg-white/10"
            >
              Tra cứu đơn
            </button>
          </div>
          {menu && (
            <>
              <p>{menu.intro || menu.address}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Clock3 size={16} />
                {menu.open ? "Đang nhận đơn" : "Tạm ngưng nhận đơn"} ·{" "}
                {menu.start === menu.end ? "Cả ngày" : menu.start + " – " + menu.end}{" "}
                {menu.phone && " · " + menu.phone}
              </div>
            </>
          )}
        </header>
        {!dish && !checkout && !lookup && warning}
        {auth && (
          <section className={card + " space-y-3"}>
            <h2 className="text-lg font-bold">
              {status ? labels[status.status] : "Đang tra cứu…"} {status?.number}
            </h2>
            <p className="break-all text-xs text-subtle">
              Giữ mã để tra cứu cùng số điện thoại · {auth.token}
            </p>
            {status?.reason && <p>{status.reason}</p>}
            {status?.status === "VERIFY" && (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const pin = new FormData(e.currentTarget).get("pin");
                  setBusy(true);
                  msg("");
                  try {
                    await call({ op: "verify", pin, ...auth });
                    change(await call<Status>({ op: "status", ...auth }));
                  } catch (e) {
                    msg(errorMessage(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Field label="Nhập mã 6 số thu ngân đọc qua điện thoại trong 5 phút">
                  <Input required inputMode="numeric" maxLength={6} name="pin" />
                </Field>
                <Button type="submit" variant="primary" loading={busy}>
                  Xác nhận
                </Button>
              </form>
            )}
            {status && (
              <p>
                {status.paid ? "Đã thanh toán" : status.number ? "Tổng tiền" : "Tạm tính"} ·{" "}
                <b>{vnd(status.total)}</b>
              </p>
            )}
            {status?.qr ? (
              <Transfer qr={status.qr} />
            ) : (
              status?.prepaid &&
              !status.paid &&
              ["ACCEPTED", "READY", "ON_ROUTE"].includes(status.status) && (
                <p>Chưa có mã chuyển khoản. Vui lòng thanh toán khi nhận.</p>
              )
            )}
            <Button
              onClick={() => {
                setAuth(undefined);
                change(undefined);
                msg("");
              }}
            >
              Xem thực đơn
            </Button>
          </section>
        )}
        {!auth && menu && (
          <>
            <div className="relative">
              <Search
                size={18}
                className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-subtle"
              />
              <Input
                className="h-12 pl-11 text-base"
                aria-label="Tìm món"
                placeholder="Tìm món"
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
            </div>
            <section className="grid gap-3 sm:grid-cols-2">
              {menu.items
                .filter((i) => matchesSearch(i.name, search))
                .map((i) => (
                  <button
                    key={i.id}
                    disabled={!menu.open}
                    onClick={() => {
                      pick(i);
                      msg("");
                    }}
                    className={
                      card +
                      " flex items-center gap-3 text-left hover:border-brand-600 disabled:opacity-60"
                    }
                  >
                    {i.image ? (
                      <Image
                        unoptimized
                        className="size-20 shrink-0 rounded-lg object-cover"
                        width={80}
                        height={80}
                        src={i.image}
                        alt=""
                      />
                    ) : null}
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block text-xs text-subtle">{i.category}</span>
                      <strong>{i.name}</strong>
                      <span className="line-clamp-2 text-sm text-subtle">{i.description}</span>
                      <b className="block text-brand-700">
                        {i.variants.length ? "Từ " : ""}
                        {vnd(
                          i.variants.length ? Math.min(...i.variants.map((v) => v.price)) : i.price,
                        )}
                      </b>
                    </span>
                    <span className="grid size-9 shrink-0 place-items-center rounded-ctl bg-brand-50 text-brand-700">
                      <Plus size={18} />
                    </span>
                  </button>
                ))}
            </section>
            {!menu.items.length && <p>Quán chưa có món để đặt.</p>}
            {!!cart.length && (
              <div className="fixed inset-x-4 bottom-4 mx-auto max-w-lg">
                <Button
                  className="w-full shadow-lg"
                  variant="primary"
                  size="xl"
                  onClick={() => {
                    msg("");
                    show(true);
                  }}
                >
                  <ShoppingBag size={20} /> Xem giỏ hàng · {vnd(total)}
                </Button>
              </div>
            )}
          </>
        )}
        {dish && (
          <Dialog
            open
            title={dish.name}
            onClose={() => pick(undefined)}
            footer={
              <Button form="dat-mon-tuy-chon" type="submit" variant="primary">
                Thêm vào giỏ
              </Button>
            }
          >
            <form
              id="dat-mon-tuy-chon"
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const v = dish.variants.find((i) => i.id === f.get("variant"));
                const opts = dish.groups.flatMap((g) => g.options.filter((o) => f.has(o.id)));
                for (const g of dish.groups) {
                  const n = g.options.filter((o) => f.has(o.id)).length;
                  if (n < g.min || (g.max && n > g.max)) {
                    msg("Chọn lại " + g.name);
                    return;
                  }
                }
                fill([
                  ...cart,
                  {
                    name: [dish.name, v?.name, ...opts.map((o) => o.name)]
                      .filter(Boolean)
                      .join(" · "),
                    productId: dish.id,
                    quantity: Number(f.get("qty")),
                    price: (v?.price ?? dish.price) + opts.reduce((n, o) => n + o.price, 0),
                    variantId: v?.id,
                    options: opts.map((o) => o.id),
                  },
                ]);
                pick(undefined);
                msg("");
              }}
            >
              {!!dish.variants.length && (
                <Field label="Cỡ">
                  <Select name="variant">
                    {dish.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} · {vnd(v.price)}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {dish.groups.map((g) => (
                <fieldset className="space-y-2" key={g.id}>
                  <legend className="font-bold">
                    {g.name} · chọn từ {g.min}
                    {g.max ? " đến " + g.max : ""}
                  </legend>
                  {g.options.map((o) => (
                    <label className="choice-row" key={o.id}>
                      <input type="checkbox" name={o.id} /> {o.name}
                      <span className="num ml-auto whitespace-nowrap">+{vnd(o.price)}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
              <Field label="Số lượng">
                <Input name="qty" type="number" min={1} max={50} required defaultValue={1} />
              </Field>
              {warning}
            </form>
          </Dialog>
        )}
        {(checkout || lookup) && (
          <Dialog
            open
            title={lookup ? "Tra cứu đơn" : "Giỏ hàng"}
            onClose={() => {
              show(false);
              find(false);
              msg("");
            }}
            footer={
              <Button
                form="dat-mon-xac-nhan"
                variant="primary"
                type="submit"
                loading={busy}
                disabled={!lookup && (!menu?.open || !cart.length)}
              >
                {lookup ? "Tra cứu" : "Gửi yêu cầu đặt món"}
              </Button>
            }
          >
            <form
              id="dat-mon-xac-nhan"
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submit(new FormData(e.currentTarget));
              }}
            >
              {lookup ? (
                <Field label="Mã tra cứu">
                  <Input
                    required
                    name="token"
                    defaultValue={auth?.token ?? sessionStorage.getItem(key()) ?? ""}
                  />
                </Field>
              ) : (
                <>
                  {cart.map((l, i) => (
                    <div key={i} className="flex justify-between gap-2">
                      <span>
                        {l.quantity} × {l.name}
                        <br />
                        {vnd(l.price * l.quantity)}
                      </span>
                      <Button onClick={() => fill(cart.filter((_, j) => i !== j))}>Bỏ</Button>
                    </div>
                  ))}
                  <strong>Tạm tính · {vnd(total)}</strong>
                  <p className="text-sm text-subtle">
                    Chưa tính phí giao hàng. Quán chốt tổng tiền khi nhận đơn.
                  </p>
                  <Field label="Cách nhận">
                    <Select
                      value={delivery ? "delivery" : "pickup"}
                      onChange={(e) => toggle(e.target.value === "delivery")}
                    >
                      <option value="pickup">Đến lấy</option>
                      <option value="delivery">Giao hàng</option>
                    </Select>
                  </Field>
                  {delivery && (
                    <Field label="Địa chỉ">
                      <Input name="address" required maxLength={250} />
                    </Field>
                  )}
                  <Field label="Giờ nhận">
                    <DatePicker withTime required name="at" />
                  </Field>
                  <Field label="Tên khách">
                    <Input name="name" required maxLength={80} />
                  </Field>
                  <Field label="Thanh toán">
                    <Select name="prepaid">
                      <option value="no">Khi nhận món</option>
                      <option value="yes">Chuyển khoản QR sau khi quán xác nhận</option>
                    </Select>
                  </Field>
                </>
              )}
              <Field label="Số điện thoại">
                <Input type="tel" required name="phone" pattern="0[0-9]{9}" maxLength={10} />
              </Field>
              {warning}
            </form>
          </Dialog>
        )}
      </div>
    </main>
  );
}
