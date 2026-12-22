import '../../core/network/json.dart';

class OrderLine {
  OrderLine.fromJson(Json row)
    : id = row.requireText('id'),
      name = row.requireText('name'),
      unit = row.text('unit'),
      productId = row.text('productId'),
      soldOut = row['soldOut'] == true,
      subtitle = row.text('subtitle'),
      note = row.text('note'),
      status = row.requireText('status'),
      sent = DateTime.tryParse(row.text('sentAt'))?.toLocal(),
      quantity = row.number('quantity'),
      served = row.number('servedQty'),
      ready = row.number('readyQty'),
      returned = row.number('returnedQty'),
      amount = row.integer('amount'),
      weight = row['byWeight'] == true,
      service = row['timer'] != null || row['buffet'] != null,
      direct = row['directServe'] == true || row['manualServe'] == true,
      waitingWeight = row['pendingWeight'] == true,
      priority = row['priority'] == true,
      takeaway = row['takeaway'] == true,
      children = row.rows('children').map(OrderLine.fromJson).toList();

  final String id, name, unit, subtitle, note, status, productId;
  final DateTime? sent;
  final bool soldOut;
  bool get replaceable =>
      (soldOut || children.any((c) => c.soldOut)) &&
      !service &&
      const ['DRAFT', 'SENT', 'PREPARING'].contains(status) &&
      [
        this,
        ...children,
      ].every((c) => c.ready == 0 && c.served == 0 && c.returned == 0);
  final num quantity, served, ready, returned;
  final int amount;
  final bool service, direct, weight, waitingWeight, priority, takeaway;
  final List<OrderLine> children;

  bool get draft => status == 'DRAFT';
  bool get cancelled => status == 'CANCELLED';
  num get remaining =>
      ((quantity - served).clamp(0, quantity) * 1000).round() / 1000;
  int get returnable => cancelled || weight || service || draft
      ? 0
      : (served - returned).clamp(0, quantity).floor();
  bool get canServe =>
      !waitingWeight &&
      remaining > 0 &&
      returned < quantity &&
      const ['READY', 'SENT', 'PREPARING'].contains(status);
  String get statusText => switch (status) {
    'DRAFT' => 'Chưa gửi',
    'SENT' when direct => 'Chờ mang ra',
    'SENT' => 'Đã gửi bếp',
    'PREPARING' => 'Đang làm',
    'READY' => 'Chờ mang ra',
    'SERVED' => 'Đã mang ra',
    'PENDING_CONFIRM' => 'Chờ xác nhận',
    'CANCELLED' => 'Đã hủy',
    _ => status,
  };
}

class Ticket {
  Ticket.fromResponse(Json data)
    : this._(
        object(data['order']),
        data['priceInfo'] as Json?,
        (data['methods'] as List? ?? const [])
            .whereType<String>()
            .where(methodName.containsKey)
            .toSet()
            .toList(),
      );

  Ticket._(Json row, Json? price, this.methods)
    : id = row.requireText('id'),
      code = row.requireText('code'),
      dineIn = row['type'] == 'DINE_IN',
      call = row['paymentRequest'] == null
          ? null
          : PaymentCall.fromJson(object(row['paymentRequest'])),
      status = row.requireText('status'),
      version = row['version'] as int,
      guests = row.integer('guestCount'),
      note = row.text('note'),
      staff = row.text('staff'),
      opened = DateTime.tryParse(row.text('openedAt'))?.toLocal(),
      tables = {
        for (final t in row.rows('tables'))
          t.requireText('id'): t.requireText('name'),
      },
      lines = row
          .rows('items', required: true)
          .map(OrderLine.fromJson)
          .toList(),
      total = object(row['totals']).integer('total'),
      paid = object(row['totals']).integer('paidTotal'),
      deposit =
          (row['depositInfo'] as Json?)?.integer('pending') ??
          row.integer('deposit'),
      due = (row['depositInfo'] as Json?)?.integer('due'),
      priceList = (price?['current'] as Json?)?.text('id'),
      priceLabel = (price?['current'] as Json?)?.text('name');

  final String id, code, status, note, staff;
  final DateTime? opened;
  final List<String> methods;
  final bool dineIn;
  final PaymentCall? call;
  bool get canCall =>
      dineIn &&
      open &&
      call == null &&
      methods.isNotEmpty &&
      lines.any((l) => !l.cancelled) &&
      lines
          .where((l) => !l.cancelled)
          .every(
            (l) =>
                !l.draft && !l.waitingWeight && l.status != 'PENDING_CONFIRM',
          );
  final int version, guests, total, paid, deposit;
  final int? due;
  final String? priceList, priceLabel;
  final Map<String, String> tables;
  final List<OrderLine> lines;
  bool get open => status == 'OPEN';
  String get title => tables.isEmpty ? code : tables.values.join(' + ');
  int get drafts => lines.where((i) => i.draft).length;
  int get amountDue => due ?? (total - paid - deposit).clamp(0, total).toInt();
}

const methodName = {
  'CASH': 'Tiền mặt',
  'BANK': 'Chuyển khoản',
  'CARD': 'Thẻ ngân hàng',
};

class PaymentCall {
  PaymentCall.fromJson(Json row)
    : id = row.requireText('id'),
      method = row.requireText('method'),
      accepted = row['status'] == 'ACCEPTED',
      mine = row['mine'] == true,
      invoice = row['invoice'] == true;
  final String id, method;
  final bool accepted, mine, invoice;
}
