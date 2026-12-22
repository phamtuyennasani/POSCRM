import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
import '../../core/network/json.dart';
import 'actions.dart';
import 'guest_request.dart';
import 'inbox.dart';
import 'models.dart';
import 'providers.dart';

Future<bool> reviewGuestRequest(
  BuildContext context,
  WidgetRef ref,
  GuestRequest request,
) async {
  final reasons = await showServiceSheet<List<String?>>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => _ReviewSheet(request),
  );
  if (reasons == null || !context.mounted) return false;
  String? status;
  final ok = await perform(context, ref, (repo) async {
    status = await repo.resolve(request, reasons);
  }, orderId: request.orderId);
  if (!context.mounted) return false;
  ref.invalidate(requestsProvider);
  if (ok) {
    final result = switch (status) {
      'ACCEPTED' => 'Đã nhận món và chuyển bếp.',
      'REJECTED' => 'Đã ghi nhận lý do từ chối.',
      'HANDLED' => 'Đã xử lý yêu cầu.',
      'EXPIRED' => 'Lượt gọi đã hết hạn.',
      _ => 'Trạng thái đã đổi. Kiểm tra lại danh sách.',
    };
    tell(context, '${request.place} · $result');
  }
  return ok;
}

class NoticesSheet extends ConsumerStatefulWidget {
  const NoticesSheet({super.key, this.embedded = false, this.onPick});
  final bool embedded;
  final ValueChanged<String>? onPick;
  @override
  ConsumerState<NoticesSheet> createState() => _NoticesState();
}

class _NoticesState extends ConsumerState<NoticesSheet> {
  String filter = 'Tất cả';
  @override
  Widget build(BuildContext context) {
    final feed = ref.watch(noticesProvider);
    final requests = ref.watch(requestsProvider);
    final rows = feed.value ?? const <ServiceNotice>[];
    final guest = requests.value ?? const <GuestRequest>[];
    final busy = ref.watch(writingProvider);
    void refresh() {
      ref.invalidate(noticesProvider);
      ref.invalidate(requestsProvider);
    }

    void pick(String id) {
      if (widget.onPick != null) {
        widget.onPick!(id);
      } else {
        Navigator.pop(context, id);
      }
    }

    Future<void> review(GuestRequest r) async {
      final pageContext = context;
      final ok = await reviewGuestRequest(pageContext, ref, r);
      if (ok && pageContext.mounted && !widget.embedded) {
        Navigator.pop(pageContext);
      }
    }

    final messages = rows
        .where(
          (n) => switch (filter) {
            'Món xong' => n.status == 'waiting',
            'Món hết' => n.status == 'soldout',
            'Khách gọi' => false,
            _ => true,
          },
        )
        .toList();
    final showGuests = filter == 'Tất cả' || filter == 'Khách gọi';
    final content = Column(
      children: [
        Container(
          color: pine,
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
          child: Column(
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Thông báo',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 20,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Làm mới thông báo',
                    onPressed: busy ? null : refresh,
                    icon: const Icon(
                      Icons.refresh,
                      color: Colors.white,
                      size: 20,
                    ),
                  ),
                  TextButton(
                    onPressed: busy
                        ? null
                        : () => ref
                              .read(seenProvider.notifier)
                              .mark(inboxIds(rows, guest)),
                    style: TextButton.styleFrom(
                      foregroundColor: Colors.white,
                      backgroundColor: Colors.white.withValues(alpha: .12),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    child: const Text('Đọc hết'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  spacing: 7,
                  children: [
                    for (final label in [
                      'Tất cả',
                      'Khách gọi',
                      'Món xong',
                      'Món hết',
                    ])
                      ServiceChip(
                        label,
                        selected: filter == label,
                        dark: true,
                        onTap: () => setState(() => filter = label),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (feed.isLoading || requests.isLoading || busy)
          const LinearProgressIndicator(minHeight: 2),
        Expanded(
          child: RefreshIndicator(
            onRefresh: () async {
              refresh();
              await Future.wait([
                ref.read(noticesProvider.future),
                ref.read(requestsProvider.future),
              ]);
            },
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(12),
              children: [
                if (feed.hasError || requests.hasError)
                  AppSurface(
                    color: peach,
                    child: Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Chưa tải đủ thông báo.',
                            style: TextStyle(color: warm),
                          ),
                        ),
                        TextButton(
                          onPressed: refresh,
                          child: const Text('Tải lại'),
                        ),
                      ],
                    ),
                  ),
                if ((!showGuests || guest.isEmpty) &&
                    messages.isEmpty &&
                    !feed.isLoading &&
                    !requests.isLoading &&
                    !feed.hasError &&
                    !requests.hasError)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(
                      child: Text(
                        'Chưa có thông báo.',
                        style: TextStyle(color: quiet),
                      ),
                    ),
                  ),
                if (showGuests)
                  for (final r in guest)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 9),
                      child: _NoticeCard(
                        title: '${r.place} · ${r.title}',
                        body: r.food
                            ? r.lines
                                  .map((l) => '${l.quantity} ${l.name}')
                                  .join(', ')
                            : r.kind == 'BILL'
                            ? 'Khách yêu cầu tính tiền tại bàn.'
                            : 'Khách bấm nút gọi nhân viên trên thực đơn QR.',
                        time: timeOf(r.created),
                        color: r.food ? violet : gold,
                        action: r.food ? 'Ra bàn xác nhận' : 'Tôi tới ngay',
                        onTap: busy ? null : () => review(r),
                      ),
                    ),
                for (final n in messages)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 9),
                    child: _NoticeCard(
                      title: n.title,
                      body: n.body,
                      time: timeOf(n.time),
                      color: n.status == 'soldout'
                          ? danger
                          : n.waiting
                          ? jade
                          : blue,
                      action: n.orderId == null ? null : 'Mở đơn',
                      onTap: busy || n.orderId == null
                          ? null
                          : () => pick(n.orderId!),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
    return PopScope(
      canPop: !busy,
      child: widget.embedded
          ? content
          : SizedBox(
              height: MediaQuery.sizeOf(context).height * .8,
              child: content,
            ),
    );
  }
}

class _NoticeCard extends StatelessWidget {
  const _NoticeCard({
    required this.title,
    required this.body,
    required this.time,
    required this.color,
    this.action,
    this.onTap,
  });
  final String title, body, time;
  final String? action;
  final Color color;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => AppSurface(
    padding: const EdgeInsets.all(12),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 5),
          child: Icon(Icons.circle, size: 10, color: color),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    time,
                    style: const TextStyle(fontSize: 12, color: quiet),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              if (body.isNotEmpty)
                Text(
                  body,
                  style: const TextStyle(
                    color: quiet,
                    fontSize: 13,
                    height: 1.5,
                  ),
                ),
              if (action != null)
                Padding(
                  padding: const EdgeInsets.only(top: 7),
                  child: OutlinedButton(
                    onPressed: onTap,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: jade,
                      backgroundColor: paleMint,
                      minimumSize: const Size(40, 40),
                      side: const BorderSide(color: jade),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(11),
                      ),
                    ),
                    child: Text(action!),
                  ),
                ),
            ],
          ),
        ),
      ],
    ),
  );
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

  Widget decision(int index, bool keep) {
    final selected = (reasons[index] == null) == keep;
    final color = keep ? jade : danger;
    return Semantics(
      selected: selected,
      child: OutlinedButton(
        onPressed: () => setState(() {
          reasons[index] = keep ? null : (reasons[index] ?? '');
          error = null;
        }),
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(48, 40),
          padding: const EdgeInsets.symmetric(horizontal: 10),
          backgroundColor: selected ? color : Colors.white,
          foregroundColor: selected ? Colors.white : ink,
          side: BorderSide(color: selected ? color : line),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(11),
          ),
        ),
        child: Text(keep ? 'Giữ' : 'Bỏ'),
      ),
    );
  }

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
            SheetTitle(
              request.food ? 'Xác nhận món khách gọi' : request.title,
              subtitle:
                  '${request.place}${request.created == null ? "" : " · khách quét mã lúc ${timeOf(request.created)}"}',
            ),
            if (request.food) ...[
              const AppSurface(
                color: lavender,
                borderColor: Color(0xFFD4C0FA),
                padding: EdgeInsets.all(12),
                child: Text(
                  'Hỏi lại khách từng món. Món giữ lại vào bếp ngay; món bỏ thì khách thấy lý do trên điện thoại.',
                  style: TextStyle(color: violet, fontSize: 13),
                ),
              ),
              const SizedBox(height: 8),
              Flexible(
                child: SingleChildScrollView(
                  child: Column(
                    children: [
                      for (final (i, l) in request.lines.indexed) ...[
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '${qty(l.quantity)}${l.weight ? " kg" : ""} × ${l.name}',
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    if (l.note.isNotEmpty)
                                      Text(
                                        l.note,
                                        style: const TextStyle(
                                          color: warm,
                                          fontSize: 12,
                                        ),
                                      ),
                                    Text(
                                      money(l.price * l.quantity),
                                      style: const TextStyle(
                                        color: quiet,
                                        fontSize: 13,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 8),
                              decision(i, true),
                              const SizedBox(width: 6),
                              decision(i, false),
                            ],
                          ),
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
                    : 'Xác nhận $count món, báo bếp',
              ),
            ),
          ],
        ),
      ),
    );
  }
}
