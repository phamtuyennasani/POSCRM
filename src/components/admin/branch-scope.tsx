"use client";

import {
  Fragment,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronDown, Search, Store } from "lucide-react";
import { ALL_BRANCHES, type BranchView } from "@/lib/branch-scope";
import {
  BranchScopeContext,
  hasUnsaved,
  useBranchLink,
  useBranchScope,
} from "@/lib/client/branch-scope";
import { matchesSearch } from "@/lib/text";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/cn";
import { Input } from "@/components/ui/field";
import { Pills } from "@/components/ui/tabs";

/** Nhiều chi nhánh hơn số này thì hàng nút dài quá, chuyển sang danh sách bấm mở. */
const MAX_PILLS = 6;
/** Danh sách dài hơn số này thì có ô tìm. */
const MAX_LIST = 8;

/** Bọc nội dung một trang Quản lý. Đổi bộ lọc là dựng lại trang từ đầu, không giữ số liệu của nơi trước. */
export function BranchScope({ view, children }: { view: BranchView; children: ReactNode }) {
  return (
    <BranchScopeContext value={view}>
      <Fragment key={view.selected ?? ALL_BRANCHES}>{children}</Fragment>
    </BranchScopeContext>
  );
}

/** Hộp thoại mở từ một dòng của bảng gộp: bọc bằng khối này thì mọi lệnh bên trong gửi đúng chi nhánh của dòng đó. */
export function BranchIn({ branch, children }: { branch: string; children: ReactNode }) {
  const scope = useContext(BranchScopeContext);
  if (!scope) return children;
  return (
    <BranchScopeContext value={{ ...scope, selected: branch, fixed: true, shell: false }}>
      {children}
    </BranchScopeContext>
  );
}

/** Nút bấm mở danh sách chi nhánh. Quán vài chục, cả trăm chi nhánh thì gõ tên hoặc mã để tìm. */
function BranchMenu({
  items,
  value,
  ask,
  onPick,
  children,
  ...button
}: Omit<ButtonProps, "onClick" | "value"> & {
  items: { id: string; name: string; code?: string }[];
  value?: string;
  ask: string;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  // Bảng chọn mở về phía còn chỗ: nút nằm sát mép phải thì mở sang trái
  const [left, setLeft] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  const found = items.filter((b) => matchesSearch(`${b.name} ${b.code ?? ""}`, q));
  const pick = (id: string) => {
    setOpen(false);
    onPick(id);
  };
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          setOpen(false);
          box.current?.querySelector("button")?.focus();
        }
      }}
    >
      <Button
        {...button}
        aria-expanded={open}
        onClick={() => {
          const at = box.current?.getBoundingClientRect();
          setLeft(!!at && at.left + 288 > window.innerWidth - 16);
          setQ("");
          setOpen(!open);
        }}
      >
        {children} <ChevronDown size={16} aria-hidden />
      </Button>
      {open ? (
        <div
          className={cn(
            "animate-pop absolute top-full z-40 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-card border border-line bg-white p-1.5 shadow-pop",
            left ? "right-0" : "left-0",
          )}
        >
          <p className="px-3 pt-1.5 pb-1 text-[13px] text-subtle">{ask}</p>
          {items.length > MAX_LIST ? (
            <div className="relative px-1.5 pt-1 pb-1.5">
              <Search
                size={16}
                aria-hidden
                className="absolute top-1/2 left-4 -translate-y-1/2 text-subtle"
              />
              <Input
                autoFocus
                aria-label="Tìm chi nhánh"
                placeholder="Tìm tên, mã chi nhánh"
                className="pl-9"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && found[0]) pick(found[0].id);
                }}
              />
            </div>
          ) : null}
          <ul className="thin-scroll max-h-72 overflow-y-auto" aria-label={ask}>
            {found.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  aria-current={b.id === value || undefined}
                  onClick={() => pick(b.id)}
                  className="flex min-h-10 w-full items-center gap-2.5 rounded-ctl px-3 py-2 text-left text-sm font-semibold wrap-anywhere hover:bg-sunk aria-[current=true]:text-brand-800"
                >
                  <Store size={16} className="shrink-0 text-brand-700" aria-hidden />
                  <span className="min-w-0 flex-1">{b.name}</span>
                  {b.id === value ? <Check size={16} className="shrink-0" aria-hidden /> : null}
                </button>
              </li>
            ))}
            {found.length ? null : (
              <li className="px-3 py-3 text-sm text-subtle">Không có chi nhánh nào khớp.</li>
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** Ô chọn một chi nhánh trong trang đang xem gộp, cho phần chỉ làm được với một nơi (báo cáo ca, cài đặt). */
export function BranchSelect({
  items,
  value,
  onPick,
}: {
  items: { id: string; name: string; code?: string }[];
  value: string;
  onPick: (id: string) => void;
}) {
  return (
    <BranchMenu
      items={items}
      value={value}
      ask={`${items.filter((b) => b.id !== ALL_BRANCHES).length} chi nhánh`}
      onPick={onPick}
      className="max-w-96 min-w-56 justify-between"
    >
      <span className="truncate">
        {items.find((b) => b.id === value)?.name ?? "Chọn chi nhánh"}
      </span>
    </BranchMenu>
  );
}

/** Bộ lọc chi nhánh dưới tiêu đề mỗi trang. Lọc bằng địa chỉ (?cn=CN2) nên giữ được khi tải lại hay gửi liên kết. */
export function BranchFilter() {
  const scope = useContext(BranchScopeContext);
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const ask = useConfirm();
  const [pending, start] = useTransition();
  if (!scope || scope.fixed || scope.shell || scope.options.length < 2) return null;
  const items = [
    ...(scope.total ? [{ id: ALL_BRANCHES, name: "Tất cả chi nhánh" }] : []),
    ...scope.options,
  ];
  const value = scope.selected ?? ALL_BRANCHES;

  async function choose(id: string) {
    if (id === value) return;
    if (
      hasUnsaved() &&
      !(await ask({
        title: "Bỏ thay đổi chưa lưu?",
        message: "Trang này còn thay đổi chưa lưu. Đổi chi nhánh thì các thay đổi đó sẽ mất.",
        action: "Đổi chi nhánh",
        danger: true,
      }))
    )
      return;
    const next = new URLSearchParams(params);
    // Luôn ghi rõ lên địa chỉ: có trang mở ra là tất cả, có trang mở ra là chi nhánh chính
    next.set("cn", scope?.options.find((b) => b.id === id)?.code ?? ALL_BRANCHES);
    start(() => router.push(`${path}?${next}`, { scroll: false }));
  }

  return (
    <div
      role="group"
      aria-label="Lọc chi nhánh"
      aria-busy={pending}
      className="flex basis-full flex-wrap items-center gap-x-3 gap-y-2 aria-busy:opacity-60 print:hidden"
    >
      <span className="flex items-center gap-2 text-sm font-semibold">
        <Store size={17} className="text-brand-700" aria-hidden />
        Chi nhánh
      </span>
      {scope.options.length > MAX_PILLS ? (
        <BranchSelect items={items} value={value} onPick={(id) => void choose(id)} />
      ) : (
        <Pills
          value={value}
          onChange={(id) => void choose(id)}
          items={items.map((b) => ({ value: b.id, label: b.name }))}
        />
      )}
    </div>
  );
}

/**
 * Nút thêm mới. Đang lọc một chi nhánh thì bấm là thêm luôn; đang xem tất cả thì hỏi thêm vào chi nhánh nào, vì
 * món, khách, nhân viên đều thuộc về một chi nhánh.
 */
export function BranchPick({
  onPick,
  ask = "Thêm vào chi nhánh nào?",
  children,
  ...button
}: Omit<ButtonProps, "onClick" | "value"> & { onPick: (branch: string) => void; ask?: string }) {
  const { all, selected, options } = useBranchScope();
  if (all && options.length > 1)
    return (
      <BranchMenu {...button} items={options} ask={ask} onPick={onPick}>
        {children}
      </BranchMenu>
    );
  return (
    <Button {...button} onClick={() => onPick(selected ?? options[0]?.id ?? "")}>
      {children}
    </Button>
  );
}

/** Liên kết sang trang Quản lý khác, giữ phạm vi đang xem. Dùng ở trang dựng từ máy chủ. */
export function BranchLink({ href, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const link = useBranchLink();
  return <Link href={link(href)} {...rest} />;
}

/** Tên chi nhánh trong bảng gộp, một dòng, tên dài thì cắt bớt. */
export function BranchName({ id }: { id: string }) {
  const { nameOf } = useBranchScope();
  return (
    <span className="block sm:max-w-44 sm:truncate" title={nameOf(id)}>
      {nameOf(id)}
    </span>
  );
}
