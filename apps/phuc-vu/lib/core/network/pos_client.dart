import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';

import '../session.dart';
import 'api_paths.dart';
import 'json.dart';

/// Mỗi yêu cầu tự mang thông tin phiên. Không sửa header chung khi đổi tài khoản.
class PosClient {
  PosClient(this._dio, {this.onExpired});
  final Dio _dio;
  final void Function(Session session)? onExpired;

  static Dio createDio() => Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 6),
      receiveTimeout: const Duration(seconds: 12),
      sendTimeout: const Duration(seconds: 12),
      followRedirects: false,
    ),
  );

  Future<Json> request(
    String path, {
    Session? session,
    Uri? server,
    String method = 'GET',
    Json? body,
    Json? approval,
    Map<String, dynamic>? query,
    String? key,
    String? device,
    CancelToken? cancel,
  }) async {
    final response = await _send<Object?>(
      path,
      session: session,
      server: server,
      method: method,
      body: body,
      approval: approval,
      query: query,
      key: key,
      device: device,
      cancel: cancel,
    );
    try {
      final data = response.data;
      final result = object(data is String ? jsonDecode(data) : data);
      if (response.statusCode! < 200 || response.statusCode! >= 300) {
        final problem = result['error'];
        if (problem is Json) {
          throw PosError(
            problem.text('message', 'Yêu cầu chưa thành công.'),
            code: problem.text('code'),
            deviceCode: switch (problem['details']) {
              {'deviceCode': final String code} => code,
              _ => null,
            },
            offline: response.statusCode! >= 500,
          );
        }
        throw PosError(
          'Máy chủ trả lỗi ${response.statusCode}.',
          offline: response.statusCode! >= 500,
        );
      }
      return result;
    } on FormatException {
      throw const PosError(
        'Máy chủ quán đang bảo trì hoặc trả sai dữ liệu. Thử lại sau.',
      );
    }
  }

  Future<Response<T>> _send<T>(
    String path, {
    Session? session,
    Uri? server,
    String method = 'GET',
    Json? body,
    Json? approval,
    Map<String, dynamic>? query,
    String? key,
    String? device,
    CancelToken? cancel,
    bool stream = false,
  }) async {
    final origin = session?.server ?? server;
    if (origin == null || !path.startsWith('/api/') || path.contains('\\')) {
      throw const PosError('Đường dẫn máy chủ không hợp lệ.');
    }
    try {
      final res = await _dio.request<T>(
        origin.resolve(path).toString(),
        queryParameters: query,
        data: body,
        cancelToken: cancel,
        options: Options(
          method: method,
          followRedirects: false,
          validateStatus: (_) => true,
          responseType: stream ? ResponseType.stream : ResponseType.plain,
          receiveTimeout: stream
              ? const Duration(seconds: 45)
              : const Duration(seconds: 12),
          headers: {
            'Accept': stream ? 'text/event-stream' : 'application/json',
            'X-Client': 'app',
            if (session != null) 'Authorization': 'Bearer ${session.token}',
            if (approval != null) 'X-Approval': jsonEncode(approval),
            'Idempotency-Key': ?key,
            'X-Device-Key': ?device,
          },
        ),
      );
      if (session != null &&
          ((res.statusCode == 401 && approval == null) ||
              (res.statusCode == 403 && path == ApiPaths.me))) {
        onExpired?.call(session);
        throw const PosError(
          'Phiên đã hết hạn. Vui lòng đăng nhập lại.',
          expired: true,
        );
      }
      if (res.statusCode == null ||
          (res.statusCode! >= 300 && res.statusCode! < 400)) {
        throw const PosError(
          'Chưa kết nối được máy chủ quán. Báo quản lý kiểm tra bản cài.',
        );
      }
      return res;
    } on DioException catch (e) {
      if (CancelToken.isCancel(e)) {
        throw const PosError('Đã dừng yêu cầu.', code: 'CANCELLED');
      }
      throw const PosError(
        'Chưa kết nối được máy chủ quán. Kiểm tra mạng rồi thử lại.',
        offline: true,
      );
    }
  }

  Stream<PosEvent> events(Session session, CancelToken cancel) async* {
    final response = await _send<ResponseBody>(
      ApiPaths.events,
      session: session,
      cancel: cancel,
      stream: true,
    );
    if (response.statusCode != 200 ||
        response.data == null ||
        !(response.headers.value('content-type') ?? '').startsWith(
          'text/event-stream',
        )) {
      throw const PosError('Chưa nhận được sự kiện từ máy chủ.', offline: true);
    }
    // Máy chủ phát nhịp mỗi 15 giây. Mạng treo có thể không báo đóng socket.
    final lines = response.data!.stream
        .timeout(const Duration(seconds: 45))
        .cast<List<int>>()
        .transform(utf8.decoder)
        .transform(const LineSplitter());
    await for (final event in parseEvents(lines)) {
      if (event.type == 'session-revoked') {
        onExpired?.call(session);
        throw const PosError('Phiên đã bị thu hồi.', expired: true);
      }
      yield event;
    }
  }
}

class PosEvent {
  final String type;
  final Json data;
  const PosEvent(this.type, this.data);
}

/// SSE có thể chia một dòng UTF-8 thành nhiều gói hoặc có nhiều dòng data.
Stream<PosEvent> parseEvents(Stream<String> lines) async* {
  var type = 'message';
  final data = <String>[];
  await for (final line in lines) {
    if (line.startsWith('event:')) type = line.substring(6).trim();
    if (line.startsWith('data:')) data.add(line.substring(5).trimLeft());
    if (line.isNotEmpty) continue;
    if (data.isNotEmpty) {
      try {
        final json = jsonDecode(data.join('\n'));
        if (json is Json) {
          yield PosEvent(type == 'message' ? json.text('type') : type, json);
        }
      } on FormatException {
        // Bỏ sự kiện hỏng, tiếp tục nhận các sự kiện sau.
      }
    }
    data.clear();
    type = 'message';
  }
}
