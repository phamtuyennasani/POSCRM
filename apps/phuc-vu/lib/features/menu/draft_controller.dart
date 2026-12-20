import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../core/network/json.dart';
import '../auth/auth_controller.dart';
import '../dining/providers.dart';
import '../orders/order.dart';
import 'draft.dart';

final draftProvider = AsyncNotifierProvider.autoDispose
    .family<DraftController, Draft, String>(
      DraftController.new,
      dependencies: [sessionProvider, diningProvider],
    );

class DraftController extends AsyncNotifier<Draft> {
  DraftController(this.orderId);
  final String orderId;
  late String _storageKey;
  late FlutterSecureStorage _storage;
  bool _submitting = false;
  Future<void> _tail = Future.value();

  @override
  Future<Draft> build() async {
    final session = ref.watch(sessionProvider);
    final namespace = base64Url.encode(
      utf8.encode(
        '${session.server.origin}|${session.branchId}|${session.userId}|$orderId',
      ),
    );
    _storageKey = 'poscrm.draft.$namespace';
    _storage = ref.watch(storageProvider);
    final raw = await _storage.read(key: _storageKey);
    return raw == null ? const Draft([]) : Draft.restore(raw);
  }

  Future<void> _save(Draft next) async {
    if (next.items.isEmpty) {
      await _storage.delete(key: _storageKey);
    } else {
      await _storage.write(key: _storageKey, value: next.encode());
    }
    if (ref.mounted) state = AsyncData(next);
  }

  // Xếp hàng các lần chạm liên tiếp. Không làm mất món nếu đóng màn hình khi đang ghi.
  Future<void> _change(Draft Function(Draft) update) {
    if (_submitting) return Future.error(const PosError('Đang gửi món.'));
    final keep = ref.keepAlive();
    final task = _tail
        .then((_) async {
          final old = state.requireValue;
          if (old.pending) {
            throw const PosError(
              'Cần xác nhận lần gửi gần nhất để có thể sửa nháp.',
            );
          }
          await _save(update(old));
        })
        .whenComplete(keep.close);
    _tail = task.catchError((Object _) {});
    return task;
  }

  Future<void> add(PickedItem item) => _change((d) {
    if (d.items.length >= 100) {
      throw const PosError('Mỗi lượt thêm tối đa 100 dòng.');
    }
    return Draft([...d.items, item]);
  });
  Future<void> remove(PickedItem item) =>
      _change((d) => Draft([...d.items]..remove(item)));

  Future<String?> submit(Ticket ticket) async {
    if (ticket.id != orderId || !ticket.open) {
      throw const PosError('Đơn không còn mở.');
    }
    if (_submitting) throw const PosError('Đang gửi món.');
    _submitting = true;
    final keep = ref.keepAlive();
    try {
      await _tail;
      if (!ref.mounted) {
        throw const PosError('Phiên đã kết thúc.', expired: true);
      }
      final draft = state.requireValue.freeze(ticket.version);
      if (draft.items.isEmpty) return null;
      await _save(draft);
      final repo = ref.read(diningProvider);
      try {
        final warning = await repo.add(
          orderId,
          draft.version!,
          draft.items.map((i) => i.payload).toList(),
          key: draft.key!,
        );
        await _save(const Draft([]));
        return warning;
      } on PosError catch (e) {
        // Không tự gửi lại trên phiên bản mới nếu quầy vừa sửa cùng đơn.
        if (!e.offline && !e.expired && e.code != null) {
          await _save(Draft(draft.items));
        }
        rethrow;
      }
    } finally {
      _submitting = false;
      keep.close();
    }
  }
}
