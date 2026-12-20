import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import '../dining/actions.dart';
import '../dining/dining_repository.dart';
import '../dining/models.dart';
import '../dining/providers.dart';
import '../menu/catalog.dart';
import '../menu/draft.dart';
import '../menu/options_sheet.dart';
import 'order.dart';

class PaymentButton extends ConsumerWidget {
  const PaymentButton(this.ticket, {super.key, required this.enabled});
  final Ticket ticket;
  final bool enabled;

  Future<void> _request(BuildContext context, WidgetRef ref) async {
    final t = ticket;
    var method = t.methods.first, invoice = false;
    final send = await showModalBottomSheet<bool>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Gọi thanh toán · ${t.title}',
                  style: Theme.of(ctx).textTheme.titleLarge,
                ),
                const SizedBox(height: 8),
                if (t.deposit > 0)
                  Text(
                    'Đã cọc ${money(t.deposit)}',
                    style: const TextStyle(color: quiet),
                  ),
                Text(
                  'Còn phải trả ${money(t.amountDue)}',
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                    color: pine,
                  ),
                ),
                const SizedBox(height: 8),
                RadioGroup<String>(
                  groupValue: method,
                  onChanged: (value) {
                    if (value != null) update(() => method = value);
                  },
                  child: Column(
                    children: [
                      for (final m in t.methods)
                        RadioListTile<String>(
                          value: m,
                          contentPadding: EdgeInsets.zero,
                          title: Text(methodName[m]!),
                        ),
                    ],
                  ),
                ),
                const Divider(),
                CheckboxListTile(
                  value: invoice,
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Khách cần hóa đơn công ty'),
                  onChanged: (v) => update(() => invoice = v ?? false),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Gửi cho thu ngân'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    if (send != true || !context.mounted) return;
    await perform(
      context,
      ref,
      (repo) => repo.callPayment(t, method, invoice),
      orderId: t.id,
      success: 'Đã gửi yêu cầu cho thu ngân.',
    );
  }

  Future<void> _cancel(BuildContext context, WidgetRef ref) async {
    if (!await confirm(
          context,
          'Hủy yêu cầu thanh toán?',
          '${ticket.title} · Đơn vẫn mở để tiếp tục phục vụ.',
          'Hủy yêu cầu',
        ) ||
        !context.mounted) {
      return;
    }
    await perform(
      context,
      ref,
      (repo) => repo.cancelPaymentCall(ticket),
      orderId: ticket.id,
      success: 'Đã hủy yêu cầu thanh toán.',
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final call = ticket.call;
    if (call == null) {
      return FilledButton.icon(
        onPressed: enabled ? () => _request(context, ref) : null,
        icon: const Icon(Icons.receipt_long_outlined, size: 19),
        label: const Text('Gọi thanh toán'),
      );
    }
    return ListTile(
      contentPadding: EdgeInsets.zero,
      dense: true,
      leading: Icon(
        call.accepted ? Icons.check_circle_outline : Icons.schedule,
        color: jade,
      ),
      title: Text(
        call.accepted ? 'Thu ngân đã nhận' : 'Đang chờ thu ngân',
        style: const TextStyle(fontWeight: FontWeight.bold),
      ),
      subtitle: Text(
        [
          methodName[call.method] ?? call.method,
          if (call.invoice) 'Hóa đơn công ty',
        ].join(' · '),
      ),
      trailing: call.mine && !call.accepted
          ? TextButton(
              onPressed: enabled ? () => _cancel(context, ref) : null,
              child: const Text('Hủy yêu cầu', style: TextStyle(color: danger)),
            )
          : null,
    );
  }
}

Future<void> editTableNote(
  BuildContext context,
  WidgetRef ref,
  Ticket t,
) async {
  String note = t.note;
  final value = await showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      scrollable: true,
      title: Text('Ghi chú · ${t.title}'),
      content: TextFormField(
        initialValue: t.note,
        onChanged: (v) => note = v,
        autofocus: true,
        minLines: 2,
        maxLines: 5,
        maxLength: 500,
        decoration: const InputDecoration(hintText: 'Ghi chú cho cả bàn'),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const Text('Quay lại'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(ctx, note.trim()),
          child: const Text('Lưu ghi chú'),
        ),
      ],
    ),
  );
  if (value == null || value == t.note || !context.mounted) return;
  await perform(
    context,
    ref,
    (repo) => repo.note(t, value),
    orderId: t.id,
    success: 'Đã lưu ghi chú bàn.',
  );
}

Future<void> replaceSoldOut(
  BuildContext context,
  WidgetRef ref,
  Ticket t,
  OrderLine old,
) async {
  try {
    final menu = await ref.refresh(menuProvider.future);
    if (!context.mounted) return;
    var query = '';
    final product = await showModalBottomSheet<Product>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          final items = menu
              .search(query, null)
              .where((p) => p.available && p.id != old.productId)
              .toList();
          return Padding(
            padding: EdgeInsets.only(
              bottom: MediaQuery.viewInsetsOf(ctx).bottom,
            ),
            child: FractionallySizedBox(
              heightFactor: .8,
              child: Column(
                children: [
                  ListTile(
                    title: Text('Đổi ${qty(old.quantity)} × ${old.name}'),
                    subtitle: const Text(
                      'Chọn món mới thay cho cả dòng đã hết.',
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: TextField(
                      onChanged: (v) => update(() => query = v),
                      decoration: const InputDecoration(
                        prefixIcon: Icon(Icons.search),
                        hintText: 'Tìm món thay thế',
                      ),
                    ),
                  ),
                  Expanded(
                    child: items.isEmpty
                        ? const Center(
                            child: Text('Không tìm thấy món phù hợp'),
                          )
                        : ListView.builder(
                            itemCount: items.length,
                            itemBuilder: (_, i) {
                              final p = items[i];
                              return ListTile(
                                title: Text(p.name),
                                trailing: Text(
                                  money(menu.priceOf(p, t.priceList)),
                                ),
                                onTap: () => Navigator.pop(ctx, p),
                              );
                            },
                          ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
    if (product == null || !context.mounted) return;
    final picked = await showModalBottomSheet<PickedItem>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => OptionsSheet(product, menu, t.priceList),
    );
    if (picked == null || !context.mounted) return;
    final approvers = old.draft
        ? <Approver>[]
        : await ref.read(diningProvider).approvers();
    if (!context.mounted) return;
    if (!old.draft && approvers.isEmpty) {
      throw const PosError('Chi nhánh chưa có người duyệt đổi món.');
    }
    var by = approvers.firstOrNull;
    var pin = '';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => AlertDialog(
          scrollable: true,
          title: const Text('Xác nhận đổi món'),
          content: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                '${qty(old.quantity)} × ${old.name}  →  ${qty(picked.quantity)} × ${picked.name}',
              ),
              const SizedBox(height: 8),
              const Text(
                'Món mới sẽ vào đơn nháp. Kiểm tra trước khi gửi bếp.',
              ),
              if (by != null) ...[
                const SizedBox(height: 16),
                DropdownButtonFormField<Approver>(
                  isExpanded: true,
                  initialValue: by,
                  decoration: const InputDecoration(labelText: 'Người duyệt'),
                  items: [
                    for (final a in approvers)
                      DropdownMenuItem(value: a, child: Text(a.name)),
                  ],
                  onChanged: (v) => update(() {
                    by = v;
                    pin = '';
                  }),
                ),
                const SizedBox(height: 12),
                TextField(
                  key: ValueKey(by!.id),
                  obscureText: true,
                  autocorrect: false,
                  enableSuggestions: false,
                  keyboardType: by!.pin
                      ? TextInputType.number
                      : TextInputType.visiblePassword,
                  decoration: InputDecoration(
                    labelText: by!.pin ? 'PIN quản lý' : 'Mật khẩu người duyệt',
                  ),
                  onChanged: (v) => update(() => pin = v),
                ),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Quay lại'),
            ),
            FilledButton(
              onPressed: !old.draft && pin.length < 4
                  ? null
                  : () => Navigator.pop(ctx, true),
              child: const Text('Đổi món'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !context.mounted) return;
    await perform(
      context,
      ref,
      (repo) =>
          repo.replace(t, old, picked.payload, approver: by?.id, pin: pin),
      orderId: t.id,
      success: 'Đã đổi món. Kiểm tra món nháp trước khi gửi bếp.',
    );
  } catch (e) {
    if (context.mounted) tell(context, userMessage(e));
  }
}
