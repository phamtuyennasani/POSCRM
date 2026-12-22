import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../core/network/json.dart';
import '../../core/network/pos_client.dart';
import '../../core/session.dart';
import 'auth_repository.dart';

final storageProvider = Provider((ref) => const FlutterSecureStorage());
final dioProvider = Provider((ref) {
  final dio = PosClient.createDio();
  ref.onDispose(() => dio.close(force: true));
  return dio;
});

final clientProvider = Provider(
  (ref) => PosClient(
    ref.watch(dioProvider),
    onExpired: (session) {
      if (ref.mounted) {
        unawaited(ref.read(authProvider.notifier).expire(session));
      }
    },
  ),
);
final authRepositoryProvider = Provider(
  (ref) => AuthRepository(
    PosClient(ref.watch(dioProvider)),
    ref.watch(storageProvider),
  ),
);
final authProvider = AsyncNotifierProvider<AuthController, AuthState>(
  AuthController.new,
);

final loginDeskProvider = FutureProvider.autoDispose<LoginDesk>(
  (ref) => ref.watch(authRepositoryProvider).desk(),
);

class AuthState {
  const AuthState({
    this.session,
    this.message,
    this.deviceCode,
    this.busy = false,
    this.retry = false,
  });
  final Session? session;
  final String? message;

  /// Có giá trị khi máy này đang chờ quản lý duyệt.
  final String? deviceCode;
  final bool busy, retry;
}

class AuthController extends AsyncNotifier<AuthState> {
  Timer? _expiry;

  @override
  Future<AuthState> build() async {
    ref.onDispose(() => _expiry?.cancel());
    final repo = ref.watch(authRepositoryProvider);
    try {
      final session = await repo.restore();
      if (session != null && ref.mounted) return _signedIn(session);
      return const AuthState();
    } catch (e) {
      return AuthState(
        message: userMessage(e),
        retry: e is PosError && e.offline,
      );
    }
  }

  AuthState _signedIn(Session session) {
    _expiry?.cancel();
    _expiry = Timer(
      session.expires.difference(DateTime.now()),
      () => expire(session),
    );
    return AuthState(session: session);
  }

  /// Quản lý đã duyệt máy, hoặc nhân viên muốn quay lại nhập tài khoản khác.
  void leaveWaiting({bool approved = false}) => state = AsyncData(
    AuthState(message: approved ? 'Máy đã được duyệt. Nhập PIN để vào.' : null),
  );

  Future<void> login(String user, String secret, {LoginUser? account}) async {
    if (state.value?.busy ?? true) return;
    state = const AsyncData(AuthState(busy: true));
    try {
      final session = await ref
          .read(authRepositoryProvider)
          .login(user, secret, account: account);
      if (ref.mounted) state = AsyncData(_signedIn(session));
    } catch (e) {
      if (ref.mounted) {
        final code = e is PosError ? e.deviceCode : null;
        state = AsyncData(
          AuthState(
            message: code == null ? userMessage(e) : null,
            deviceCode: code,
          ),
        );
      }
    }
  }

  Future<void> expire(Session from) async {
    if (state.value?.session?.token == from.token) {
      await _end(from, expired: true);
    }
  }

  Future<void> logout() async {
    final current = state.value?.session;
    if (current != null) await _end(current, expired: false);
  }

  Future<void> _end(Session session, {required bool expired}) async {
    _expiry?.cancel();
    state = const AsyncData(AuthState(busy: true));
    String? notice = expired
        ? 'Phiên đã kết thúc. Vui lòng đăng nhập lại.'
        : null;
    try {
      final repo = ref.read(authRepositoryProvider);
      if (expired) {
        await repo.clear();
      } else {
        await repo.logout(session);
      }
    } catch (e) {
      notice = e is PosError
          ? e.message
          : 'Không xóa được phiên trên thiết bị.';
    }
    if (ref.mounted) {
      state = AsyncData(AuthState(message: notice));
    }
  }
}
