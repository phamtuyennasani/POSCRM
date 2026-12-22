import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
import '../attendance/clock_page.dart';
import '../auth/auth_controller.dart';
import 'providers.dart';

class AccountPage extends ConsumerWidget {
  const AccountPage({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(sessionProvider);
    final busy = ref.watch(writingProvider);
    final awake = ref.watch(keepAwakeProvider);
    return Column(
      children: [
        Container(
          color: pine,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
          child: Row(
            children: [
              CircleAvatar(
                radius: 24,
                backgroundColor: gold,
                foregroundColor: pine,
                child: Text(
                  user.name.characters.first.toUpperCase(),
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      user.name,
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w700,
                        color: Colors.white,
                      ),
                    ),
                    Text(
                      'Phục vụ · ${user.branchName ?? "Chi nhánh"}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: Color(0xFFBFD3CA),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(12),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 620),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    AppSurface(
                      child: Row(
                        children: [
                          const Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Giữ màn hình luôn sáng',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w600,
                                    fontSize: 15,
                                  ),
                                ),
                                Text(
                                  'Không tự tắt khi đang trong ca',
                                  style: TextStyle(fontSize: 12, color: quiet),
                                ),
                              ],
                            ),
                          ),
                          Switch(
                            value: awake,
                            onChanged: busy
                                ? null
                                : ref.read(keepAwakeProvider.notifier).set,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 10),
                    const AppSurface(
                      child: Text(
                        'Chọn bàn để gọi món, theo dõi bếp và mang món ra cho khách. Các thao tác chính luôn ở đáy màn hình để thuận tiện khi cầm máy một tay.',
                        style: TextStyle(
                          color: quiet,
                          fontSize: 13,
                          height: 1.6,
                        ),
                      ),
                    ),
                    if (user.qrAttendanceEnabled) ...[
                      const SizedBox(height: 10),
                      AppSurface(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const Text(
                              'Chấm công',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 10),
                            OutlinedButton.icon(
                              onPressed: busy
                                  ? null
                                  : () => Navigator.push(
                                      context,
                                      MaterialPageRoute<void>(
                                        builder: (_) => const ClockPage(),
                                      ),
                                    ),
                              icon: const Icon(Icons.qr_code_scanner, size: 20),
                              label: const Text('Chấm công QR'),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'Quét mã đang hiện ở quầy của quán.',
                              style: TextStyle(fontSize: 12, color: quiet),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: busy
                          ? null
                          : () => ref.read(authProvider.notifier).logout(),
                      icon: const Icon(Icons.lock_outline, size: 18),
                      label: const Text('Đăng xuất'),
                    ),
                    const SizedBox(height: 16),
                    Text(
                      user.server.origin,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 12, color: quiet),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
