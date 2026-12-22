//! Biểu tượng và bản kê khai gắn vào TramIn.exe. Ghi thẳng theo định dạng COFF để không cần cài thêm công cụ.

use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var_os("CARGO_CFG_WINDOWS").is_none() {
        return;
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("bieu-tuong.png"), draw_icon(32)).unwrap();
    // Trạm in chỉ đóng gói cho Windows 64-bit của Intel và AMD.
    if env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("x86_64") {
        let object = out.join("tai-nguyen.o");
        fs::write(&object, resources(&[16, 32, 48, 256])).unwrap();
        println!("cargo:rustc-link-arg-bins={}", object.display());
    }
    // Chỉ nạp DLL từ thư mục của Windows. Lớp thứ hai, bên cạnh loadFrom trong bản kê khai.
    if env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        println!("cargo:rustc-link-arg-bins=/DEPENDENTLOADFLAG:0x800");
    }
}

// Các dòng loadFrom: bộ cài chạy từ thư mục Tải về rồi xin quyền quản trị. Không có chúng thì một tệp giả tên
// winspool.drv nằm cạnh bộ cài sẽ được Windows nạp thay cho tệp thật.
const MANIFEST: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity type="win32" name="PosCRM.TramIn" version="1.0.0.0" processorArchitecture="amd64"/>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
    <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
  </requestedPrivileges></security></trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application>
    <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
  </application></compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
    <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true</dpiAware>
  </windowsSettings></application>
  <file name="winspool.drv" loadFrom="%SystemRoot%\system32\winspool.drv"/>
  <file name="secur32.dll" loadFrom="%SystemRoot%\system32\secur32.dll"/>
  <file name="sspicli.dll" loadFrom="%SystemRoot%\system32\sspicli.dll"/>
  <file name="iphlpapi.dll" loadFrom="%SystemRoot%\system32\iphlpapi.dll"/>
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
</assembly>"#;

/// Vẽ logo: ô bo góc xanh đậm, hình thoi vàng. Mỗi điểm lấy mẫu 8x8 cho mịn cạnh.
fn draw_icon(size: u32) -> Vec<u8> {
    const N: u32 = 8;
    const GREEN: [f64; 3] = [12.0, 59.0, 45.0];
    const GOLD: [f64; 3] = [212.0, 176.0, 106.0];
    let s = f64::from(size);
    let (r, half) = (s * 0.22, s * 0.24);
    let mut pixels = Vec::new();
    for y in 0..size {
        for x in 0..size {
            let (mut inside, mut mark) = (0.0, 0.0);
            for (i, j) in (0..N * N).map(|k| (k % N, k / N)) {
                let at = |p: u32, k: u32| f64::from(p) + (f64::from(k) + 0.5) / f64::from(N);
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

struct Resource {
    kind: u32,
    id: u32,
    data: Vec<u8>,
}

const ICON: u32 = 3;
const GROUP_ICON: u32 = 14;
const MANIFEST_KIND: u32 = 24;

/// Nối các số vào cuối vùng nhớ, byte thấp trước.
macro_rules! put {
    ($to:expr, $($value:expr),+) => { $($to.extend_from_slice(&$value.to_le_bytes());)+ };
}

/// Tạo tệp đối tượng có một đoạn .rsrc: cây ba tầng loại → mã → ngôn ngữ, rồi tới dữ liệu.
fn resources(sizes: &[u32]) -> Vec<u8> {
    // Xếp theo loại rồi theo mã: Windows tìm nhị phân nên thứ tự phải tăng dần.
    let mut list = Vec::new();
    let mut group = Vec::new();
    put!(group, 0u16, 1u16, sizes.len() as u16);
    for (id, &size) in (1u32..).zip(sizes) {
        let data = draw_icon(size);
        let side = size as u8; // 256 ghi là 0
        group.extend([side, side, 0, 0]);
        put!(group, 1u16, 32u16, data.len() as u32, id as u16);
        list.push(Resource {
            kind: ICON,
            id,
            data,
        });
    }
    list.push(Resource {
        kind: GROUP_ICON,
        id: 1,
        data: group,
    });
    list.push(Resource {
        kind: MANIFEST_KIND,
        id: 1,
        data: MANIFEST.into(),
    });

    const DIR: usize = 16;
    const ENTRY: usize = 8;
    const LEAF: usize = 16;
    const SUB_DIR: u32 = 0x8000_0000;
    let kinds: Vec<&[Resource]> = list.chunk_by(|a, b| a.kind == b.kind).collect();
    // IMAGE_RESOURCE_DIRECTORY
    let dir = |to: &mut Vec<u8>, entries: usize| {
        to.extend([0; 12]);
        put!(to, 0u16, entries as u16);
    };
    // Vị trí từng phần trong đoạn
    let id_dirs = DIR + ENTRY * kinds.len();
    let lang_dirs = id_dirs + DIR * kinds.len() + ENTRY * list.len();
    let leaves = lang_dirs + (DIR + ENTRY) * list.len();
    let data_at = leaves + LEAF * list.len();

    let mut section = Vec::new();
    dir(&mut section, kinds.len());
    let mut at = id_dirs;
    for k in &kinds {
        put!(section, k[0].kind, at as u32 | SUB_DIR);
        at += DIR + ENTRY * k.len();
    }
    let mut lang_at = lang_dirs;
    for k in &kinds {
        dir(&mut section, k.len());
        for r in *k {
            put!(section, r.id, lang_at as u32 | SUB_DIR);
            lang_at += DIR + ENTRY;
        }
    }
    for i in 0..list.len() {
        dir(&mut section, 1);
        put!(section, 0x0409u32, (leaves + LEAF * i) as u32);
    }
    let (mut relocations, mut blobs) = (Vec::new(), Vec::new());
    for (i, r) in list.iter().enumerate() {
        // Chỗ cần điền địa chỉ, ký hiệu .rsrc, IMAGE_REL_AMD64_ADDR32NB
        put!(relocations, (leaves + LEAF * i) as u32, 0u32, 3u16);
        put!(
            section,
            (data_at + blobs.len()) as u32,
            r.data.len() as u32,
            0u64
        );
        blobs.extend(&r.data);
        blobs.resize(blobs.len().next_multiple_of(8), 0);
    }
    section.extend(blobs);

    const NAME: &[u8; 8] = b".rsrc\0\0\0";
    const HEADERS: u32 = 20 + 40;
    let relocations_at = HEADERS + section.len() as u32;
    let symbols_at = relocations_at + relocations.len() as u32;
    let mut out = Vec::new();
    // Phần đầu: IMAGE_FILE_MACHINE_AMD64, một đoạn, một ký hiệu
    put!(out, 0x8664u16, 1u16, 0u32, symbols_at, 1u32, 0u32);
    out.extend(NAME);
    put!(
        out,
        0u64,
        section.len() as u32,
        HEADERS,
        relocations_at,
        0u32
    );
    put!(out, list.len() as u16, 0u16, 0x4000_0040u32); // dữ liệu có sẵn, chỉ đọc
    out.extend(section);
    out.extend(relocations);
    out.extend(NAME);
    put!(out, 0u32, 1u16, 0u16, 3u8, 0u8); // ký hiệu nội bộ của đoạn 1
    put!(out, 4u32); // bảng chuỗi trống
    out
}
