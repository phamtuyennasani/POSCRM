import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import 'actions.dart';
import 'guest_request.dart';
import 'models.dart';
import 'providers.dart';

class NoticesSheet extends ConsumerWidget {
  const NoticesSheet({super.key});
  Future<void> _review(
    BuildContext context,
    WidgetRef ref,
    GuestRequest r,
  ) async {
    final reasons = await showModalBottomSheet<List<String?>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _ReviewSheet(r),
    );
    if (reasons == null || !context.mounted) return;
    String? status;
    final ok = await perform(context, ref, (repo) async {
      status = await repo.resolve(r, reasons);
    }, orderId: r.orderId);
    if (!context.mounted) return;
    ref.invalidate(requestsProvider);
    if (ok) {
      final result = switch (status) {
        'ACCEPTED' => 'Đã nhận món và chuyển bếp.',
        'REJECTED' => 'Đã ghi nhận lý do từ chối.',
        'HANDLED' => 'Đã xử lý yêu cầu.',
        'EXPIRED' => 'Lượt gọi đã hết hạn.',
        _ => 'Trạng thái đã đổi. Kiểm tra lại danh sách.',
      };
      Navigator.pop(context);
      tell(context, '${r.place} · $result');
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(noticesProvider);
    final requests = ref.watch(requestsProvider);
    final rows = feed.value ?? const <ServiceNotice>[];
    final guest = requests.value ?? const <GuestRequest>[];
    final busy = ref.watch(writingProvider);
    final groups = <String, List<ServiceNotice>>{
      'Món chờ mang ra': rows.where((n) => n.status == 'waiting').toList(),
      'Món hết': rows.where((n) => n.status == 'soldout').toList(),
      'Thanh toán': rows.where((n) => n.payment).toList(),
      'Trong ngày': rows.where((n) => !n.waiting && !n.payment).toList(),
    };
    void refresh() {
      ref.invalidate(noticesProvider);
      ref.invalidate(requestsProvider);
    }

    Widget section(String label, int count) => Padding(
      padding: const EdgeInsets.fromLTRB(16, 18, 16, 6),
      child: Text(
        '$label · $count',
        style: const TextStyle(
          fontWeight: FontWeight.w700,
          color: pine,
          fontSize: 16,
        ),
      ),
    );
    return PopScope(
      canPop: !busy,
      child: SafeArea(
        child: FractionallySizedBox(
          heightFactor: 0.8,
          child: Column(
            children: [
              ListTile(
                title: const Text(
                  'Thông báo',
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 20),
                ),
                trailing: IconButton(
                  tooltip: 'Làm mới thông báo',
                  onPressed: busy ? null : refresh,
                  icon: const Icon(Icons.refresh),
                ),
              ),
              if (feed.isLoading || requests.isLoading || busy)
                const LinearProgressIndicator(minHeight: 2)
              else
                const Divider(),
              Expanded(
                child: ListView(
                  children: [
                    if (feed.hasError || requests.hasError)
                      ListTile(
                        tileColor: peach,
                        title: const Text('Chưa tải đủ thông báo.'),
                        trailing: TextButton(
                          onPressed: refresh,
                          child: const Text('Tải lại'),
                        ),
                      ),
                    if (guest.isEmpty &&
                        rows.isEmpty &&
                        !feed.isLoading &&
                        !requests.isLoading &&
                        !feed.hasError &&
                        !requests.hasError)
                      const Padding(
                        padding: EdgeInsets.all(28),
                        child: Center(child: Text('Chưa có thông báo.')),
                      ),
                    if (guest.isNotEmpty) section('Khách gọi', guest.length),
                    for (final r in guest)
                      ListTile(
                        leading: Icon(
                          r.food
                              ? Icons.qr_code
                              : r.kind == 'BILL'
                              ? Icons.receipt_long_outlined
                              : Icons.notifications_active_outlined,
                          color: jade,
                        ),
                        title: Text(r.place),
                        subtitle: Text(r.title),
                        trailing: Text(timeOf(r.created)),
                        onTap: busy ? null : () => _review(context, ref, r),
                      ),
                    for (final group in groups.entries)
                      if (group.value.isNotEmpty) ...[
                        section(group.key, group.value.length),
                        for (final n in group.value)
                          ListTile(
                            leading: Icon(
                              n.kind == 'SOLD_OUT'
                                  ? Icons.remove_circle_outline
                                  : Icons.room_service_outlined,
                              color: n.waiting ? jade : quiet,
                            ),
                            title: Text(n.title),
                            subtitle: Text(n.body),
                            trailing: Text(timeOf(n.time)),
                            onTap: busy || n.orderId == null
                                ? null
                                : () => Navigator.pop(context, n.orderId),
                          ),
                      ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ReviewSheet extends StatefulWidget {
  const _ReviewSheet(this.request);
  final GuestRequest request;
  @override
  State<_ReviewSheet> createState() => _ReviewSheetState();
}

class _ReviewSheetState extends State<_ReviewSheet> {
  GuestRequest get request => widget.request;
  late final reasons = List<String?>.filled(request.lines.length, null);
  String? error;
  void save() {
    try {
      request.decision(reasons);
      Navigator.pop(context, reasons);
    } on PosError catch (e) {
      setState(() => error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final count = reasons.where((v) => v == null).length;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          12,
          16,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(
                request.place,
                style: Theme.of(context).textTheme.titleLarge,
              ),
              subtitle: Text(request.title),
              trailing: const CloseButton(),
            ),
            if (request.food) ...[
              const Text(
                'Giữ dấu chọn cho các món cần gửi bếp.',
                style: TextStyle(color: quiet),
              ),
              Flexible(
                child: SingleChildScrollView(
                  child: Column(
                    children: [
                      for (final (i, l) in request.lines.indexed) ...[
                        CheckboxListTile(
                          contentPadding: EdgeInsets.zero,
                          controlAffinity: ListTileControlAffinity.leading,
                          title: Text(
                            '${l.quantity}${l.weight ? " kg" : ""} × ${l.name}',
                          ),
                          subtitle: Text(
                            [
                              money(l.price * l.quantity),
                              if (l.note.isNotEmpty) l.note,
                            ].join(' · '),
                          ),
                          value: reasons[i] == null,
                          onChanged: (v) => setState(() {
                            reasons[i] = v == true ? null : '';
                            error = null;
                          }),
                        ),
                        if (reasons[i] != null)
                          TextFormField(
                            key: ValueKey(i),
                            initialValue: reasons[i],
                            decoration: const InputDecoration(
                              labelText: 'Lý do không nhận món',
                            ),
                            maxLength: 160,
                            onChanged: (s) => reasons[i] = s,
                          ),
                        const Divider(),
                      ],
                    ],
                  ),
                ),
              ),
            ] else
              Text(
                request.kind == 'BILL'
                    ? 'Báo thu ngân để tính tiền cho khách. Chỉ xác nhận sau khi đã báo quầy.'
                    : 'Xác nhận sau khi đã hỗ trợ khách tại bàn.',
              ),
            if (error != null)
              Text(error!, style: const TextStyle(color: danger)),
            const SizedBox(height: 14),
            FilledButton(
              onPressed: save,
              child: Text(
                !request.food
                    ? 'Đã hỗ trợ khách'
                    : count == 0
                    ? 'Từ chối toàn bộ'
                    : 'Nhận và gửi bếp · $count dòng',
              ),
            ),
          ],
        ),
      ),
    );
  }
}
