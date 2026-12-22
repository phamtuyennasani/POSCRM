package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"math"
)

// Biểu tượng và bản kê khai gắn vào TramIn.exe. Ghi thẳng theo định dạng COFF để không cần cài thêm công cụ.

const manifest = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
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
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
</assembly>`

// drawIcon vẽ logo: ô bo góc xanh đậm, hình thoi vàng. Mỗi điểm lấy mẫu 8x8 cho mịn cạnh.
func drawIcon(size int) []byte {
	const n = 8
	bg, gold := color.NRGBA{0x0c, 0x3b, 0x2d, 255}, color.NRGBA{0xd4, 0xb0, 0x6a, 255}
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	s := float64(size)
	r, half := s*0.22, s*0.24
	for y := range size {
		for x := range size {
			var in, mark float64
			for j := range n {
				for i := range n {
					px, py := float64(x)+(float64(i)+.5)/n, float64(y)+(float64(j)+.5)/n
					dx := math.Max(0, math.Max(r-px, px-(s-r)))
					dy := math.Max(0, math.Max(r-py, py-(s-r)))
					if dx*dx+dy*dy > r*r {
						continue
					}
					in++
					if math.Abs(px-s/2)/(half*.9)+math.Abs(py-s/2)/half <= 1 {
						mark++
					}
				}
			}
			if in == 0 {
				continue
			}
			mix := func(a, b uint8) uint8 { return uint8(math.Round(float64(a) + (float64(b)-float64(a))*mark/in)) }
			img.SetNRGBA(x, y, color.NRGBA{mix(bg.R, gold.R), mix(bg.G, gold.G), mix(bg.B, gold.B), uint8(math.Round(in / (n * n) * 255))})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

type resource struct {
	kind, id uint32
	data     []byte
}

const (
	rtIcon      = 3
	rtGroupIcon = 14
	rtManifest  = 24
)

// resources tạo tệp .syso có một đoạn .rsrc: cây ba tầng loại → mã → ngôn ngữ, rồi tới dữ liệu.
func resources(sizes []int) []byte {
	le := binary.LittleEndian
	var list []resource
	group := le.AppendUint16(nil, 0)
	group = le.AppendUint16(group, 1)
	group = le.AppendUint16(group, uint16(len(sizes)))
	for i, size := range sizes {
		data := drawIcon(size)
		id := uint32(i + 1)
		list = append(list, resource{rtIcon, id, data})
		group = append(group, byte(size), byte(size), 0, 0) // 256 ghi là 0
		group = le.AppendUint16(group, 1)
		group = le.AppendUint16(group, 32)
		group = le.AppendUint32(group, uint32(len(data)))
		group = le.AppendUint16(group, uint16(id))
	}
	list = append(list, resource{rtGroupIcon, 1, group}, resource{rtManifest, 1, []byte(manifest)})

	var kinds []uint32
	byKind := map[uint32][]int{}
	for i, r := range list {
		if len(byKind[r.kind]) == 0 {
			kinds = append(kinds, r.kind)
		}
		byKind[r.kind] = append(byKind[r.kind], i)
	}
	dir := func(entries int) []byte { // IMAGE_RESOURCE_DIRECTORY
		b := make([]byte, 12)
		b = le.AppendUint16(b, 0)
		return le.AppendUint16(b, uint16(entries))
	}
	const dirSize, entrySize, leafSize, sub = 16, 8, 16, 0x80000000
	// Vị trí từng phần trong đoạn
	idDirs := dirSize + entrySize*len(kinds)
	langDirs := idDirs
	for _, k := range kinds {
		langDirs += dirSize + entrySize*len(byKind[k])
	}
	leaves := langDirs + (dirSize+entrySize)*len(list)
	dataAt := leaves + leafSize*len(list)

	root, ids, langs := dir(len(kinds)), []byte{}, []byte{}
	idAt, n := idDirs, 0
	for _, k := range kinds {
		root = le.AppendUint32(root, k)
		root = le.AppendUint32(root, uint32(idAt)|sub)
		idAt += dirSize + entrySize*len(byKind[k])
		ids = append(ids, dir(len(byKind[k]))...)
		for _, i := range byKind[k] {
			ids = le.AppendUint32(ids, list[i].id)
			ids = le.AppendUint32(ids, uint32(langDirs+(dirSize+entrySize)*n)|sub)
			langs = append(langs, dir(1)...)
			langs = le.AppendUint32(langs, 0x0409)
			langs = le.AppendUint32(langs, uint32(leaves+leafSize*n))
			n++
		}
	}
	section := append(append(root, ids...), langs...)
	var relocs, blobs []byte
	for i, r := range list {
		relocs = le.AppendUint32(relocs, uint32(leaves+leafSize*i)) // chỗ cần điền địa chỉ
		relocs = le.AppendUint32(relocs, 0)                         // ký hiệu .rsrc
		relocs = le.AppendUint16(relocs, 3)                         // IMAGE_REL_AMD64_ADDR32NB
		section = le.AppendUint32(section, uint32(dataAt+len(blobs)))
		section = le.AppendUint32(section, uint32(len(r.data)))
		section = append(section, make([]byte, 8)...)
		blobs = append(blobs, r.data...)
		for len(blobs)%8 != 0 {
			blobs = append(blobs, 0)
		}
	}
	section = append(section, blobs...)

	const header, sectionHeader = 20, 40
	at := uint32(header + sectionHeader)
	out := le.AppendUint16(nil, 0x8664) // IMAGE_FILE_MACHINE_AMD64
	out = le.AppendUint16(out, 1)       // một đoạn
	out = le.AppendUint32(out, 0)
	out = le.AppendUint32(out, at+uint32(len(section))+uint32(len(relocs))) // bảng ký hiệu
	out = le.AppendUint32(out, 1)
	out = le.AppendUint32(out, 0)
	out = append(out, ".rsrc\x00\x00\x00"...)
	out = append(out, make([]byte, 8)...)
	out = le.AppendUint32(out, uint32(len(section)))
	out = le.AppendUint32(out, at)
	out = le.AppendUint32(out, at+uint32(len(section)))
	out = le.AppendUint32(out, 0)
	out = le.AppendUint16(out, uint16(len(list)))
	out = le.AppendUint16(out, 0)
	out = le.AppendUint32(out, 0x40000040) // dữ liệu có sẵn, chỉ đọc
	out = append(append(out, section...), relocs...)
	out = append(out, ".rsrc\x00\x00\x00"...)
	out = le.AppendUint32(out, 0)
	out = le.AppendUint16(out, 1)
	out = le.AppendUint16(out, 0)
	out = append(out, 3, 0)        // ký hiệu nội bộ
	return le.AppendUint32(out, 4) // bảng chuỗi trống
}
