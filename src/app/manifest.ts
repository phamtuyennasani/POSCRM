import type { MetadataRoute } from "next";

// Tên và biểu tượng khi "Thêm vào màn hình chính" trên tablet, máy tính (1B.7.4).
// Ảnh biểu tượng vẽ bằng scripts/make-icons.ts.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "PosCRM bán hàng",
    short_name: "PosCRM",
    description: "Phần mềm bán hàng nhà hàng",
    lang: "vi",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0c3b2d",
    theme_color: "#0c3b2d",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
