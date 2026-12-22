import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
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
          : await showServiceSheet<PickedItem>(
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
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 14),
              decoration: const BoxDecoration(
                color: Colors.white,
                border: Border(top: BorderSide(color: line)),
              ),
              child: checking
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            const Expanded(
                              child: Text(
                                'Tạm tính',
                                style: TextStyle(color: quiet),
                              ),
                            ),
                            Text(
                              money(draft.total),
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 18,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        FilledButton.icon(
                          onPressed: canSubmit ? () => _submit(t) : null,
                          icon: Icon(draft.pending ? Icons.sync : Icons.check),
                          label: Text(
                            draft.pending ? 'Thử gửi lại' : 'Thêm vào đơn',
                          ),
                        ),
                      ],
                    )
                  : Material(
                      color: pine,
                      borderRadius: BorderRadius.circular(15),
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        onTap: busy
                            ? null
                            : () => setState(() => review = true),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 13,
                          ),
                          child: Row(
                            children: [
                              CircleAvatar(
                                radius: 15,
                                backgroundColor: gold,
                                foregroundColor: pine,
                                child: Text(
                                  qty(
                                    draft.items.fold<num>(
                                      0,
                                      (n, i) => n + i.quantity,
                                    ),
                                  ),
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 13,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 10),
                              const Expanded(
                                child: Text(
                                  'Xem nháp',
                                  style: TextStyle(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w700,
                                    fontSize: 14,
                                  ),
                                ),
                              ),
                              Text(
                                money(draft.total),
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w700,
                                  fontSize: 15,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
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
        appBar: widget.closePane != null && !checking
            ? null
            : AppBar(
                leading: widget.closePane == null
                    ? null
                    : IconButton(
                        tooltip: 'Về sơ đồ bàn',
                        icon: const Icon(Icons.arrow_back),
                        onPressed: busy ? null : widget.closePane,
                      ),
                title: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${t?.title ?? ""} · ${checking ? "Nháp" : "Gọi món"}',
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (!checking)
                      const Text(
                        'Món hết hiện mờ, không chọn được',
                        style: TextStyle(
                          fontSize: 12,
                          color: Color(0xFFBFD3CA),
                        ),
                      ),
                  ],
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
    final wide = widget.closePane != null;
    Widget product(Product p, bool grid) {
      final count = counts[p.id];
      final price = menu.priceOf(p, t.priceList);
      final enabled = p.available && !busy;
      final name = searchKey('${menu.categories[p.category] ?? ""} ${p.name}');
      final hotpot = name.contains('lau');
      final seafood =
          !hotpot &&
          (p.weight ||
              searchKey(menu.categories[p.category] ?? '').contains('hai san'));
      final avatarBackground = seafood
          ? const Color(0xFFE1F0F5)
          : hotpot
          ? const Color(0xFFFCE9DE)
          : const Color(0xFFEAF3E1);
      final avatarColor = seafood
          ? const Color(0xFF1F5C73)
          : hotpot
          ? const Color(0xFF9A3B12)
          : const Color(0xFF3E6B1F);
      final words = p.name.trim().split(RegExp(r'\s+'));
      final initials = words
          .take(2)
          .map((s) => s.characters.first)
          .join()
          .toUpperCase();
      final marker = p.soldOut
          ? 'Hết món'
          : !p.available
          ? 'Gọi tại quầy'
          : p.weight
          ? 'Theo cân'
          : p.variants.isNotEmpty
          ? 'Chọn cỡ'
          : p.kind == 'COMBO'
          ? 'Combo'
          : null;
      Widget avatar() => Container(
        width: grid ? double.infinity : 48,
        height: grid ? 64 : 48,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: avatarBackground,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Text(
          initials,
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w700,
            color: avatarColor,
          ),
        ),
      );
      Widget details() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            p.name,
            maxLines: grid ? 2 : 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              height: 1.35,
            ),
          ),
          const SizedBox(height: 3),
          Wrap(
            spacing: 6,
            runSpacing: 3,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                '${money(price).replaceAll('đ', '')}${p.weight ? " /${p.unit}" : ""}',
                style: const TextStyle(fontSize: 13, color: quiet),
              ),
              if (marker != null)
                StatusPill(
                  marker,
                  color: p.weight ? danger : warm,
                  background: p.weight ? const Color(0xFFFDEBE9) : peach,
                ),
              if (count != null) StatusPill('×${qty(count)}'),
            ],
          ),
        ],
      );
      return Opacity(
        opacity: p.available ? 1 : .45,
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: const BorderSide(color: line),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: enabled ? () => _pick(p, menu, t) : null,
            onLongPress: enabled
                ? () => _pick(p, menu, t, configure: true)
                : null,
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: grid
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        avatar(),
                        const SizedBox(height: 8),
                        Expanded(child: details()),
                        FilledButton(
                          onPressed: enabled ? () => _pick(p, menu, t) : null,
                          style: FilledButton.styleFrom(
                            minimumSize: const Size(44, 42),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(11),
                            ),
                          ),
                          child: const Text('+ Thêm'),
                        ),
                      ],
                    )
                  : Row(
                      children: [
                        avatar(),
                        const SizedBox(width: 12),
                        Expanded(child: details()),
                        const SizedBox(width: 8),
                        IconButton.filled(
                          tooltip: 'Thêm ${p.name}',
                          onPressed: enabled ? () => _pick(p, menu, t) : null,
                          style: IconButton.styleFrom(
                            backgroundColor: jade,
                            foregroundColor: Colors.white,
                            minimumSize: const Size(44, 44),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(13),
                            ),
                          ),
                          icon: const Icon(Icons.add, size: 20),
                        ),
                      ],
                    ),
            ),
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          color: wide ? Colors.white : pine,
          padding: EdgeInsets.fromLTRB(
            wide ? 18 : 14,
            wide ? 14 : 0,
            wide ? 18 : 14,
            10,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  if (wide) ...[
                    IconButton(
                      tooltip: 'Về sơ đồ bàn',
                      onPressed: busy ? null : widget.closePane,
                      style: IconButton.styleFrom(
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                        side: const BorderSide(color: line),
                      ),
                      icon: const Icon(Icons.chevron_left),
                    ),
                    const SizedBox(width: 8),
                  ],
                  Expanded(
                    child: TextField(
                      controller: query,
                      onChanged: (_) => setState(() {}),
                      style: TextStyle(
                        color: wide ? ink : Colors.white,
                        fontSize: 14,
                      ),
                      decoration: InputDecoration(
                        hintText: 'Tìm món, gõ không dấu được',
                        hintStyle: TextStyle(
                          color: wide ? quiet : const Color(0xFFBFD3CA),
                          fontSize: 14,
                        ),
                        prefixIcon: Icon(
                          Icons.search,
                          size: 19,
                          color: wide ? quiet : const Color(0xFFBFD3CA),
                        ),
                        suffixIcon: query.text.isEmpty
                            ? null
                            : IconButton(
                                tooltip: 'Xóa tìm kiếm',
                                onPressed: () => setState(query.clear),
                                icon: Icon(
                                  Icons.close,
                                  color: wide ? quiet : Colors.white,
                                ),
                              ),
                        filled: true,
                        fillColor: wide
                            ? const Color(0xFFFAF9F6)
                            : Colors.white.withValues(alpha: .12),
                        isDense: true,
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: BorderSide(
                            color: wide ? line : Colors.transparent,
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  spacing: 7,
                  children: [
                    ServiceChip(
                      'Tất cả',
                      selected: category == null,
                      dark: !wide,
                      onTap: () => setState(() => category = null),
                    ),
                    for (final entry in menu.categories.entries)
                      ServiceChip(
                        entry.value,
                        selected: category == entry.key,
                        dark: !wide,
                        onTap: () => setState(() => category = entry.key),
                      ),
                  ],
                ),
              ),
              if (t.priceLabel?.isNotEmpty == true)
                Padding(
                  padding: const EdgeInsets.only(top: 7),
                  child: Text(
                    'Bảng giá · ${t.priceLabel}',
                    style: TextStyle(
                      color: wide ? quiet : const Color(0xFFBFD3CA),
                      fontSize: 12,
                    ),
                  ),
                ),
            ],
          ),
        ),
        Expanded(
          child: rows.isEmpty
              ? const Center(child: Text('Không tìm thấy món phù hợp.'))
              : LayoutBuilder(
                  builder: (context, box) {
                    final grid = wide && box.maxWidth >= 440;
                    final scale =
                        MediaQuery.textScalerOf(context).scale(14) / 14;
                    if (!grid) {
                      return ListView.separated(
                        keyboardDismissBehavior:
                            ScrollViewKeyboardDismissBehavior.onDrag,
                        padding: const EdgeInsets.all(12),
                        itemCount: rows.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (_, i) => product(rows[i], false),
                      );
                    }
                    return GridView.builder(
                      keyboardDismissBehavior:
                          ScrollViewKeyboardDismissBehavior.onDrag,
                      padding: const EdgeInsets.all(16),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: (box.maxWidth / 200).floor().clamp(
                          2,
                          4,
                        ),
                        mainAxisSpacing: 12,
                        crossAxisSpacing: 12,
                        mainAxisExtent: scale > 1.25 ? 200 * scale : 194,
                      ),
                      itemCount: rows.length,
                      itemBuilder: (_, i) => product(rows[i], true),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
