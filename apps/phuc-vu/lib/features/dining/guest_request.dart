import '../../core/network/json.dart';

class RequestedDish {
  RequestedDish.fromJson(Json row)
    : name = row.requireText('name'),
      note = row.text('note'),
      quantity = row.integer('quantity'),
      price = row.integer('price'),
      weight = row['weight'] == true;
  final String name, note;
  final int quantity, price;
  final bool weight;
}

class GuestRequest {
  GuestRequest.fromJson(Json row)
    : id = row.requireText('id'),
      place = row.requireText('tableName'),
      kind = row.requireText('kind'),
      orderId = row['orderId'] as String?,
      created = DateTime.tryParse(row.text('created'))?.toLocal(),
      lines = row
          .rows('lines', required: true)
          .map(RequestedDish.fromJson)
          .toList();
  final String id, place, kind;
  final String? orderId;
  final DateTime? created;
  final List<RequestedDish> lines;
  bool get food => kind == 'ORDER';
  String get title => switch (kind) {
    'ORDER' => 'Gọi món qua QR',
    'BILL' => 'Khách gọi tính tiền',
    _ => 'Khách gọi phục vụ',
  };

  /// Thứ tự lý do trùng thứ tự dòng của máy chủ. null là giữ món.
  Json decision(List<String?> reasons) {
    if (reasons.length != lines.length ||
        reasons.any(
          (r) => r != null && (r.trim().isEmpty || r.trim().length > 160),
        )) {
      throw const PosError('Nhập lý do cho từng món không nhận.');
    }
    return {
      'op': 'decide',
      'id': id,
      'reasons': reasons.map((v) => v?.trim()).toList(),
    };
  }
}
