import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import 'providers.dart';
import 'dining_repository.dart';

/// Lỗi xung đột chỉ làm mới dữ liệu. Không tự lặp lại lệnh thay đổi đơn.
Future<bool> perform(
  BuildContext context,
  WidgetRef ref,
  Future<void> Function(DiningRepository repo) action, {
  String? orderId,
  String? success,
}) async {
  final lock = ref.read(writingProvider.notifier);
  final repo = ref.read(diningProvider);
  if (ref.read(writingProvider)) return false;
  try {
    await lock.run(() => action(repo));
    if (context.mounted && success != null) tell(context, success);
    return true;
  } catch (e) {
    if (context.mounted) {
      tell(
        context,
        e is PosError && e.conflict
            ? 'Máy khác vừa sửa đơn. Hãy kiểm tra lại trước khi tiếp tục.'
            : userMessage(e),
      );
    }
    return false;
  } finally {
    if (context.mounted) {
      ref.invalidate(floorProvider);
      if (orderId != null) ref.invalidate(ticketProvider(orderId));
      ref.invalidate(noticesProvider);
    }
  }
}
