"use client";
import { languages, displayText } from "@/lib/display-text";
import { ClockReadout } from "@/components/extensions/clock";
import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import { ChevronLeft, Minus, Plus, Search, X } from "lucide-react";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { matchesSearch, initials } from "@/lib/text";
import { formatVnd as vnd } from "@/lib/format";
import type { publicMenu } from "@/modules/guest/catalog";
import type { requestStatus } from "@/modules/guest/requests";
import { Input, Field } from "@/components/ui/field";
type Menu = Awaited<ReturnType<typeof publicMenu>>;
type Dish = Menu["items"][number];
type Status = Awaited<ReturnType<typeof requestStatus>>;
type Line = {
  name: string;
  productId: string;
  price: number;
  variantId?: string;
  options: string[];
  quantity: number;
  note: string;
  weight: boolean;
};
const api = <T,>(body: unknown) => apiFetch<T>("/api/guest", { body });
const primary =
  "flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-brand-700 px-4 py-3 text-center font-semibold text-white disabled:opacity-50";
const card = "rounded-2xl border border-line bg-white p-4";
const foot =
  "fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-lg items-center gap-2 border-t border-line bg-white p-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] shadow-[0_-3px_14px_#001c1208]";
const steps: Record<string, string> = {
  PENDING: "Đã gửi tới quán",
  EXPIRED: "Yêu cầu đã hết hạn",
  ACCEPTED: "Quán đã nhận món",
  HANDLED: "Đã xử lý yêu cầu",
  REJECTED: "Quán chưa nhận món",
  READY: "Đã xong",
  SENT: "Đã gửi bếp",
  PREPARING: "Bếp đang làm",
  SERVED: "Đã ra món",
  CANCELLED: "Đã hủy",
};
function geolocation() {
  return new Promise<{ lat: number; lng: number }>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Cần mở trang bảo mật để xác nhận vị trí"));
    navigator.geolocation.getCurrentPosition(
      (g) => resolve({ lat: g.coords.latitude, lng: g.coords.longitude }),
      () => reject(new Error("Hãy cho phép xác định vị trí hoặc gọi nhân viên")),
      { timeout: 10000, enableHighAccuracy: true },
    );
  });
}
function Counter({ n, change }: { n: number; change: (n: number) => void }) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-1 rounded-xl border border-line">
      <button aria-label="Bớt" className="p-2.5" onClick={() => change(n - 1)}>
        <Minus size={16} />
      </button>
      <b>{n}</b>
      <button aria-label="Thêm" className="p-2.5" disabled={n >= 50} onClick={() => change(n + 1)}>
        <Plus size={16} />
      </button>
    </div>
  );
}
function Transfer({ qr }: { qr: NonNullable<Status["qr"]> }) {
  const [src, set] = useState("");
  useEffect(() => {
    void QRCode.toDataURL(qr.data, { width: 460, margin: 3 }).then(set);
  }, [qr.data]);
  return (
    <section className={card + " text-center"}>
      <h2 className="font-bold">Chuyển khoản cho cả bàn</h2>
      {src && (
        <Image unoptimized className="mx-auto" src={src} width={222} height={222} alt="Mã VietQR" />
      )}
      <b>{vnd(qr.amount)}</b>
      <p>Nội dung {qr.content}</p>
      <p className="mt-2 text-sm text-subtle">
        Nếu đã chuyển khoản, hãy chờ quán xác nhận trước khi thanh toán tiếp.
      </p>
    </section>
  );
}
export default function Guest() {
  const [code, setCode] = useState(""),
    [mode, setMode] = useState("load"),
    [original, setMenu] = useState<Menu>(),
    [lang, setLang] = useState("vi"),
    [q, search] = useState(""),
    [group, filter] = useState(""),
    [dish, pick] = useState<Dish>(),
    [variant, size] = useState(""),
    [opts, choose] = useState<string[]>([]),
    [qty, count] = useState(1),
    [note, setNote] = useState(""),
    [cart, fill] = useState<Line[]>([]),
    [prepaid, prepay] = useState(false),
    [status, result] = useState<Status>(),
    [token, setToken] = useState(""),
    [history, remember] = useState<string[]>([]),
    [error, msg] = useState(""),
    [busy, wait] = useState(false);
  const retry = useRef({ body: "", token: "" });
  const menu = useMemo(() => {
    if (!original || lang === "vi") return original;
    const t = <T extends { id: string; name: string }>(v: T) => ({
      ...v,
      name: displayText({ ...v, translations: original.dictionary[v.id] }, "name", lang),
    });
    return {
      ...original,
      items: original.items.map((v) => ({
        ...t(v),
        description: displayText(
          { ...v, translations: original.dictionary[v.id] },
          "description",
          lang,
        ),
        category: t({ id: v.categoryId, name: v.category }).name,
        variants: v.variants.map(t),
        groups: v.groups.map((g) => ({ ...t(g), options: g.options.map(t) })),
      })),
    };
  }, [original, lang]);
  const groups = useMemo(() => Array.from(new Set(menu?.items.map((i) => i.category))), [menu]);
  const total = cart.reduce((n, i) => n + i.price * i.quantity, 0);
  const selectedSize = dish?.variants.find((v) => v.id === variant);
  const extras = dish?.groups.flatMap((g) => g.options.filter((o) => opts.includes(o.id))) ?? [];
  const price = (selectedSize?.price ?? dish?.price ?? 0) + extras.reduce((n, o) => n + o.price, 0);
  useEffect(() => {
    let active = true;
    async function load() {
      const params = new URLSearchParams(location.hash.slice(1)),
        buyer = params.get("hoa-don"),
        book = params.get("dat"),
        key = params.get("ma");
      if (buyer || book) {
        setCode(buyer || book || "");
        setMode(buyer ? "buyer" : "book");
        return;
      }
      if (!key) {
        msg("Hãy quét mã tại bàn để mở thực đơn.");
        return;
      }
      setCode(key);
      try {
        const data = await api<Menu>({ op: "menu", code: key });
        if (active) {
          setMenu(data);
          setMode("menu");
          const prev = (sessionStorage.getItem("requests:" + key) ?? "").split(",").filter(Boolean);
          remember(prev);
          if (prev[0]) setToken(prev[0]);
        }
      } catch (e) {
        if (active) msg(errorMessage(e) + " Hãy gọi nhân viên nếu không thể kết nối.");
      }
    }
    void load();
    const changed = () => location.reload();
    window.addEventListener("hashchange", changed);
    return () => {
      active = false;
      window.removeEventListener("hashchange", changed);
    };
  }, []);
  useEffect(() => {
    if (!token || mode !== "status") return;
    let active = true;
    const check = () =>
      api<Status>({ op: "status", token })
        .then((r) => {
          if (active) {
            result(r);
            msg("");
          }
        })
        .catch(() => {
          if (active) msg("Chưa cập nhật được. Đừng gửi lại món, hãy kiểm tra với nhân viên.");
        });
    void check();
    const timer = setInterval(check, 5500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [mode, token]);
  function requestKey(data: unknown) {
    const body = JSON.stringify(data);
    if (retry.current.body !== body) retry.current = { body, token: newKey("guest") };
    return retry.current.token;
  }
  async function send(kind: string) {
    if (busy || !menu) return;
    wait(true);
    msg("");
    try {
      const data = {
        op: "send",
        code,
        kind,
        prepaid: kind === "ORDER" && prepaid,
        lines: kind === "ORDER" ? cart : [],
      };
      const key = requestKey(data);
      const r = await api<Status>({
        ...data,
        token: key,
        location: menu.location ? await geolocation() : undefined,
      });
      if (kind === "ORDER") fill([]);
      result(r);
      setToken(key);
      const recent = [key, ...history.filter((t) => t !== key)].slice(0, 10);
      remember(recent);
      sessionStorage.setItem("requests:" + code, recent.join(","));
      retry.current.body = "";
      setMode("status");
    } catch (e) {
      msg(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  function add() {
    if (!dish) return;
    for (const g of dish.groups) {
      const n = g.options.filter((o) => opts.includes(o.id)).length;
      if (n < g.min || (g.max && n > g.max)) {
        msg("Kiểm tra số lựa chọn của " + g.name);
        return;
      }
    }
    fill([
      ...cart,
      {
        name: [dish.name, selectedSize?.name, ...extras.map((m) => m.name)]
          .filter(Boolean)
          .join(" · "),
        price,
        productId: dish.id,
        variantId: selectedSize?.id,
        quantity: qty,
        options: opts,
        note,
        weight: dish.weight,
      },
    ]);
    pick(undefined);
    msg("");
  }
  const title =
    mode === "buyer"
      ? "Thông tin xuất hóa đơn"
      : mode === "book"
        ? "Đặt bàn"
        : mode === "done"
          ? "Đã nhận thông tin"
          : mode === "cart"
            ? "Giỏ món"
            : mode === "status"
              ? "Yêu cầu của bạn"
              : (menu?.name ?? "PosCRM");
  return (
    <main className="mx-auto min-h-dvh max-w-lg bg-[#f7f5f0] pb-28 text-[15px] text-ink shadow-sm">
      <header className="sticky top-0 z-10 space-y-3 bg-brand-950 px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          {mode === "cart" || mode === "status" ? (
            <button
              aria-label="Trở lại"
              onClick={() => {
                setMode("menu");
                msg("");
              }}
              className="rounded-xl bg-white/10 p-2"
            >
              <ChevronLeft />
            </button>
          ) : (
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#d8b36b] text-xl text-brand-950">
              ♦
            </span>
          )}
          <div className="flex-1">
            <h1 className="text-lg font-bold">{title}</h1>
            {menu && (
              <p className="text-xs text-white/80">
                {menu.table} · {menu.area}
              </p>
            )}
          </div>
          {token && mode === "menu" && (
            <button
              className="rounded-full border border-white/40 px-3 py-2 text-sm font-semibold"
              onClick={() => setMode("status")}
            >
              Đơn của bạn
            </button>
          )}
        </div>
        {mode === "menu" && (
          <>
            <label className="flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2.5">
              <Search size={18} />
              <input
                placeholder="Tìm món, gõ không dấu được"
                className="min-w-0 flex-1 bg-transparent text-base outline-none"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {["", ...groups].map((g) => (
                <button
                  key={g}
                  onClick={() => filter(g)}
                  className={
                    "shrink-0 rounded-full border border-white/30 px-3.5 py-2 text-sm font-medium " +
                    (group === g ? "bg-white text-brand-950" : "")
                  }
                >
                  {g || "Tất cả"}
                </button>
              ))}
            </div>
          </>
        )}
      </header>
      <div className="space-y-3 p-3">
        {error && (
          <p role="alert" className="rounded-xl bg-amber-100 p-3 text-amber-950">
            {error}
          </p>
        )}
        {mode === "load" && !error && <p>Đang mở thực đơn…</p>}
        {mode === "done" && (
          <p className={card}>
            Quán đã nhận thông tin.{" "}
            {location.hash.includes("dat=")
              ? "Vui lòng chờ nhân viên xác nhận đặt bàn."
              : "Bạn có thể đóng trang này."}
          </p>
        )}
        {(mode === "buyer" || mode === "book") && (
          <form
            className={card + " space-y-4"}
            onSubmit={async (e) => {
              e.preventDefault();
              wait(true);
              msg("");
              const f = new FormData(e.currentTarget);
              try {
                const data =
                  mode === "buyer"
                    ? Object.fromEntries(f)
                    : {
                        ...Object.fromEntries(f),
                        guests: Number(f.get("guests")),
                        startAt: new Date(f.get("time") + ":00+07:00").toISOString(),
                      };
                await api({
                  op: mode,
                  data,
                  token: mode === "buyer" ? code : requestKey(data),
                  code,
                });
                setMode("done");
              } catch (e) {
                msg(errorMessage(e));
              } finally {
                wait(false);
              }
            }}
          >
            {mode === "buyer" ? (
              <>
                <Field label="Mã số thuế">
                  <Input name="taxCode" required />
                </Field>
                <Field label="Tên đơn vị">
                  <Input name="company" required />
                </Field>
                <Field label="Địa chỉ">
                  <Input name="address" />
                </Field>
                <Field label="Email nhận hóa đơn">
                  <Input name="email" type="email" />
                </Field>
                <Field label="Người mua">
                  <Input name="buyerName" />
                </Field>
              </>
            ) : (
              <>
                <Field label="Họ tên">
                  <Input name="name" required />
                </Field>
                <Field label="Số điện thoại">
                  <Input name="phone" type="tel" placeholder="09…" required />
                </Field>
                <Field label="Giờ đến (giờ Việt Nam)">
                  <Input name="time" type="datetime-local" required />
                </Field>
                <Field label="Số khách">
                  <Input name="guests" type="number" min={1} max={100} defaultValue={2} />
                </Field>
                <Field label="Ghi chú">
                  <Input name="note" />
                </Field>
              </>
            )}
            <button className={primary + " w-full"} disabled={busy}>
              {mode === "buyer" ? "Gửi thông tin" : "Gửi yêu cầu đặt bàn"}
            </button>
          </form>
        )}
        {menu && mode === "menu" && (
          <>
            <select
              value={lang}
              aria-label="Ngôn ngữ / Language"
              className={card + " w-full"}
              onChange={(e) => {
                setLang(e.target.value);
                filter("");
                search("");
              }}
            >
              {Object.entries(languages).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
            <p className={card + " text-sm"}>
              {menu.auto
                ? "Món sẽ gửi thẳng tới bếp."
                : "Nhân viên xác nhận tại bàn rồi mới báo bếp."}{" "}
              {menu.tax ? "Giá đã gồm thuế GTGT." : "Giá chưa gồm thuế GTGT."}
            </p>
            {menu.items
              .filter((i) => (!group || group === i.category) && matchesSearch(i.name, q))
              .map((i) => (
                <button
                  className={card + " flex w-full items-center gap-3 !p-2.5 text-left"}
                  key={i.id}
                  onClick={() => {
                    pick(i);
                    size(i.variants[0]?.id ?? "");
                    count(1);
                    setNote("");
                    choose([]);
                    msg("");
                  }}
                >
                  {i.image ? (
                    <Image
                      unoptimized
                      width={86}
                      height={86}
                      alt=""
                      src={i.image}
                      className="size-[86px] rounded-xl object-cover"
                    />
                  ) : (
                    <span className="grid size-[86px] shrink-0 place-items-center rounded-xl bg-[#fce9de] text-xl font-bold text-[#9e4016]">
                      {initials(i.name)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <b className="block text-base">{i.name}</b>
                    <span className="line-clamp-2 text-[13px] text-subtle">
                      {i.description || i.category}
                    </span>
                    <span className="mt-2 flex items-center justify-between font-bold">
                      {i.variants.length
                        ? "Từ " + vnd(Math.min(...i.variants.map((v) => v.price)))
                        : vnd(i.price)}
                      {i.weight ? "/" + i.unit : ""}
                      <span className="rounded-xl bg-brand-700 p-2 text-white">
                        <Plus size={18} />
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            {!menu.items.some(
              (i) => (!group || group === i.category) && matchesSearch(i.name, q),
            ) && <p className={card}>Không có món phù hợp.</p>}
            <div className={foot}>
              <button
                className="rounded-xl border border-line px-3 py-3 font-semibold"
                disabled={busy}
                onClick={() => send("CALL")}
              >
                Gọi nhân viên
              </button>
              <button
                className={primary + " flex-1 !bg-brand-950"}
                onClick={() => {
                  msg("");
                  setMode("cart");
                }}
              >
                {cart.length ? "Giỏ món · " + vnd(total) : "Yêu cầu thanh toán"}
              </button>
            </div>
          </>
        )}
        {mode === "cart" && (
          <>
            <div className={card}>
              {cart.map((l, i) => (
                <div
                  className="flex items-center justify-between gap-2 border-b border-line-soft py-3"
                  key={i}
                >
                  <div>
                    <b>{l.name}</b>
                    <p className="text-sm text-subtle">{l.note}</p>
                    {vnd(l.quantity * l.price)}
                  </div>
                  <Counter
                    n={l.quantity}
                    change={(n) =>
                      fill(
                        cart
                          .map((v, j) => (i === j ? { ...v, quantity: n } : v))
                          .filter((v) => v.quantity),
                      )
                    }
                  />
                </div>
              ))}
              <button className="mt-3 font-semibold text-brand-700" onClick={() => setMode("menu")}>
                + Thêm món khác
              </button>
            </div>
            {cart.length ? (
              <>
                <div className={card + " space-y-3"}>
                  <h2 className="font-bold">Thanh toán</h2>
                  {[
                    "Trả sau, cùng hóa đơn của bàn",
                    "Chuyển khoản cho cả bàn sau khi quán nhận món",
                  ].map((l, i) => (
                    <label className="flex gap-3" key={i}>
                      <input
                        type="radio"
                        name="pay"
                        checked={prepaid === !!i}
                        onChange={() => prepay(!!i)}
                      />
                      {l}
                    </label>
                  ))}
                </div>
                <p className={card}>
                  Tạm tính lượt này <b className="float-right">{vnd(total)}</b>
                  <br />
                  <small>Giá cuối cùng theo cân thực tế, thuế, ưu đãi và phụ phí của bàn.</small>
                </p>
              </>
            ) : (
              <p className={card}>Nhân viên sẽ tới bàn để kiểm tra hóa đơn và thu tiền.</p>
            )}
            <div className={foot}>
              <button
                className={primary + " w-full"}
                disabled={busy}
                onClick={() => send(cart.length ? "ORDER" : "BILL")}
              >
                {cart.length ? "Gửi yêu cầu · " + vnd(total) : "Gọi thanh toán"}
              </button>
            </div>
          </>
        )}
        {mode === "status" && !status && !error && <p className={card}>Đang kiểm tra yêu cầu…</p>}
        {mode === "status" && status && (
          <>
            <section className={card + " space-y-3 text-center"}>
              <h2 className="text-xl font-bold">
                {status.paid ? "Đã thanh toán" : steps[status.status]}
              </h2>
              <p className="text-sm text-subtle">
                {status.status === "PENDING"
                  ? "Nhân viên sẽ đến bàn. Yêu cầu tự hết hạn sau 15 phút."
                  : status.kind === "CALL"
                    ? "Gọi nhân viên"
                    : status.kind === "BILL"
                      ? "Yêu cầu thanh toán"
                      : "Theo dõi món đã gửi"}
              </p>
            </section>
            {status.lines.map((l, i) => (
              <div className={card} key={i}>
                <b>
                  {l.quantity} × {l.name}
                </b>
                <p className="text-sm">{l.note}</p>
                {l.reason ? (
                  <p className="text-red-700">Không nhận · {l.reason}</p>
                ) : (
                  <p className="text-brand-700">
                    {steps[l.status ?? ""]} · {vnd(l.price * l.quantity)}
                  </p>
                )}
              </div>
            ))}
            {status.timers?.map((t) => (
              <div className={card} key={t.id}>
                <strong>{t.name}</strong>
                <ClockReadout timer={t} />
              </div>
            ))}
            {status.qr && <Transfer qr={status.qr} />}
            {status.paymentNote && <p className={card}>{status.paymentNote}</p>}
            {history.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {history.map((k, i) => (
                  <button
                    key={k}
                    disabled={token === k}
                    className="rounded-lg border border-line bg-white px-3 py-2 text-sm disabled:bg-brand-100"
                    onClick={() => {
                      setToken(k);
                      result(undefined);
                    }}
                  >
                    {i ? "Lượt " + (history.length - i) : "Mới nhất"}
                  </button>
                ))}
              </div>
            )}
            <div className={foot}>
              <button className="flex-1 font-semibold" onClick={() => setMode("menu")}>
                Gọi thêm món
              </button>
              <button className={primary} onClick={() => send("BILL")} disabled={busy}>
                Yêu cầu thanh toán
              </button>
            </div>
          </>
        )}
      </div>
      {dish && (
        <div
          className="fixed inset-0 z-30 flex items-end justify-center bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) pick(undefined);
          }}
        >
          <section
            role="dialog"
            aria-label={dish.name}
            className="max-h-[94dvh] w-full max-w-lg overflow-auto rounded-t-[26px] bg-white"
          >
            <div className="space-y-4 p-4">
              <div className="flex items-center justify-between rounded-2xl bg-[#fce9de] p-3 text-xl font-bold text-[#9e4016]">
                {dish.name}
                <button
                  className="rounded-full bg-white p-2"
                  onClick={() => pick(undefined)}
                  aria-label="Đóng"
                >
                  <X size={18} />
                </button>
              </div>
              <p>{dish.description}</p>
              <b className="text-lg">
                {vnd(price)}
                {dish.weight && " mỗi " + dish.unit + " · xác nhận sau khi cân"}
              </b>
              {!!dish.variants.length && (
                <div className="space-y-2">
                  <b>Cỡ · bắt buộc</b>
                  <div className="grid grid-cols-3 gap-2">
                    {dish.variants.map((v) => (
                      <button
                        key={v.id}
                        onClick={() => size(v.id)}
                        className={
                          card +
                          " !p-2 " +
                          (v.id === variant ? "!border-brand-700 !bg-brand-50" : "")
                        }
                      >
                        {v.name}
                        <br />
                        {vnd(v.price)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {dish.groups.map((g, i) => (
                <fieldset key={i} className="space-y-3">
                  <legend className="font-bold">
                    {g.name} · {g.min ? "từ " + g.min : "tùy chọn"}
                    {g.max ? " đến " + g.max : ""}
                  </legend>
                  {g.options.map((o) => (
                    <label key={o.id} className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        className="size-5 accent-brand-700"
                        checked={opts.includes(o.id)}
                        onChange={(e) =>
                          choose(
                            e.target.checked ? [...opts, o.id] : opts.filter((x) => x !== o.id),
                          )
                        }
                      />
                      {o.name}
                      <span className="ml-auto">+{vnd(o.price)}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
              <Field label="Ghi chú cho bếp">
                <Input
                  value={note}
                  maxLength={180}
                  placeholder="Ví dụ, ít cay, không hành"
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
              {error && (
                <p role="alert" className="text-amber-800">
                  {error}
                </p>
              )}
            </div>
            <div className="sticky bottom-0 flex gap-2 border-t border-line bg-white p-3">
              <Counter n={qty} change={(n) => count(Math.max(1, n))} />
              <button className={primary + " flex-1"} onClick={add}>
                Thêm vào giỏ · {vnd(price * qty)}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
