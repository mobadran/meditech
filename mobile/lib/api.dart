import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

const String defaultApiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://meditech-xnsy.onrender.com/api/v1',
);

class ApiException implements Exception {
  final int statusCode;
  final String message;
  ApiException(this.statusCode, this.message);

  @override
  String toString() => message;
}

class DownloadedFile {
  final Uint8List bytes;
  final String contentType;
  final String filename;
  DownloadedFile({required this.bytes, required this.contentType, required this.filename});
}

class MediTechApi {
  String baseUrl;
  String accessToken;

  MediTechApi({this.baseUrl = defaultApiBaseUrl, this.accessToken = ''});

  String get _normalizedBase => baseUrl.trim().replaceAll(RegExp(r'/+$'), '');

  Future<dynamic> _requestJson(String method, String path, {Map<String, dynamic>? body}) async {
    final uri = Uri.parse('$_normalizedBase$path');
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 15);
    try {
      final req = await client.openUrl(method, uri);
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');
      if (accessToken.isNotEmpty) {
        req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $accessToken');
      }
      if (body != null) {
        req.headers.set(HttpHeaders.contentTypeHeader, 'application/json; charset=utf-8');
        req.add(utf8.encode(jsonEncode(body)));
      }
      final res = await req.close().timeout(const Duration(seconds: 90));
      final raw = await res.transform(utf8.decoder).join();
      dynamic parsed;
      if (raw.isNotEmpty) {
        try {
          parsed = jsonDecode(raw);
        } catch (_) {
          parsed = raw;
        }
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw ApiException(res.statusCode, _extractMessage(parsed, res.statusCode));
      }
      return parsed;
    } on ApiException {
      rethrow;
    } on SocketException catch (e) {
      throw ApiException(0, 'Cannot reach server at $_normalizedBase (${e.message}). Check your connection or Server URL.');
    } catch (e) {
      throw ApiException(0, 'Network error: $e');
    } finally {
      client.close(force: true);
    }
  }

  Future<DownloadedFile> downloadFile(String fileId, {String fallbackName = 'file'}) async {
    final uri = Uri.parse('$_normalizedBase/files/${Uri.encodeComponent(fileId)}/download');
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 15);
    try {
      final req = await client.openUrl('GET', uri);
      if (accessToken.isNotEmpty) {
        req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $accessToken');
      }
      final res = await req.close().timeout(const Duration(seconds: 90));
      final chunks = <int>[];
      await for (final chunk in res) {
        chunks.addAll(chunk);
      }
      final bytes = Uint8List.fromList(chunks);
      if (res.statusCode < 200 || res.statusCode >= 300) {
        dynamic parsed;
        try {
          parsed = jsonDecode(utf8.decode(bytes));
        } catch (_) {
          parsed = utf8.decode(bytes, allowMalformed: true);
        }
        throw ApiException(res.statusCode, _extractMessage(parsed, res.statusCode));
      }
      final ct = res.headers.contentType?.mimeType ?? 'application/octet-stream';
      final cd = res.headers.value('content-disposition') ?? '';
      final match = RegExp(r'filename="?([^";]+)"?').firstMatch(cd);
      return DownloadedFile(
        bytes: bytes,
        contentType: ct,
        filename: match?.group(1) ?? fallbackName,
      );
    } on ApiException {
      rethrow;
    } on SocketException catch (e) {
      throw ApiException(0, 'Cannot reach server at $_normalizedBase (${e.message}).');
    } catch (e) {
      throw ApiException(0, 'Download error: $e');
    } finally {
      client.close(force: true);
    }
  }

  String _extractMessage(dynamic parsed, int status) {
    if (parsed is Map && parsed['detail'] != null) {
      final d = parsed['detail'];
      if (d is String) return d;
      if (d is List) {
        return d.map((e) => e is Map && e['msg'] != null ? e['msg'].toString() : e.toString()).join(' · ');
      }
      return d.toString();
    }
    switch (status) {
      case 401:
        return 'Invalid credentials or expired session.';
      case 403:
        return 'Permission denied.';
      case 404:
        return 'Record not found.';
      case 409:
        return 'This National ID or username is already registered.';
      case 422:
        return 'Please check the entered information.';
      case 503:
        return 'Service temporarily unavailable.';
      default:
        return 'Request failed (HTTP $status).';
    }
  }

  // ---- Auth ----
  Future<Map<String, dynamic>> registerPatient({
    required String nationalId,
    required String username,
    required String password,
    String? fullName,
  }) async {
    final res = await _requestJson('POST', '/auth/patients/register', body: {
      'national_id': nationalId.trim(),
      'username': username.trim(),
      'password': password,
      if (fullName != null && fullName.trim().isNotEmpty) 'full_name': fullName.trim(),
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> loginPatient({
    required String username,
    required String password,
  }) async {
    final res = await _requestJson('POST', '/auth/patients/login', body: {
      'username': username.trim(),
      'password': password,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> me() async {
    final res = await _requestJson('GET', '/auth/me');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> logout() async {
    await _requestJson('POST', '/auth/logout', body: {});
  }

  // ---- Profile ----
  Future<Map<String, dynamic>> getProfile() async {
    final res = await _requestJson('GET', '/patients/me');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> updateProfile({
    String? fullName,
    String? phone,
    String? email,
    String? address,
  }) async {
    final payload = <String, dynamic>{};
    if (fullName != null) payload['full_name'] = fullName.trim().isEmpty ? null : fullName.trim();
    if (phone != null) payload['phone'] = phone.trim().isEmpty ? null : phone.trim();
    if (email != null) payload['email'] = email.trim().isEmpty ? null : email.trim();
    if (address != null) payload['address'] = address.trim().isEmpty ? null : address.trim();
    await _requestJson('PATCH', '/patients/me', body: payload);
  }

  // ---- Records, Results & Files ----
  Future<Map<String, dynamic>> getHistory(String patientId) async {
    final res = await _requestJson('GET', '/patients/${Uri.encodeComponent(patientId)}/history?limit=200');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> getFiles(String patientId) async {
    final res = await _requestJson('GET', '/patients/${Uri.encodeComponent(patientId)}/files?limit=200');
    return (res as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  // ---- Access Requests & Organization Grants ----
  Future<List<Map<String, dynamic>>> listPublicOrganizations({String query = ''}) async {
    final encoded = Uri.encodeQueryComponent(query.trim());
    final res = await _requestJson('GET', '/organizations?q=$encoded&limit=100');
    return (res as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  Future<List<Map<String, dynamic>>> getAccessRequests() async {
    final res = await _requestJson('GET', '/patients/me/access-requests');
    return (res as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  Future<Map<String, dynamic>> decideAccessRequest(
    String requestId,
    String decision, {
    String? level,
  }) async {
    final res = await _requestJson(
      'POST',
      '/patients/me/access-requests/${Uri.encodeComponent(requestId)}/decision',
      body: {
        'decision': decision,
        if (level != null) 'level': level,
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> getOrganizations() async {
    final res = await _requestJson('GET', '/patients/me/organizations');
    return (res as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  Future<Map<String, dynamic>> grantOrganization(String orgId, String level) async {
    final res = await _requestJson(
      'PUT',
      '/patients/me/organizations/${Uri.encodeComponent(orgId)}',
      body: {'level': level},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> revokeOrganization(String orgId) async {
    final res = await _requestJson('DELETE', '/patients/me/organizations/${Uri.encodeComponent(orgId)}');
    return Map<String, dynamic>.from(res as Map);
  }

  // ---- AI Summaries & Chatbot ----
  Future<Map<String, dynamic>> summarizeResult(String patientId, String resultId) async {
    final res = await _requestJson(
      'POST',
      '/patients/${Uri.encodeComponent(patientId)}/results/${Uri.encodeComponent(resultId)}/summary',
      body: {},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> summarizeFile(String patientId, String fileId) async {
    final res = await _requestJson(
      'POST',
      '/patients/${Uri.encodeComponent(patientId)}/files/${Uri.encodeComponent(fileId)}/summary',
      body: {},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> createConversation() async {
    final res = await _requestJson('POST', '/patients/me/ai/conversations', body: {});
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> listConversations() async {
    final res = await _requestJson('GET', '/patients/me/ai/conversations');
    return (res as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  Future<List<Map<String, dynamic>>> getMessages(String conversationId) async {
    final res = await _requestJson('GET', '/patients/me/ai/conversations/${Uri.encodeComponent(conversationId)}/messages');
    return (res as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  Future<Map<String, dynamic>> sendChatMessage(String conversationId, String content) async {
    final res = await _requestJson(
      'POST',
      '/patients/me/ai/conversations/${Uri.encodeComponent(conversationId)}/messages',
      body: {'content': content},
    );
    return Map<String, dynamic>.from(res as Map);
  }
}
