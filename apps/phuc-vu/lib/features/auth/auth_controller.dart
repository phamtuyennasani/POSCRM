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

class AuthState {
  const AuthState({
    this.server = defaultServer,
    this.session,
    this.message,
    this.busy = false,
    this.retry = false,
  });
  final String server;
  final Session? session;
  final String? message;
  final bool busy, retry;
}

class AuthController extends AsyncNotifier<AuthState> {
  Timer? _expiry;

  @override
  Future<AuthState> build() async {
    ref.onDispose(() => _expiry?.cancel());
    final repo = ref.watch(authRepositoryProvider);
    var server = defaultServer;
    try {
      server = await repo.address();
      final session = await repo.restore();
      if (session != null && ref.mounted) return _signedIn(session);
      return AuthState(server: server);
    } catch (e) {
      return AuthState(
        server: server,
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
    return AuthState(server: session.server.origin, session: session);
  }

  Future<void> login(String address, String user, String secret) async {
    if (state.value?.busy ?? true) return;
    state = AsyncData(AuthState(server: address, busy: true));
    try {
      final session = await ref
          .read(authRepositoryProvider)
          .login(address, user, secret);
      if (ref.mounted) state = AsyncData(_signedIn(session));
    } catch (e) {
      if (ref.mounted) {
        state = AsyncData(AuthState(server: address, message: userMessage(e)));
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
    final server = session.server.origin;
    state = AsyncData(AuthState(server: server, busy: true));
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
      state = AsyncData(AuthState(server: server, message: notice));
    }
  }
}
