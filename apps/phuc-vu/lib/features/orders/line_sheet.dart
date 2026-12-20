import 'package:material_ui/material_ui.dart';

import '../../core/display.dart';
import 'order.dart';

typedef LineChange = ({num amount, String note});

class LineSheet extends StatefulWidget {
  const LineSheet(this.item, {super.key});
  final OrderLine item;
  @override
  State<LineSheet> createState() => _LineSheetState();
}

class _LineSheetState extends State<LineSheet> {
  OrderLine get item => widget.item;
  late final maximum = item.draft ? 999 : item.remaining;
  late num amount = item.draft ? item.quantity : item.remaining;
  late String note = item.note;

  @override
  Widget build(BuildContext context) {
    final valid =
        amount > 0 &&
        amount <= maximum &&
        (amount * 1000).roundToDouble() / 1000 == amount;
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          20,
          16,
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
                    item.name,
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                const CloseButton(),
              ],
            ),
            if (!item.draft)
              Text(
                'Đã mang ${qty(item.served)} / ${qty(item.quantity)} ${item.unit}',
                style: const TextStyle(color: quiet),
              ),
            const SizedBox(height: 12),
            if (item.weight || maximum % 1 != 0)
              TextFormField(
                initialValue: qty(amount),
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: InputDecoration(
                  labelText: 'Số lượng',
                  suffixText: item.unit,
                  errorText: valid
                      ? null
                      : 'Tối đa ${qty(maximum)}, nhập đến 3 số lẻ',
                ),
                onChanged: (s) => setState(
                  () =>
                      amount = num.tryParse(s.trim().replaceAll(',', '.')) ?? 0,
                ),
              )
            else
              Row(
                children: [
                  Expanded(
                    child: Text(item.draft ? 'Số lượng' : 'Mang ra lần này'),
                  ),
                  Counter(
                    amount.toInt(),
                    (v) => setState(() => amount = v),
                    max: maximum.toInt(),
                  ),
                ],
              ),
            const SizedBox(height: 12),
            if (item.draft)
              TextFormField(
                initialValue: note,
                maxLength: 255,
                decoration: const InputDecoration(labelText: 'Ghi chú cho bếp'),
                onChanged: (v) => note = v,
              ),
            if (!item.draft && item.ready < item.served + amount)
              const Padding(
                padding: EdgeInsets.only(bottom: 12),
                child: Text(
                  'Bếp chưa báo đủ số lượng. Chỉ xác nhận khi đã mang món cho khách.',
                  style: TextStyle(color: warm),
                ),
              ),
            FilledButton(
              onPressed: valid
                  ? () => Navigator.pop(context, (amount: amount, note: note))
                  : null,
              child: Text(
                item.draft
                    ? 'Lưu thay đổi'
                    : 'Đã mang ra · ${qty(amount)} ${item.unit}',
              ),
            ),
          ],
        ),
      ),
    );
  }
}
