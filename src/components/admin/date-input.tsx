import { DatePicker, type DatePickerProps } from "@/components/ui/date-picker";

/** Ô chọn ngày ở trang quản lý, giá trị "2026-12-23". */
export function DateInput(props: DatePickerProps) {
  return <DatePicker {...props} />;
}
