import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import '../../core/network/json.dart';
import 'catalog.dart';
import 'draft.dart';

class OptionsSheet extends StatefulWidget {
  const OptionsSheet(this.product, this.catalog, this.priceList, {super.key});
  final Product product;
  final MenuCatalog catalog;
  final String? priceList;
  @override
  State<OptionsSheet> createState() => _OptionsSheetState();
}

class _OptionsSheetState extends State<OptionsSheet> {
  Product get product => widget.product;
  Choice? variant;
  int count = 1;
  String weight = '', note = '';
  bool takeaway = false, priority = false;
  String? error;
  final picked = <Choice, int>{};
  int price(Choice? v) => widget.catalog.priceOf(product, widget.priceList, v);
  num get amount => product.weight
      ? num.tryParse(weight.trim().replaceAll(',', '.')) ?? 0
      : count;

  void change(OptionGroup group, Choice choice, int next) {
    setState(() {
      error = null;
      if (group.max == 1 && next > 0) {
        for (final c in group.choices) {
          picked.remove(c);
        }
      }
      final other = group.choices
          .where((c) => c != choice)
          .fold(0, (sum, c) => sum + (picked[c] ?? 0));
      if (group.max > 0 && other + next > group.max) {
        error = 'Chọn tối đa ${group.max} trong nhóm ${group.name}.';
      } else if (next == 0) {
        picked.remove(choice);
      } else {
        picked[choice] = next;
      }
    });
  }

  void save() {
    try {
      final item = PickedItem.create(
        product,
        price(variant),
        quantity: amount,
        variant: variant,
        note: note,
        priority: priority,
        takeaway: takeaway,
        picked: picked,
      );
      Navigator.pop(context, item);
    } on PosError catch (e) {
      setState(() => error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final extra = picked.entries.fold(
      0,
      (sum, e) => sum + e.value * e.key.price,
    );
    final total = amount.isFinite && amount > 0 && amount <= 999
        ? ((price(variant) + extra) * amount).round()
        : 0;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          12,
          20,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    product.name,
                    style: Theme.of(context).textTheme.titleLarge,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                const CloseButton(),
              ],
            ),
            Flexible(
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SizedBox(height: 12),
                    if (product.weight)
                      TextField(
                        keyboardType: const TextInputType.numberWithOptions(
                          decimal: true,
                        ),
                        decoration: InputDecoration(
                          labelText: 'Khối lượng',
                          suffixText: product.unit,
                          hintText: '0,000',
                        ),
                        onChanged: (v) => setState(() => weight = v),
                      )
                    else
                      Row(
                        children: [
                          const Expanded(child: Text('Số lượng')),
                          Counter(
                            count,
                            (v) => setState(() => count = v),
                            max: 999,
                          ),
                        ],
                      ),
                    if (product.variants.isNotEmpty) ...[
                      const Divider(),
                      const SizedBox(height: 12),
                      const Text(
                        'Cỡ món · Chọn 1',
                        style: TextStyle(fontWeight: FontWeight.bold),
                      ),
                      Wrap(
                        spacing: 8,
                        children: [
                          for (final c in product.variants)
                            ChoiceChip(
                              label: Text(
                                '${c.name} · ${c.soldOut ? "Hết" : money(price(c))}',
                              ),
                              selected: variant == c,
                              onSelected: c.soldOut
                                  ? null
                                  : (_) => setState(() {
                                      variant = c;
                                      error = null;
                                    }),
                            ),
                        ],
                      ),
                    ],
                    for (final group in product.groups) ...[
                      const SizedBox(height: 8),
                      const Divider(),
                      const SizedBox(height: 12),
                      Text(
                        group.name,
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      Text(
                        [
                          group.min == 0
                              ? 'Tùy chọn'
                              : 'Chọn ít nhất ${group.min}',
                          if (group.max > 0) 'tối đa ${group.max}',
                        ].join(' · '),
                        style: const TextStyle(color: quiet, fontSize: 13),
                      ),
                      for (final c in group.choices)
                        Row(
                          children: [
                            Expanded(
                              child: CheckboxListTile(
                                contentPadding: EdgeInsets.zero,
                                controlAffinity:
                                    ListTileControlAffinity.leading,
                                value: picked.containsKey(c),
                                title: Text(c.name),
                                subtitle: c.soldOut
                                    ? const Text('Hết món')
                                    : c.price == 0
                                    ? null
                                    : Text('+${money(c.price)}'),
                                onChanged: c.soldOut
                                    ? null
                                    : (v) =>
                                          change(group, c, v == true ? 1 : 0),
                              ),
                            ),
                            if (group.multiple && picked.containsKey(c))
                              Counter(
                                picked[c]!,
                                (n) => change(group, c, n),
                                min: 0,
                                max: 50,
                              ),
                          ],
                        ),
                    ],
                    const SizedBox(height: 12),
                    TextField(
                      decoration: const InputDecoration(
                        labelText: 'Ghi chú cho bếp',
                        hintText: 'Ví dụ, ít cay',
                      ),
                      maxLength: 255,
                      onChanged: (v) => note = v,
                    ),
                    Wrap(
                      spacing: 8,
                      children: [
                        FilterChip(
                          label: const Text('Ưu tiên'),
                          selected: priority,
                          onSelected: (v) => setState(() => priority = v),
                        ),
                        FilterChip(
                          label: const Text('Mang đi'),
                          selected: takeaway,
                          onSelected: (v) => setState(() => takeaway = v),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                  ],
                ),
              ),
            ),
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(error!, style: const TextStyle(color: danger)),
              ),
            FilledButton(
              onPressed: save,
              child: Text('Thêm món · ${money(total)}'),
            ),
          ],
        ),
      ),
    );
  }
}
