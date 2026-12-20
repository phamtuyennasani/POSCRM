import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import '../auth/auth_controller.dart';
import '../dining/providers.dart';
import 'clock_repository.dart';

class ClockPage extends ConsumerStatefulWidget {
  const ClockPage({super.key});
  @override
  ConsumerState<ClockPage> createState() => _ClockPageState();
}

class _ClockPageState extends ConsumerState<ClockPage> {
  final pin = TextEditingController();
  late final repo = ClockRepository(
    ref.read(clientProvider),
    ref.read(sessionProvider),
    ClockDevice(),
  );
  ClockScan? scan;
  ShiftList? shifts;
  Timer? timer;
  bool busy = false;
  String? message;
  int seconds = 0;

  @override
  void dispose() {
    timer?.cancel();
    pin.dispose();
    super.dispose();
  }

  void reset([String? error]) {
    timer?.cancel();
    pin.clear();
    setState(() {
      scan = null;
      shifts = null;
      message = error;
    });
  }

  Future<void> run(Future<void> Function() action) async {
    if (busy) return;
    setState(() {
      busy = true;
      message = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) {
        setState(
          () => message = e is PosError ? e.message : 'Không dùng được camera hoặc khóa thiết bị. Kiểm tra quyền truy cập rồi thử lại.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> start() => run(() async {
    final code = await Navigator.push<String>(
      context,
      MaterialPageRoute(builder: (_) => const _ScanPage()),
    );
    if (code == null || !mounted) return;
    final value = await repo.scan(code);
    if (!mounted) return;
    scan = value;
    seconds = value.expires.difference(DateTime.now()).inSeconds;
    timer = Timer.periodic(const Duration(seconds: 1), (_) {
      final left = value.expires.difference(DateTime.now()).inSeconds;
      if (left <= 0 && !busy) {
        reset('Hết thời gian xác nhận. Vui lòng quét lại mã.');
      } else if (mounted) {
        setState(() => seconds = left.clamp(0, 120));
      }
    });
  });
  Future<void> lookup() => run(() async {
    final rows = await repo.shifts(scan!, pin.text);
    if (!mounted) return;
    shifts = rows;
    if (rows.waiting != null || rows.shifts.isEmpty) pin.clear();
  });
  Future<void> punch(ClockShift shift) => run(() async {
    if (!await confirm(
          context,
          '${shift.label} · ${shift.name}',
          'Chụp ảnh khuôn mặt để xác nhận ${shift.label.toLowerCase()} tại quán.',
          'Mở camera',
        ) ||
        !mounted) {
      return;
    }
    if (await repo.punch(scan!, pin.text, shift) && mounted) {
      tell(context, 'Đã ghi nhận ${shift.label.toLowerCase()} · ${shift.name}');
      Navigator.pop(context);
    }
  });
  String minutes(int n) =>
      "${(n ~/ 60 % 24).toString().padLeft(2, '0')}:${(n % 60).toString().padLeft(2, '0')}";
  @override
  Widget build(BuildContext context) {
    final user = ref.watch(sessionProvider);
    final result = shifts;
    return Scaffold(
      appBar: AppBar(title: const Text('Chấm công QR')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 500),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(
                  user.name,
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                Text(
                  user.branchName ?? '',
                  style: const TextStyle(color: quiet),
                ),
                const SizedBox(height: 22),
                if (scan == null) ...[
                  const Text(
                    'Quét mã tại quán, nhập PIN và chụp ảnh khi vào hoặc ra ca. Thiết bị mới cần được quản lý duyệt.',
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: busy || !user.qrAttendanceEnabled ? null : start,
                    icon: const Icon(Icons.qr_code_scanner),
                    label: const Text('Quét mã tại quán'),
                  ),
                ] else ...[
                  Text(
                    'Còn $seconds giây để xác nhận',
                    style: const TextStyle(
                      color: pine,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (result == null) ...[
                    TextField(
                      controller: pin,
                      enabled: !busy,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      autocorrect: false,
                      enableSuggestions: false,
                      maxLength: 4,
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                      decoration: const InputDecoration(
                        labelText: 'Mã PIN cá nhân',
                      ),
                      onChanged: (_) => setState(() {}),
                      onSubmitted: (_) {
                        if (pin.text.length == 4) lookup();
                      },
                    ),
                    FilledButton(
                      onPressed: busy || pin.text.length != 4 ? null : lookup,
                      child: const Text('Xem ca làm việc'),
                    ),
                  ] else if (result.waiting != null)
                    Text(
                      'Mã thiết bị ${result.waiting}. Đợi quản lý duyệt rồi quét lại mã tại quán.',
                    )
                  else if (result.shifts.isEmpty)
                    const Text('Chưa có lịch làm việc gần hôm nay.')
                  else
                    for (final shift in result.shifts)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(shift.name),
                        subtitle: Text(
                          '${shift.day} · ${minutes(shift.start)} – ${minutes(shift.end)}',
                        ),
                        trailing: TextButton(
                          onPressed: busy || shift.action == 'DONE'
                              ? null
                              : () => punch(shift),
                          child: Text(shift.label),
                        ),
                      ),
                  TextButton(
                    onPressed: busy ? null : () => reset(),
                    child: const Text('Quét lại'),
                  ),
                ],
                if (busy) const LinearProgressIndicator(),
                if (message != null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    child: Text(
                      message!,
                      style: const TextStyle(color: danger),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ScanPage extends StatefulWidget {
  const _ScanPage();
  @override
  State<_ScanPage> createState() => _ScanPageState();
}

class _ScanPageState extends State<_ScanPage> {
  bool done = false;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Quét mã tại quán')),
    body: MobileScanner(
      onDetect: (capture) {
        final raw = capture.barcodes.firstOrNull?.rawValue;
        if (!mounted || done || raw == null) return;
        done = true;
        Navigator.pop(context, raw);
      },
      errorBuilder: (_, error) => const Center(
        child: Text(
          'Không mở được camera. Kiểm tra quyền camera trong cài đặt.',
        ),
      ),
    ),
  );
}
