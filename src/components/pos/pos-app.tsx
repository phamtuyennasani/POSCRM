"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { toast } from "@/components/ui/toast";
import { ApprovalCancelled } from "@/components/auth/approval";
import { lockScreen } from "@/components/auth/idle-lock";
import { apiFetch, ApiError, errorMessage, type Approval } from "@/lib/client/api";
import { useServerEvents } from "@/lib/client/events";
import { newKey } from "@/lib/client/key";
import { P } from "@/modules/auth/permissions";
import { awayOrderName } from "@/modules/orders/label";
import { usePosPrefs, useRecentOrders } from "./prefs";
import { TopBar } from "./top-bar";
import { FloorView } from "./floor-view";
import { MenuView } from "./menu-view";
import { OrderPanel } from "./order-panel";
import { PosDialogs, type PosDialog } from "./dialogs";
import type {
  Catalog,
  CatalogProduct,
  Floor,
  Me,
  OrderLine,
  OrderPriceInfo,
  OrderView,
  PosSetup,
  ShiftState,
} from "./types";

// Màn thu ngân (1A.5). Mọi thao tác đi qua API JSON (1A.5.21), cùng API với ứng dụng phục vụ GĐ7.
// Thao tác sửa đơn chạy lần lượt; lệnh sửa dòng có sẵn gửi kèm số phiên bản để phát hiện máy khác
// vừa sửa (1A.4.11); lệnh thêm món, gửi bếp có mã chống trùng (1A.4.12).

export type Mode = "floor" | "menu";

export interface NewItemInput {
  productId: string;
  variantId?: string | null;
  quantity?: number | string;
  modifiers?: { modifierId: string; quantity: number }[];
  note?: string | null;
  priority?: boolean;
  takeaway?: boolean;
  comboSelections?: {
    groupId: string;
    items: { productId: string; variantId?: string | null }[];
  }[];
}

interface PosCtx {
  me: Me;
  catalog: Catalog;
  floor: Floor;
  setup: PosSetup;
  printers: PosSetup["printers"];
  order: OrderView | null;
  blockers: string[];
  /** Bảng giá đang áp cho món gọi thêm vào đơn (2.6.4). */
  priceInfo: OrderPriceInfo | null;
  /** Giá bán của món, cỡ món theo bảng giá của đơn đang mở; listed là giá niêm yết. */
  priceOf: (p: CatalogProduct, variantId?: string | null) => { price: number; listed: number };
  conflict: string | null;
  clearConflict: () => void;
  mode: Mode;
  setMode: (m: Mode) => void;
  selectedLineId: string | null;
  setSelectedLineId: (id: string | null) => void;
  recentIds: string[];
  dialog: PosDialog | null;
  setDialog: (d: PosDialog | null) => void;
  selectOrder: (id: string | null, opts?: { toMenu?: boolean; then?: () => void }) => void;
  tapTable: (tableId: string) => void;
  /** `onError` trả về true khi hộp thoại đã tự báo lỗi */
  openOrder: (
    body: Record<string, unknown>,
    toMenu: boolean,
    onError?: (e: unknown) => boolean,
  ) => Promise<boolean>;
  startAppOrder: () => void;
  startTakeaway: () => void;
  tapProduct: (p: CatalogProduct) => void;
  addItems: (items: NewItemInput[]) => Promise<boolean>;
  mutate: <T>(
    fn: (order: OrderView) => Promise<T>,
    opts?: { ok?: string },
  ) => Promise<T | undefined>;
  patchItem: (line: OrderLine, patch: Record<string, unknown>) => Promise<boolean>;
  removeItem: (line: OrderLine) => Promise<boolean>;
  sendKitchen: () => Promise<boolean>;
  openPayment: () => void;
  printProvisional: () => Promise<boolean>;
  shift: ShiftState;
  reloadShift: () => Promise<void>;
  reloadOrder: () => Promise<void>;
  reloadFloor: () => Promise<void>;
  reloadCatalog: () => Promise<void>;
  focusMenuSearch: () => void;
  focusTableSearch: () => void;
  menuSearchRef: React.RefObject<HTMLInputElement | null>;
  tableSearchRef: React.RefObject<HTMLInputElement | null>;
  can: (permission: string) => boolean;
}

const Ctx = createContext<PosCtx | null>(null);

export function usePos(): PosCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("Thiếu PosApp");
  return c;
}

/** Sản phẩm cần mở hộp chọn trước khi thêm vào đơn (cỡ, lựa chọn, combo tự chọn). */
export function needsOptions(p: CatalogProduct): boolean {
  return (
    p.variants.length > 0 || p.modifierGroupIds.length > 0 || (p.combo?.groups.length ?? 0) > 0
  );
}

const noopSubscribe = () => () => {};

export function PosApp(props: {
  me: Me;
  catalog: Catalog;
  floor: Floor;
  setup: PosSetup;
  shift: ShiftState;
}) {
  // Đã chạy phía trình duyệt (bấm trước lúc này thì nút chưa có tác dụng)
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const [catalog, setCatalog] = useState(props.catalog);
  const [floor, setFloor] = useState(props.floor);
  const [setup] = useState(props.setup);
  const [printers, setPrinters] = useState(props.setup.printers);
  const [shift, setShift] = useState<ShiftState>(props.shift);
  const shiftRef = useRef(props.shift);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [priceInfo, setPriceInfo] = useState<OrderPriceInfo | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("floor");
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<PosDialog | null>(null);
  const [recentIds, setRecent] = useRecentOrders();
  const [prefs] = usePosPrefs();
  const orderRef = useRef<OrderView | null>(null);
  const blockersRef = useRef<string[]>([]);
  const pendingId = useRef<string | null>(null); // đơn đang tải
  const inFlight = useRef(0); // số thao tác sửa đơn đang chạy trên máy này
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const menuSearchRef = useRef<HTMLInputElement | null>(null);
  const tableSearchRef = useRef<HTMLInputElement | null>(null);
  const floorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const can = useCallback((p: string) => !!props.me.grants[p], [props.me.grants]);

  const applyOrder = useCallback(
    (o: OrderView | null, b: string[] = [], prices: OrderPriceInfo | null = null) => {
      orderRef.current = o;
      blockersRef.current = b;
      setOrder(o);
      setBlockers(b);
      setPriceInfo(prices);
    },
    [],
  );

  const loadOrder = useCallback(
    async (id: string, quiet = false) => {
      pendingId.current = id;
      try {
        const r = await apiFetch<{
          order: OrderView;
          paymentBlockers: string[];
          priceInfo: OrderPriceInfo | null;
        }>(`/api/orders/${id}`);
        if (orderRef.current && orderRef.current.id !== id) return; // đã chuyển sang đơn khác
        if (r.order.status !== "OPEN") {
          applyOrder(null);
          if (!quiet) {
            toast.info(
              r.order.status === "CANCELLED"
                ? `Đơn ${r.order.code} đã hủy`
                : r.order.status === "MERGED"
                  ? `Đơn ${r.order.code} đã ghép vào đơn ${r.order.mergedInto?.code ?? "khác"}`
                  : `Đơn ${r.order.code} đã đóng`,
            );
          }
          return;
        }
        applyOrder(r.order, r.paymentBlockers, r.priceInfo);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) applyOrder(null);
        else toast.error("Không tải được đơn", errorMessage(e));
      } finally {
        if (pendingId.current === id) pendingId.current = null;
      }
    },
    [applyOrder],
  );

  const reloadOrder = useCallback(async () => {
    if (orderRef.current) await loadOrder(orderRef.current.id);
  }, [loadOrder]);

  // Tới giờ bảng giá bắt đầu hoặc hết hiệu lực thì tải lại đơn để thực đơn hiện đúng giá (2.6.4)
  const recheckInMs = priceInfo?.recheckInMs ?? null;
  useEffect(() => {
    if (recheckInMs === null) return;
    const t = setTimeout(() => void reloadOrder(), recheckInMs);
    return () => clearTimeout(t);
  }, [priceInfo, recheckInMs, reloadOrder]);

  const currentListId = priceInfo?.current?.id ?? null;
  const listPrices = useMemo(
    () => catalog.priceLists.find((l) => l.id === currentListId)?.prices ?? null,
    [catalog.priceLists, currentListId],
  );
  const priceOf = useCallback(
    (p: CatalogProduct, variantId?: string | null) => {
      const v = variantId ? p.variants.find((x) => x.id === variantId) : null;
      const listed = v ? v.price : p.price;
      return { price: listPrices?.[v?.id ?? p.id] ?? listed, listed };
    },
    [listPrices],
  );

  const reloadFloor = useCallback(async () => {
    try {
      setFloor(await apiFetch<Floor>("/api/pos/floor"));
    } catch {
      /* mạng chập chờn: lần sau tải lại */
    }
  }, []);

  const scheduleFloor = useCallback(() => {
    if (floorTimer.current) clearTimeout(floorTimer.current);
    floorTimer.current = setTimeout(() => void reloadFloor(), 250);
  }, [reloadFloor]);

  const reloadCatalog = useCallback(async () => {
    try {
      setCatalog(await apiFetch<Catalog>("/api/menu/catalog"));
    } catch {
      /* bỏ qua, lần sau tải lại */
    }
  }, []);

  /** Ca đang mở (1B.4): tải lại khi mở ca, kết ca, lập phiếu trên máy này hoặc máy khác. */
  const reloadShift = useCallback(async () => {
    try {
      const r = await apiFetch<{
        shift?: ShiftState["detail"];
        last?: ShiftState["last"];
        status?: ShiftState["open"];
      }>("/api/shifts/current");
      const detail = r.shift ?? null;
      const next: ShiftState = {
        open: detail
          ? {
              id: detail.id,
              name: detail.name,
              openedBy: detail.openedBy,
              openedAt: detail.openedAt,
            }
          : (r.status ?? null),
        detail,
        last: r.last ?? null,
      };
      shiftRef.current = next;
      setShift(next);
    } catch {
      /* bỏ qua, lần sau tải lại */
    }
  }, []);

  useServerEvents(
    [
      "order.updated",
      "tables.changed",
      "menu.sold_out",
      "menu.changed",
      "printer.status",
      "shift.changed",
      "kitchen.items",
    ],
    (e) => {
      const data = (e.data ?? {}) as {
        orderId?: string;
        version?: number;
        orderIds?: string[];
        id?: string;
        ok?: boolean;
        error?: string;
      };
      if (e.type === "connection.restored") {
        void reloadFloor();
        void reloadCatalog();
        void reloadOrder();
        void reloadShift();
        return;
      }
      if (e.type === "shift.changed") {
        void reloadShift();
        return;
      }
      if (e.type === "order.updated") {
        scheduleFloor();
        const cur = orderRef.current;
        // Thao tác của chính máy này: tải lại sau khi thao tác xong, không tải hai lần
        if (
          cur &&
          inFlight.current === 0 &&
          data.orderId === cur.id &&
          (data.version ?? 0) > cur.version
        )
          void loadOrder(cur.id);
      } else if (e.type === "kitchen.items") {
        // Bếp đổi trạng thái món (2.3.3): không đổi phiên bản đơn, chỉ tải lại để thấy trạng thái mới
        const cur = orderRef.current;
        if (cur && inFlight.current === 0 && data.orderIds?.includes(cur.id))
          void loadOrder(cur.id);
      } else if (e.type === "tables.changed") {
        scheduleFloor();
      } else if (e.type === "menu.sold_out" || e.type === "menu.changed") {
        void reloadCatalog();
        // Thực đơn, bảng giá vừa sửa: bảng giá áp cho đơn đang mở có thể đổi
        if (e.type === "menu.changed" && inFlight.current === 0) void reloadOrder();
      } else if (e.type === "printer.status" && data.id) {
        setPrinters((list) =>
          list.map((p) =>
            p.id === data.id ? { ...p, ok: !!data.ok, error: data.error ?? null } : p,
          ),
        );
      }
    },
  );

  // Thẻ đơn gần đây: đưa đơn vừa chọn vào đầu nếu chưa nằm trong 4 thẻ đang hiện
  const remember = useCallback(
    (id: string) => {
      const open = new Set(floor.orders.map((o) => o.id));
      const visible = recentIds.filter((x) => open.has(x)).slice(0, 4);
      if (visible.includes(id)) return;
      setRecent([id, ...recentIds.filter((x) => x !== id)]);
    },
    [floor.orders, recentIds, setRecent],
  );

  const doSelect = useCallback(
    (id: string | null, toMenu?: boolean) => {
      setSelectedLineId(null);
      setConflict(null);
      if (!id) {
        applyOrder(null);
        setMode("floor");
        return;
      }
      remember(id);
      orderRef.current = orderRef.current?.id === id ? orderRef.current : null;
      if (orderRef.current?.id !== id) setOrder(null);
      void loadOrder(id);
      if (toMenu) setMode("menu");
    },
    [applyOrder, loadOrder, remember],
  );

  /**
   * Đổi sang đơn khác; đơn đang xem còn món chưa gửi bếp thì hỏi trước (1A.5.13).
   * `then` chạy sau khi đã đổi đơn (ví dụ mở màn thanh toán cho hóa đơn vừa tách).
   */
  const selectOrder = useCallback(
    (id: string | null, opts?: { toMenu?: boolean; then?: () => void }) => {
      const cur = orderRef.current;
      if (cur && cur.id !== id && cur.counts.draft > 0) {
        setDialog({
          kind: "leave",
          next: () => {
            doSelect(id, opts?.toMenu);
            opts?.then?.();
          },
        });
        return;
      }
      doSelect(id, opts?.toMenu);
      opts?.then?.();
    },
    [doSelect],
  );

  const tapTable = useCallback(
    (tableId: string) => {
      const t = floor.tables.find((x) => x.id === tableId);
      if (!t) return;
      if (t.orderIds.length === 0) setDialog({ kind: "open-table", tableId });
      else if (t.orderIds.length === 1) selectOrder(t.orderIds[0], { toMenu: false });
      else setDialog({ kind: "choose-order", tableId });
    },
    [floor.tables, selectOrder],
  );

  const openOrder = useCallback(
    async (body: Record<string, unknown>, toMenu: boolean, onError?: (e: unknown) => boolean) => {
      try {
        const r = await apiFetch<{ id: string }>("/api/orders", {
          body,
          idempotencyKey: newKey("open"),
        });
        await reloadFloor();
        doSelect(r.id, toMenu);
        return true;
      } catch (e) {
        if (!onError?.(e)) toast.error("Chưa mở được đơn", errorMessage(e));
        if (e instanceof ApiError && e.code === "CONFLICT") void reloadFloor();
        return false;
      }
    },
    [doSelect, reloadFloor],
  );

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("don");
    if (!id || !floor.orders.some((o) => o.id === id)) return;
    url.searchParams.delete("don");
    const timer = window.setTimeout(() => {
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
      doSelect(id, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [doSelect, floor.orders]);
  const startTakeaway = useCallback(() => {
    const go = () => void openOrder({ type: "TAKEAWAY", tableIds: [], guestCount: 1 }, true);
    const cur = orderRef.current;
    if (cur && cur.counts.draft > 0) setDialog({ kind: "leave", next: go });
    else go();
  }, [openOrder]);

  /** Nhập đơn từ app giao đồ ăn (2.7.1, F8): chọn app, nhập mã đơn rồi mới mở đơn. */
  const startAppOrder = useCallback(() => {
    const go = () => setDialog({ kind: "app-order" });
    const cur = orderRef.current;
    if (cur && cur.counts.draft > 0) setDialog({ kind: "leave", next: go });
    else go();
  }, []);

  /** Chạy một thao tác sửa đơn, lần lượt từng thao tác; xong thì tải lại đơn. */
  const mutate = useCallback(
    <T,>(fn: (o: OrderView) => Promise<T>, opts?: { ok?: string }): Promise<T | undefined> => {
      const job = queue.current.then(async () => {
        const o = orderRef.current;
        if (!o) return undefined;
        inFlight.current += 1;
        try {
          const r = await fn(o);
          await loadOrder(o.id, true);
          if (opts?.ok) toast.success(opts.ok);
          return r;
        } catch (e) {
          if (e instanceof ApprovalCancelled) return undefined;
          if (e instanceof ApiError && e.code === "VERSION_CONFLICT") {
            await loadOrder(o.id);
            setConflict(
              `${o.tables.map((t) => t.name).join(" + ") || "Đơn này"} vừa được sửa trên máy khác. Đã tải lại đơn mới nhất, kiểm tra rồi làm lại thao tác.`,
            );
            return undefined;
          }
          toast.error("Chưa làm được", errorMessage(e));
          if (e instanceof ApiError && e.code === "RULE_VIOLATION") await loadOrder(o.id);
          return undefined;
        } finally {
          inFlight.current -= 1;
        }
      });
      queue.current = job.catch(() => undefined);
      return job;
    },
    [loadOrder],
  );

  const addItems = useCallback(
    async (items: NewItemInput[]) => {
      const r = await mutate((o) =>
        apiFetch<{ itemIds: string[]; warning?: string }>(`/api/orders/${o.id}/items`, {
          body: { items },
          idempotencyKey: newKey("add"),
        }),
      );
      if (r?.warning) toast.info("Cảnh báo kho", r.warning);
      if (r?.itemIds.length) setSelectedLineId(r.itemIds[r.itemIds.length - 1]);
      return !!r;
    },
    [mutate],
  );

  const tapProduct = useCallback(
    (p: CatalogProduct) => {
      if (!orderRef.current && pendingId.current) {
        toast.info("Đang tải đơn", "Chờ một chút rồi chọn món lại.");
        return;
      }
      if (!orderRef.current) {
        toast.info(
          "Chưa chọn đơn",
          "Chọn bàn ở Phòng bàn hoặc bấm Bán mang về (F2) trước khi gọi món.",
        );
        return;
      }
      if (p.soldOut) {
        toast.error(`${p.name} đang hết`, "Bật bán lại ở nút Hết món nếu bếp đã có.");
        return;
      }
      if (p.kind === "BUFFET_TICKET") setDialog({ kind: "seats", product: p });
      else if (p.kind === "COMBO" && (p.combo?.groups.length ?? 0) > 0)
        setDialog({ kind: "combo", product: p });
      else if (needsOptions(p)) setDialog({ kind: "options", product: p });
      else void addItems([{ productId: p.id, quantity: 1 }]);
    },
    [addItems],
  );

  const patchItem = useCallback(
    async (line: OrderLine, patch: Record<string, unknown>) =>
      !!(await mutate((o) =>
        apiFetch(`/api/orders/${o.id}/items/${line.id}`, {
          method: "PATCH",
          body: { ...patch, version: o.version },
        }),
      )),
    [mutate],
  );

  const removeItem = useCallback(
    async (line: OrderLine) => {
      if (selectedLineId === line.id) setSelectedLineId(null);
      return !!(await mutate((o) =>
        apiFetch(`/api/orders/${o.id}/items/${line.id}?version=${o.version}`, { method: "DELETE" }),
      ));
    },
    [mutate, selectedLineId],
  );

  const sendKitchen = useCallback(async () => {
    const o = orderRef.current;
    if (!o || o.counts.draft === 0) {
      toast.info("Không có món mới để gửi bếp");
      return false;
    }
    const r = await mutate((cur) =>
      apiFetch<{ sent: number }>(`/api/orders/${cur.id}/send`, {
        body: {},
        idempotencyKey: newKey("send"),
      }),
    );
    if (r) toast.success(`Đã gửi bếp ${r.sent} món`);
    return !!r;
  }, [mutate]);

  /** Mở màn thanh toán (F9, nút Thanh toán): cần quyền thu tiền, không còn món chờ cân. */
  const openPayment = useCallback(() => {
    const o = orderRef.current;
    if (!o) {
      toast.info("Chưa chọn đơn", "Chọn bàn hoặc đơn mang về cần thanh toán.");
      return;
    }
    if (!props.me.grants[P.PAYMENT]) {
      toast.error("Bạn không có quyền thu tiền", "Nhờ thu ngân hoặc quản lý thanh toán đơn này.");
      return;
    }
    // Chưa mở ca thì mở ca trước, xong tự vào màn thanh toán (KE-HOACH 5.4)
    if (!shiftRef.current.open) {
      toast.info("Chưa mở ca", "Mở ca trước khi thu tiền.");
      setDialog({ kind: "shift-open", then: "payment" });
      return;
    }
    if (blockersRef.current.length) {
      toast.error("Chưa thanh toán được", blockersRef.current.join(", "));
      return;
    }
    if (!o.items.some((i) => i.status !== "CANCELLED")) {
      toast.info("Đơn chưa có món nào");
      return;
    }
    if (o.items.some((i) => i.status !== "CANCELLED" && i.timer?.running)) {
      if (window.confirm("Dừng tất cả đồng hồ và thanh toán theo thời gian đã dùng?"))
        void mutate((current) =>
          apiFetch("/api/pos/services", {
            method: "POST",
            body: {
              orderId: o.id,
              version: o.id === current.id ? current.version : o.version,
              op: "stopAll",
            },
            idempotencyKey: newKey("stop"),
          }),
        ).then((ok) => {
          if (ok && orderRef.current?.id === o.id) setDialog({ kind: "payment" });
        });
      return;
    }
    setDialog({ kind: "payment" });
  }, [props.me.grants, mutate]);

  /** In tạm tính (1B.3.2): tự gửi bếp món chưa gửi, bàn chuyển sang "đã in tạm tính". */
  const printProvisional = useCallback(async () => {
    const r = await mutate((cur) =>
      apiFetch<{ count: number; printer: string }>(`/api/orders/${cur.id}/provisional`, {
        body: { version: cur.version },
        idempotencyKey: newKey("prov"),
      }),
    );
    if (r) toast.success(`Đã in tạm tính lần ${r.count}`, `Gửi tới ${r.printer}`);
    return !!r;
  }, [mutate]);

  const focusMenuSearch = useCallback(() => {
    setMode("menu");
    setTimeout(() => menuSearchRef.current?.focus(), 30);
  }, []);
  const focusTableSearch = useCallback(() => {
    setMode("floor");
    setTimeout(() => tableSearchRef.current?.focus(), 30);
  }, []);

  // Phím tắt (1A.5.17)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const typing = !!target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      const fn: Record<string, () => void> = {
        F2: startTakeaway,
        F3: focusMenuSearch,
        F4: focusTableSearch,
        F8: startAppOrder,
        F9: openPayment,
        F10: () => void sendKitchen(),
      };
      if (fn[e.key]) {
        e.preventDefault();
        fn[e.key]();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        void lockScreen();
        return;
      }
      if (typing) return;
      if (e.key === "?") {
        e.preventDefault();
        setDialog({ kind: "help" });
        return;
      }
      if (e.key === "+" || e.key === "-") {
        const o = orderRef.current;
        const line = o?.items.find((i) => i.id === selectedLineId && i.status === "DRAFT");
        if (!line || line.byWeight) return;
        e.preventDefault();
        const next = line.quantity + (e.key === "+" ? 1 : -1);
        if (next <= 0) void removeItem(line);
        else void patchItem(line, { quantity: next });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    focusMenuSearch,
    focusTableSearch,
    openPayment,
    patchItem,
    removeItem,
    selectedLineId,
    sendKitchen,
    startAppOrder,
    startTakeaway,
  ]);

  // Đóng tab khi còn món chưa gửi bếp: trình duyệt hỏi lại
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (orderRef.current && orderRef.current.counts.draft > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  const value: PosCtx = {
    me: props.me,
    catalog,
    floor,
    setup,
    printers,
    order,
    blockers,
    priceInfo,
    priceOf,
    conflict,
    clearConflict: () => setConflict(null),
    mode,
    setMode,
    selectedLineId,
    setSelectedLineId,
    recentIds,
    dialog,
    setDialog,
    selectOrder,
    tapTable,
    openOrder,
    startTakeaway,
    startAppOrder,
    tapProduct,
    addItems,
    mutate,
    patchItem,
    removeItem,
    sendKitchen,
    openPayment,
    printProvisional,
    shift,
    reloadShift,
    reloadOrder,
    reloadFloor,
    reloadCatalog,
    focusMenuSearch,
    focusTableSearch,
    menuSearchRef,
    tableSearchRef,
    can,
  };

  return (
    <Ctx.Provider value={value}>
      <div
        className="flex h-dvh flex-col overflow-hidden bg-page"
        data-tile={prefs.tileSize}
        data-ready={hydrated ? "1" : undefined}
      >
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <section className="thin-scroll min-w-0 flex-1 overflow-y-auto px-4 py-4 lg:px-6 lg:py-5">
            {mode === "floor" ? <FloorView /> : <MenuView />}
          </section>
          <OrderPanel />
        </div>
      </div>
      <PosDialogs />
    </Ctx.Provider>
  );
}

/** Gọi API cần PIN quản lý khi người đang dùng chỉ có quyền "cần duyệt". */
export type ApprovalRun = <T>(
  opts: { permission: string; what: string; userName?: string },
  fn: (approval: Approval | null) => Promise<T>,
) => Promise<T>;

export function Section({
  title,
  children,
  right,
}: {
  title: ReactNode;
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-[11px] font-bold tracking-wide text-subtle uppercase">
        <span>{title}</span>
        {right}
      </div>
      {children}
    </div>
  );
}

export function useOrderTitle(): string {
  const { order } = usePos();
  return useMemo(() => {
    if (!order) return "";
    if (order.tables.length) return order.tables.map((t) => t.name).join(" + ");
    return awayOrderName(order);
  }, [order]);
}
