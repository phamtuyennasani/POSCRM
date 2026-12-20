import 'package:uuid/uuid.dart';

import '../../core/network/api_paths.dart';
import '../../core/network/json.dart';
import '../../core/network/pos_client.dart';
import '../../core/session.dart';
import '../menu/catalog.dart';
import '../orders/order.dart';
import 'guest_request.dart';
import 'models.dart';

/// Chỉ tầng dữ liệu biết URL, HTTP và định dạng payload của PosCRM.
class DiningRepository {
  DiningRepository(this.client, this.session);
  final PosClient client;
  final Session session;

  Future<Json> _get(String path) => client.request(path, session: session);
  Future<Json> _post(String path, Json body, {String? key}) => client.request(
    path,
    session: session,
    method: 'POST',
    body: body,
    key: key ?? const Uuid().v4(),
  );

  Future<FloorPlan> floor() async =>
      FloorPlan.fromJson(await _get(ApiPaths.floor));
  Future<MenuCatalog> menu() async =>
      MenuCatalog.fromJson(await _get(ApiPaths.catalog));
  Future<Ticket> ticket(String id) async =>
      Ticket.fromResponse(await _get(ApiPaths.order(id)));
  Future<List<ServiceNotice>> notices() async =>
      (await _get(ApiPaths.notices))
          .rows('notices', required: true)
          .map(ServiceNotice.fromJson)
          .toList();

  Future<List<GuestRequest>> requests() async =>
      (await _get(ApiPaths.guestDesk))
          .rows('rows', required: true)
          .map(GuestRequest.fromJson)
          .toList();
  Future<String> resolve(GuestRequest request, List<String?> reasons) async {
    final result = await _post(ApiPaths.guestDesk, request.decision(reasons));
    return result.requireText('status');
  }

  Future<void> returnItem(
    Ticket t,
    OrderLine l, {
    required int quantity,
    required bool restock,
    required String reason,
  }) async {
    await _post(ApiPaths.returnItem(t.id, l.id), {
      'version': t.version,
      'quantity': quantity,
      'restock': restock,
      'reason': reason.trim(),
    });
  }

  Future<String> open(
    String table,
    int guests,
    String note, {
    required String key,
  }) async {
    final data = await _post(ApiPaths.orders, {
      'type': 'DINE_IN',
      'tableIds': [table],
      'guestCount': guests,
      'note': note.trim(),
    }, key: key);
    return data.requireText('id');
  }

  Future<String?> add(
    String order,
    int version,
    List<Json> items, {
    required String key,
  }) async {
    final data = await _post(ApiPaths.items(order), {
      'version': version,
      'items': items,
    }, key: key);
    return data['warning'] as String?;
  }

  Future<int> send(Ticket ticket, {required String key}) async {
    final data = await _post(ApiPaths.send(ticket.id), {
      'version': ticket.version,
    }, key: key);
    return data.integer('sent');
  }

  Future<void> edit(
    Ticket ticket,
    OrderLine line, {
    required num quantity,
    required String note,
  }) async {
    await client.request(
      ApiPaths.item(ticket.id, line.id),
      session: session,
      method: 'PATCH',
      body: {
        'version': ticket.version,
        'quantity': quantity,
        'note': note.trim(),
      },
    );
  }

  Future<void> remove(Ticket ticket, OrderLine line) async {
    await client.request(
      ApiPaths.item(ticket.id, line.id),
      session: session,
      method: 'DELETE',
      query: {'version': ticket.version},
    );
  }

  Future<void> serve(Ticket ticket, OrderLine line, num quantity) async {
    await _post(ApiPaths.serve(ticket.id, line.id), {
      'version': ticket.version,
      'quantity': quantity,
    });
  }

  Future<void> printBill(Ticket ticket, {required String key}) async {
    await _post(ApiPaths.provisional(ticket.id), {
      'version': ticket.version,
    }, key: key);
  }

  Future<void> move(
    Ticket ticket,
    List<String> tables, {
    required bool keepCurrent,
  }) async {
    await _post(ApiPaths.move(ticket.id), {
      'version': ticket.version,
      'toTableIds': tables,
      'mode': keepCurrent ? 'attach' : 'moveAll',
      'notifyKitchen': true,
    });
  }

  Future<void> merge(Ticket ticket, List<String> sourceOrders) async {
    await _post(ApiPaths.merge(ticket.id), {
      'version': ticket.version,
      'sourceOrderIds': sourceOrders,
      'keepTables': true,
      'notifyKitchen': true,
    });
  }

  Future<String> split(
    Ticket ticket,
    Map<String, num> quantities, {
    String? tableId,
  }) async {
    final result = await _post(ApiPaths.split(ticket.id), {
      'version': ticket.version,
      'lines': [
        for (final e in quantities.entries)
          {'itemId': e.key, 'quantity': e.value},
      ],
      'target': tableId == null
          ? {'kind': 'bill'}
          : {'kind': 'table', 'tableId': tableId},
      'notifyKitchen': true,
    });
    return result.requireText('targetOrderId');
  }
}

extension DiningService on DiningRepository {
  Future<List<Reservation>> bookings() async =>
      (await _get(ApiPaths.reservations))
          .rows('bookings', required: true)
          .map(Reservation.fromJson)
          .toList();
  Future<String> arrive(
    Reservation b,
    String tableId, {
    bool chooseAgain = false,
  }) async => (await _post(ApiPaths.reservations, {
    'id': b.id,
    'tableId': tableId,
    'chooseAgain': chooseAgain,
  })).requireText('orderId');
  Future<void> callPayment(Ticket t, String method, bool invoice) async {
    if (!t.canCall || !t.methods.contains(method)) {
      throw const PosError('Kiểm tra lại đơn trước khi gọi thanh toán.');
    }
    await _post(ApiPaths.paymentRequests, {
      'action': 'create',
      'orderId': t.id,
      'version': t.version,
      'method': method,
      'invoice': invoice,
    });
  }

  Future<void> cancelPaymentCall(Ticket t) async {
    final call = t.call;
    if (call == null || !call.mine || call.accepted) {
      throw const PosError('Chỉ hủy được yêu cầu của mình khi quầy chưa nhận.');
    }
    await _post(ApiPaths.paymentRequests, {
      'action': 'cancel',
      'orderId': t.id,
      'id': call.id,
    });
  }

  Future<void> note(Ticket t, String value) async {
    await _post(ApiPaths.waiterOrder, {
      'action': 'note',
      'orderId': t.id,
      'version': t.version,
      'note': value.trim(),
    });
  }

  Future<List<Approver>> approvers() async =>
      (await _get(ApiPaths.waiterOrder))
          .rows('approvers', required: true)
          .map(Approver.fromJson)
          .toList();
  Future<void> replace(
    Ticket t,
    OrderLine line,
    Json item, {
    String? approver,
    String? pin,
  }) async {
    if (!line.replaceable ||
        (!line.draft && (approver == null || pin == null))) {
      throw const PosError('Kiểm tra lại món hết và người duyệt.');
    }
    await client.request(
      ApiPaths.waiterOrder,
      session: session,
      method: 'POST',
      key: const Uuid().v4(),
      approval: approver == null ? null : {'userId': approver, 'pin': pin},
      body: {
        'action': 'replace',
        'orderId': t.id,
        'version': t.version,
        'itemId': line.id,
        'item': item,
      },
    );
  }
}
