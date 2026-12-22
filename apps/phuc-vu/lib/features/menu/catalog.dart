import '../../core/network/json.dart';

String searchKey(String value) {
  var key = value.trim().toLowerCase().replaceAll(
    RegExp(r'[\u0300-\u036f]'),
    '',
  );
  const letters = {
    'a': 'àáạảãâầấậẩẫăằắặẳẵ',
    'e': 'èéẹẻẽêềếệểễ',
    'i': 'ìíịỉĩ',
    'o': 'òóọỏõôồốộổỗơờớợởỡ',
    'u': 'ùúụủũưừứựửữ',
    'y': 'ỳýỵỷỹ',
    'd': 'đ',
  };
  for (final row in letters.entries) {
    key = key.replaceAll(RegExp('[${row.value}]'), row.key);
  }
  return key;
}

class Choice {
  Choice.fromJson(Json row)
    : id = row.text('id', row.text('productId')),
      variantId = row['variantId'] as String?,
      name = row.requireText('name'),
      price = row.integer('price', row.integer('extraPrice')),
      soldOut = row['soldOut'] == true;
  final String id, name;
  final String? variantId;
  final int price;
  final bool soldOut;
  String get key => '$id:${variantId ?? ''}';
}

class OptionGroup {
  OptionGroup.fromJson(Json row, {this.combo = false})
    : id = row.requireText('id'),
      name = row.requireText('name'),
      min = row.integer('minSelect'),
      max = row.integer('maxSelect'),
      multiple = row['allowQuantity'] == true,
      choices = row
          .rows(combo ? 'items' : 'modifiers', required: true)
          .map(Choice.fromJson)
          .toList();
  final String id, name;
  final int min, max;
  final bool multiple, combo;
  final List<Choice> choices;
}

class Product {
  Product.fromJson(Json row, Map<String, OptionGroup> modifiers)
    : id = row.requireText('id'),
      code = row.requireText('code'),
      name = row.requireText('name'),
      unit = row.text('unit'),
      category = row.text('categoryId'),
      kind = row.text('kind', 'NORMAL'),
      price = row.integer('price'),
      soldOut = row['soldOut'] == true,
      weight = row['byWeight'] == true,
      key = searchKey(
        "${row.text('name')} ${row.text('code')} ${row.text('barcode')}",
      ),
      variants = row.rows('variants').map(Choice.fromJson).toList(),
      groups = [
        for (final id in row.ids('modifierGroupIds'))
          if (modifiers[id] != null) modifiers[id]!,
        for (final group
            in (row['combo'] as Json?)?.rows('groups') ?? const <Json>[])
          OptionGroup.fromJson(group, combo: true),
      ];
  final String id, code, name, unit, category, kind, key;
  final int price;
  final bool weight, soldOut;
  final List<Choice> variants;
  final List<OptionGroup> groups;
  bool get available => !soldOut && kind != 'BUFFET_TICKET' && kind != 'TIMED';
  bool get simple => variants.isEmpty && groups.isEmpty && !weight;
}

class MenuCatalog {
  MenuCatalog.fromJson(Json data) {
    final modifiers = {
      for (final row in data.rows('modifierGroups'))
        row.requireText('id'): OptionGroup.fromJson(row),
    };
    products = data
        .rows('products', required: true)
        .map((row) => Product.fromJson(row, modifiers))
        .toList();
    categories = {
      for (final row in data.rows('categories'))
        row.requireText('id'): row.text('name'),
    };
    prices = {
      for (final row in data.rows('priceLists'))
        row.requireText('id'): object(row['prices']).cast<String, int>(),
    };
  }
  late final List<Product> products;
  late final Map<String, String> categories;
  late final Map<String, Map<String, int>> prices;

  int priceOf(Product p, String? list, [Choice? variant]) {
    final map = prices[list];
    if (variant != null) return map?[variant.id] ?? variant.price;
    if (p.variants.isEmpty) return map?[p.id] ?? p.price;
    return p.variants
        .map((v) => priceOf(p, list, v))
        .reduce((a, b) => a < b ? a : b);
  }

  List<Product> search(String q, String? category) {
    final words = searchKey(q).split(RegExp(r'\s+'));
    final matched = products
        .where(
          (p) =>
              (category == null || p.category == category) &&
              words.every(p.key.contains),
        )
        .toList();
    // Giữ thứ tự thực đơn của quán, đưa món không chọn được xuống cuối.
    return [
      ...matched.where((p) => p.available),
      ...matched.where((p) => !p.available),
    ];
  }
}
