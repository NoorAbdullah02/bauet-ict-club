import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/theme.dart';
import '../core/utils.dart';
import '../data/api.dart';
import '../state/app_state.dart';
import '../widgets/common.dart';
import '../widgets/form_widgets.dart';

/// "2026-12-23 18:00" in Bangladesh time.
String quizWhen(Object? iso) {
  final t = DateTime.tryParse('$iso');
  if (t == null) return '';
  return t.toUtc().add(const Duration(hours: 6)).toIso8601String().substring(0, 16).replaceFirst('T', ' ');
}

/// "6 days", "3 hours", "12 minutes": how long until [iso].
String quizUntil(Object? iso, [DateTime? now]) {
  final t = DateTime.tryParse('$iso');
  if (t == null) return '';
  var m = t.difference(now ?? DateTime.now()).inMinutes;
  if (m < 1) m = 1;
  final n = m >= 2880 ? (m / 1440).round() : m >= 120 ? (m / 60).round() : m;
  final unit = m >= 2880 ? 'day' : m >= 120 ? 'hour' : 'minute';
  return '$n $unit${n == 1 ? '' : 's'}';
}

/// Weekly quiz: confirm your e-mail with a code, play once, earn leaderboard points.
class QuizScreen extends StatefulWidget {
  const QuizScreen({super.key});

  @override
  State<QuizScreen> createState() => _QuizScreenState();
}

class _QuizScreenState extends State<QuizScreen> {
  static String _player = ''; // kept while the app runs, so one code covers several quizzes
  late final AppState _state = context.read<AppState>();
  final _email = TextEditingController();
  final _code = TextEditingController();
  List<Map<String, dynamic>>? _quizzes;
  String? _error;
  bool _sent = false;
  bool _busy = false;

  Map<String, dynamic>? _quiz; // the quiz on screen
  Map<String, dynamic>? _sheet; // being played
  Map<String, dynamic>? _result;
  Map<String, dynamic>? _review;
  List<int?> _answers = [];
  DateTime _end = DateTime.now();
  Timer? _timer;
  int _left = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _email.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final d = await _state.api.quizzes();
      if (mounted) setState(() => _quizzes = d);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  /// Runs one request with the busy flag, showing what went wrong.
  Future<void> _try(Future<void> Function() job) async {
    setState(() => _busy = true);
    try {
      await job();
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.status == 401) _player = '';
      showSnack(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _signIn() => _try(() async {
        if (!_sent) {
          await _state.api.cardOtpRequest(_email.text.trim(), null);
          if (!mounted) return;
          setState(() => _sent = true);
          showSnack(context, 'If you are a member, a code is on its way.');
        } else {
          _player = await _state.api.quizSignIn(_email.text.trim(), _code.text.trim());
          _code.clear();
          if (mounted) setState(() => _sent = false);
        }
      });

  Future<bool> _confirm(String text) async =>
      await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(content: Text(text), actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Not yet')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Yes')),
        ]),
      ) ??
      false;

  Future<void> _open(Map<String, dynamic> quiz) async {
    if (_player.isEmpty) return showSnack(context, 'Confirm your e-mail first.', error: true);
    final id = (quiz['id'] as num).toInt();
    if (quiz['state'] == 'open' && !await _confirm('${quiz['count']} questions, ${quiz['minutes']} minutes. The clock starts now and you get one try. Start?')) return;
    if (!mounted) return;
    await _try(() async {
      if (quiz['state'] == 'closed') {
        final d = await _state.api.quizReview(id, _player);
        if (mounted) setState(() {_quiz = quiz; _review = d;});
        return;
      }
      final d = await _state.api.quizStart(id, _player);
      if (!mounted) return;
      if (d['done'] == true) return setState(() {_quiz = quiz; _result = d;});
      final secs = (d['seconds_left'] as num).toInt();
      setState(() {
        _quiz = quiz;
        _sheet = d;
        _answers = List<int?>.filled((d['questions'] as List).length, null);
        _left = secs;
        _end = DateTime.now().add(Duration(seconds: secs));
      });
      _timer?.cancel();
      _timer = Timer.periodic(const Duration(seconds: 1), (t) {
        final left = _end.difference(DateTime.now()).inSeconds;
        setState(() => _left = left < 0 ? 0 : left);
        if (left <= 0) {
          t.cancel();
          _send();
        }
      });
    });
  }

  Future<void> _send() async {
    if (_busy || _sheet == null) return;
    await _try(() async {
      final d = await _state.api.quizSubmit((_quiz!['id'] as num).toInt(), _player, _answers);
      _timer?.cancel();
      if (mounted) setState(() {_sheet = null; _result = d;});
    });
  }

  void _back() {
    _timer?.cancel();
    setState(() {_quiz = null; _sheet = null; _result = null; _review = null;});
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final quiz = _quiz;
    return PopScope(
      canPop: quiz == null,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (_sheet != null && !await _confirm('Leave the quiz? The clock keeps running.')) return;
        if (mounted) _back();
      },
      child: RefreshIndicator(
        onRefresh: () async {
          if (quiz == null) await _load();
        },
        child: ListView(
          key: ValueKey('${quiz?['id']}-${_sheet != null}'),
          padding: kPagePadding,
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            SectionHeader(eyebrow: 'Points', title: quiz == null ? 'Weekly Quiz' : '${quiz['title']}', subtitle: quiz == null ? 'Test what you know, earn points and climb the leaderboard.' : null),
            const SizedBox(height: 14),
            if (_sheet != null) ..._playing(context) else if (_result != null) ..._resultView(context) else if (_review != null) ..._reviewView(context) else ..._list(context),
          ],
        ),
      ),
    );
  }

  List<Widget> _list(BuildContext context) {
    final p = context.pal;
    final quizzes = _quizzes;
    Widget step(IconData icon, String text) => Expanded(
          child: Column(children: [
            CircleAvatar(radius: 20, backgroundColor: p.accent.withValues(alpha: 0.12), child: Icon(icon, size: 20, color: p.accent)),
            const SizedBox(height: 6),
            Text(text, textAlign: TextAlign.center, style: bodyStyle(context, size: 12, color: p.muted)),
          ]),
        );
    return [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        step(Icons.mark_email_read_outlined, 'Confirm your e-mail'),
        step(Icons.timer_outlined, 'Beat the clock'),
        step(Icons.emoji_events_outlined, 'Climb the board'),
      ]),
      const SizedBox(height: 16),
      if (_player.isEmpty)
        GlassCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_sent ? 'Enter the 6-digit code sent to ${_email.text.trim()}.' : 'To play, confirm the e-mail you joined the club with.', style: bodyStyle(context, color: p.muted)),
            const SizedBox(height: 12),
            if (_sent)
              AppField(key: const ValueKey('code'), controller: _code, label: '6-digit code', icon: Icons.pin_outlined, keyboard: TextInputType.number, maxLength: 6)
            else
              AppField(key: const ValueKey('email'), controller: _email, label: 'E-mail', icon: Icons.mail_outline_rounded, keyboard: TextInputType.emailAddress),
            const SizedBox(height: 12),
            GradientButton(label: _sent ? 'Confirm' : 'Send code', icon: Icons.verified_user_outlined, loading: _busy, onPressed: _signIn),
            if (_sent) TextButton(onPressed: () => setState(() => _sent = false), child: const Text('Use another e-mail')),
          ]),
        )
      else
        Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () => setState(() => _player = ''), child: const Text('Sign out of quiz'))),
      const SizedBox(height: 14),
      if (_error != null)
        ErrorState(message: _error!, onRetry: _load)
      else if (quizzes == null)
        const ShimmerList(count: 3, height: 100)
      else if (quizzes.isEmpty)
        const EmptyState(icon: Icons.psychology_outlined, title: 'No quiz yet', message: 'Check back soon.')
      else
        for (final q in quizzes)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: GlassCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text('${q['title']}', style: bodyStyle(context, weight: FontWeight.w700, size: 16))),
                  Tag(q['state'] == 'open' ? 'Live now' : q['state'] == 'soon' ? 'Soon' : 'Closed', color: q['state'] == 'open' ? p.accent : p.muted),
                ]),
                const SizedBox(height: 6),
                Text('${q['count']} questions · ${q['minutes']} min · ${q['points_each']} points each', style: bodyStyle(context, size: 12.5, color: p.muted)),
                Text(q['state'] == 'soon' ? 'Opens in ${quizUntil(q['opens_at'])}' : q['state'] == 'open' ? 'Closes in ${quizUntil(q['closes_at'])}' : 'Closed ${quizWhen(q['closes_at'])}', style: bodyStyle(context, size: 12.5, color: p.muted)),
                if (q['state'] != 'soon') ...[
                  const SizedBox(height: 12),
                  q['state'] == 'open'
                      ? GradientButton(label: 'Play', icon: Icons.play_arrow_rounded, loading: _busy, onPressed: () => _open(q))
                      : GhostButton(label: 'See answers', icon: Icons.visibility_outlined, onPressed: () => _open(q)),
                ],
              ]),
            ),
          ),
    ];
  }

  List<Widget> _playing(BuildContext context) {
    final p = context.pal;
    final questions = (_sheet!['questions'] as List).cast<Map>();
    final done = _answers.where((a) => a != null).length;
    final color = _left <= 30 ? const Color(0xFFEF4444) : p.accent;
    return [
      GlassCard(
        padding: const EdgeInsets.all(14),
        child: Column(children: [
          Row(children: [
            Expanded(child: Text('$done/${questions.length} answered', style: bodyStyle(context, color: p.muted))),
            Icon(Icons.timer_outlined, size: 18, color: color),
            const SizedBox(width: 4),
            Text('${_left ~/ 60}:${(_left % 60).toString().padLeft(2, '0')}', style: monoStyle(context, size: 15, color: color, weight: FontWeight.w700)),
          ]),
          const SizedBox(height: 8),
          ClipRRect(borderRadius: BorderRadius.circular(99), child: LinearProgressIndicator(value: done / questions.length, minHeight: 6, color: p.accent, backgroundColor: p.alt)),
        ]),
      ),
      const SizedBox(height: 14),
      for (var i = 0; i < questions.length; i++)
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: GlassCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('${i + 1}. ${questions[i]['q']}', style: bodyStyle(context, weight: FontWeight.w700)),
              const SizedBox(height: 10),
              for (var n = 0; n < (questions[i]['options'] as List).length; n++)
                _Choice(letter: String.fromCharCode(65 + n), text: '${(questions[i]['options'] as List)[n]}', border: _answers[i] == n ? p.accent : p.alt, fill: _answers[i] == n ? p.accent.withValues(alpha: 0.12) : null, onTap: () => setState(() => _answers[i] = n)),
            ]),
          ),
        ),
      GradientButton(
        label: 'Send my answers',
        icon: Icons.send_rounded,
        loading: _busy,
        onPressed: () async {
          if (done == questions.length || await _confirm('Some questions are not answered. Send anyway?')) await _send();
        },
      ),
    ];
  }

  List<Widget> _resultView(BuildContext context) {
    final p = context.pal;
    final r = _result!;
    return [
      GlassCard(
        child: Column(children: [
          TweenAnimationBuilder<double>(
            tween: Tween(begin: 0, end: (r['total'] as num? ?? 0) == 0 ? 0 : (r['score'] as num) / (r['total'] as num)),
            duration: const Duration(milliseconds: 1100),
            curve: Curves.easeOut,
            builder: (context, v, _) => SizedBox(
              width: 140,
              height: 140,
              child: Stack(fit: StackFit.expand, children: [
                CircularProgressIndicator(value: v, strokeWidth: 11, strokeCap: StrokeCap.round, color: p.accent, backgroundColor: p.accent.withValues(alpha: 0.14)),
                Center(child: Text('${r['score']}/${r['total']}', style: displayStyle(context, 38, color: p.accent))),
              ]),
            ),
          ),
          const SizedBox(height: 14),
          Text(r['score'] == r['total'] ? 'Perfect score!' : (r['score'] as num) * 2 >= (r['total'] as num) ? 'Well done!' : 'Good try. There is another one next week.', textAlign: TextAlign.center, style: bodyStyle(context, weight: FontWeight.w700, size: 17)),
          const SizedBox(height: 8),
          Tag('+${r['points']} points', color: const Color(0xFFF59E0B), icon: Icons.emoji_events_rounded),
          const SizedBox(height: 8),
          if (r['late'] == true) Text('The answers arrived after the time limit, so they did not count.', textAlign: TextAlign.center, style: bodyStyle(context, color: const Color(0xFFEF4444))),
          Text('The right answers open after ${quizWhen(r['closes_at'])}.', textAlign: TextAlign.center, style: bodyStyle(context, size: 12.5, color: p.muted)),
          const SizedBox(height: 14),
          GradientButton(label: 'Leaderboard', icon: Icons.leaderboard_rounded, onPressed: () => context.push('/leaderboard')),
          const SizedBox(height: 8),
          GhostButton(label: 'All quizzes', onPressed: _back),
        ]),
      ),
    ];
  }

  List<Widget> _reviewView(BuildContext context) {
    final p = context.pal;
    final r = _review!;
    final questions = (r['questions'] as List).cast<Map>();
    final chosen = r['chosen'] is List ? r['chosen'] as List : const [];
    const good = Color(0xFF10B981), bad = Color(0xFFEF4444);
    return [
      Text(r['done'] == true ? 'Your score: ${r['score']}/${r['total']}' : 'You did not play this one.', textAlign: TextAlign.center, style: bodyStyle(context, color: p.muted)),
      const SizedBox(height: 12),
      for (var i = 0; i < questions.length; i++)
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: GlassCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('${i + 1}. ${questions[i]['q']}', style: bodyStyle(context, weight: FontWeight.w700)),
              const SizedBox(height: 10),
              for (var n = 0; n < (questions[i]['options'] as List).length; n++)
                () {
                  final right = questions[i]['answer'] == n;
                  final mine = i < chosen.length && chosen[i] == n;
                  return _Choice(
                    letter: right ? '✓' : mine ? '✗' : String.fromCharCode(65 + n),
                    text: '${(questions[i]['options'] as List)[n]}${mine ? '  (your answer)' : ''}',
                    border: right ? good : mine ? bad : p.alt,
                    fill: right ? good.withValues(alpha: 0.12) : mine ? bad.withValues(alpha: 0.12) : null,
                  );
                }(),
            ]),
          ),
        ),
      GhostButton(label: 'All quizzes', onPressed: _back),
    ];
  }
}

class _Choice extends StatelessWidget {
  const _Choice({required this.letter, required this.text, required this.border, this.fill, this.onTap});
  final String letter;
  final String text;
  final Color border;
  final Color? fill;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: fill, border: Border.all(color: border, width: 1.4), borderRadius: BorderRadius.circular(16)),
            child: Row(children: [
              SizedBox(width: 24, child: Text(letter, style: bodyStyle(context, weight: FontWeight.w700))),
              Expanded(child: Text(text, style: bodyStyle(context))),
            ]),
          ),
        ),
      );
}
