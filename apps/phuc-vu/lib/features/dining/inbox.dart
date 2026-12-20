import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/auth_controller.dart';
import 'guest_request.dart';
import 'models.dart';
import 'providers.dart';

Set<String> inboxIds(
  Iterable<ServiceNotice> notices,
  Iterable<GuestRequest> guests,
) => {
  for (final row in notices)
    if (row.waiting || row.payment) 'n.${row.id}',
  for (final row in guests) 'g.${row.id}',
};

/// Chỉ lưu mã thông báo theo nhân viên và chi nhánh, không lưu tên hay nội dung.
final seenProvider = AsyncNotifierProvider<SeenNotices, Set<String>>(
  SeenNotices.new,
  dependencies: [sessionProvider],
);

class SeenNotices extends AsyncNotifier<Set<String>> {
  late String _key;
  @override
  Future<Set<String>> build() async {
    final s = ref.watch(sessionProvider);
    _key =
        'inbox_${base64Url.encode(utf8.encode("${s.server.origin}|${s.branchId}|${s.userId}"))}';
    try {
      final raw = await ref.watch(storageProvider).read(key: _key);
      if (raw != null) {
        return (jsonDecode(raw) as List).whereType<String>().toSet();
      }
    } catch (_) {
      /* Bộ nhớ không khả dụng, vẫn cho phép đọc trong phiên. */
    }
    return {};
  }

  Future<void> mark(Set<String> visible) async {
    if (visible.isEmpty) return;
    final seen = state.value ?? await future;
    if (!ref.mounted) return;
    final next = {...visible, ...seen}.take(500).toSet();
    state = AsyncData(next);
    try {
      await ref
          .read(storageProvider)
          .write(key: _key, value: jsonEncode(next.toList()));
    } catch (_) {
      /* Giữ số đã đọc trong phiên này. */
    }
  }
}
