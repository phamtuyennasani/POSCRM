typedef Json = Map<String, dynamic>;

/// Lỗi trả về giao diện không chứa request, PIN hoặc token.
class PosError implements Exception {
  const PosError(
    this.message, {
    this.code,
    this.deviceCode,
    this.offline = false,
    this.expired = false,
  });
  final String message;
  final String? code;

  /// Mã 6 số để quản lý đối chiếu khi máy này chưa được duyệt.
  final String? deviceCode;
  final bool offline;
  final bool expired;
  bool get conflict => code == 'VERSION_CONFLICT';
  @override
  String toString() => message;
}

String userMessage(Object? error) => error is PosError
    ? error.message
    : 'Không đọc được dữ liệu. Vui lòng thử lại.';

Json object(Object? value) {
  if (value is Json) return value;
  throw const PosError('Máy chủ trả dữ liệu không đúng định dạng.');
}

extension JsonRead on Json {
  String text(String key, [String fallback = '']) =>
      this[key] is String ? this[key] as String : fallback;
  String requireText(String key) {
    final value = text(key);
    if (value.isEmpty) throw PosError('Thiếu thông tin $key từ máy chủ.');
    return value;
  }

  num number(String key, [num fallback = 0]) =>
      this[key] is num ? this[key] as num : fallback;
  int integer(String key, [int fallback = 0]) => number(key, fallback).toInt();
  List<Json> rows(String key, {bool required = false}) {
    final data = this[key];
    if (data == null && !required) return const [];
    if (data is! List) throw PosError('Không đọc được danh sách $key.');
    return data.map(object).toList(growable: false);
  }

  List<String> ids(String key) => (this[key] as List? ?? const [])
      .whereType<String>()
      .toList(growable: false);
}
