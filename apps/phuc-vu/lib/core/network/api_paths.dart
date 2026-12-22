/// Tất cả đường dẫn REST và SSE của ứng dụng. Không đặt địa chỉ máy chủ ở đây.
abstract final class ApiPaths {
  static const health = '/api/health';
  static const login = '/api/auth/login';
  static const loginUsers = '/api/auth/users';
  static const me = '/api/auth/me';
  static const logout = '/api/auth/logout';
  static const events = '/api/events';
  static const floor = '/api/pos/floor';
  static const guestDesk = '/api/guest-desk';
  static const notices = '/api/pos/notices';
  static const catalog = '/api/menu/catalog';
  static const reservations = '/api/waiter/reservations';
  static const paymentRequests = '/api/pos/payment-requests';
  static const waiterOrder = '/api/waiter/order';
  static const clock = '/api/clock';
  static const orders = '/api/orders';
  static String order(String id) => '$orders/${_part(id)}';
  static String items(String id) => '${order(id)}/items';
  static String item(String id, String line) => '${items(id)}/${_part(line)}';
  static String serve(String id, String line) => '${item(id, line)}/serve';
  static String returnItem(String id, String line) =>
      '${item(id, line)}/return';
  static String send(String id) => '${order(id)}/send';
  static String provisional(String id) => '${order(id)}/provisional';
  static String move(String id) => '${order(id)}/move';
  static String merge(String id) => '${order(id)}/merge';
  static String split(String id) => '${order(id)}/split';

  static String _part(String id) {
    if (id.isEmpty || id == '.' || id == '..') {
      throw const FormatException('Mã không hợp lệ');
    }
    return Uri.encodeComponent(id);
  }
}
