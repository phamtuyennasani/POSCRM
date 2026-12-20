import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import '../dining/actions.dart';
import '../dining/providers.dart';
import '../orders/order.dart';
import 'catalog.dart';
import 'draft.dart';
import 'draft_controller.dart';
import 'options_sheet.dart';

class MenuPage extends ConsumerStatefulWidget {
  const MenuPage(
    this.orderId, {
    super.key,
    this.showDraft = false,
    this.closePane,
  });
  final VoidCallback? closePane;
  final bool showDraft;
  final String orderId;
  @override
  ConsumerState<MenuPage> createState() => _MenuPageState();
}

class _MenuPageState extends ConsumerState<MenuPage> {
  String get id => widget.orderId;
  final query = TextEditingController();
  String? category;
  late bool review = widget.showDraft;

  @override
  void dispose() {
    query.dispose();
    super.dispose();
  }

  Future<void> _pick(
    Product p,
    MenuCatalog menu,
    Ticket t, {
    bool configure = false,
  }) async {
    if (ref.read(writingProvider)) return;
    try {
      final item = p.simple && !configure
          ? PickedItem.create(p, menu.priceOf(p, t.priceList))
          : await showModalBottomSheet<PickedItem>(
              context: context,
              isScrollControlled: true,
              useSafeArea: true,
              builder: (_) => OptionsSheet(p, menu, t.priceList),
            );
      if (item == null || !mounted) return;
      await ref.read(draftProvider(id).notifier).add(item);
    } catch (e) {
      if (mounted) tell(context, userMessage(e));
    }
  }

  Future<void> _submit(Ticket ticket) async {
    String? warning;
    final ok = await perform(context, ref, (_) async {
      warning = await ref.read(draftProvider(id).notifier).submit(ticket);
    }, orderId: id);
    if (mounted && ok) {
      if (widget.closePane == null) {
        Navigator.pop(context);
      } else {
        widget.closePane!();
      }
      if (warning?.isNotEmpty == true) tell(context, warning!);
    }
  }

  @override
  Widget build(BuildContext context) {
    final order = ref.watch(ticketProvider(id));
    final catalog = ref.watch(menuProvider);
    final local = ref.watch(draftProvider(id));
    final busy = ref.watch(writingProvider);
    final t = order.value;
    final draft = local.value;
    final checking = review || draft?.pending == true;
    final menu = catalog.value;
    final canSubmit =
        !busy && t?.open == true && !order.isLoading && !order.hasError;
    void retry() {
      ref.invalidate(menuProvider);
      ref.invalidate(ticketProvider(id));
      if (local.hasError) ref.invalidate(draftProvider(id));
    }

    Widget body() {
      if (local.hasError ||
          t == null && order.hasError ||
          !checking && menu == null && catalog.hasError) {
        return RetryView(local.error ?? order.error ?? catalog.error, retry);
      }
      if (t == null || draft == null || (!checking && menu == null)) {
        return const Center(child: CircularProgressIndicator());
      }
      if (!t.open) return const Center(child: Text('Đơn đã đóng.'));
      return Column(
        children: [
          if (order.hasError || catalog.hasError)
            ListTile(
              tileColor: peach,
              title: const Text('Đang dùng dữ liệu đã tải.'),
              trailing: TextButton(
                onPressed: retry,
                child: const Text('Tải lại'),
              ),
            ),
          if (busy) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: checking
                ? _review(draft, busy)
                : _products(menu!, t, draft, busy),
          ),
          if (draft.items.isNotEmpty)
            Container(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
              decoration: const BoxDecoration(
                color: Colors.white,
                border: Border(top: BorderSide(color: line)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Tạm tính · ${draft.items.length} dòng',
                          style: const TextStyle(color: quiet),
                        ),
                      ),
                      Text(
                        money(draft.total),
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 18,
                          color: pine,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  if (checking)
                    FilledButton.icon(
                      onPressed: canSubmit ? () => _submit(t) : null,
                      icon: Icon(draft.pending ? Icons.sync : Icons.check),
                      label: Text(
                        draft.pending ? 'Thử gửi lại' : 'Thêm vào đơn',
                      ),
                    )
                  else
                    FilledButton.icon(
                      onPressed: busy
                          ? null
                          : () => setState(() => review = true),
                      icon: const Icon(Icons.receipt_long_outlined),
                      label: const Text('Xem nháp'),
                    ),
                ],
              ),
            ),
        ],
      );
    }

    return PopScope(
      canPop:
          widget.closePane != null ||
          (!busy && (!review || draft?.pending == true)),
      onPopInvokedWithResult: (popped, _) {
        if (widget.closePane == null && !popped && !busy && review) {
          setState(() => review = false);
        }
      },
      child: Scaffold(
        appBar: AppBar(
          leading: widget.closePane == null
              ? null
              : IconButton(
                  tooltip: 'Về sơ đồ bàn',
                  icon: const Icon(Icons.arrow_back),
                  onPressed: busy ? null : widget.closePane,
                ),
          title: Text(
            '${checking ? "Nháp" : "Gọi món"} · ${t?.title ?? ""}',
            overflow: TextOverflow.ellipsis,
          ),
          actions: [
            IconButton(
              tooltip: 'Tải lại thực đơn',
              onPressed: busy ? null : retry,
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 760),
              child: body(),
            ),
          ),
        ),
      ),
    );
  }

  Widget _review(Draft draft, bool busy) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          draft.pending
              ? 'Chưa nhận được xác nhận từ quầy. Thử lại để đối chiếu đúng lần gửi trước.'
              : 'Món đang lưu trên thiết bị. Sau khi thêm vào đơn, bạn vẫn có thể sửa trước khi gửi bếp.',
          style: TextStyle(color: draft.pending ? warm : quiet),
        ),
        const SizedBox(height: 12),
        for (final item in draft.items) ...[
          ListTile(
            tileColor: Colors.white,
            contentPadding: const EdgeInsets.only(left: 14, right: 4),
            title: Text('${qty(item.quantity)} × ${item.name}'),
            subtitle: Text(
              [
                money(item.total),
                if (item.priority) 'Ưu tiên',
                if (item.takeaway) 'Mang đi',
                if (item.note.isNotEmpty) item.note,
              ].join(' · '),
            ),
            trailing: draft.pending
                ? null
                : IconButton(
                    tooltip: 'Bỏ món',
                    icon: const Icon(Icons.delete_outline, color: danger),
                    onPressed: busy
                        ? null
                        : () async {
                            try {
                              await ref
                                  .read(draftProvider(id).notifier)
                                  .remove(item);
                              if (mounted && draft.items.length == 1) {
                                setState(() => review = false);
                              }
                            } catch (e) {
                              if (mounted) tell(context, userMessage(e));
                            }
                          },
                  ),
          ),
          const Divider(),
        ],
        if (!draft.pending)
          TextButton.icon(
            onPressed: busy ? null : () => setState(() => review = false),
            icon: const Icon(Icons.add),
            label: const Text('Chọn thêm món'),
          ),
      ],
    );
  }

  Widget _products(MenuCatalog menu, Ticket t, Draft draft, bool busy) {
    final rows = menu.search(query.text, category);
    final counts = <String, num>{};
    for (final item in draft.items) {
      final key = item.productId;
      counts[key] = (counts[key] ?? 0) + item.quantity;
    }
    Widget chip(String? id, String name) => Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        label: Text(name),
        selected: category == id,
        onSelected: (_) => setState(() => category = id),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: TextField(
            controller: query,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: 'Tìm tên món, mã món hoặc mã vạch',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: query.text.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'Xóa tìm kiếm',
                      onPressed: () => setState(query.clear),
                      icon: const Icon(Icons.close),
                    ),
            ),
          ),
        ),
        SizedBox(
          height: 55,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            children: [
              chip(null, 'Tất cả'),
              for (final entry in menu.categories.entries)
                chip(entry.key, entry.value),
            ],
          ),
        ),
        if (t.priceLabel?.isNotEmpty == true)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Text(
              'Bảng giá · ${t.priceLabel}',
              style: const TextStyle(color: quiet),
            ),
          ),
        Expanded(
          child: rows.isEmpty
              ? const Center(child: Text('Không tìm thấy món phù hợp.'))
              : Material(
                  color: Colors.white,
                  child: ListView.separated(
                    keyboardDismissBehavior:
                        ScrollViewKeyboardDismissBehavior.onDrag,
                    itemCount: rows.length,
                    separatorBuilder: (_, _) => const Divider(indent: 16),
                    itemBuilder: (ctx, i) {
                      final p = rows[i];
                      final count = counts[p.id];
                      final price = menu.priceOf(p, t.priceList);
                      final enabled = p.available && !busy;
                      return ListTile(
                        enabled: enabled,
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 4,
                        ),
                        title: Text(
                          p.name,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text(
                          [
                            if (p.soldOut)
                              'Hết món'
                            else if (!p.available)
                              'Gọi tại quầy'
                            else
                              '${p.variants.isEmpty ? "" : "Từ "}${money(price)}${p.weight ? " / ${p.unit}" : ""}',
                            p.code,
                          ].join(' · '),
                        ),
                        onTap: enabled ? () => _pick(p, menu, t) : null,
                        trailing: !p.available
                            ? null
                            : Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (count != null)
                                    Text(
                                      '×${qty(count)}',
                                      style: const TextStyle(
                                        color: jade,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  if (p.simple)
                                    IconButton(
                                      tooltip: 'Tùy chọn và ghi chú',
                                      onPressed: enabled
                                          ? () => _pick(
                                              p,
                                              menu,
                                              t,
                                              configure: true,
                                            )
                                          : null,
                                      icon: const Icon(Icons.tune, size: 20),
                                    ),
                                  IconButton.filledTonal(
                                    tooltip: 'Thêm ${p.name}',
                                    onPressed: enabled
                                        ? () => _pick(p, menu, t)
                                        : null,
                                    icon: const Icon(Icons.add),
                                  ),
                                ],
                              ),
                      );
                    },
                  ),
                ),
        ),
      ],
    );
  }
}
