import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/theme.dart';
import '../../core/utils.dart';
import '../../data/api.dart';
import '../../state/app_state.dart';
import '../../widgets/common.dart';
import '../../widgets/form_widgets.dart';
import '../quiz_screen.dart' show quizWhen;
import 'admin_page.dart';

/// Weekly quizzes: write the questions, set when it is open, see who played.
class AdminQuizzesScreen extends StatefulWidget {
  const AdminQuizzesScreen({super.key});

  @override
  State<AdminQuizzesScreen> createState() => _AdminQuizzesScreenState();
}

class _AdminQuizzesScreenState extends State<AdminQuizzesScreen> {
  late final AppState _state = context.read<AppState>();
  List<Map>? _rows;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// One admin request; returns null after showing what went wrong.
  Future<dynamic> _call(String method, String path, {Object? data}) async {
    try {
      return await _state.api.adminCall(method, path, data: data, query: method == 'GET' ? {'_': DateTime.now().millisecondsSinceEpoch} : null) ?? true;
    } on ApiException catch (e) {
      if (!mounted) return null;
      await _state.handleAuthError(e);
      if (mounted) showSnack(context, e.message, error: true);
      return null;
    }
  }

  Future<void> _load() async {
    setState(() => _error = null);
    final d = await _call('GET', '/quizzes/admin');
    if (!mounted) return;
    setState(() => d is List ? _rows = d.whereType<Map>().toList() : _error = 'Could not load the quizzes.');
  }

  Future<void> _edit([Map? quiz]) async {
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => _QuizEditor(quiz: quiz, save: (body) async => await _call(quiz == null ? 'POST' : 'PUT', quiz == null ? '/quizzes' : '/quizzes/${quiz['id']}', data: body) != null)));
    if (saved == true && mounted) {
      showSnack(context, 'Quiz saved');
      await _load();
    }
  }

  Future<void> _results(Map quiz) async {
    final d = await _call('GET', '/quizzes/${quiz['id']}/results');
    if (d is! List || !mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SizedBox(
        height: MediaQuery.of(ctx).size.height * 0.75,
        child: d.isEmpty
            ? const Center(child: Text('Nobody has played yet.'))
            : ListView(children: [
                for (var i = 0; i < d.length; i++)
                  ListTile(
                    leading: Text('#${i + 1}'),
                    title: Text('${d[i]['name']}'),
                    subtitle: Text('${d[i]['email']}${d[i]['seconds'] != null ? ' · ${d[i]['seconds']}s' : ' · not sent'}'),
                    trailing: Text('${d[i]['score'] ?? '-'}/${d[i]['total']}', style: displayStyle(ctx, 20)),
                  ),
              ]),
      ),
    );
  }

  Future<void> _remove(Map quiz) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(content: Text('Move "${quiz['title']}" to the Trash?'), actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Move')),
      ]),
    );
    if (ok == true && await _call('DELETE', '/quizzes/${quiz['id']}') != null) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.pal;
    final rows = _rows;
    return AdminPage(
      title: 'Quizzes',
      onRefresh: _load,
      children: [
        GradientButton(label: 'New quiz', icon: Icons.add_rounded, onPressed: _edit),
        const SizedBox(height: 14),
        if (_error != null)
          ErrorState(message: _error!, onRetry: _load)
        else if (rows == null)
          const ShimmerList(count: 3, height: 90)
        else if (rows.isEmpty)
          const EmptyState(icon: Icons.psychology_outlined, title: 'No quiz yet', message: 'Press "New quiz" to write the first one.')
        else
          for (final q in rows)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: GlassCard(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(child: Text('${q['title']}', style: bodyStyle(context, weight: FontWeight.w700))),
                    Tag(q['published'] != true ? 'Draft' : '${q['state']}', color: p.accent),
                  ]),
                  Text('${quizWhen(q['opens_at'])} → ${quizWhen(q['closes_at'])}', style: bodyStyle(context, size: 12, color: p.muted)),
                  Text('${q['count']} questions · ${q['minutes']} min · ${q['players']} played', style: bodyStyle(context, size: 12, color: p.muted)),
                  Wrap(spacing: 4, children: [
                    TextButton.icon(onPressed: () => _edit(q), icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Edit')),
                    TextButton.icon(onPressed: () => _results(q), icon: const Icon(Icons.leaderboard_outlined, size: 18), label: const Text('Results')),
                    if (!_state.isEditor) TextButton.icon(onPressed: () => _remove(q), icon: const Icon(Icons.delete_outline_rounded, size: 18), label: const Text('Delete')),
                  ]),
                ]),
              ),
            ),
      ],
    );
  }
}

class _Question {
  _Question([Map? row])
      : text = TextEditingController(text: '${row?['q'] ?? ''}'),
        options = List.generate(
          6,
          (i) => TextEditingController(text: row != null && i < (row['options'] as List).length ? '${(row['options'] as List)[i]}' : ''),
        ),
        answer = (row?['answer'] as num?)?.toInt() ?? 0,
        boxes = row == null || (row['options'] as List).length < 4 ? 4 : (row['options'] as List).length;
  final TextEditingController text;
  final List<TextEditingController> options;
  final int boxes;
  int answer;

  /// Empty boxes are dropped, and the mark follows the right answer to its new place.
  Map<String, dynamic> toBody() {
    final kept = [for (var i = 0; i < options.length; i++) if (options[i].text.trim().isNotEmpty) i];
    return {'q': text.text.trim(), 'options': [for (final i in kept) options[i].text.trim()], 'answer': kept.indexOf(answer)};
  }

  void dispose() {
    text.dispose();
    for (final c in options) {
      c.dispose();
    }
  }
}

class _QuizEditor extends StatefulWidget {
  const _QuizEditor({required this.quiz, required this.save});
  final Map? quiz;
  final Future<bool> Function(Map<String, dynamic>) save;

  @override
  State<_QuizEditor> createState() => _QuizEditorState();
}

class _QuizEditorState extends State<_QuizEditor> {
  late final _title = TextEditingController(text: '${widget.quiz?['title'] ?? ''}');
  late final _note = TextEditingController(text: '${widget.quiz?['description'] ?? ''}');
  late final _minutes = TextEditingController(text: '${widget.quiz?['minutes'] ?? 10}');
  late final _points = TextEditingController(text: '${widget.quiz?['points_each'] ?? 2}');
  late DateTime _opens = DateTime.tryParse('${widget.quiz?['opens_at']}') ?? DateTime.now().toUtc();
  late DateTime _closes = DateTime.tryParse('${widget.quiz?['closes_at']}') ?? DateTime.now().toUtc().add(const Duration(days: 7));
  late bool _published = widget.quiz?['published'] == true;
  late final List<_Question> _questions = widget.quiz?['questions'] is List ? (widget.quiz!['questions'] as List).whereType<Map>().map(_Question.new).toList() : [_Question()];
  final List<_Question> _removed = [];
  bool _busy = false;

  @override
  void dispose() {
    _title.dispose();
    _note.dispose();
    _minutes.dispose();
    _points.dispose();
    for (final q in [..._questions, ..._removed]) {
      q.dispose();
    }
    super.dispose();
  }

  /// Picks a Bangladesh wall-clock time and returns it as UTC.
  Future<DateTime?> _pick(DateTime current) async {
    final base = current.toUtc().add(const Duration(hours: 6));
    final d = await showDatePicker(context: context, initialDate: DateTime(base.year, base.month, base.day), firstDate: DateTime(2020), lastDate: DateTime(2100));
    if (d == null || !mounted) return null;
    final t = await showTimePicker(context: context, initialTime: TimeOfDay(hour: base.hour, minute: base.minute));
    return t == null ? null : DateTime.utc(d.year, d.month, d.day, t.hour, t.minute).subtract(const Duration(hours: 6));
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    final ok = await widget.save({
      'title': _title.text.trim(),
      'description': _note.text.trim(),
      'opens_at': _opens.toUtc().toIso8601String(),
      'closes_at': _closes.toUtc().toIso8601String(),
      'minutes': int.tryParse(_minutes.text.trim()) ?? 0,
      'points_each': int.tryParse(_points.text.trim()) ?? 0,
      'published': _published,
      'questions': [for (final q in _questions) q.toBody()],
    });
    if (!mounted) return;
    if (ok) return Navigator.pop(context, true);
    setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.pal;
    return Scaffold(
      appBar: AppBar(title: Text(widget.quiz == null ? 'New quiz' : 'Edit quiz')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 40),
        children: [
          AppField(controller: _title, label: 'Title', icon: Icons.title_rounded),
          const SizedBox(height: 10),
          AppField(controller: _note, label: 'Short note (optional)', icon: Icons.notes_rounded),
          const SizedBox(height: 10),
          GhostButton(label: 'Opens ${quizWhen(_opens.toIso8601String())}', icon: Icons.event_available_rounded, onPressed: () async {
            final v = await _pick(_opens);
            if (v != null && mounted) setState(() => _opens = v);
          }),
          const SizedBox(height: 8),
          GhostButton(label: 'Closes ${quizWhen(_closes.toIso8601String())}', icon: Icons.event_busy_rounded, onPressed: () async {
            final v = await _pick(_closes);
            if (v != null && mounted) setState(() => _closes = v);
          }),
          const SizedBox(height: 10),
          AppField(controller: _minutes, label: 'Time limit (minutes)', icon: Icons.timer_outlined, keyboard: TextInputType.number),
          const SizedBox(height: 10),
          AppField(controller: _points, label: 'Points per right answer', icon: Icons.emoji_events_outlined, keyboard: TextInputType.number),
          SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Show on the website and app'), value: _published, onChanged: (v) => setState(() => _published = v)),
          for (var i = 0; i < _questions.length; i++)
            Padding(
              key: ObjectKey(_questions[i]),
              padding: const EdgeInsets.only(bottom: 12),
              child: GlassCard(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Row(children: [
                    Expanded(child: Text('Question ${i + 1}', style: bodyStyle(context, weight: FontWeight.w700))),
                    if (_questions.length > 1) IconButton(tooltip: 'Remove question', icon: const Icon(Icons.close_rounded), onPressed: () => setState(() => _removed.add(_questions.removeAt(i)))),
                  ]),
                  AppField(controller: _questions[i].text, label: 'Question', maxLines: 2),
                  for (var n = 0; n < _questions[i].boxes; n++)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Row(children: [
                        IconButton(
                          tooltip: 'Choice ${n + 1} is right',
                          icon: Icon(_questions[i].answer == n ? Icons.check_circle_rounded : Icons.circle_outlined, color: _questions[i].answer == n ? p.accent : p.muted),
                          onPressed: () => setState(() => _questions[i].answer = n),
                        ),
                        Expanded(child: AppField(controller: _questions[i].options[n], label: 'Choice ${n + 1}')),
                      ]),
                    ),
                ]),
              ),
            ),
          if (_questions.length < 30) GhostButton(label: 'Add question', icon: Icons.add_rounded, onPressed: () => setState(() => _questions.add(_Question()))),
          const SizedBox(height: 12),
          GradientButton(label: 'Save', icon: Icons.save_rounded, loading: _busy, onPressed: _save),
        ],
      ),
    );
  }
}
