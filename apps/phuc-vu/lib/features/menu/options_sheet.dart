import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import '../../core/widgets.dart';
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
  final noteController = TextEditingController();
  final weightController = TextEditingController();
  @override
  void dispose() {
    noteController.dispose();
    weightController.dispose();
    super.dispose();
  }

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
          16,
          0,
          16,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SheetTitle(
              product.name,
              subtitle:
                  '${money(price(variant))}${product.weight ? " /${product.unit}" : ""}',
            ),
            Flexible(
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (product.weight) ...[
                      const Text(
                        'Số kg ước tính',
                        style: TextStyle(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: weightController,
                        keyboardType: const TextInputType.numberWithOptions(
                          decimal: true,
                        ),
                        decoration: InputDecoration(
                          labelText: 'Khối lượng',
                          suffixText: product.unit,
                          hintText: '0,000',
                        ),
                        onChanged: (v) => setState(() => weight = v),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Món sẽ ở trạng thái “chờ cân”. Bếp hoặc thu ngân nhập số cân thực tế.',
                        style: TextStyle(fontSize: 12, color: danger),
                      ),
                      const SizedBox(height: 16),
                    ],
                    if (product.variants.isNotEmpty) ...[
                      const Text(
                        'Cỡ món · Chọn 1',
                        style: TextStyle(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 8),
                      LayoutBuilder(
                        builder: (context, box) => Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (final c in product.variants)
                              SizedBox(
                                width: (box.maxWidth - 16) / 3,
                                child: Material(
                                  color: variant == c ? paleMint : Colors.white,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                    side: BorderSide(
                                      color: variant == c ? jade : line,
                                    ),
                                  ),
                                  clipBehavior: Clip.antiAlias,
                                  child: InkWell(
                                    onTap: c.soldOut
                                        ? null
                                        : () => setState(() {
                                            variant = c;
                                            error = null;
                                          }),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 5,
                                        vertical: 13,
                                      ),
                                      child: Column(
                                        children: [
                                          Text(
                                            c.name,
                                            textAlign: TextAlign.center,
                                            style: const TextStyle(
                                              fontSize: 14,
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                          const SizedBox(height: 4),
                                          Text(
                                            c.soldOut ? 'Hết' : money(price(c)),
                                            style: const TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],
                    for (final group in product.groups) ...[
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              group.name,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          StatusPill(
                            '${group.choices.fold(0, (n, c) => n + (picked[c] ?? 0))}/${group.max > 0 ? group.max : "∞"}',
                          ),
                        ],
                      ),
                      const SizedBox(height: 3),
                      Text(
                        [
                          group.min == 0
                              ? 'Tùy chọn'
                              : 'Chọn ít nhất ${group.min}',
                          if (group.max > 0) 'tối đa ${group.max}',
                        ].join(' · '),
                        style: const TextStyle(fontSize: 12, color: quiet),
                      ),
                      const SizedBox(height: 6),
                      for (final c in group.choices)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: group.combo || group.multiple
                              ? AppSurface(
                                  color: picked.containsKey(c)
                                      ? paleMint
                                      : Colors.white,
                                  borderColor: picked.containsKey(c)
                                      ? jade
                                      : line,
                                  padding: const EdgeInsets.only(
                                    left: 10,
                                    right: 4,
                                  ),
                                  radius: 12,
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              c.name,
                                              style: const TextStyle(
                                                fontSize: 13,
                                                fontWeight: FontWeight.w600,
                                              ),
                                            ),
                                            if (c.price > 0)
                                              Text(
                                                '+${money(c.price)}',
                                                style: const TextStyle(
                                                  fontSize: 12,
                                                  color: warm,
                                                ),
                                              ),
                                          ],
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Counter(
                                        picked[c] ?? 0,
                                        (n) => change(group, c, n),
                                        min: 0,
                                        max: c.soldOut
                                            ? 0
                                            : group.multiple
                                            ? 50
                                            : 1,
                                      ),
                                    ],
                                  ),
                                )
                              : CheckboxListTile(
                                  contentPadding: EdgeInsets.zero,
                                  controlAffinity:
                                      ListTileControlAffinity.leading,
                                  value: picked.containsKey(c),
                                  title: Text(
                                    c.name,
                                    style: const TextStyle(fontSize: 14),
                                  ),
                                  secondary: Text(
                                    c.soldOut
                                        ? 'Hết món'
                                        : c.price == 0
                                        ? ''
                                        : '+${money(c.price)}',
                                    style: const TextStyle(
                                      color: quiet,
                                      fontSize: 13,
                                    ),
                                  ),
                                  onChanged: c.soldOut
                                      ? null
                                      : (v) =>
                                            change(group, c, v == true ? 1 : 0),
                                ),
                        ),
                      const SizedBox(height: 14),
                    ],
                    const Text(
                      'Ghi chú',
                      style: TextStyle(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final label in [
                          'Ít cay',
                          'Không hành',
                          'Không rau thơm',
                          'Nước lẩu riêng',
                        ])
                          ServiceChip(
                            label,
                            selected: note.split(', ').contains(label),
                            onTap: () => setState(() {
                              final values = note
                                  .split(', ')
                                  .where((v) => v.isNotEmpty)
                                  .toList();
                              if (values.contains(label)) {
                                values.remove(label);
                              } else {
                                values.add(label);
                              }
                              note = values.join(', ');
                              noteController.text = note;
                            }),
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: noteController,
                      decoration: const InputDecoration(
                        labelText: 'Ghi chú cho bếp',
                        hintText: 'Ghi chú khác',
                      ),
                      maxLength: 255,
                      onChanged: (v) => setState(() => note = v),
                    ),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text(
                        'Món này mang về',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      subtitle: const Text(
                        'Bếp đóng hộp, đơn vẫn tính tại bàn',
                        style: TextStyle(fontSize: 12, color: quiet),
                      ),
                      value: takeaway,
                      onChanged: (v) => setState(() => takeaway = v),
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      title: const Text(
                        'Ưu tiên làm trước',
                        style: TextStyle(fontSize: 13),
                      ),
                      value: priority,
                      onChanged: (v) => setState(() => priority = v ?? false),
                    ),
                    const SizedBox(height: 8),
                  ],
                ),
              ),
            ),
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  error!,
                  style: const TextStyle(color: danger, fontSize: 13),
                ),
              ),
            Row(
              children: [
                if (!product.weight) ...[
                  Counter(count, (v) => setState(() => count = v), max: 999),
                  const SizedBox(width: 10),
                ],
                Expanded(
                  child: FilledButton(
                    onPressed: save,
                    child: Text('Thêm món · ${money(total)}'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
