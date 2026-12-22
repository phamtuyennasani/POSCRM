import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import '../../core/widgets.dart';
import '../dining/actions.dart';
import '../dining/providers.dart';
import 'order.dart';

typedef PaymentChoice = ({Ticket ticket, String method, bool invoice});

class PaymentPage extends ConsumerStatefulWidget {
  const PaymentPage(this.ticket, {super.key});
  final Ticket ticket;
  @override
  ConsumerState<PaymentPage> createState() => _PaymentPageState();
}

class _PaymentPageState extends ConsumerState<PaymentPage> {
  late Ticket ticket = widget.ticket;
  late String method = widget.ticket.methods.first;
  bool invoice = false;
  bool refreshing = false;
  String printKey = const Uuid().v4();

  /// In tạm tính làm đơn sang phiên bản mới. Tải lại để khách xem đúng bill vừa in
  /// và yêu cầu gửi thu ngân không bị coi là đơn cũ.
  Future<void> _print() async {
    final ok = await perform(
      context,
      ref,
      (repo) => repo.printBill(ticket, key: printKey),
      orderId: ticket.id,
      success: 'Đã gửi lệnh in tạm tính.',
    );
    if (!ok || !mounted) return;
    printKey = const Uuid().v4();
    setState(() => refreshing = true);
    try {
      final latest = await ref.read(ticketProvider(ticket.id).future);
      if (mounted) ticket = latest;
    } catch (e) {
      if (mounted) tell(context, userMessage(e));
    } finally {
      if (mounted) setState(() => refreshing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = ticket;
    final busy = ref.watch(writingProvider) || refreshing;
    final lines = t.lines.where((l) => !l.cancelled).toList();
    return PopScope(
      canPop: !busy,
      child: Scaffold(
        appBar: AppBar(
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Tạm tính · ${t.title}',
                style: const TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const Text(
                'Cho khách xem trước khi gọi thu ngân',
                style: TextStyle(fontSize: 12, color: Color(0xFFBFD3CA)),
              ),
            ],
          ),
        ),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 620),
              child: ListView(
                padding: const EdgeInsets.all(12),
                children: [
                  AppSurface(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (final item in lines)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 9),
                            child: Row(
                              children: [
                                SizedBox(
                                  width: 52,
                                  child: Text(
                                    '${qty(item.quantity)} ×',
                                    style: const TextStyle(
                                      fontSize: 13,
                                      color: quiet,
                                    ),
                                  ),
                                ),
                                Expanded(
                                  child: Text(
                                    item.name,
                                    style: const TextStyle(fontSize: 14),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  money(item.amount).replaceAll('đ', ''),
                                  style: const TextStyle(
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        const SizedBox(height: 8),
                        const Divider(),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            const Expanded(
                              child: Text(
                                'Tiền hàng',
                                style: TextStyle(color: quiet),
                              ),
                            ),
                            Text(
                              money(t.total),
                              style: const TextStyle(color: quiet),
                            ),
                          ],
                        ),
                        if (t.deposit > 0)
                          Padding(
                            padding: const EdgeInsets.only(top: 5),
                            child: Text(
                              'Đã cọc ${money(t.deposit)}',
                              style: const TextStyle(
                                color: quiet,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        if (t.paid > 0)
                          Padding(
                            padding: const EdgeInsets.only(top: 5),
                            child: Text(
                              'Đã trả ${money(t.paid)}',
                              style: const TextStyle(
                                color: quiet,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            const Expanded(
                              child: Text(
                                'Tổng tạm tính',
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            Text(
                              money(t.amountDue),
                              style: const TextStyle(
                                fontSize: 25,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  AppSurface(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text(
                          'Khách muốn trả bằng',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            for (final (index, m) in t.methods.indexed) ...[
                              if (index > 0) const SizedBox(width: 8),
                              Expanded(
                                child: OutlinedButton(
                                  onPressed: busy
                                      ? null
                                      : () => setState(() => method = m),
                                  style: OutlinedButton.styleFrom(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 8,
                                    ),
                                    backgroundColor: method == m
                                        ? pine
                                        : Colors.white,
                                    foregroundColor: method == m
                                        ? Colors.white
                                        : ink,
                                    minimumSize: const Size(44, 48),
                                    side: BorderSide(
                                      color: method == m ? pine : line,
                                    ),
                                  ),
                                  child: Text(
                                    methodName[m]!,
                                    textAlign: TextAlign.center,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 8),
                        SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text(
                            'Khách cần hóa đơn công ty',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          subtitle: const Text(
                            'Thu ngân nhập thông tin khi thanh toán',
                            style: TextStyle(fontSize: 12, color: quiet),
                          ),
                          value: invoice,
                          onChanged: busy
                              ? null
                              : (value) => setState(() => invoice = value),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        bottomNavigationBar: Container(
          decoration: const BoxDecoration(
            color: Colors.white,
            border: Border(top: BorderSide(color: line)),
          ),
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
          child: SafeArea(
            top: false,
            child: Row(
              children: [
                Expanded(
                  flex: 2,
                  child: OutlinedButton(
                    onPressed: busy ? null : _print,
                    child: const Text('In tạm tính'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  flex: 3,
                  child: FilledButton(
                    onPressed: busy
                        ? null
                        : () => Navigator.pop<PaymentChoice>(context, (
                            ticket: t,
                            method: method,
                            invoice: invoice,
                          )),
                    child: const Text('Gửi cho thu ngân'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
