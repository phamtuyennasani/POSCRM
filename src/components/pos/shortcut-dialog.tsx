"use client";

import { useState } from "react";
import { ArrowLeftRight, RotateCcw } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { usePos } from "./pos-app";
import { usePosPrefs } from "./prefs";
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_KEYS,
  SHORTCUT_GROUPS,
  actionFor,
  assignShortcut,
  shortcutFromEvent,
  isShortcutKey,
  shortcutLabel,
  type ShortcutAction,
  type ShortcutKey,
} from "./shortcuts";

type Conflict = { action: ShortcutAction; owner: ShortcutAction; key: ShortcutKey };

export function ShortcutDialog({ onClose }: { onClose: () => void }) {
  const { kitchenScreen } = usePos();
  const labelFor = (action: ShortcutAction) => shortcutLabel(action, kitchenScreen);
  const [prefs, setPrefs] = usePosPrefs();
  const [draft, setDraft] = useState(prefs.shortcuts);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [error, setError] = useState(false);

  function choose(action: ShortcutAction, key: string) {
    if (!isShortcutKey(key)) return;
    const owner = actionFor(draft, key);
    if (owner && owner !== action) {
      setConflict({ action, owner, key });
      return;
    }
    setConflict(null);
    setDraft(assignShortcut(draft, action, key));
  }

  function save() {
    if (conflict) return;
    try {
      setPrefs({ shortcuts: draft });
    } catch {
      setError(true);
      return;
    }
    onClose();
    toast.success("Đã lưu phím tắt trên máy này");
  }

  return (
    <Dialog
      open
      size="xl"
      className="max-w-[840px]"
      title="Phím tắt thu ngân"
      description="Chọn phím trong danh sách hoặc dùng Tab đến từng ô rồi nhấn phím. Chỉ lưu trên trình duyệt này."
      onClose={onClose}
      footer={
        conflict ? (
          <>
            <div role="alert" className="min-w-0 basis-full text-sm text-warn-900 sm:flex-1">
              <b>{conflict.key}</b> đang dùng cho <b>{labelFor(conflict.owner)}</b>.{" "}
              {draft[conflict.action]
                ? `Đổi chỗ với ${labelFor(conflict.action)} (${draft[conflict.action]})?`
                : `Chuyển phím này sang ${labelFor(conflict.action)}?`}
            </div>
            <Button onClick={() => setConflict(null)}>Bỏ qua</Button>
            <Button
              variant="primary"
              onClick={() => {
                setDraft(assignShortcut(draft, conflict.action, conflict.key));
                setConflict(null);
              }}
            >
              <ArrowLeftRight size={16} />
              {draft[conflict.action] ? "Đổi chỗ" : "Chuyển phím"}
            </Button>
          </>
        ) : (
          <>
            {error && (
              <span role="alert" className="basis-full text-sm text-danger-700">
                Không lưu được phím tắt. Kiểm tra quyền lưu dữ liệu của trình duyệt.
              </span>
            )}
            <Button className="mr-auto" variant="ghost" onClick={() => setDraft(DEFAULT_SHORTCUTS)}>
              <RotateCcw size={16} /> Khôi phục mặc định
            </Button>
            <Button onClick={onClose}>Hủy</Button>
            <Button variant="primary" onClick={save}>
              Lưu phím tắt
            </Button>
          </>
        )
      }
    >
      <div className="grid gap-y-5 md:grid-cols-2 md:divide-x md:divide-line">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="min-w-0 md:first:pr-5 md:last:pl-5">
            <h3 className="mb-1 text-sm font-semibold text-brand-800">{group.title}</h3>
            <div className="divide-y divide-line-soft">
              {group.items.map(([action]) => {
                const label = labelFor(action);
                const changed = draft[action] !== prefs.shortcuts[action];
                const pending = conflict?.action === action;
                return (
                  <label
                    key={action}
                    className="flex min-h-12 items-center justify-between gap-2 py-1 text-sm"
                  >
                    <span className={cn("min-w-0", changed && "font-semibold text-brand-700")}>
                      {label}
                    </span>
                    <Select
                      aria-label={`Phím cho ${label}`}
                      value={draft[action]}
                      className={cn(
                        "h-9 w-[128px] shrink-0 font-medium pointer-coarse:h-11",
                        !draft[action] && "text-faint",
                        changed && "border-brand-200 bg-brand-50 text-brand-800",
                        pending && "border-warn-500 bg-warn-50",
                      )}
                      onChange={(e) => choose(action, e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget || e.nativeEvent.isComposing) return;
                        const key = shortcutFromEvent(e);
                        if (!key && e.key !== "Backspace" && e.key !== "Delete") return;
                        e.preventDefault();
                        if (!e.repeat) choose(action, key);
                      }}
                    >
                      <option value="">Tắt</option>
                      {SHORTCUT_KEYS.map((key) => (
                        <option key={key} value={key}>
                          {key}
                        </option>
                      ))}
                    </Select>
                  </label>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-line pt-3 text-xs text-subtle">
        {[
          ["?", "Mở phím tắt"],
          ["Enter", "Chọn kết quả tìm kiếm duy nhất"],
          ["+ / −", "Đổi số lượng món nháp"],
          ["Esc", "Đóng hộp thoại"],
        ].map(([key, text]) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-line bg-soft px-1.5 py-1 font-medium text-ink">
              {key}
            </kbd>
            {text}
          </span>
        ))}
      </div>
      <p className="mt-3 text-xs leading-5 text-subtle">
        Thanh toán chỉ mở màn thu tiền.{" "}
        {kitchenScreen
          ? "Khi in tạm tính, POS gửi món nháp xuống bếp nếu quán bật tự gửi."
          : "Khi in tạm tính, POS chốt món nháp nếu quán bật tự chốt."}
      </p>
    </Dialog>
  );
}
