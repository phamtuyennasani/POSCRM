import 'dart:convert';

import 'package:uuid/uuid.dart';

import '../../core/network/json.dart';
import 'catalog.dart';

class PickedItem {
  const PickedItem(this.name, this.unitPrice, this.payload);
  final String name;
  final int unitPrice;
  final Json payload;
  String get productId => payload.requireText('productId');
  String get note => payload.text('note');
  bool get priority => payload['priority'] == true;
  bool get takeaway => payload['takeaway'] == true;
  num get quantity => payload.number('quantity');
  int get total => (unitPrice * quantity).round();
  Json toJson() => {'name': name, 'unitPrice': unitPrice, 'item': payload};
  factory PickedItem.restore(Json row) => PickedItem(
    row.requireText('name'),
    row.integer('unitPrice'),
    object(row['item']),
  );

  factory PickedItem.create(
    Product p,
    int price, {
    num quantity = 1,
    Choice? variant,
    String note = '',
    bool priority = false,
    bool takeaway = false,
    Map<Choice, int> picked = const {},
  }) {
    if (!p.available ||
        quantity <= 0 ||
        quantity > 999 ||
        !quantity.isFinite ||
        (quantity * 1000).round() / 1000 != quantity ||
        (!p.weight && quantity % 1 != 0)) {
      throw const PosError('Món hoặc số lượng không hợp lệ.');
    }
    if (note.trim().length > 255) {
      throw const PosError('Ghi chú món tối đa 255 ký tự.');
    }
    if ((p.variants.isNotEmpty && !p.variants.contains(variant)) ||
        variant?.soldOut == true) {
      throw const PosError('Chọn cỡ món.');
    }
    final modifiers = <Json>[], groups = <Json>[];
    var unitPrice = price;
    for (final group in p.groups) {
      final items = <Json>[];
      var count = 0;
      for (final c in group.choices) {
        final n = picked[c] ?? 0;
        if (n == 0) continue;
        if (c.soldOut || n < 0 || n > 50 || (!group.multiple && n > 1)) {
          throw PosError('Kiểm tra lại ${c.name}.');
        }
        count += n;
        unitPrice += n * c.price;
        if (group.combo) {
          items.add({'productId': c.id, 'variantId': c.variantId});
        } else {
          modifiers.add({'modifierId': c.id, 'quantity': n});
        }
      }
      if (count < group.min || (group.max > 0 && count > group.max)) {
        throw PosError('Kiểm tra số lựa chọn trong nhóm ${group.name}.');
      }
      if (group.combo) groups.add({'groupId': group.id, 'items': items});
    }
    return PickedItem(
      [
        p.name,
        ?variant?.name,
        for (final c in picked.entries)
          if (c.value > 0) '${c.key.name}${c.value > 1 ? " × ${c.value}" : ""}',
      ].join(' · '),
      unitPrice,
      {
        'productId': p.id,
        if (variant != null) 'variantId': variant.id,
        'quantity': quantity,
        if (note.trim().isNotEmpty) 'note': note.trim(),
        if (priority) 'priority': true,
        if (takeaway) 'takeaway': true,
        if (modifiers.isNotEmpty) 'modifiers': modifiers,
        if (groups.isNotEmpty) 'comboSelections': groups,
      },
    );
  }
}

/// Khi chưa biết server đã nhận hay chưa, cố định cả key và phiên bản của yêu cầu.
class Draft {
  const Draft(this.items, {this.key, this.version});
  final List<PickedItem> items;
  final String? key;
  final int? version;
  bool get pending => key != null;
  int get total => items.fold(0, (sum, i) => sum + i.total);
  Draft freeze(int version) =>
      pending ? this : Draft(items, key: const Uuid().v4(), version: version);
  String encode() => jsonEncode({
    'items': items.map((i) => i.toJson()).toList(),
    'key': key,
    'version': version,
  });
  factory Draft.restore(String data) {
    final row = object(jsonDecode(data));
    if ((row['key'] == null) != (row['version'] == null)) {
      throw const FormatException();
    }
    return Draft(
      row.rows('items', required: true).map(PickedItem.restore).toList(),
      key: row['key'] as String?,
      version: row['version'] as int?,
    );
  }
}
