"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Typed } from "@/lib/date-text";
import { Input } from "./field";
import { toast } from "./toast";

export type PickerProps = {
  /** Chuỗi "2026-12-23", "2026-12-23T19:30" hoặc "19:30"; rỗng là chưa chọn. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  iconClassName?: string;
  "aria-label"?: string;
};

export type PickerTools = {
  value: string;
  /** Mới có ngày, chưa có giờ. */
  day: string;
  take: (value: string, done: boolean) => void;
  hold: (text: string) => void;
  close: () => void;
};

/**
 * Ô gõ được, bấm vào thì mở bảng chọn. Ô nhìn thấy giữ chữ kiểu Việt Nam và phần báo lỗi của form;
 * ô ẩn mang giá trị gửi đi.
 */
export function PickerBox({
  value,
  defaultValue = "",
  onChange,
  name,
  id,
  required,
  disabled,
  placeholder,
  className,
  inputClassName,
  iconClassName,
  "aria-label": label,
  icon: Icon,
  panelLabel,
  wrongText,
  format,
  read,
  check,
  children,
}: PickerProps & {
  icon: LucideIcon;
  panelLabel: string;
  wrongText: string;
  format: (value: string) => string;
  read: (text: string, current: string) => Typed | { day: string } | null;
  /** Câu báo khi giá trị đọc được nhưng không cho chọn; rỗng là dùng được. */
  check?: (value: string) => string;
  children: (tools: PickerTools) => ReactNode;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const [inner, setInner] = useState(defaultValue);
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState<{ host: Element; keyboard: boolean } | null>(null);

  const current = value ?? inner;
  const typing = text?.trim() ?? "";
  const draft = typing ? read(typing, current) : null;
  const held = draft && "day" in draft ? draft.day : "";
  const problem = !typing
    ? current && text === null
      ? (check?.(current) ?? "")
      : ""
    : !draft
      ? wrongText
      : held
        ? "Chọn thêm giờ."
        : "value" in draft
          ? (check?.(draft.value) ?? "")
          : "";

  useLayoutEffect(() => {
    box.current?.setCustomValidity(problem);
  }, [problem]);

  useEffect(() => {
    // Màn cảm ứng: chạm vào ô là mở bảng chọn, không để bàn phím ảo che mất.
    if (box.current && matchMedia("(pointer: coarse)").matches) box.current.inputMode = "none";
  }, []);

  const onReset = useEffectEvent((e: Event) => {
    if (e.target !== box.current?.form) return;
    setText(null);
    setInner(defaultValue);
  });
  useEffect(() => {
    // Ô ẩn không tự về giá trị đầu khi form được làm mới.
    const reset = (e: Event) => onReset(e);
    document.addEventListener("reset", reset);
    return () => document.removeEventListener("reset", reset);
  }, []);

  function change(next: string) {
    // Gõ lại đúng giờ đang có thì giữ nguyên, để không mất phần giây đã lưu.
    if (next === current || (next && current.startsWith(next))) return;
    setInner(next);
    onChange?.(next);
  }

  function type(raw: string) {
    setText(raw);
    const next = read(raw.trim(), current);
    if (!next || !("value" in next) || !next.live || check?.(next.value)) return;
    change(next.value);
    // Dạng 2026-12-23 đến từ dán hoặc điền tự động: đổi ngay sang cách viết của quán.
    if (/^\d{4}-/.test(raw.trim())) setText(null);
  }

  function settle() {
    if (text === null || held) return;
    setText(null);
    if (!typing) change("");
    else if (!problem && draft && "value" in draft) change(draft.value);
    // Ô trả về giá trị cũ, phải nói ra để không ai lưu nhầm ngày cũ mà tưởng đã đổi
    else if (problem)
      toast.error(problem, current ? `Ô giữ lại ${format(current)}.` : "Ô đang để trống.");
  }

  function show(keyboard: boolean) {
    const host = box.current?.closest('[aria-modal="true"]') ?? document.body;
    setOpen({ host, keyboard });
  }

  const tools: PickerTools = {
    value: current,
    day: held,
    take(next, done) {
      setText(null);
      change(next);
      if (done) tools.close();
    },
    hold: setText,
    close() {
      setOpen(null);
      box.current?.focus({ preventScroll: true });
    },
  };

  return (
    <span
      ref={frame}
      className={cn("relative inline-flex h-10 w-full max-w-full min-w-0 items-center", className)}
    >
      <Input
        ref={box}
        id={id}
        type="text"
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={!!open}
        aria-controls={open ? panelId : undefined}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        className={cn(
          "num h-full cursor-pointer pr-9 font-normal disabled:cursor-not-allowed",
          inputClassName,
        )}
        value={text ?? (current && format(current))}
        onChange={(e) => type(e.target.value)}
        onClick={() => {
          if (!open) show(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (open) enter(document.getElementById(panelId));
            else show(true);
          } else if (e.key === "Tab") {
            setOpen(null);
          } else if (e.key === "Enter") {
            // Gõ sai mà bấm Enter: báo ngay, không gửi form với ngày cũ.
            if (problem) e.preventDefault();
            else settle();
            if (open) {
              e.preventDefault();
              setOpen(null);
            }
            if (problem) e.currentTarget.reportValidity();
          }
        }}
        onBlur={(e) => {
          settle();
          const next = e.relatedTarget;
          if (next && !document.getElementById(panelId)?.contains(next)) setOpen(null);
        }}
      />
      <Icon
        aria-hidden
        size={17}
        className={cn(
          "pointer-events-none absolute right-3",
          disabled ? "text-faint" : "text-brand-700",
          iconClassName,
        )}
      />
      {name ? <input type="hidden" name={name} value={current} disabled={disabled} /> : null}
      {open && !disabled ? (
        <PickerPanel
          id={panelId}
          label={panelLabel}
          host={open.host}
          keyboard={open.keyboard}
          frame={frame}
          dismiss={() => setOpen(null)}
          tools={tools}
          render={children}
        />
      ) : null}
    </span>
  );
}

/** Đưa con trỏ vào ngày hoặc giờ đang chọn trong bảng. */
function enter(panel: HTMLElement | null) {
  panel
    ?.querySelector<HTMLElement>(':is([role="grid"], [role="listbox"]) [tabindex="0"]')
    ?.focus({ preventScroll: true });
}

function PickerPanel({
  id,
  label,
  host,
  keyboard,
  frame,
  dismiss,
  tools,
  render,
}: {
  id: string;
  label: string;
  host: Element;
  keyboard: boolean;
  frame: RefObject<HTMLSpanElement | null>;
  dismiss: () => void;
  tools: PickerTools;
  render: (tools: PickerTools) => ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const onOutside = useEffectEvent((e: MouseEvent) => {
    // Bấm ra nền mờ khi bảng còn mở: chỉ đóng bảng, không đóng luôn hộp đang nhập dở.
    if (!host.contains(e.target as Node)) e.stopPropagation();
    dismiss();
  });
  const onEscape = useEffectEvent(tools.close);

  useLayoutEffect(() => {
    const el = panel.current;
    const anchor = frame.current;
    if (!el || !anchor) return;
    // Lớp trên cùng của trình duyệt: không bị hộp thoại cắt. Máy cũ chưa có thì dùng z-index.
    el.showPopover?.();
    const place = () => {
      const edge = 8;
      const gap = 6;
      const at = anchor.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      const below = clientHeight - at.bottom - gap - edge;
      const above = at.top - gap - edge;
      const up = el.offsetHeight > below && above > below;
      const top = up ? at.top - gap - el.offsetHeight : at.bottom + gap;
      const fit = (n: number, room: number) => Math.max(edge, Math.min(n, room - edge));
      el.style.top = `${fit(top, clientHeight - el.offsetHeight)}px`;
      el.style.left = `${fit(at.left, clientWidth - el.offsetWidth)}px`;
    };
    place();
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!el.contains(target) && !anchor.contains(target)) onOutside(e);
    };
    const onKey = (e: KeyboardEvent) => {
      // Danh sách tháng, năm đang mở thì Esc đóng danh sách đó trước.
      if (e.key !== "Escape" || e.target instanceof HTMLOptionElement) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onEscape();
    };
    const size = new ResizeObserver(place);
    size.observe(el);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      size.disconnect();
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [frame]);

  useEffect(() => {
    if (keyboard) enter(panel.current);
  }, [keyboard]);

  // Đặt ngoài thẻ label của ô: chạm vào lịch không được tính là chạm vào nhãn.
  return createPortal(
    <div
      ref={panel}
      id={id}
      popover="manual"
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      data-picker
      className="animate-pop thin-scroll fixed inset-auto z-[110] m-0 max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-2xl border border-line-2 bg-white p-3 text-sm text-ink shadow-pop outline-none"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== "Tab" || e.target instanceof HTMLOptionElement) return;
        const items = e.currentTarget.querySelectorAll<HTMLElement>(
          ':is(button, select):not(:disabled, [tabindex="-1"])',
        );
        const first = items.item(0);
        const last = items.item(items.length - 1);
        if (!last || e.target !== (e.shiftKey ? first : last)) return;
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }}
    >
      {render(tools)}
    </div>,
    host,
  );
}
