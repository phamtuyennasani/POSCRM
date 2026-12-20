import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../core/network/api_paths.dart';
import '../../core/network/json.dart';
import '../../core/network/pos_client.dart';
import '../../core/session.dart';

const sessionKey = 'poscrm.session';
const _serverKey = 'poscrm.server';

class AuthRepository {
  AuthRepository(this.api, this.storage);
  final PosClient api;
  final FlutterSecureStorage storage;

  Future<String> address() async =>
      await storage.read(key: _serverKey) ?? defaultServer;
  Future<void> clear() => storage.delete(key: sessionKey);

  Future<void> checkServer(String address) async {
    final server = serverAddress(address);
    final data = await api.request(ApiPaths.health, server: server);
    if (data['db'] != 'ok' || data['queue'] is! Json) {
      throw const PosError('Máy chủ chưa sẵn sàng. Kiểm tra PosCRM và MySQL.');
    }
    await storage.write(key: _serverKey, value: server.origin);
  }

  Session _account(Uri server, Json result, [String? token]) {
    final user = object(result['user']);
    final value = token ?? result.text('token');
    final expires = DateTime.tryParse(result.text('expiresAt'));
    if (user['roleCode'] != 'WAITER' ||
        result['home'] != homePath ||
        !value.startsWith('app.') ||
        expires == null ||
        !expires.isAfter(DateTime.now())) {
      throw const PosError(
        'Cần tài khoản Phục vụ còn hiệu lực và có quyền gọi món.',
        expired: true,
      );
    }
    return Session(
      server,
      value,
      user.requireText('name'),
      expires,
      branchName: user['branchName'] as String?,
      branchId: user.requireText('branchId'),
      username: user.text('username'),
      qrAttendanceEnabled: user['qrAttendanceEnabled'] == true,
      userId: user.requireText('id'),
    );
  }

  Future<Session?> restore() async {
    final data = await storage.read(key: sessionKey);
    if (data == null) return null;
    late final Session saved;
    try {
      saved = Session.restore(data);
      if (!saved.expires.isAfter(DateTime.now()) ||
          !saved.token.startsWith('app.')) {
        await clear();
        return null;
      }
    } catch (_) {
      await clear();
      throw const PosError('Phiên đã lưu không hợp lệ. Đăng nhập lại.');
    }
    try {
      return _account(
        saved.server,
        await api.request(ApiPaths.me, session: saved),
        saved.token,
      );
    } on PosError catch (e) {
      if (e.expired) await clear();
      rethrow;
    }
  }

  Future<Session> login(String address, String username, String secret) async {
    final server = serverAddress(address);
    if (username.trim().isEmpty || secret.isEmpty) {
      throw const PosError('Nhập tên đăng nhập và PIN hoặc mật khẩu.');
    }
    final data = await api.request(
      ApiPaths.login,
      server: server,
      method: 'POST',
      body: {
        'username': username.trim(),
        'secret': secret,
        'deviceName': 'Ứng dụng Phục vụ',
      },
    );
    final next = _account(server, data);
    try {
      await storage.write(key: _serverKey, value: server.origin);
      await storage.write(key: sessionKey, value: next.encode());
    } catch (_) {
      try {
        await logout(next);
      } catch (_) {}
      throw const PosError('Không lưu được phiên trên thiết bị.');
    }
    return next;
  }

  Future<void> logout(Session session) async {
    await clear();
    try {
      await api.request(
        ApiPaths.logout,
        session: session,
        method: 'POST',
        body: {},
      );
    } on PosError catch (e) {
      if (!e.expired) {
        throw const PosError(
          'Đã đăng xuất tại máy. Chưa thể thu hồi phiên trên máy chủ.',
        );
      }
    }
  }
}
