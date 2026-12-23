// Kiểm thử Trạm in đã cài trên Mac: cài, bị tắt ngang thì tự bật lại, ghép với một máy chủ giả, tự cập nhật, in qua
// mạng và qua bộ in của macOS, đo bộ nhớ, rồi gỡ sạch.
//   node kiem-thu/mac.mjs <thư mục bản cài> <thư mục bản mới>
// Chạy thường thì cài vào một thư mục tạm bằng quyền của người dùng, không đụng tới máy. Chạy bằng sudo
// (.github/workflows/tram-in.yml) thì cài thật. TRAM_IN_MAY_IN là máy in thử trong macOS nối tới 127.0.0.1:19100.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const [, , firstDir, newDir] = process.argv;
const real = process.getuid() === 0;
const user = real ? Number(process.env.SUDO_UID) : process.getuid();
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tram in ' thu ")));
const root = real ? "/" : path.join(temp, "goc");
const extra = real ? [] : ["-goc", root];
const programDir = path.join(root, "Library/PosCRM/TramIn");
const installed = path.join(programDir, "TramIn");
const data = path.join(programDir, "du-lieu");
const service = real ? "system/vn.poscrm.tramin" : `gui/${user}/vn.poscrm.tramin`;
const tray = `gui/${user}/vn.poscrm.tramin.khay`;
const page = "http://127.0.0.1:17600";
// Bài thử dùng chung tên và cổng với trạm thật: chạy chồng lên là tắt mất trạm đang in của máy.
if (fs.existsSync("/Library/PosCRM/TramIn/TramIn")) {
  console.error("Máy này đang cài Trạm in thật. Gỡ trước rồi mới chạy bài thử này.");
  process.exit(1);
}
const release = JSON.parse(fs.readFileSync(path.join(newDir, "ban-mac.json"), "utf8"));

const run = (file, ...args) => execFileSync(file, args, { encoding: "utf8" });
const launchctl = (...args) => spawnSync("/bin/launchctl", args, { encoding: "utf8" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = () => fetch(`${page}/api/trang-thai`).then((r) => r.json());
const pass = (what) => console.log(`Đạt: ${what}`);
function check(what, ok) {
  if (!ok) throw new Error(`Không đạt: ${what}`);
  pass(what);
}
async function until(what, seconds, ok) {
  const started = Date.now();
  while (Date.now() - started < seconds * 1000) {
    const value = await (async () => ok())().catch(() => false);
    if (value) {
      pass(`${what} (${((Date.now() - started) / 1000).toFixed(1)} giây)`);
      return value;
    }
    await sleep(200);
  }
  throw new Error(`Không đạt: ${what}\n${await status().then(JSON.stringify, String)}`);
}
/** Trạm và biểu tượng đang chạy từ chỗ cài: [pid, KB đang dùng, giây CPU, lệnh]. */
const processes = () =>
  run("/bin/ps", "-axo", "pid=,rss=,time=,command=")
    .split("\n")
    .map((l) => /^\s*(\d+)\s+(\d+)\s+([\d:.]+)\s+(.*)$/.exec(l))
    .filter((m) => m?.[4].startsWith(`${installed} `))
    .map(([, pid, rss, time, command]) => {
      const cpu = time.split(":").reduce((all, part) => all * 60 + Number(part), 0);
      return {
        pid: Number(pid),
        mb: Number(rss) / 1024,
        cpu,
        what: command.split(" ").at(command.includes("dich-vu") ? -1 : 0),
      };
    });
const pidOf = (word) =>
  run("/bin/ps", "-axo", "pid=,command=")
    .split("\n")
    .find((l) => l.includes(`${installed} ${word}`))
    ?.trim()
    .split(" ")[0];

// ── Máy chủ và máy in giả ──

const tickets = [];
const results = new Map();
let polled = null;
let devices = null;
let offered = null;
const shop = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", async () => {
    const send = (v) => res.end(JSON.stringify(v));
    switch (req.url) {
      case "/api/tram-in/ghep":
        return send({ key: "khoa-thu", agent: "Quầy", branch: "Chi nhánh thử" });
      case "/api/tram-in/lay":
        polled = JSON.parse(raw);
        for (let i = 0; i < 20 && !tickets.length; i++) await sleep(100);
        return send({
          tickets: tickets.splice(0),
          // Chạy bằng quyền người dùng thì macOS hỏi cho phép dò mạng, nên chỉ tìm máy in khi cài thật.
          scan: real && !devices,
          agent: "Quầy",
          branch: "Chi nhánh thử",
          release: offered,
        });
      case "/api/tram-in/may-in":
        devices = JSON.parse(raw).devices;
        return send({ ok: true });
      case "/api/tram-in/ket-qua":
        for (const r of JSON.parse(raw).results) results.set(r.key, r);
        return send({ ok: true });
      case "/api/tram-in/bo-cai?may=mac":
        return fs.createReadStream(path.join(newDir, "TramIn-Mac.zip")).pipe(res);
      default:
        res.statusCode = 404;
        return send({});
    }
  });
});

/** Máy in giả: mỗi kết nối là một tờ giấy. */
async function printerAt(host, port) {
  const pages = [];
  const server = net.createServer((c) => {
    const parts = [];
    c.on("data", (d) => parts.push(d));
    c.on("close", () => pages.push(Buffer.concat(parts)));
    c.on("error", () => {});
  });
  await new Promise((ok, no) => server.on("error", no).listen(port, host, ok));
  return pages;
}

async function print(key, pages, to) {
  const body = Buffer.concat([
    Buffer.from([0x1b, 0x40, 0, 0xff]),
    Buffer.from(`${key}\n`.repeat(3000)),
  ]);
  const count = pages.length;
  tickets.push({
    key,
    title: `Phiếu ${key}`,
    data: body.toString("base64"),
    printer: { id: to.windows ?? to.host, name: "Quầy", ...to },
  });
  const r = await until(`${key}: trạm báo kết quả`, 40, () => results.get(key));
  if (!r.ok) throw new Error(`${key} không in được: ${JSON.stringify(r)}`);
  await until(
    `${key}: đúng một tờ, đúng từng byte`,
    10,
    () => pages.length === count + 1 && pages.at(-1).equals(body),
  );
}

async function test() {
  await new Promise((r) => shop.listen(0, "127.0.0.1", r));
  run("/usr/bin/ditto", "-x", "-k", path.join(firstDir, "TramIn-Mac.zip"), temp);
  const app = path.join(temp, "TramIn.app/Contents/MacOS/TramIn");
  // Giả như vừa tải bằng trình duyệt: bản đã cài không được mang theo dấu này.
  run("/usr/bin/xattr", "-w", "com.apple.quarantine", "0081;0;Thử;", app);

  const install = () => run(app, "cai", "-im-lang", ...extra);
  install();
  await until("cài xong, chờ ghép", 20, async () => (await status()).state === "chua-ghep");
  const mode = fs.statSync(data).mode & 0o777;
  check(
    "chỉ chủ nhân đọc được dữ liệu của trạm",
    mode === 0o700 && fs.statSync(data).uid === process.getuid(),
  );
  check(
    "bản đã cài không còn dấu tải từ internet",
    !run("/usr/bin/xattr", installed).includes("quarantine"),
  );
  const first = await status();
  if (first.version === release.version) throw new Error("bản mới phải khác bản đang cài");

  const before = pidOf("dich-vu");
  process.kill(Number(before), "SIGKILL");
  await until(
    "bị tắt ngang thì tự bật lại",
    20,
    async () => (await status()).state === "chua-ghep" && pidOf("dich-vu") !== before,
  );

  const trayPlist = path.join(root, "Library/LaunchAgents/vn.poscrm.tramin.khay.plist");
  const shown = launchctl("bootstrap", `gui/${user}`, trayPlist);
  const hasTray = shown.status === 0;
  if (hasTray) await until("biểu tượng ở thanh menu mở được", 10, () => pidOf("khay"));
  else console.log(`Bỏ qua biểu tượng, máy này không có màn hình: ${shown.stderr.trim()}`);

  install();
  await until("cài đè khi đang chạy", 20, async () => (await status()).state === "chua-ghep");

  const paired = await fetch(`${page}/api/ghep`, {
    method: "POST",
    headers: { "X-Tram-In": "1" },
    body: JSON.stringify({ server: `http://127.0.0.1:${shop.address().port}`, code: "THU" }),
  });
  if (!paired.ok) throw new Error(`không ghép được: ${await paired.text()}`);
  await until("nối với máy chủ", 20, async () => (await status()).state === "dang-noi-tot");
  check("báo cho máy chủ biết là máy Mac", polled.platform === "mac");
  const saved = fs.readFileSync(path.join(data, "cau-hinh.json"), "utf8");
  check(
    "khóa trong tệp cấu hình đã mã hóa",
    !saved.includes("khoa-thu") && !saved.includes(btoa("khoa-thu")),
  );

  const oldTray = pidOf("khay");
  offered = release;
  await until("tự cập nhật rồi nối lại", 60, async () => {
    const s = await status();
    return s.version === release.version && s.state === "dang-noi-tot";
  });
  if (hasTray)
    await until(
      "biểu tượng mở lại bằng bản mới",
      60,
      () => pidOf("khay") && pidOf("khay") !== oldTray,
    );

  const lan = Object.values(os.networkInterfaces())
    .flat()
    .find((a) => a.family === "IPv4" && /^(10|172|192)\./.test(a.address))?.address;
  await print("qua-mang-lan", await printerAt(lan, 9100), { windows: null, host: lan, port: 9100 });
  const queue = process.env.TRAM_IN_MAY_IN;
  if (queue) {
    await until("tìm thấy máy in của macOS", 30, () => devices.some((d) => d.name === queue));
    await print("qua-bo-in", await printerAt("127.0.0.1", 19100), {
      windows: queue,
      host: "",
      port: 0,
    });
  } else if (real) throw new Error("thiếu TRAM_IN_MAY_IN");
  await until("chạy ổn thì dọn bản cũ", 120, () => !fs.existsSync(`${installed}.cu`));

  const start = processes();
  await sleep(20_000);
  for (const p of processes()) {
    const what = p.what === "dich-vu" ? "Trạm" : "Biểu tượng";
    const cpu = p.cpu - start.find((x) => x.pid === p.pid).cpu;
    console.log(
      `${what} khi rảnh: ${p.mb.toFixed(1)} MB, ${(cpu * 1000).toFixed(0)} ms CPU trong 20 giây`,
    );
    if (cpu > 0.3) throw new Error(`${what} dùng quá nhiều CPU`);
  }

  run(installed, "go", "-im-lang", ...extra);
  check("gỡ thì tắt trạm", launchctl("print", service).status !== 0 && !pidOf("dich-vu"));
  check(
    "gỡ thì tắt biểu tượng",
    !pidOf("khay") && (!hasTray || launchctl("print", tray).status !== 0),
  );
  const left = [
    "Library/PosCRM",
    "Library/LaunchDaemons/vn.poscrm.tramin.plist",
    "Applications/TramIn.app",
  ];
  check(
    "gỡ sạch",
    !left.some((f) => fs.existsSync(path.join(root, f))) && !fs.existsSync(trayPlist),
  );
}

let failed = false;
try {
  await test();
} catch (e) {
  failed = true;
  console.log(real ? `::error::${e.stack.replaceAll("\n", "%0A")}` : e.stack);
  spawnSync(installed, ["go", "-im-lang", ...extra]);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
