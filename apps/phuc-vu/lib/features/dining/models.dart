import '../../core/network/json.dart';

class Area {
  const Area(this.id, this.name);
  final String id;
  final String name;
}

class DiningTable {
  DiningTable.fromJson(Json row)
    : id = row.requireText('id'),
      name = row.requireText('name'),
      areaId = row.requireText('areaId'),
      seats = row.integer('seats'),
      orders = row.ids('orderIds'),
      qr = row.integer('qrPending');
  final String id, name, areaId;
  final int seats, qr;
  final List<String> orders;
  bool get occupied => orders.isNotEmpty;
}

class OpenOrder {
  OpenOrder.fromJson(Json row)
    : id = row.requireText('id'),
      code = row.requireText('code'),
      guests = row.integer('guestCount'),
      drafts = row.integer('drafts'),
      amount = row.integer('amountDue'),
      provisional = row['provisional'] == true,
      tables = row.ids('tableIds'),
      opened = DateTime.tryParse(row.text('openedAt'))?.toLocal(),
      mine = row['mine'] == true;
  final String id, code;
  final int guests, drafts, amount;
  final bool provisional, mine;
  final DateTime? opened;
  final List<String> tables;
}

class FloorPlan {
  FloorPlan.fromJson(Json row)
    : areas = [
        for (final a in row.rows('areas', required: true))
          Area(a.requireText('id'), a.requireText('name')),
      ],
      tables = row
          .rows('tables', required: true)
          .map(DiningTable.fromJson)
          .toList(),
      orders = {
        for (final o in row.rows('orders'))
          o.requireText('id'): OpenOrder.fromJson(o),
      },
      bookings = {
        for (final b in row.rows('bookings'))
          if (b.text('tableId').isNotEmpty)
            b.text('tableId'): DateTime.tryParse(b.text('startAt'))?.toLocal(),
      };
  final List<Area> areas;
  final List<DiningTable> tables;
  final Map<String, OpenOrder> orders;
  final Map<String, DateTime?> bookings;
  List<OpenOrder> tickets(DiningTable table) =>
      table.orders.map((id) => orders[id]).whereType<OpenOrder>().toList();
}

class ServiceNotice {
  ServiceNotice.fromJson(Json row)
    : id = row.requireText('id'),
      title = row.text('title'),
      body = row.text('body'),
      time = DateTime.tryParse(row.text('at'))?.toLocal(),
      kind = row.text('kind'),
      status = row.text('status'),
      orderId = row['orderOpen'] == true ? row['orderId'] as String? : null;
  final String id, title, body, kind, status;
  final DateTime? time;
  final String? orderId;
  bool get payment => kind.startsWith('PAYMENT_');
  bool get waiting => status == 'waiting' || status == 'soldout';
}

class Reservation {
  Reservation.fromJson(Json row)
    : id = row.requireText('id'),
      tableId = row.text('tableId'),
      table = row.text('table'),
      name = row.requireText('customer'),
      guests = row.integer('guests'),
      deposit = row.integer('deposit'),
      note = row.text('note'),
      start = DateTime.parse(row.requireText('startAt')).toLocal(),
      end = DateTime.parse(row.requireText('endAt')).toLocal(),
      items = row
          .rows("items")
          .map((i) => "${i.number('quantity')} × ${i.requireText('name')}")
          .toList();
  final String id, tableId, table, name, note;
  final int guests, deposit;
  final DateTime start, end;
  final List<String> items;
}

class Approver {
  Approver.fromJson(Json row)
    : id = row.requireText('userId'),
      name = row.requireText('name'),
      pin = row.text('loginMethod') == 'PIN';
  final String id, name;
  final bool pin;
}
