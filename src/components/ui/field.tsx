import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "@/lib/cn";

export const inputClass =
  "ui-control h-10 w-full rounded-ctl border border-line-2 bg-white px-3 text-sm text-ink placeholder:text-ghost outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-100 disabled:bg-sunk disabled:text-faint";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(inputClass, className)} {...rest} />;
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(inputClass, "h-auto min-h-[84px] py-2", className)}
      {...rest}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...rest }, ref) {
    return (
      <select
        ref={ref}
        className={cn(inputClass, !rest.multiple && !rest.size && "pr-10", className)}
        {...rest}
      >
        {children}
      </select>
    );
  },
);

export function Field({
  label,
  hint,
  error,
  children,
  className,
  required,
  group,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  required?: boolean;
  /** Bên trong có nút hoặc nhiều ô: không dùng thẻ label, vì chạm vào chữ sẽ bấm luôn nút đầu tiên. */
  group?: boolean;
}) {
  const Box = group ? "div" : "label";
  return (
    <Box
      className={cn("ui-field flex min-w-0 flex-col gap-2", className)}
      {...(group
        ? { role: "group", "aria-label": typeof label === "string" ? label : undefined }
        : {})}
    >
      <span className="text-[13px] font-semibold text-ink-2">
        {label}
        {required ? <span className="text-danger-700"> *</span> : null}
      </span>
      {children}
      {error ? (
        <small className="text-xs text-danger-700">{error}</small>
      ) : hint ? (
        <small className="text-xs text-subtle">{hint}</small>
      ) : null}
    </Box>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
  text,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
  text?: ReactNode;
}) {
  const button = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
  if (!text) return button;
  return (
    <label className="inline-flex text-sm font-semibold">
      {button}
      <span className={disabled ? "text-faint" : undefined}>{text}</span>
    </label>
  );
}

export function Checkbox({
  checked,
  onChange,
  disabled,
  indeterminate = false,
  label,
  "aria-label": ariaLabel,
  className,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  indeterminate?: boolean;
  label?: ReactNode;
  "aria-label"?: string;
  className?: string;
}) {
  return (
    <label className={cn("inline-flex align-middle text-sm", disabled && "text-faint", className)}>
      <input
        type="checkbox"
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        ref={(input) => {
          // Lựa chọn một phần là thuộc tính DOM, không phải thuộc tính HTML.
          if (input) input.indeterminate = indeterminate;
        }}
        onChange={(e) => onChange?.(e.target.checked)}
      />
      {label ? <span className="min-w-0">{label}</span> : null}
    </label>
  );
}
