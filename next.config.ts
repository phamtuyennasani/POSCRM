import type { NextConfig } from "next";

// PosCRM chạy trên máy chủ tại quán, mọi dữ liệu đều động và cần đăng nhập,
// nên không bật Cache Components (xem docs/KE-HOACH.md mục 3).
const nextConfig: NextConfig = {
  cacheComponents: false,
  // Thư viện có mã máy (native) chỉ chạy phía máy chủ, không đóng gói.
  serverExternalPackages: ["@napi-rs/canvas", "@node-rs/argon2", "mariadb", "exceljs"],
  // Cho phép mở bản chạy thử (next dev) từ điện thoại, tablet trong wifi quán.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.16.*.*", "*.local"],
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
