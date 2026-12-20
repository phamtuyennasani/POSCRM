import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_KEYS,
  actionFor,
  assignShortcut,
  shortcutFromEvent,
  readShortcuts,
} from "@/components/pos/shortcuts";

describe("Phím tắt tại quầy", () => {
  it("giữ các phím đã có và không gán một phím cho hai thao tác", () => {
    expect(DEFAULT_SHORTCUTS).toMatchObject({
      takeaway: "F2",
      menu: "F3",
      tables: "F4",
      app: "F8",
      payment: "F9",
      kitchen: "F10",
    });
    const values = Object.values(DEFAULT_SHORTCUTS);
    expect(new Set(values).size).toBe(values.length);
    for (const key of values) expect(SHORTCUT_KEYS).toContain(key);
  });

  it("đổi thẻ bằng Alt+1 và Alt+2, giữ phím tìm kiếm đã chỉnh trên máy cũ", () => {
    const keys = readShortcuts({ menu: "F4", tables: "F3", payment: "Shift+F8", print: "" });
    expect(keys).toMatchObject({
      showFloor: "Alt+1",
      showMenu: "Alt+2",
      menu: "F4",
      tables: "F3",
      payment: "Shift+F8",
      print: "",
    });
    const event = { key: "1", altKey: true, ctrlKey: false, shiftKey: false, metaKey: false };
    expect(actionFor(keys, shortcutFromEvent(event))).toBe("showFloor");
    expect(actionFor(keys, shortcutFromEvent({ ...event, key: "2" }))).toBe("showMenu");
    for (const modifier of ["ctrlKey", "metaKey", "shiftKey"])
      expect(shortcutFromEvent({ ...event, [modifier]: true })).toBe("");
    for (const key of ["0", "3", "F4", "Tab", "ArrowLeft"])
      expect(shortcutFromEvent({ ...event, key })).toBe("");
  });

  it("đổi chỗ, tắt và chuyển phím không sửa cấu hình ban đầu", () => {
    const swapped = assignShortcut(DEFAULT_SHORTCUTS, "menu", "F4");
    expect(actionFor(swapped, "F3")).toBe("tables");
    expect(actionFor(swapped, "F4")).toBe("menu");
    const off = assignShortcut(swapped, "menu", "");
    expect(actionFor(off, "F4")).toBeUndefined();
    expect(actionFor(off, "")).toBeUndefined();
    const moved = assignShortcut(off, "menu", "F8");
    expect(moved.app).toBe("");
    expect(readShortcuts(JSON.parse(JSON.stringify(moved)))).toEqual(moved);
    expect(DEFAULT_SHORTCUTS.menu).toBe("F3");
  });

  it("đọc cấu hình cũ và bỏ cấu hình bị trùng hoặc sai phím", () => {
    expect(readShortcuts(undefined)).toEqual(DEFAULT_SHORTCUTS);
    expect(readShortcuts({ payment: "", print: "" })).toMatchObject({
      payment: "",
      print: "",
      kitchen: "F10",
    });
    for (const invalid of [
      null,
      "123",
      { menu: "F9" },
      { menu: "Ctrl+F3" },
      { menu: 1 },
      { menu: "F5" },
    ]) {
      expect(readShortcuts(invalid)).toEqual(DEFAULT_SHORTCUTS);
    }
  });

  it("phân biệt Shift, bỏ qua các phím hệ thống, tổ hợp khác và ký tự nhập", () => {
    const event = { key: "F9", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
    expect(shortcutFromEvent(event)).toBe("F9");
    expect(shortcutFromEvent({ ...event, shiftKey: true })).toBe("Shift+F9");
    for (const modifier of ["altKey", "ctrlKey", "metaKey"]) {
      expect(shortcutFromEvent({ ...event, [modifier]: true })).toBe("");
    }
    expect(shortcutFromEvent({ ...event, key: "F10", shiftKey: true })).toBe("");
    for (const key of ["F5", "F11", "F12", "Enter", "Escape", "1", "+", "a"]) {
      expect(shortcutFromEvent({ ...event, key })).toBe("");
    }
  });
});
