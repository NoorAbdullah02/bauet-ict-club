import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../core/config.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.status, this.fields = const {}, this.twoFactor = false, this.needsConfirm = false});
  final String message;
  final int? status;
  final Map<String, String> fields;
  final bool twoFactor; // the server said: this account uses two-step sign-in
  final bool needsConfirm; // the server wants one explicit confirmation (an early committee handover, not a name clash)

  /// True when the server wants the 6-digit authenticator code (or a backup code) to finish signing in.
  bool get needsCode => twoFactor || (status == 401 && message.toLowerCase().contains('code'));

  @override
  String toString() => message;
}

/// Thin wrapper around Dio for the club's Express API.
class Api {
  Api()
      : _dio = Dio(BaseOptions(
          baseUrl: AppConfig.baseUrl,
          connectTimeout: const Duration(seconds: 45), // the free server can need up to a minute to wake up
          receiveTimeout: const Duration(seconds: 60),
          sendTimeout: const Duration(seconds: 45),
          headers: {'Accept': 'application/json'},
        ));

  final Dio _dio;
  String? token;

  Options? get _auth => token == null ? null : Options(headers: {'Authorization': 'Bearer $token'});

  ApiException _wrap(DioException e) {
    final data = e.response?.data;
    if (data is Map) {
      final fields = <String, String>{};
      if (data['fields'] is Map) {
        (data['fields'] as Map).forEach((k, v) => fields[k.toString()] = v.toString());
      }
      return ApiException(
        (data['error'] ?? data['message'] ?? 'Request failed').toString(),
        status: e.response?.statusCode,
        fields: fields,
        twoFactor: data['twoFactor'] == true,
        needsConfirm: data['needs_confirm'] == true,
      );
    }
    // an answer that is not JSON (for example Render's page while the server restarts)
    final code = e.response?.statusCode;
    if (code != null) {
      if (code == 429) return ApiException('Too many tries from this network. Please wait a few minutes and try again.', status: code);
      if (code >= 500) return ApiException('The server is busy or restarting. Please try again in a minute.', status: code);
    }
    switch (e.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.connectionError:
        return ApiException('Cannot reach the server (${AppConfig.origin}). Check your internet, then try again in a minute: the server may be waking up.');
      default:
        return ApiException(e.message ?? 'Something went wrong', status: e.response?.statusCode);
    }
  }

  Future<dynamic> _send(Future<Response<dynamic>> Function() call) async {
    try {
      final r = await call();
      return r.data;
    } on DioException catch (e) {
      throw _wrap(e);
    }
  }

  // ---- public reads ----
  /// [fresh] bypasses the server's 30s public list cache (admin screens, pull-to-refresh).
  Future<List<Map<String, dynamic>>> list(String table, {bool fresh = false}) async {
    final data = await _send(() => _dio.get(
          '/$table',
          queryParameters: fresh ? {'_': DateTime.now().millisecondsSinceEpoch} : null,
          options: fresh
              ? Options(headers: {'Cache-Control': 'no-cache', 'Pragma': 'no-cache', if (token != null) 'Authorization': 'Bearer $token'})
              : _auth,
        ));
    if (data is! List) return [];
    return data.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  /// The whole public site in ONE request (events, notices, members, gallery, awards, projects, FAQs, sponsors, advisors, settings).
  /// Ten separate requests were slow on a sleeping free server; the website already uses this endpoint.
  Future<Map<String, dynamic>> bootstrap({bool fresh = false}) async {
    final data = await _send(() => _dio.get(
          '/bootstrap',
          queryParameters: fresh ? {'_': DateTime.now().millisecondsSinceEpoch} : null,
          options: fresh
              ? Options(headers: {'Cache-Control': 'no-cache', 'Pragma': 'no-cache', if (token != null) 'Authorization': 'Bearer $token'})
              : _auth,
        ));
    return data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{};
  }

  Future<Map<String, dynamic>> settings({bool fresh = false}) async {
    final data = await _send(() => _dio.get(
          '/settings',
          queryParameters: fresh ? {'_': DateTime.now().millisecondsSinceEpoch} : null,
          options: fresh ? Options(headers: {'Cache-Control': 'no-cache'}) : null,
        ));
    return data is Map ? Map<String, dynamic>.from(data) : {};
  }

  // ---- public writes ----
  Future<void> sendMessage(Map<String, dynamic> body) => _send(() => _dio.post('/messages', data: body));

  Future<String> chat(String message, List<Map<String, String>> history) async {
    final data = await _send(() => _dio.post('/chat', data: {'message': message, 'history': history}));
    return data is Map ? (data['reply'] ?? '').toString() : '';
  }

  Future<String> uploadPhoto(String path, String filename, String mime) async {
    final form = FormData.fromMap({
      'photo': await MultipartFile.fromFile(path, filename: filename, contentType: DioMediaType.parse(mime)),
    });
    final data = await _send(() => _dio.post('/registrations/photo', data: form));
    final url = data is Map ? (data['url'] ?? '').toString() : '';
    if (url.isEmpty) throw ApiException('Photo upload failed');
    return url;
  }

  /// Admin picture upload (any section). `kind` is avatar, cover or logo and picks the server-side crop.
  Future<String> uploadAdminImage(String path, String filename, String mime, {String kind = 'cover'}) async {
    final form = FormData.fromMap({
      'image': await MultipartFile.fromFile(path, filename: filename, contentType: DioMediaType.parse(mime)),
    });
    final data = await _send(() => _dio.post('/upload', queryParameters: {'kind': kind}, data: form, options: _auth));
    final url = data is Map ? (data['url'] ?? '').toString() : '';
    if (url.isEmpty) throw ApiException('Image upload failed');
    return url;
  }

  /// Email the applications export (PDF or Word) to the admin address, or to `to`. Body: format, type, status, q, ids, to.
  Future<Map<String, dynamic>> emailApplicationsExport(Map<String, dynamic> body) async {
    final data = await _send(() => _dio.post('/registrations/export/email', data: body, options: _auth));
    return data is Map ? Map<String, dynamic>.from(data) : {};
  }

  /// Connection status for admin Settings: path is email/status, chat/status or upload/status.
  /// The shared data version: it changes when an admin saves anything, on this device or any other.
  Future<int> dataVersion() async {
    final data = await _send(() => _dio.get('/version', queryParameters: {'_': DateTime.now().millisecondsSinceEpoch}));
    final v = data is Map ? data['v'] : null;
    return v is num ? v.toInt() : 0;
  }

  Future<Map<String, dynamic>> serviceStatus(String path) async {
    final data = await _send(() => _dio.get('/$path', options: _auth));
    return data is Map ? Map<String, dynamic>.from(data) : {};
  }

  /// Newsletter signup. Throws ApiException (400 invalid email, 429 rate limited).
  Future<void> subscribe(String email) => _send(() => _dio.post('/subscribers', data: {'email': email}));

  Future<void> submitRegistration(Map<String, dynamic> body) => _send(() => _dio.post('/registrations', data: body));

  /// The newest published app build, from a small file on the website.
  Future<Map<String, dynamic>> latestVersion() async {
    final r = await _dio.get('${AppConfig.origin}/downloads/version.json', queryParameters: {'_': DateTime.now().millisecondsSinceEpoch});
    final d = r.data;
    return d is Map ? Map<String, dynamic>.from(d) : <String, dynamic>{};
  }

  // ---- phone notifications ----
  Future<void> registerPush(String token, String lang, [List<String>? topics]) => _send(() => _dio.post('/push/register', data: {'token': token, 'platform': 'android', 'lang': lang, if (topics != null) 'topics': topics}));

  Future<void> unregisterPush(String token) => _send(() => _dio.post('/push/unregister', data: {'token': token}));

  // ---- admin ----
  /// For the "Test connection" button on the sign-in screen: asks /health and says what happened, in plain words. Never throws.
  Future<String> diagnose() async {
    final sw = Stopwatch()..start();
    try {
      final r = await _dio.get('/health', options: Options(receiveTimeout: const Duration(seconds: 75), sendTimeout: const Duration(seconds: 75), validateStatus: (s) => s != null));
      final ms = sw.elapsedMilliseconds;
      final d = r.data;
      if (r.statusCode == 200 && d is Map && d['ok'] == true) {
        return 'Server is working ($ms ms). Database: ${d['db'] == true ? 'ok' : 'not connected'}. ${ms > 8000 ? 'It was asleep and has just woken up, so try signing in now.' : 'Sign-in problems are then about the user name, the password or the two-step code.'}';
      }
      return 'The server answered with code ${r.statusCode} ($ms ms). It may be restarting: try again in a minute.';
    } on DioException catch (e) {
      final ms = sw.elapsedMilliseconds;
      switch (e.type) {
        case DioExceptionType.connectionTimeout:
        case DioExceptionType.receiveTimeout:
        case DioExceptionType.sendTimeout:
          return 'No answer after ${ms ~/ 1000} seconds. The server may be waking up (free plan): wait a minute and test again.';
        case DioExceptionType.connectionError:
          return 'This phone cannot reach the server. Check mobile data or Wi-Fi, turn off any VPN or data saver, and try again. (${e.error ?? 'connection error'})';
        default:
          return 'Test failed: ${e.message ?? e.type.name}';
      }
    } catch (e) {
      return 'Test failed: $e';
    }
  }

  /// Wakes the server up (the free plan sleeps after a quiet period) and says whether it answered. Never throws.
  Future<bool> wake({Duration wait = const Duration(seconds: 75)}) async {
    try {
      final r = await _dio.get('/health', options: Options(receiveTimeout: wait, sendTimeout: wait, validateStatus: (s) => s != null && s < 500));
      return r.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  /// How many admin accounts can still be made (at most 3 exist). 0 means sign-up is closed.
  Future<int> signupLeft() async {
    try {
      final d = await _send(() => _dio.get('/auth/signup/status'));
      return d is Map && d['open'] == true ? (d['left'] as num).toInt() : 0;
    } catch (_) {
      return 0;
    }
  }

  /// Step 1 of sign-up: the server checks the details and e-mails a 6-digit code.
  Future<String> signupStart(String username, String email, String password) async {
    final d = await _send(() => _dio.post('/auth/signup/start', data: {'username': username, 'email': email, 'password': password}));
    return d is Map && d['message'] != null ? d['message'].toString() : 'We sent a code to your e-mail.';
  }

  /// Step 2: the code from the e-mail creates the account.
  Future<void> signupVerify(String email, String code) async {
    await _send(() => _dio.post('/auth/signup/verify', data: {'email': email, 'code': code}));
  }

  /// Asks the server to e-mail a one-time password-reset link to the address on that account (username or e-mail accepted).
  /// The answer is the same whether the account exists or not.
  Future<String> forgotPassword(String usernameOrEmail) async {
    final data = await _send(() => _dio.post('/auth/forgot', data: {'username': usernameOrEmail}));
    return data is Map && data['message'] != null ? data['message'].toString() : 'A reset link was sent to the e-mail address on that account.';
  }

  Future<Map<String, dynamic>> login(String username, String password, {String? code}) async {
    Future<dynamic> post() => _send(() => _dio.post('/auth/login', data: {'username': username, 'password': password, if (code != null && code.isNotEmpty) 'code': code}));
    dynamic data;
    try {
      data = await post();
    } on ApiException catch (e) {
      // no answer at all: the server was probably asleep. Wake it up and try once more.
      if (e.status == null && e.message.startsWith('Cannot reach')) {
        await wake();
        data = await post();
      } else {
        rethrow;
      }
    }
    return data is Map ? Map<String, dynamic>.from(data) : {};
  }

  /// Same as create, but returns the new row (its id is needed to carry on, for example to its sign-up form).
  Future<Map<String, dynamic>> createReturning(String table, Map<String, dynamic> body) async => _map(await _send(() => _dio.post('/$table', data: body, options: _auth)));

  Future<void> create(String table, Map<String, dynamic> body) => _send(() => _dio.post('/$table', data: body, options: _auth));

  Future<void> update(String table, int id, Map<String, dynamic> body) =>
      _send(() => _dio.put('/$table/$id', data: body, options: _auth));

  Future<void> remove(String table, int id) => _send(() => _dio.delete('/$table/$id', options: _auth));

  Future<void> setRegistrationStatus(int id, String status) =>
      _send(() => _dio.patch('/registrations/$id/status', data: {'status': status}, options: _auth));

  Future<void> setRegistrationPost(int id, String post) =>
      _send(() => _dio.patch('/registrations/$id/post', data: {'post': post}, options: _auth));

  Future<void> selectRegistration(int id, String session, String position, int order) => _send(() => _dio.post(
        '/registrations/$id/select',
        data: {'session': session, 'position': position, 'display_order': order},
        options: _auth,
      ));

  /// An admin corrects an applicant's own details (the server also updates the Team member and the card photo).
  Future<void> updateRegistration(int id, Map<String, dynamic> body) =>
      _send(() => _dio.patch('/registrations/$id', data: body, options: _auth));

  Future<void> deleteRegistration(int id) => _send(() => _dio.delete('/registrations/$id', options: _auth));

  // ---- trash ----
  Future<Map<String, dynamic>> trash() async {
    final data = await _send(() => _dio.get('/trash', queryParameters: {'_': DateTime.now().millisecondsSinceEpoch}, options: Options(headers: {'Cache-Control': 'no-cache', if (token != null) 'Authorization': 'Bearer $token'})));
    return data is Map ? Map<String, dynamic>.from(data) : {};
  }

  Future<void> restoreTrash(String type, int id) => _send(() => _dio.post('/trash/$type/$id/restore', options: _auth));

  Future<void> purgeTrash(String type, int id) => _send(() => _dio.delete('/trash/$type/$id', options: _auth));

  Future<void> emptyTrash() => _send(() => _dio.delete('/trash', options: _auth));

  // ---- committees ----
  Future<List<Map<String, dynamic>>> committees() async {
    final data = await _send(() => _dio.get('/committees', queryParameters: {'_': DateTime.now().millisecondsSinceEpoch}, options: Options(headers: {'Cache-Control': 'no-cache', if (token != null) 'Authorization': 'Bearer $token'})));
    if (data is! List) return [];
    return data.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  /// Mark a committee as the one running now (POST /committees/set-current).
  Future<void> setCurrentCommittee(String session) =>
      _send(() => _dio.post('/committees/set-current', data: {'session': session}, options: _auth));

  /// Rename a committee, change its term or mark it current (POST /committees/:session/edit).
  Future<void> editCommittee(String session, {required String name, String? start, String? end, bool? isCurrent}) =>
      _send(() => _dio.post('/committees/${Uri.encodeComponent(session)}/edit', data: {
            'session': name,
            'start': start ?? '',
            'end': end ?? '',
            if (isCurrent != null) 'is_current': isCurrent,
          }, options: _auth));

  Future<void> launchCommittee(String session, String? copyFrom, String scope, {bool force = false, String? start, String? end}) => _send(() => _dio.post(
        '/committees/launch',
        data: {
          'session': session,
          'copyFrom': copyFrom ?? '',
          'scope': scope,
          'force': force,
          if (start != null && start.isNotEmpty) 'start': start,
          if (end != null && end.isNotEmpty) 'end': end,
        },
        options: _auth,
      ));

  /// What launching this name would mean, straight from the server: the dates it would get and whether the
  /// running committee makes it an early handover. { session, term, exists, newer, needs_confirm, current }
  Future<Map<String, dynamic>> committeePlan({required String session, String? start, String? end}) async {
    final data = await _send(() => _dio.post(
          '/committees/plan',
          data: {
            'session': session,
            if (start != null && start.isNotEmpty) 'start': start,
            if (end != null && end.isNotEmpty) 'end': end,
          },
          options: _auth,
        ));
    return data is Map ? Map<String, dynamic>.from(data) : {};
  }

  // ---- demo data ----
  Future<int> demoCount() async {
    final data = await _send(() => _dio.get('/committees/demo', queryParameters: {'_': DateTime.now().millisecondsSinceEpoch}, options: Options(headers: {'Cache-Control': 'no-cache', if (token != null) 'Authorization': 'Bearer $token'})));
    return data is Map ? (int.tryParse(data['count'].toString()) ?? 0) : 0;
  }

  Future<void> loadDemo() => _send(() => _dio.post('/committees/demo', options: _auth));

  Future<void> removeDemo() => _send(() => _dio.delete('/committees/demo', options: _auth));

  // ---- event registration, tickets, public forms ----
  Map<String, dynamic> _map(dynamic d) => d is Map ? Map<String, dynamic>.from(d) : <String, dynamic>{};

  Future<String> lostTickets(String email) async {
    final d = _map(await _send(() => _dio.post('/event-registrations/lost', data: {'email': email})));
    return (d['message'] ?? 'If this email has tickets, we just sent them.').toString();
  }
  Future<Map<String, dynamic>> dataset() async => _map(await _send(() => _dio.get('/dataset')));
  Future<Map<String, dynamic>> event(int id) async => _map(await _send(() => _dio.get('/events/$id')));

  /// Seats taken per event id (waiting list not counted).
  Future<Map<String, int>> eventCounts() async {
    final d = await _send(() => _dio.get('/event-registrations/counts'));
    final out = <String, int>{};
    if (d is Map) d.forEach((k, v) => out[k.toString()] = int.tryParse(v.toString()) ?? 0);
    return out;
  }

  /// Sign up for an event. Returns { ticket, waitlisted, position, pending_payment, message }.
  Future<Map<String, dynamic>> registerForEvent(int eventId, Map<String, dynamic> body) async =>
      _map(await _send(() => _dio.post('/event-registrations/$eventId', data: body)));

  Future<Map<String, dynamic>> ticket(String code) async =>
      _map(await _send(() => _dio.get('/event-registrations/ticket/${Uri.encodeComponent(code)}', options: Options(headers: {'Cache-Control': 'no-cache'}))));

  Future<void> cancelTicket(String code) => _send(() => _dio.post('/event-registrations/ticket/${Uri.encodeComponent(code)}/cancel'));

  Future<Map<String, dynamic>> publicForm(String slug) async =>
      _map(await _send(() => _dio.get('/forms/public/${Uri.encodeComponent(slug)}')));

  Future<Map<String, dynamic>> submitPublicForm(String slug, Map<String, dynamic> body) async =>
      _map(await _send(() => _dio.post('/forms/public/${Uri.encodeComponent(slug)}', data: body)));

  // ---- admin: event sign-ups, payments, check-in ----
  Future<List<Map<String, dynamic>>> eventSignups(int eventId) async {
    final d = await _send(() => _dio.get('/event-registrations/by-event/$eventId',
        queryParameters: {'_': DateTime.now().millisecondsSinceEpoch}, options: Options(headers: {'Cache-Control': 'no-cache', if (token != null) 'Authorization': 'Bearer $token'})));
    if (d is! List) return [];
    return d.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  /// Check in by ticket code. Throws ApiException; `needs_confirm` is true when the payment is not verified yet.
  Future<Map<String, dynamic>> checkIn(String code, {int? eventId, bool force = false}) async =>
      _map(await _send(() => _dio.post('/event-registrations/checkin',
          data: {'code': code, if (eventId != null) 'event': eventId, if (force) 'force': true}, options: _auth)));

  Future<void> setSignupCheckin(int id, bool checked) =>
      _send(() => _dio.patch('/event-registrations/$id/checkin', data: {'checked': checked}, options: _auth));

  Future<void> setSignupPayment(int id, String status) =>
      _send(() => _dio.patch('/event-registrations/$id/payment', data: {'status': status}, options: _auth));

  // ---- certificates: choose people -> final check -> publish (email with the PDF attached)
  Future<Map<String, dynamic>> certReview(int eventId) async => _map(await _send(() => _dio.get('/event-registrations/event/$eventId/certificates', options: _auth)));
  Future<void> certPick(int eventId, {List<int>? ids, bool all = false, bool picked = true}) =>
      _send(() => _dio.patch('/event-registrations/event/$eventId/certificates/pick', data: {if (ids != null) 'ids': ids, if (all) 'all': true, 'picked': picked}, options: _auth));
  Future<int> certRetry(int eventId) async => ((_map(await _send(() => _dio.post('/event-registrations/event/$eventId/certificates/retry', options: _auth))))['queued'] ?? 0) as int;
  Future<void> certStage(int eventId, String stage) => _send(() => _dio.post('/event-registrations/event/$eventId/certificates/stage', data: {'stage': stage}, options: _auth));
  Future<Map<String, dynamic>> certSend(int eventId, {List<int>? ids}) async =>
      _map(await _send(() => _dio.post('/event-registrations/event/$eventId/certificates/send', data: {if (ids != null) 'ids': ids}, options: _auth)));
  /// The certificate as PDF bytes, to show it inside the app: saved settings (GET) or settings that are not saved yet (POST).
  Future<Uint8List> certPreviewBytes(int eventId, {int? regId, Map<String, dynamic>? draft}) async {
    try {
      final opts = Options(responseType: ResponseType.bytes, headers: {if (token != null) 'Authorization': 'Bearer $token'}, receiveTimeout: const Duration(seconds: 60));
      final r = draft == null
          ? await _dio.get('/event-registrations/event/$eventId/certificates/preview', queryParameters: {if (regId != null) 'reg': regId}, options: opts)
          : await _dio.post('/event-registrations/event/$eventId/certificates/preview-draft', data: {'cert': draft, if (regId != null) 'reg': regId}, options: opts);
      return Uint8List.fromList((r.data as List).cast<int>());
    } on DioException catch (e) {
      throw _wrap(e);
    }
  }

  Future<void> setCertName(int regId, String name) => _send(() => _dio.patch('/event-registrations/$regId/cert-name', data: {'name': name}, options: _auth));

  Future<void> promoteSignup(int id) => _send(() => _dio.patch('/event-registrations/$id/promote', options: _auth));

  Future<void> deleteSignup(int id) => _send(() => _dio.delete('/event-registrations/$id', options: _auth));

  // ---- admin: sign-in security ----
  Future<Map<String, dynamic>> authGet(String path) async => _map(await _send(() => _dio.get(path, options: _auth)));

  Future<Map<String, dynamic>> authPost(String path, [Map<String, dynamic>? body]) async =>
      _map(await _send(() => _dio.post(path, data: body ?? {}, options: _auth)));

  /// Any admin call (activity log, team logins, forms, newsletter, links, committees...). Returns the decoded JSON.
  Future<dynamic> adminCall(String method, String path, {Object? data, Map<String, dynamic>? query}) => _send(() => _dio.request(
        path,
        data: data,
        queryParameters: query,
        options: Options(method: method, headers: {'Cache-Control': 'no-cache', if (token != null) 'Authorization': 'Bearer $token'}),
      ));

  Future<List<Map<String, dynamic>>> adminList(String path) async {
    final d = await adminCall('GET', path, query: {'_': DateTime.now().millisecondsSinceEpoch});
    if (d is! List) return [];
    return d.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  /// Public certificate check: { valid, name, event, date, issuedBy, code }.
  Future<Map<String, dynamic>> verifyCertificate(String code) async =>
      _map(await _send(() => _dio.get('/event-registrations/verify/${Uri.encodeComponent(code)}')));

  /// Saves a file the server makes (export, ZIP, backup) to [savePath]. Admin only.
  Future<void> downloadTo(String path, String savePath, {Map<String, dynamic>? query}) async {
    try {
      final r = await _dio.download(path, savePath, queryParameters: query, options: Options(headers: {if (token != null) 'Authorization': 'Bearer $token'}, receiveTimeout: const Duration(minutes: 3)));
      if (r.statusCode != null && r.statusCode! >= 400) throw ApiException('Download failed', status: r.statusCode);
    } on DioException catch (e) {
      throw _wrap(e);
    }
  }

  /// Site-wide search: [{type, id, title, sub, path}].
  Future<List<Map<String, dynamic>>> search(String q) async {
    final d = await _send(() => _dio.get('/search', queryParameters: {'q': q}));
    if (d is! List) return [];
    return d.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  /// A member's card: { member: {...}, code, verified }. Pass the scanned code [c] to check it.
  Future<Map<String, dynamic>> memberCard(Object id, {String? c}) async =>
      _map(await _send(() => _dio.get('/card/$id', queryParameters: {if (c != null && c.isNotEmpty) 'c': c})));

  /// A member who joined through the application form finds their own card: { id, code, path }.
  Future<Map<String, dynamic>> findMyCard(String email, String studentId) async =>
      _map(await _send(() => _dio.post('/card/find', data: {'email': email, 'student_id': studentId})));

  /// Sends a 6-digit code to the e-mail the member joined with (needed to change a photo or birth date).
  Future<void> cardOtpRequest(String email, Object? memberId) =>
      _send(() => _dio.post('/card/otp/request', data: {'email': email, if (memberId != null) 'memberId': memberId}));

  /// Checks that 6-digit code; the answer holds the short-lived `edit` proof for card changes.
  Future<String> cardOtpVerify(String email, String code) async {
    final d = _map(await _send(() => _dio.post('/card/otp/verify', data: {'email': email, 'code': code})));
    return (d['edit'] ?? '').toString();
  }

  /// Saves a new profile photo for the member who proved the code: body { code, proof, photo_url }.
  Future<void> setCardPhoto(Object id, {required String code, required String photoUrl, String? proof}) =>
      _send(() => _dio.patch('/card/$id/photo', data: {'code': code, if (proof != null && proof.isNotEmpty) 'proof': proof, 'photo_url': photoUrl}));

  /// The details a verified member may edit about themselves (phone and other private fields included): needs the proof.
  Future<Map<String, dynamic>> cardProfile(Object id, {String? code, String? proof}) async => _map(await _send(() => _dio.get('/card/$id/profile',
      queryParameters: {if (code != null && code.isNotEmpty) 'c': code, if (proof != null && proof.isNotEmpty) 'proof': proof}, options: Options(headers: {'Cache-Control': 'no-cache'}))));

  /// Saves the member's own profile. Throws ApiException with `fields` when something is not valid.
  Future<void> saveCardProfile(Object id, {String? code, String? proof, required Map<String, dynamic> body}) => _send(() => _dio.patch('/card/$id/profile',
      data: {if (code != null && code.isNotEmpty) 'code': code, if (proof != null && proof.isNotEmpty) 'proof': proof, ...body}));

  /// Saves a birth date (for the automatic birthday wish): body { code, proof, birth_date }.
  Future<void> setCardBirthdate(Object id, {required String code, required String date, String? proof}) =>
      _send(() => _dio.patch('/card/$id/birthdate', data: {'code': code, if (proof != null && proof.isNotEmpty) 'proof': proof, 'birth_date': date}));

  /// Remote jobs read from Remotive and Remote OK: { enabled, jobs: [...], sources: [...] }.
  Future<Map<String, dynamic>> remoteJobs() async => _map(await _send(() => _dio.get('/remote-jobs')));

  /// Weekly quiz. [player] is the token this returns for a good e-mail code.
  Future<String> quizSignIn(String email, String code) async {
    final d = _map(await _send(() => _dio.post('/card/otp/verify', data: {'email': email, 'code': code})));
    return (d['player'] ?? '').toString();
  }

  Future<List<Map<String, dynamic>>> quizzes() async {
    final d = await _send(() => _dio.get('/quizzes', queryParameters: {'_': DateTime.now().millisecondsSinceEpoch}));
    return d is List ? d.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : [];
  }

  Future<Map<String, dynamic>> quizStart(int id, String player) async => _map(await _send(() => _dio.post('/quizzes/$id/start', data: {'player': player})));
  Future<Map<String, dynamic>> quizSubmit(int id, String player, List<int?> answers) async => _map(await _send(() => _dio.post('/quizzes/$id/submit', data: {'player': player, 'answers': answers})));
  Future<Map<String, dynamic>> quizReview(int id, String player) async => _map(await _send(() => _dio.post('/quizzes/$id/review', data: {'player': player})));

  /// Points and badges: the public leaderboard, and the points of one ticket's owner.
  Future<Map<String, dynamic>> leaderboard() async => _map(await _send(() => _dio.get('/points/leaderboard')));
  Future<Map<String, dynamic>> pointsOfTicket(String code) async => _map(await _send(() => _dio.get('/points/me', queryParameters: {'ticket': code})));

  /// Is paying online (the payment gateway) set up on the server?
  Future<bool> gatewayOn() async {
    try {
      final d = await _send(() => _dio.get('/pay/status'));
      return d is Map && d['gateway'] == true;
    } on ApiException {
      return false;
    }
  }

  /// Where an online payment is: { status: waiting | paid | failed, ticket? }. The transaction id is the secret.
  Future<Map<String, dynamic>> payCheck(String tran) async =>
      _map(await _send(() => _dio.get('/pay/check/${Uri.encodeComponent(tran)}', options: Options(headers: {'Cache-Control': 'no-cache'}))));

  /// Where a short link (/s/code) points: '/f/name' or '/events/12', or null.
  Future<String?> resolveShort(String code) async {
    try {
      final r = await Dio(BaseOptions(connectTimeout: const Duration(seconds: 10), receiveTimeout: const Duration(seconds: 10), followRedirects: false, validateStatus: (s) => s != null && s < 400))
          .get('${AppConfig.origin}/s/${Uri.encodeComponent(code)}');
      final loc = r.headers.value('location');
      if (loc == null) return null;
      final u = Uri.tryParse(loc);
      return u == null ? null : (u.hasAuthority ? u.path : loc);
    } catch (_) {
      return null;
    }
  }
}
