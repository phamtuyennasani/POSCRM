import 'dart:convert';
import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../core/network/api_paths.dart';
import '../../core/network/json.dart';
import '../../core/network/pos_client.dart';
import '../../core/session.dart';

const sessionKey = 'poscrm.session';
const deviceKey = 'poscrm.device';

class LoginUser {
  LoginUser.fromJson(Json row, this.branchId)
    : id = row.requireText('id'),
      name = row.requireText('name'),
      pin = row.text('loginMethod') == 'PIN',
      locked = row['locked'] == true;
  final String id, name, branchId;
  final bool pin, locked;
}

/// Màn đăng nhập của máy này. Máy chưa duyệt thì không có tên nhân viên.
class LoginDesk {
  const LoginDesk({this.users = const [], this.approved = true});
  final List<LoginUser> users;
  final bool approved;
}

class AuthRepository {
  AuthRepository(this.api, this.storage);
  final PosClient api;
  final FlutterSecureStorage storage;

  /// Khóa riêng của máy, tạo một lần. Quản lý duyệt khóa này thì máy mới dùng được PIN.
  Future<String> device() async {
    final saved = await storage.read(key: deviceKey);
    if (saved != null) return saved;
    final random = Random.secure();
    final key = base64Url
        .encode(List.generate(32, (_) => random.nextInt(256)))
        .replaceAll('=', '');
    await storage.write(key: deviceKey, value: key);
    return key;
  }

  Future<void> clear() => storage.delete(key: sessionKey);

  Future<LoginDesk> desk() async {
    final data = await api.request(
      ApiPaths.loginUsers,
      server: shopServer,
      device: await device(),
    );
    final branch = object(data['branch']).requireText('id');
    return LoginDesk(
      approved: data['deviceApproved'] != false,
      users: [
        for (final row in data.rows('users'))
          if (row.text('roleCode') == 'WAITER') LoginUser.fromJson(row, branch),
      ],
    );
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
      // Phiên của máy chủ cũ (ví dụ địa chỉ IP trong quán) không dùng được ở máy chủ mới.
      if (!saved.expires.isAfter(DateTime.now()) ||
          !saved.token.startsWith('app.') ||
          saved.server != shopServer) {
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

  Future<Session> login(
    String username,
    String secret, {
    LoginUser? account,
  }) async {
    final server = shopServer;
    if ((account == null && username.trim().isEmpty) || secret.isEmpty) {
      throw const PosError('Nhập tên đăng nhập và PIN hoặc mật khẩu.');
    }
    final data = await api.request(
      ApiPaths.login,
      server: server,
      method: 'POST',
      device: await device(),
      body: {
        if (account == null) 'username': username.trim(),
        if (account != null) ...{
          'userId': account.id,
          'branchId': account.branchId,
        },
        'secret': secret,
        'deviceName': 'Ứng dụng Phục vụ',
      },
    );
    final next = _account(server, data);
    try {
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
