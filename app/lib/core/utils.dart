import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String monthShort(DateTime d) => _months[d.month - 1];

String fmtDate(DateTime? d) => d == null ? '' : '${d.day} ${monthShort(d)} ${d.year}';

/// Rank used to sort committee sessions: year*2 + (winter ? 1 : 0). Higher = newer.
int sessionRank(String s) {
  final m = RegExp(r'(\d{4})').firstMatch(s);
  final year = m == null ? 0 : int.parse(m.group(1)!);
  return year * 2 + (s.toLowerCase().contains('winter') ? 1 : 0);
}

Future<void> openUrl(BuildContext context, String url) async {
  final uri = Uri.tryParse(url);
  var ok = false;
  if (uri != null) {
    try {
      ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      ok = false;
    }
  }
  if (!ok && context.mounted) showSnack(context, 'Could not open $url', error: true);
}

String normalizeLink(String raw, {String scheme = 'https'}) {
  final v = raw.trim();
  if (v.isEmpty) return v;
  if (v.contains(':') && !v.startsWith('www.')) return v;
  return '$scheme://$v';
}

void showSnack(BuildContext context, String message, {bool error = false}) {
  final m = ScaffoldMessenger.maybeOf(context);
  if (m == null) return;
  m
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      content: Row(children: [
        Icon(error ? Icons.error_outline_rounded : Icons.check_circle_outline_rounded,
            size: 18, color: error ? const Color(0xFFFF8A8A) : const Color(0xFF6EE7B7)),
        const SizedBox(width: 10),
        Expanded(child: Text(message)),
      ]),
    ));
}

/// "Moved to Trash" snackbar with an Undo action.
void showUndoSnack(BuildContext context, String message, Future<void> Function() onUndo) {
  final m = ScaffoldMessenger.maybeOf(context);
  if (m == null) return;
  m
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      duration: const Duration(seconds: 6),
      content: Row(children: [
        const Icon(Icons.delete_outline_rounded, size: 18, color: Color(0xFFFFC857)),
        const SizedBox(width: 10),
        Expanded(child: Text(message)),
      ]),
      action: SnackBarAction(label: 'Undo', onPressed: () => onUndo()),
    ));
}

// ---- validators (mirror server/routes/registrations.js) ----

final _emailRe = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
final _phoneRe = RegExp(r'^(\+?88)?01[3-9]\d{8}$');
final _nameRe = RegExp(r"^[A-Za-zÀ-ɏঀ-৿\s.'-]+$");

bool validEmail(String v) => _emailRe.hasMatch(v.trim());
bool validBdPhone(String v) => _phoneRe.hasMatch(v.replaceAll(RegExp(r'[\s-]'), ''));
bool validName(String v) => v.trim().length >= 2 && _nameRe.hasMatch(v.trim());
bool validBatch(String v) => RegExp(r'^\d{1,3}$').hasMatch(v.trim());

/// One milestone on a member's journey (same rules as client/src/lib/journey.js).
class Milestone {
  const Milestone(this.icon, this.name, this.need, this.ofEvents, this.have);
  final String icon;
  final String name;
  final int need;
  final bool ofEvents;
  final int have;
  bool get earned => have >= need;
  double get fraction => (have / need).clamp(0.0, 1.0);
}

class Journey {
  const Journey(this.level, this.into, this.milestones);
  final int level;
  final int into;
  final List<Milestone> milestones;
  int get toNext => 50 - into;
  double get fraction => into / 50;
  Milestone? get next => milestones.where((m) => !m.earned).firstOrNull;
}

/// A member's level and milestones, worked out only from real points and events attended.
Journey memberJourney({required int points, required int events}) {
  final p = points < 0 ? 0 : points;
  final e = events < 0 ? 0 : events;
  Milestone m(String icon, String name, int need, bool ofEvents) => Milestone(icon, name, need, ofEvents, (ofEvents ? e : p) > need ? need : (ofEvents ? e : p));
  return Journey(p ~/ 50 + 1, p % 50, [
    m('🌱', 'First Step', 1, true),
    m('⭐', 'Regular', 3, true),
    m('🏅', 'Club Star', 5, true),
    m('🏆', 'Club Legend', 10, true),
    m('💯', 'Century', 100, false),
  ]);
}
