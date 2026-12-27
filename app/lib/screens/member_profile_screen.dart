import 'dart:io';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../core/config.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../data/api.dart';
import '../state/app_state.dart';
import '../widgets/common.dart';
import '../widgets/form_widgets.dart';
import 'event_detail_screen.dart';

/// A member's public profile: photo, post, points, awards and every certificate, with a link to the card.
/// The server only returns stats for the caller's own code, so nothing private leaks.
class MemberProfileScreen extends StatefulWidget {
  const MemberProfileScreen({super.key, required this.memberId, this.code});
  final String memberId;
  final String? code;

  @override
  State<MemberProfileScreen> createState() => _MemberProfileScreenState();
}

class _MemberProfileScreenState extends State<MemberProfileScreen> {
  late final AppState _state = context.read<AppState>();
  Map<String, dynamic>? _d;
  String? _error;
  bool _missing = false;
  String _proof = ''; // short-lived edit token from the e-mail code
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _error = null;
      _missing = false;
    });
    try {
      final d = await _state.api.memberCard(widget.memberId, c: widget.code);
      if (mounted) setState(() => _d = d);
    } on ApiException catch (e) {
      if (mounted) setState(() => e.status == 404 ? _missing = true : _error = e.message);
    }
  }

  String get _profileUrl => '${AppConfig.origin}/member/${widget.memberId}${widget.code != null ? '?c=${widget.code}' : ''}';

  String get _code => '${_d?['code'] ?? ''}';

  /// Changing a photo or a birth date needs a 6-digit code sent to the e-mail the member joined with.
  Future<bool> _ensureProof() async {
    if (_proof.isNotEmpty) return true;
    final email = TextEditingController();
    final digits = TextEditingController();
    var sent = false;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('Prove it is you'),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('We send a 6-digit code to the e-mail you joined the club with.', style: bodyStyle(ctx, size: 12.5, color: ctx.pal.muted)),
              const SizedBox(height: 12),
              TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'E-mail', border: OutlineInputBorder())),
              if (sent) ...[
                const SizedBox(height: 10),
                TextField(controller: digits, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: '6-digit code', border: OutlineInputBorder())),
              ],
              const SizedBox(height: 6),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  onPressed: () async {
                    try {
                      await _state.api.cardOtpRequest(email.text.trim(), _d?['member']?['id']);
                      setD(() => sent = true);
                      if (ctx.mounted) showSnack(ctx, 'Code sent. Check your e-mail.');
                    } on ApiException catch (e) {
                      if (ctx.mounted) showSnack(ctx, e.message, error: true);
                    }
                  },
                  child: Text(sent ? 'Send the code again' : 'Send the code'),
                ),
              ),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            if (sent)
              FilledButton(
                onPressed: () async {
                  try {
                    _proof = await _state.api.cardOtpVerify(email.text.trim(), digits.text.trim());
                    if (ctx.mounted) Navigator.pop(ctx, _proof.isNotEmpty);
                  } on ApiException catch (e) {
                    if (ctx.mounted) showSnack(ctx, e.message, error: true);
                  }
                },
                child: const Text('Confirm'),
              ),
          ],
        ),
      ),
    );
    email.dispose();
    digits.dispose();
    return ok == true && _proof.isNotEmpty;
  }

  Future<void> _changePhoto() async {
    if (!await _ensureProof()) return;
    final picked = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1200, maxHeight: 1200, imageQuality: 88);
    if (picked == null) return;
    setState(() => _busy = true);
    try {
      final name = picked.name.isEmpty ? 'photo.jpg' : picked.name;
      final mime = picked.mimeType ?? (name.toLowerCase().endsWith('.png') ? 'image/png' : name.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg');
      final url = await _state.api.uploadPhoto(picked.path, name, mime);
      await _state.api.setCardPhoto(widget.memberId, code: _code, proof: _proof, photoUrl: url);
      await _load();
      if (mounted) showSnack(context, 'Profile photo updated');
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    } on FileSystemException {
      if (mounted) showSnack(context, 'Could not read that picture', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// The member edits their own details. The proof comes first; the private fields (phone...) are only read after it.
  Future<void> _editProfile() async {
    if (!await _ensureProof() || !mounted) return;
    setState(() => _busy = true);
    Map<String, dynamic> profile;
    try {
      profile = await _state.api.cardProfile(widget.memberId, code: widget.code, proof: _proof);
    } on ApiException catch (e) {
      if (e.status == 403) _proof = ''; // the proof ran out: ask again next time
      if (mounted) showSnack(context, e.message, error: true);
      return;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) return;
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => _ProfileSheet(api: _state.api, id: widget.memberId, code: widget.code, proof: _proof, profile: profile),
    );
    if (saved == true) {
      await _load();
      if (mounted) showSnack(context, 'Profile saved');
    }
  }

  Future<void> _changeBirthdate() async {
    if (!await _ensureProof() || !mounted) return;
    final now = DateTime.now();
    final current = DateTime.tryParse('${_d?['member']?['birth_date'] ?? ''}') ?? DateTime(now.year - 18, now.month, now.day);
    final picked = await showDatePicker(
      context: context,
      initialDate: current,
      firstDate: DateTime(1960),
      lastDate: now,
      helpText: 'Your date of birth',
    );
    if (picked == null) return;
    final iso = '${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
    setState(() => _busy = true);
    try {
      await _state.api.setCardBirthdate(widget.memberId, code: _code, proof: _proof, date: iso);
      await _load();
      if (mounted) showSnack(context, 'Date of birth saved');
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.pal;
    final d = _d;
    final m = d?['member'] is Map ? Map<String, dynamic>.from(d!['member'] as Map) : null;
    final stats = d?['stats'] is Map ? Map<String, dynamic>.from(d!['stats'] as Map) : const <String, dynamic>{};
    final certs = stats['certificates'] is List ? (stats['certificates'] as List).whereType<Map>().toList() : const <Map>[];
    final awards = stats['awards'] is List ? (stats['awards'] as List).whereType<Map>().toList() : const <Map>[];
    final points = (stats['points'] is num) ? (stats['points'] as num).toInt() : 0;
    final events = (stats['eventsCount'] is num) ? (stats['eventsCount'] as num).toInt() : 0;
    final photo = AppConfig.portrait(m?['image_url']?.toString(), 480);

    return Scaffold(
      body: AuroraBackground(
        child: SafeArea(
          child: RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                const PageTopBar(title: 'Member profile', fallback: '/team'),
                const SizedBox(height: 12),
                if (_missing)
                  const EmptyState(icon: Icons.person_off_rounded, title: 'Member not found', message: 'This profile link is not valid any more.')
                else if (_error != null)
                  ErrorState(message: _error!, onRetry: _load)
                else if (m == null)
                  const ShimmerList(count: 3, height: 110)
                else ...[
                  GlassCard(
                    padding: const EdgeInsets.all(18),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Container(
                          width: 84,
                          height: 84,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            border: Border.all(color: p.accent.withValues(alpha: 0.35), width: 3),
                            color: p.alt,
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: photo.isEmpty
                              ? Center(child: Text('${m['name'] ?? '?'}'.characters.first, style: displayStyle(context, 30, color: p.accent)))
                              : Image.network(photo, fit: BoxFit.cover, errorBuilder: (_, __, ___) => Icon(Icons.person_rounded, color: p.muted, size: 34)),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Row(children: [
                              Flexible(child: Text('${m['name'] ?? ''}', style: displayStyle(context, 22), maxLines: 2, overflow: TextOverflow.ellipsis)),
                              if (d?['verified'] == true) ...[
                                const SizedBox(width: 6),
                                const Icon(Icons.verified_rounded, size: 18, color: Color(0xFF10B981)),
                              ],
                            ]),
                            const SizedBox(height: 2),
                            Text('${m['position'] ?? 'Member'}', style: bodyStyle(context, size: 13.5, weight: FontWeight.w700, color: p.accent)),
                            const SizedBox(height: 4),
                            Text(
                              [m['department'], m['batch'] != null ? '${m['batch']} batch' : null, m['session']].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                              style: bodyStyle(context, size: 12, color: p.muted),
                            ),
                          ]),
                        ),
                      ]),
                      if ('${m['bio'] ?? ''}'.isNotEmpty) ...[
                        const SizedBox(height: 12),
                        Text('${m['bio']}', style: bodyStyle(context, size: 12.5, color: p.muted)),
                      ],
                      const SizedBox(height: 14),
                      Row(children: [
                        Expanded(
                          child: _stat(context, '$points', 'XP points', Icons.bolt_rounded, p.accent),
                        ),
                        const SizedBox(width: 8),
                        Expanded(child: _stat(context, '$events', 'Events attended', Icons.event_available_rounded, p.tech)),
                        const SizedBox(width: 8),
                        Expanded(child: _stat(context, '${certs.length}', 'Certificates', Icons.workspace_premium_rounded, p.third)),
                      ]),
                      const SizedBox(height: 14),
                      Row(children: [
                        Expanded(
                          child: FilledButton.icon(
                            onPressed: () => context.push('/card/${m['id']}${widget.code != null ? '?c=${widget.code}' : ''}'),
                            icon: const Icon(Icons.badge_rounded, size: 16),
                            label: const Text('Membership card'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () => Share.share('${m['name']} | BAUET ICT Club\n$_profileUrl', subject: '${m['name']} | BAUET ICT Club'),
                            icon: const Icon(Icons.share_rounded, size: 16),
                            label: const Text('Share profile'),
                          ),
                        ),
                      ]),
                      const SizedBox(height: 2),
                      Wrap(spacing: 4, children: [
                        if (_busy)
                          const Padding(padding: EdgeInsets.only(left: 8, top: 12), child: SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))),
                        if (!'${m['id']}'.startsWith('a'))
                          TextButton.icon(
                            onPressed: _busy ? null : _editProfile,
                            icon: const Icon(Icons.edit_outlined, size: 15),
                            label: const Text('Edit profile', style: TextStyle(fontSize: 12.5)),
                          ),
                        TextButton.icon(
                          onPressed: _busy ? null : _changePhoto,
                          icon: const Icon(Icons.photo_camera_rounded, size: 15),
                          label: const Text('Change photo', style: TextStyle(fontSize: 12.5)),
                        ),
                        TextButton.icon(
                          onPressed: _busy ? null : _changeBirthdate,
                          icon: const Icon(Icons.cake_rounded, size: 15),
                          label: Text(
                            '${m['birth_date'] ?? ''}'.isEmpty ? 'Add birth date' : 'Born ${m['birth_date']}',
                            style: const TextStyle(fontSize: 12.5),
                          ),
                        ),
                      ]),
                    ]),
                  ),
                  const SizedBox(height: 18),
                  _JourneyCard(journey: memberJourney(points: points, events: events)),
                  if (awards.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    Text('Points earned', style: monoStyle(context, size: 11, color: p.tech)),
                    const SizedBox(height: 8),
                    GlassCard(
                      padding: EdgeInsets.zero,
                      child: Column(children: [
                        for (final (i, a) in awards.indexed) ...[
                          if (i > 0) Divider(height: 1, color: p.line),
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                            child: Row(children: [
                              Expanded(child: Text('${a['reason'] ?? ''}', style: bodyStyle(context, size: 13))),
                              Text('+${a['points'] ?? 0}', style: monoStyle(context, size: 12, color: p.accent)),
                            ]),
                          ),
                        ],
                      ]),
                    ),
                  ],
                  const SizedBox(height: 18),
                  Text('Certificates', style: monoStyle(context, size: 11, color: p.tech)),
                  const SizedBox(height: 8),
                  if (certs.isEmpty)
                    GlassCard(child: Text('No certificates published yet.', style: bodyStyle(context, size: 13, color: p.muted)))
                  else
                    GlassCard(
                      padding: EdgeInsets.zero,
                      child: Column(children: [
                        for (final (i, c) in certs.indexed) ...[
                          if (i > 0) Divider(height: 1, color: p.line),
                          ListTile(
                            onTap: () => context.push('/verify/${Uri.encodeComponent('${c['code']}')}'),
                            leading: Icon(Icons.workspace_premium_rounded, color: p.third),
                            title: Text('${c['event'] ?? 'Certificate'}', style: bodyStyle(context, size: 13.5, weight: FontWeight.w700)),
                            subtitle: Text('${c['date'] ?? ''}'.split('T').first, style: bodyStyle(context, size: 11.5, color: p.muted)),
                            trailing: const Icon(Icons.chevron_right_rounded, size: 18),
                          ),
                        ],
                      ]),
                    ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _stat(BuildContext context, String value, String label, IconData icon, Color color) {
    final p = context.pal;
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
      decoration: BoxDecoration(color: p.alt, borderRadius: BorderRadius.circular(14)),
      child: Column(children: [
        Icon(icon, size: 17, color: color),
        const SizedBox(height: 4),
        Text(value, style: displayStyle(context, 20)),
        Text(label, textAlign: TextAlign.center, style: monoStyle(context, size: 8.5, color: p.muted)),
      ]),
    );
  }
}


/// Bottom sheet: a verified member edits their own details. E-mail and student ID are not here: they identify the person.
class _ProfileSheet extends StatefulWidget {
  const _ProfileSheet({required this.api, required this.id, required this.code, required this.proof, required this.profile});
  final Api api;
  final String id;
  final String? code;
  final String proof;
  final Map<String, dynamic> profile;

  @override
  State<_ProfileSheet> createState() => _ProfileSheetState();
}

class _ProfileSheetState extends State<_ProfileSheet> {
  Map<String, dynamic> get _p => widget.profile;
  late final _name = TextEditingController(text: '${_p['name'] ?? ''}');
  late final _phone = TextEditingController(text: '${_p['phone'] ?? ''}');
  late final _batch = TextEditingController(text: '${_p['batch'] ?? ''}');
  late final _bio = TextEditingController(text: '${_p['bio'] ?? ''}');
  late final _li = TextEditingController(text: '${_p['social_li'] ?? ''}');
  late final _gh = TextEditingController(text: '${_p['social_gh'] ?? ''}');
  late final _fb = TextEditingController(text: '${_p['social_fb'] ?? ''}');
  late String _dept = '${_p['department'] ?? ''}';
  late String _gender = '${_p['gender'] ?? ''}';
  late final Set<String> _interests = {for (final i in (_p['interests'] is List ? _p['interests'] as List : const [])) '$i'};
  Map<String, String> _errors = {};
  bool _saving = false;

  bool get _hasReg => _p['has_registration'] == true;
  bool get _general => _p['type'] == 'general';

  @override
  void dispose() {
    for (final c in [_name, _phone, _batch, _bio, _li, _gh, _fb]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() {
      _saving = true;
      _errors = {};
    });
    try {
      await widget.api.saveCardProfile(widget.id, code: widget.code, proof: widget.proof, body: {
        'name': _name.text.trim(),
        'department': _dept,
        'batch': _batch.text.trim(),
        'social_li': _li.text.trim(),
        'social_gh': _gh.text.trim(),
        'social_fb': _fb.text.trim(),
        if (_hasReg) ...{'phone': _phone.text.trim(), 'gender': _gender, 'bio': _bio.text.trim()},
        if (_general) 'interests': _interests.toList(),
      });
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _errors = e.fields);
      showSnack(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.pal;
    final depts = kDepartments.contains(_dept) || _dept.isEmpty ? kDepartments : [_dept, ...kDepartments];
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(22, 0, 22, MediaQuery.of(context).viewInsets.bottom + 24),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Edit your profile', style: displayStyle(context, 26)),
        const SizedBox(height: 4),
        Text('Your e-mail and student ID can only be changed by the club.', style: bodyStyle(context, color: p.muted, size: 13.5)),
        const SizedBox(height: 16),
        AppField(controller: _name, label: 'Full name', error: _errors['name'], icon: Icons.person_outline_rounded, maxLength: 100),
        PickerField(label: 'Department', value: _dept, options: depts, error: _errors['department'], icon: Icons.apartment_rounded, onChanged: (v) => setState(() => _dept = v)),
        const SizedBox(height: 14),
        AppField(controller: _batch, label: 'Batch', error: _errors['batch'], icon: Icons.school_outlined, keyboard: TextInputType.number, maxLength: 3),
        if (_hasReg) ...[
          AppField(controller: _phone, label: 'Phone', error: _errors['phone'], icon: Icons.call_outlined, keyboard: TextInputType.phone, maxLength: 20),
          PickerField(label: 'Gender', value: _gender, options: const ['Male', 'Female', 'Other'], error: _errors['gender'], icon: Icons.wc_rounded, onChanged: (v) => setState(() => _gender = v)),
          const SizedBox(height: 14),
          AppField(controller: _bio, label: 'About you', error: _errors['bio'], icon: Icons.sticky_note_2_outlined, maxLines: 3, maxLength: 600),
        ],
        if (_general) ...[
          Text('INTERESTS · ${_interests.length}/8', style: monoStyle(context, size: 10.5, color: p.tech)),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final i in kInterests)
              PillChip(label: i, selected: _interests.contains(i), color: p.third, onTap: () => setState(() {
                    if (!_interests.remove(i) && _interests.length < 8) _interests.add(i);
                  })),
          ]),
          if (_errors['interests'] != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_errors['interests']!, style: bodyStyle(context, size: 12.5, color: const Color(0xFFEF4444)))),
          const SizedBox(height: 14),
        ],
        AppField(controller: _li, label: 'LinkedIn link', error: _errors['social_li'], icon: Icons.link_rounded, keyboard: TextInputType.url, maxLength: 200),
        AppField(controller: _gh, label: 'GitHub link', error: _errors['social_gh'], icon: Icons.link_rounded, keyboard: TextInputType.url, maxLength: 200),
        AppField(controller: _fb, label: 'Facebook link', error: _errors['social_fb'], icon: Icons.link_rounded, keyboard: TextInputType.url, maxLength: 200),
        const SizedBox(height: 12),
        GradientButton(label: _saving ? 'Saving...' : 'Save', icon: Icons.check_rounded, onPressed: _saving ? null : _save),
      ]),
    );
  }
}


/// Level ring and milestones, from real points and events only (same rules as the website).
class _JourneyCard extends StatelessWidget {
  const _JourneyCard({required this.journey});
  final Journey journey;

  @override
  Widget build(BuildContext context) {
    final p = context.pal;
    final j = journey;
    final next = j.next;
    return GlassCard(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Semantics(
            label: 'Level ${j.level}, ${(j.fraction * 100).round()} percent to the next level',
            child: SizedBox(
              width: 96,
              height: 96,
              child: TweenAnimationBuilder<double>(
                tween: Tween(begin: 0, end: j.fraction),
                duration: const Duration(milliseconds: 900),
                curve: Curves.easeOutCubic,
                builder: (_, v, __) => Stack(alignment: Alignment.center, children: [
                  SizedBox.expand(child: CircularProgressIndicator(value: 1, strokeWidth: 8, color: p.line)),
                  SizedBox.expand(child: CircularProgressIndicator(value: v, strokeWidth: 8, strokeCap: StrokeCap.round, color: p.accent)),
                  Column(mainAxisSize: MainAxisSize.min, children: [
                    Text('LEVEL', style: monoStyle(context, size: 8.5, color: p.muted)),
                    Text('${j.level}', style: displayStyle(context, 30)),
                  ]),
                ]),
              ),
            ),
          ),
          const SizedBox(width: 16),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${j.toNext} XP to level ${j.level + 1}', style: bodyStyle(context, size: 14, weight: FontWeight.w700)),
              const SizedBox(height: 6),
              if (next != null) ...[
                Text('Next: ${next.icon} ${next.name}', style: bodyStyle(context, size: 12.5, color: p.muted)),
                const SizedBox(height: 6),
                ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: LinearProgressIndicator(value: next.fraction, minHeight: 7, color: p.tech, backgroundColor: p.line),
                ),
                const SizedBox(height: 4),
                Text('${next.have}/${next.need} ${next.ofEvents ? 'events' : 'XP'}', style: monoStyle(context, size: 10, color: p.muted)),
              ] else
                Text('Every milestone earned. Legend!', style: bodyStyle(context, size: 12.5, color: const Color(0xFF10B981), weight: FontWeight.w700)),
            ]),
          ),
        ]),
        const SizedBox(height: 14),
        Row(children: [
          for (final m in j.milestones)
            Expanded(
              child: Opacity(
                opacity: m.earned ? 1 : 0.4,
                child: Container(
                  margin: const EdgeInsets.symmetric(horizontal: 3),
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  decoration: BoxDecoration(
                    color: m.earned ? const Color(0xFFFBBF24).withValues(alpha: 0.14) : p.alt,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: m.earned ? const Color(0xFFFBBF24).withValues(alpha: 0.5) : p.line),
                  ),
                  child: Column(children: [
                    Text(m.icon, style: const TextStyle(fontSize: 20)),
                    const SizedBox(height: 2),
                    Text(m.name, textAlign: TextAlign.center, maxLines: 2, style: bodyStyle(context, size: 9, weight: FontWeight.w700)),
                  ]),
                ),
              ),
            ),
        ]),
      ]),
    );
  }
}
