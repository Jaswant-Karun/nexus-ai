import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import 'auth_service.dart';
import 'connectivity_service.dart';

class ApiException implements Exception {
  final String message;
  final int? statusCode;
  final String? code;
  final String? requestId;

  const ApiException(
    this.message, {
    this.statusCode,
    this.code,
    this.requestId,
  });

  bool get isAuthError => statusCode == 401 || statusCode == 403;
  bool get isTimeout => statusCode == 504 || code == 'TIMEOUT';
  bool get isNetworkError => code == 'UNAVAILABLE' || code == 'TIMEOUT' || statusCode == 503;
  bool get isRetryable =>
      isNetworkError || statusCode == 502 || statusCode == 503 || statusCode == 504 || statusCode == 429;

  @override
  String toString() => message;
}

class ApiService {
  ApiService({http.Client? client}) : _client = client ?? http.Client();
  static final ApiService instance = ApiService();

  final http.Client _client;
  final Random _rng = Random();
  final Map<String, Future<dynamic>> _inFlightGets = {};
  String? _overrideAuthToken;

  void setAuthToken(String? token) {
    _overrideAuthToken = token;
  }

  String generateRequestId() {
    final ts = DateTime.now().millisecondsSinceEpoch.toRadixString(36);
    final rand = _rng.nextInt(0xffffff).toRadixString(36);
    return 'nxm_${ts}_$rand';
  }

  Map<String, String> buildHeaders([Map<String, String>? extra, String? requestId]) {
    final token = AuthService.instance.token ?? _overrideAuthToken;
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-Request-Id': requestId ?? generateRequestId(),
    };
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    if (extra != null) {
      headers.addAll(extra);
    }
    return headers;
  }

  ApiException _parseErrorResponse(http.Response res, String fallbackMessage) {
    final reqId = res.headers['x-request-id'];
    try {
      final decoded = jsonDecode(res.body);
      if (decoded is Map<String, dynamic>) {
        final msg =
            (decoded['error'] ?? decoded['detail'] ?? decoded['message'] ?? fallbackMessage).toString();
        return ApiException(
          msg,
          statusCode: res.statusCode,
          code: decoded['code']?.toString(),
          requestId: decoded['request_id']?.toString() ?? reqId,
        );
      }
    } catch (_) {}
    return ApiException(fallbackMessage, statusCode: res.statusCode, requestId: reqId);
  }

  Future<dynamic> get(
    String url, {
    Duration timeout = const Duration(seconds: 12),
    int maxRetries = 2,
    bool retryOnUnauthorized = true,
  }) {
    final tokenKey = AuthService.instance.token ?? _overrideAuthToken ?? '';
    final coalesceKey = '$url|$tokenKey';
    final existing = _inFlightGets[coalesceKey];
    if (existing != null) return existing;

    final future = _executeGet(
      url,
      timeout: timeout,
      maxRetries: maxRetries,
      retryOnUnauthorized: retryOnUnauthorized,
    ).whenComplete(() {
      _inFlightGets.remove(coalesceKey);
    });
    _inFlightGets[coalesceKey] = future;
    return future;
  }

  Future<dynamic> _executeGet(
    String url, {
    Duration timeout = const Duration(seconds: 12),
    int maxRetries = 2,
    bool retryOnUnauthorized = true,
  }) async {
    await ApiConfig.init();
    final requestId = generateRequestId();
    Object? lastErr;

    for (var attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        final res = await _client
            .get(Uri.parse(url), headers: buildHeaders(null, requestId))
            .timeout(timeout);

        if (res.statusCode == 401 && retryOnUnauthorized) {
          final refreshed = await AuthService.instance.refreshSession();
          if (refreshed) {
            return await get(url, timeout: timeout, maxRetries: maxRetries, retryOnUnauthorized: false);
          }
        }

        if ((res.statusCode == 502 || res.statusCode == 503 || res.statusCode == 504) &&
            attempt < maxRetries) {
          await Future<void>.delayed(Duration(milliseconds: 200 * (1 << attempt)));
          continue;
        }

        if (res.statusCode >= 200 && res.statusCode < 300) {
          ConnectivityService.instance.markOnline();
          if (res.body.isEmpty) return null;
          return jsonDecode(res.body);
        }
        throw _parseErrorResponse(res, 'Request failed (HTTP ${res.statusCode})');
      } on ApiException {
        rethrow;
      } on TimeoutException catch (err) {
        lastErr = err;
        if (attempt < maxRetries) {
          await Future<void>.delayed(Duration(milliseconds: 200 * (1 << attempt)));
          continue;
        }
        ConnectivityService.instance.markOffline('Request timed out ($url)');
        throw ApiException(
          'Request timed out after ${timeout.inSeconds}s.',
          statusCode: 504,
          code: 'TIMEOUT',
          requestId: requestId,
        );
      } catch (err) {
        lastErr = err;
        if (attempt < maxRetries) {
          await Future<void>.delayed(Duration(milliseconds: 200 * (1 << attempt)));
          continue;
        }
      }
    }

    ConnectivityService.instance.markOffline('Backend unreachable');
    throw ApiException(
      'Service unavailable ($url): $lastErr',
      statusCode: 503,
      code: 'UNAVAILABLE',
      requestId: requestId,
    );
  }

  /// Binary download with request tracing, single-flight 401 token refresh, and transient retry.
  Future<Uint8List> getBytes(
    String url, {
    Duration timeout = const Duration(seconds: 25),
    int maxRetries = 1,
    bool retryOnUnauthorized = true,
  }) async {
    await ApiConfig.init();
    final requestId = generateRequestId();
    Object? lastErr;

    for (var attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        final res = await _client
            .get(Uri.parse(url), headers: buildHeaders({'Accept': '*/*'}, requestId))
            .timeout(timeout);

        if (res.statusCode == 401 && retryOnUnauthorized) {
          final refreshed = await AuthService.instance.refreshSession();
          if (refreshed) {
            return await getBytes(
              url,
              timeout: timeout,
              maxRetries: maxRetries,
              retryOnUnauthorized: false,
            );
          }
        }

        if ((res.statusCode == 502 || res.statusCode == 503 || res.statusCode == 504) &&
            attempt < maxRetries) {
          await Future<void>.delayed(Duration(milliseconds: 250 * (1 << attempt)));
          continue;
        }

        if (res.statusCode >= 200 && res.statusCode < 300) {
          ConnectivityService.instance.markOnline();
          return res.bodyBytes;
        }
        throw _parseErrorResponse(res, 'Download failed (HTTP ${res.statusCode})');
      } on ApiException {
        rethrow;
      } on TimeoutException {
        ConnectivityService.instance.markOffline('Download timed out');
        throw ApiException(
          'Download timed out after ${timeout.inSeconds}s.',
          statusCode: 504,
          code: 'TIMEOUT',
          requestId: requestId,
        );
      } catch (err) {
        lastErr = err;
        if (attempt < maxRetries) {
          await Future<void>.delayed(Duration(milliseconds: 250 * (1 << attempt)));
          continue;
        }
      }
    }

    ConnectivityService.instance.markOffline('Backend unreachable');
    throw ApiException(
      'Service unavailable ($url): $lastErr',
      statusCode: 503,
      code: 'UNAVAILABLE',
      requestId: requestId,
    );
  }

  Future<dynamic> post(
    String url, {
    Map<String, dynamic>? body,
    Duration timeout = const Duration(seconds: 45),
    bool retryOnUnauthorized = true,
  }) async {
    await ApiConfig.init();
    final requestId = generateRequestId();
    try {
      final res = await _client
          .post(
            Uri.parse(url),
            headers: buildHeaders(null, requestId),
            body: body != null ? jsonEncode(body) : null,
          )
          .timeout(timeout);

      if (res.statusCode == 401 && retryOnUnauthorized) {
        final refreshed = await AuthService.instance.refreshSession();
        if (refreshed) {
          return await post(url, body: body, timeout: timeout, retryOnUnauthorized: false);
        }
      }

      if (res.statusCode >= 200 && res.statusCode < 300) {
        ConnectivityService.instance.markOnline();
        if (res.body.isEmpty) return null;
        return jsonDecode(res.body);
      }
      throw _parseErrorResponse(res, 'Request failed (HTTP ${res.statusCode})');
    } on ApiException {
      rethrow;
    } on TimeoutException {
      ConnectivityService.instance.markOffline('Request timed out');
      throw ApiException(
        'Request timed out after ${timeout.inSeconds}s.',
        statusCode: 504,
        code: 'TIMEOUT',
        requestId: requestId,
      );
    } catch (err) {
      ConnectivityService.instance.markOffline('Backend unreachable');
      throw ApiException(
        'Service unavailable ($url): $err',
        statusCode: 503,
        code: 'UNAVAILABLE',
        requestId: requestId,
      );
    }
  }

  Future<dynamic> uploadMultipartWithProgress(
    String url, {
    required String filename,
    required List<int> bytes,
    String mimeType = 'application/octet-stream',
    Map<String, String>? fields,
    void Function(double progress)? onProgress,
    Duration timeout = const Duration(seconds: 90),
    bool retryOnUnauthorized = true,
  }) async {
    await ApiConfig.init();
    final requestId = generateRequestId();
    try {
      final total = bytes.isEmpty ? 1 : bytes.length;
      const chunkSize = 16384;
      var sent = 0;
      Stream<List<int>> chunkStream() async* {
        for (var i = 0; i < bytes.length; i += chunkSize) {
          final end = (i + chunkSize < bytes.length) ? i + chunkSize : bytes.length;
          sent = end;
          onProgress?.call((sent / total).clamp(0.05, 0.95));
          yield bytes.sublist(i, end);
        }
      }

      final req = http.MultipartRequest('POST', Uri.parse(url));
      final hdrs = buildHeaders(null, requestId)..remove('Content-Type');
      req.headers.addAll(hdrs);
      if (fields != null) req.fields.addAll(fields);
      req.files.add(
        http.MultipartFile(
          'file',
          bytes.isEmpty ? Stream.value(const <int>[]) : chunkStream(),
          bytes.length,
          filename: filename,
        ),
      );

      final streamed = await _client.send(req).timeout(timeout);
      final res = await http.Response.fromStream(streamed);
      onProgress?.call(1.0);

      if (res.statusCode == 401 && retryOnUnauthorized) {
        final refreshed = await AuthService.instance.refreshSession();
        if (refreshed) {
          return await uploadMultipartWithProgress(
            url,
            filename: filename,
            bytes: bytes,
            mimeType: mimeType,
            fields: fields,
            onProgress: onProgress,
            timeout: timeout,
            retryOnUnauthorized: false,
          );
        }
      }
      if (res.statusCode >= 200 && res.statusCode < 300) {
        ConnectivityService.instance.markOnline();
        return res.body.isEmpty ? null : jsonDecode(res.body);
      }
      throw _parseErrorResponse(res, 'Upload failed (HTTP ${res.statusCode})');
    } on ApiException {
      rethrow;
    } on TimeoutException {
      ConnectivityService.instance.markOffline('Upload timed out');
      throw ApiException(
        'Upload timed out after ${timeout.inSeconds}s.',
        statusCode: 504,
        code: 'TIMEOUT',
        requestId: requestId,
      );
    } catch (err) {
      ConnectivityService.instance.markOffline('Upload failed');
      throw ApiException('Upload failed ($url): $err', statusCode: 503, code: 'UNAVAILABLE', requestId: requestId);
    }
  }

  Future<dynamic> patch(
    String url, {
    Object? body,
    Duration timeout = const Duration(seconds: 15),
    bool retryOnUnauthorized = true,
  }) async {
    return _sendJsonMethod(
      'PATCH',
      url,
      body: body,
      timeout: timeout,
      retryOnUnauthorized: retryOnUnauthorized,
    );
  }

  Future<dynamic> put(
    String url, {
    Object? body,
    Duration timeout = const Duration(seconds: 15),
    bool retryOnUnauthorized = true,
  }) async {
    return _sendJsonMethod(
      'PUT',
      url,
      body: body,
      timeout: timeout,
      retryOnUnauthorized: retryOnUnauthorized,
    );
  }

  Future<dynamic> delete(
    String url, {
    Object? body,
    Duration timeout = const Duration(seconds: 15),
    bool retryOnUnauthorized = true,
  }) async {
    return _sendJsonMethod(
      'DELETE',
      url,
      body: body,
      timeout: timeout,
      retryOnUnauthorized: retryOnUnauthorized,
    );
  }

  Future<dynamic> _sendJsonMethod(
    String method,
    String url, {
    Object? body,
    required Duration timeout,
    required bool retryOnUnauthorized,
  }) async {
    await ApiConfig.init();
    final requestId = generateRequestId();
    try {
      final uri = Uri.parse(url);
      final req = http.Request(method, uri)..headers.addAll(buildHeaders(null, requestId));
      if (body != null) {
        req.body = jsonEncode(body);
      }
      final streamed = await _client.send(req).timeout(timeout);
      final res = await http.Response.fromStream(streamed);

      if (res.statusCode == 401 && retryOnUnauthorized) {
        final refreshed = await AuthService.instance.refreshSession();
        if (refreshed) {
          return await _sendJsonMethod(
            method,
            url,
            body: body,
            timeout: timeout,
            retryOnUnauthorized: false,
          );
        }
      }
      if (res.statusCode >= 200 && res.statusCode < 300) {
        ConnectivityService.instance.markOnline();
        if (res.body.isEmpty) return null;
        return jsonDecode(res.body);
      }
      throw _parseErrorResponse(res, 'Request failed (HTTP ${res.statusCode})');
    } on ApiException {
      rethrow;
    } on TimeoutException {
      ConnectivityService.instance.markOffline('Request timed out');
      throw ApiException(
        'Request timed out after ${timeout.inSeconds}s.',
        statusCode: 504,
        code: 'TIMEOUT',
        requestId: requestId,
      );
    } catch (err) {
      ConnectivityService.instance.markOffline('Backend unreachable');
      throw ApiException(
        'Service unavailable ($url): $err',
        statusCode: 503,
        code: 'UNAVAILABLE',
        requestId: requestId,
      );
    }
  }

  /// System-wide health probe checking Web BFF first, then Gateway/Core Backend.
  Future<bool> checkBackendHealth() async {
    await ApiConfig.init();
    for (final probeUrl in [ApiConfig.webHealthUrl, ApiConfig.gatewayHealthUrl, ApiConfig.backendHealthUrl]) {
      try {
        final res = await _client.get(Uri.parse(probeUrl), headers: buildHeaders()).timeout(const Duration(seconds: 3));
        if (res.statusCode == 200) {
          ConnectivityService.instance.markOnline();
          return true;
        }
      } catch (_) {}
    }
    ConnectivityService.instance.markOffline();
    return false;
  }
}
