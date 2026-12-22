import type { LucideIcon } from "lucide-react";
import { Switch } from "@/components/ui/field";

/** Công tắc lớn cho một lựa chọn của cả chi nhánh: biểu tượng, tên, trạng thái và lời giải thích. */
export function SettingSwitch({
  icon: Icon,
  title,
  label,
  hint,
  enabled,
  disabled,
  onChange,
}: {
  icon: LucideIcon;
  title: string;
  label?: string;
  hint: string;
  enabled: boolean;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 p-4 sm:gap-4 sm:p-5">
      <span
        className={`hidden size-11 shrink-0 place-items-center rounded-xl sm:grid ${enabled ? "bg-brand-50 text-brand-700" : "bg-sunk text-muted"}`}
      >
        <Icon size={22} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-3">
          <span className="text-base font-semibold">{title}</span>
          <span className="flex shrink-0 items-center gap-2.5">
            <span
              aria-hidden
              className={`hidden text-sm font-semibold sm:block ${enabled ? "text-brand-700" : "text-muted"}`}
            >
              {enabled ? "Bật" : "Tắt"}
            </span>
            <Switch
              label={label ?? title}
              checked={enabled}
              disabled={disabled}
              onChange={onChange}
            />
          </span>
        </span>
        <span className="mt-1.5 block text-sm leading-5 text-subtle">{hint}</span>
      </span>
    </label>
  );
}
