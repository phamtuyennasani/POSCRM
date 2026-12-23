//! Biểu tượng của Trạm in, dùng chung cho build.rs (Windows) và lệnh đóng gói (Mac).

/// Vẽ logo: ô bo góc xanh đậm, hình thoi vàng, chừa lề mỗi bên `margin` phần của cạnh. Mỗi điểm lấy mẫu 8x8 cho
/// mịn cạnh.
pub fn draw(size: u32, margin: f64) -> Vec<u8> {
    const N: u32 = 8;
    const GREEN: [f64; 3] = [12.0, 59.0, 45.0];
    const GOLD: [f64; 3] = [212.0, 176.0, 106.0];
    let edge = f64::from(size) * margin;
    let s = f64::from(size) - 2.0 * edge;
    let (r, half) = (s * 0.22, s * 0.24);
    let mut pixels = Vec::new();
    for y in 0..size {
        for x in 0..size {
            let (mut inside, mut mark) = (0.0, 0.0);
            for (i, j) in (0..N * N).map(|k| (k % N, k / N)) {
                let at = |p: u32, k: u32| f64::from(p) + (f64::from(k) + 0.5) / f64::from(N) - edge;
                let (px, py) = (at(x, i), at(y, j));
                let dx = (r - px).max(px - (s - r)).max(0.0);
                let dy = (r - py).max(py - (s - r)).max(0.0);
                if dx * dx + dy * dy > r * r {
                    continue;
                }
                inside += 1.0;
                if (px - s / 2.0).abs() / (half * 0.9) + (py - s / 2.0).abs() / half <= 1.0 {
                    mark += 1.0;
                }
            }
            if inside == 0.0 {
                pixels.extend([0; 4]);
                continue;
            }
            let mix = |c: usize| (GREEN[c] + (GOLD[c] - GREEN[c]) * mark / inside).round() as u8;
            let alpha = (inside / f64::from(N * N) * 255.0).round() as u8;
            pixels.extend([mix(0), mix(1), mix(2), alpha]);
        }
    }
    let mut out = Vec::new();
    let mut png = png::Encoder::new(&mut out, size, size);
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    let mut writer = png.write_header().unwrap();
    writer.write_image_data(&pixels).unwrap();
    writer.finish().unwrap();
    out
}
