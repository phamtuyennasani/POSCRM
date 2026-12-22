import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import '../../core/network/json.dart';
import '../../core/session.dart';
import '../auth/auth_controller.dart';
import 'dining_repository.dart';

/// Được cung cấp bởi ProviderScope của phiên đăng nhập đang mở.
final sessionProvider = Provider<Session>(
  (ref) => throw StateError("Chưa có phiên phục vụ"),
  dependencies: const [],
);

final diningProvider = Provider.autoDispose(
  (ref) =>
      DiningRepository(ref.watch(clientProvider), ref.watch(sessionProvider)),
  dependencies: [sessionProvider],
);
final floorProvider = FutureProvider.autoDispose(
  (ref) => ref.watch(diningProvider).floor(),
  dependencies: [diningProvider],
);
final menuProvider = FutureProvider.autoDispose(
  (ref) => ref.watch(diningProvider).menu(),
  dependencies: [diningProvider],
);
final ticketProvider = FutureProvider.autoDispose.family(
  (ref, String id) => ref.watch(diningProvider).ticket(id),
  dependencies: [diningProvider],
);
final noticesProvider = FutureProvider.autoDispose(
  (ref) => ref.watch(diningProvider).notices(),
  dependencies: [diningProvider],
);

final bookingsProvider = FutureProvider.autoDispose(
  (ref) => ref.watch(diningProvider).bookings(),
  dependencies: [diningProvider],
);
final requestsProvider = FutureProvider.autoDispose(
  (ref) => ref.watch(diningProvider).requests(),
  dependencies: [diningProvider],
);

class Selection extends Notifier<String?> {
  @override
  String? build() {
    ref.watch(sessionProvider);
    return null;
  }

  void select(String? id) => state = id;
}

final selectedProvider = NotifierProvider.autoDispose<Selection, String?>(
  Selection.new,
  dependencies: [sessionProvider],
);

/// Không giao việc ghi cho build() của provider. Chặn bấm trùng xuyên các màn.
class WriteLock extends Notifier<bool> {
  @override
  bool build() => false;
  Future<T> run<T>(Future<T> Function() operation) async {
    if (state) throw const PosError('Đang cập nhật đơn. Vui lòng chờ.');
    state = true;
    try {
      return await operation();
    } finally {
      if (ref.mounted) state = false;
    }
  }
}

final writingProvider = NotifierProvider<WriteLock, bool>(
  WriteLock.new,
  dependencies: [sessionProvider],
);

enum Connection { online, offline }

final eventsEnabledProvider = Provider((ref) => true);
final liveProvider = StreamProvider.autoDispose<Connection>(
  (ref) async* {
    if (!ref.watch(eventsEnabledProvider)) {
      yield Connection.online;
      return;
    }
    final api = ref.watch(clientProvider);
    final session = ref.watch(sessionProvider);
    final cancel = CancelToken();
    Timer? refresh;
    final changed = <String>{};
    void schedule(String kind) {
      changed.add(kind);
      refresh ??= Timer(const Duration(milliseconds: 180), () {
        refresh = null;
        if (!ref.mounted) return;
        final all = changed.contains('hello');
        if (all ||
            changed.any(
              (e) => e.startsWith('menu.') || e.startsWith('price'),
            )) {
          ref.invalidate(menuProvider);
        }
        if (all ||
            changed.contains('tables.changed') ||
            changed.contains('order.updated')) {
          if (all || changed.contains('tables.changed')) {
            ref.invalidate(bookingsProvider);
          }
          ref.invalidate(requestsProvider);
        }
        ref.invalidate(floorProvider);
        ref.invalidate(noticesProvider);
        final id = ref.read(selectedProvider);
        if (id != null) ref.invalidate(ticketProvider(id));
        changed.clear();
      });
    }

    ref.onDispose(() {
      refresh?.cancel();
      cancel.cancel();
    });
    var wait = 1;
    var reconnecting = false;
    while (ref.mounted && !cancel.isCancelled) {
      try {
        await for (final event in api.events(session, cancel)) {
          if (!ref.mounted) return;
          if (event.type == 'hello') {
            if (reconnecting) schedule('hello');
            wait = 1;
            yield Connection.online;
          } else if (const [
            'order.',
            'payment.',
            'tables.',
            'notice.',
            'menu.',
            'kitchen.',
            'price.',
            'booking.',
          ].any(event.type.startsWith)) {
            schedule(event.type);
          }
        }
      } catch (e) {
        if (!ref.mounted ||
            cancel.isCancelled ||
            (e is PosError && e.expired)) {
          return;
        }
      }
      if (!ref.mounted) return;
      reconnecting = true;
      yield Connection.offline;
      await Future.any([
        Future<void>.delayed(Duration(seconds: wait)),
        cancel.whenCancel,
      ]);
      wait = (wait * 2).clamp(1, 15);
    }
  },
  dependencies: [
    sessionProvider,
    selectedProvider,
    floorProvider,
    menuProvider,
    ticketProvider,
    noticesProvider,
    requestsProvider,
    bookingsProvider,
  ],
);

class KeepAwake extends Notifier<bool> {
  @override
  bool build() => true;
  void set(bool value) => state = value;
}

final keepAwakeProvider = NotifierProvider<KeepAwake, bool>(KeepAwake.new);

final awakeProvider = Provider.autoDispose<void>((ref) {
  final enabled = ref.watch(keepAwakeProvider);
  if (!ref.watch(eventsEnabledProvider)) return;
  // Một số máy giới hạn giữ sáng. Không chặn đăng nhập trong trường hợp đó.
  unawaited(WakelockPlus.toggle(enable: enabled).catchError((Object _) {}));
  ref.onDispose(
    () => unawaited(WakelockPlus.disable().catchError((Object _) {})),
  );
});
