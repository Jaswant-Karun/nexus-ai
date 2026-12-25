import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import '../core/local_ml_engine.dart';
import 'api_service.dart';
import 'auth_service.dart';

class ChatService {
  ChatService({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;
  http.Client? _activeStreamClient;
  bool _cancelled = false;

  void stopActiveGeneration() {
    _cancelled = true;
    try {
      _activeStreamClient?.close();
    } catch (_) {}
    _activeStreamClient = null;
  }

  /// Fetch user-isolated conversations with optional search & archived filter.
  Future<List<Map<String, dynamic>>> listConversations({
    String search = '',
    bool archived = false,
  }) async {
    await ApiConfig.init();
    final query = Uri(queryParameters: {
      'archived': archived ? 'true' : 'false',
      'limit': '50',
      if (search.trim().isNotEmpty) 'search': search.trim(),
    }).query;

    final data = await ApiService.instance.get('${ApiConfig.conversationsUrl}?$query');
    if (data is Map<String, dynamic> && data['data'] is List) {
      return (data['data'] as List).cast<Map<String, dynamic>>();
    }
    return [];
  }

  Future<Map<String, dynamic>> createConversation({
    String title = 'New Conversation',
    String model = 'auto',
  }) async {
    await ApiConfig.init();
    final data = await ApiService.instance.post(
      ApiConfig.conversationsUrl,
      body: {'title': title, 'model': model},
    );
    if (data is Map<String, dynamic> && data['data'] is Map<String, dynamic>) {
      return data['data'] as Map<String, dynamic>;
    }
    throw Exception('Failed to create conversation.');
  }

  Future<Map<String, dynamic>> getConversation(String id) async {
    await ApiConfig.init();
    final data = await ApiService.instance.get(ApiConfig.conversationDetailUrl(id));
    if (data is Map<String, dynamic> && data['data'] is Map<String, dynamic>) {
      return data['data'] as Map<String, dynamic>;
    }
    throw Exception('Conversation not found.');
  }

  Future<void> updateConversation(
    String id, {
    String? title,
    bool? pinned,
    bool? archived,
    String? model,
  }) async {
    await ApiConfig.init();
    await ApiService.instance.patch(
      ApiConfig.conversationDetailUrl(id),
      body: {
        if (title != null) 'title': title,
        if (pinned != null) 'pinned': pinned,
        if (archived != null) 'archived': archived,
        if (model != null) 'model': model,
      },
    );
  }

  Future<void> deleteConversation(String id) async {
    await ApiConfig.init();
    await ApiService.instance.delete(ApiConfig.conversationDetailUrl(id));
  }

  Future<String> exportConversation(String id, {String format = 'md'}) async {
    await ApiConfig.init();
    final token = AuthService.instance.token;
    final headers = <String, String>{
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
    final res = await _client
        .get(Uri.parse(ApiConfig.conversationExportUrl(id, format: format)), headers: headers)
        .timeout(const Duration(seconds: 15));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('Export failed (${res.statusCode})');
    }
    return res.body;
  }

  Future<List<Map<String, dynamic>>> listWorkspaceFiles() async {
    await ApiConfig.init();
    final data = await ApiService.instance.get(ApiConfig.storageFilesUrl);
    if (data is Map<String, dynamic> && data['data'] is List) {
      return (data['data'] as List).cast<Map<String, dynamic>>();
    }
    return [];
  }

  Future<Map<String, dynamic>> uploadAttachment({
    required String name,
    String mimeType = 'text/plain',
    String? textContent,
    String? filePath,
  }) async {
    await ApiConfig.init();
    final token = AuthService.instance.token;
    if (token == null || token.isEmpty) {
      throw Exception('Sign in required to upload attachments.');
    }

    if (filePath != null && filePath.trim().isNotEmpty) {
      final file = File(filePath.trim());
      if (!await file.exists()) {
        throw Exception('File does not exist at $filePath');
      }
      final bytes = await file.readAsBytes();
      final res = await ApiService.instance.post(
        ApiConfig.chatAttachmentsUrl,
        body: {
          'name': name,
          'mimeType': mimeType,
          'contentBase64': base64Encode(bytes),
        },
        timeout: const Duration(seconds: 20),
      );
      if (res is Map<String, dynamic> && res['data'] is Map<String, dynamic>) {
        return res['data'] as Map<String, dynamic>;
      }
    } else if (textContent != null && textContent.trim().isNotEmpty) {
      final res = await ApiService.instance.post(
        ApiConfig.chatAttachmentsUrl,
        body: {
          'name': name,
          'mimeType': mimeType,
          'textContent': textContent,
        },
        timeout: const Duration(seconds: 15),
      );
      if (res is Map<String, dynamic> && res['data'] is Map<String, dynamic>) {
        return res['data'] as Map<String, dynamic>;
      }
    }

    throw Exception('Unable to attach empty content.');
  }

  Future<bool> submitMessageFeedback({
    required String conversationId,
    required String messageId,
    required int rating,
  }) async {
    try {
      await ApiConfig.init();
      await ApiService.instance.post(
        ApiConfig.messageFeedbackUrl(conversationId, messageId),
        body: {'rating': rating},
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  /// Primary authenticated persistent chat stream via POST /api/chat.
  Future<void> streamWorkspaceChat({
    required String conversationId,
    required String model,
    required List<Map<String, String>> messages,
    required List<Map<String, dynamic>> attachments,
    required bool useMemory,
    required bool useRetrieval,
    String? retryOfMessageId,
    required void Function(Map<String, dynamic> event) onEvent,
    bool retryOnUnauthorized = true,
  }) async {
    await ApiConfig.init();
    final token = AuthService.instance.token;
    if (token == null || token.isEmpty) {
      throw Exception('Authentication required. Please sign in to use multi-model chat.');
    }

    _cancelled = false;
    final streamClient = http.Client();
    _activeStreamClient = streamClient;

    try {
      final uri = Uri.parse(ApiConfig.chatUrl);
      final req = http.Request('POST', uri)
        ..headers['Content-Type'] = 'application/json'
        ..headers['Accept'] = 'text/event-stream'
        ..headers['Authorization'] = 'Bearer $token'
        ..headers['X-Request-Id'] = ApiService.instance.generateRequestId()
        ..body = jsonEncode({
          'conversationId': conversationId,
          'model': model.isNotEmpty ? model : 'auto',
          'messages': messages,
          'stream': true,
          'useMemory': useMemory,
          'useRetrieval': useRetrieval,
          if (attachments.isNotEmpty) 'attachments': attachments,
          if (retryOfMessageId != null) 'retryOfMessageId': retryOfMessageId,
        });

      final response = await streamClient.send(req).timeout(const Duration(seconds: 45));
      if (response.statusCode == 401 && retryOnUnauthorized) {
        await response.stream.drain<void>();
        final refreshed = await AuthService.instance.refreshSession();
        if (refreshed) {
          streamClient.close();
          return await streamWorkspaceChat(
            conversationId: conversationId,
            model: model,
            messages: messages,
            attachments: attachments,
            useMemory: useMemory,
            useRetrieval: useRetrieval,
            retryOfMessageId: retryOfMessageId,
            onEvent: onEvent,
            retryOnUnauthorized: false,
          );
        }
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        final rawBody = await response.stream.bytesToString();
        String message = 'Chat HTTP ${response.statusCode}';
        try {
          final parsed = jsonDecode(rawBody);
          if (parsed is Map && parsed['error'] != null) {
            message = parsed['error'].toString();
          }
        } catch (_) {}
        throw Exception(message);
      }

      var buffer = '';
      await for (final chunk in response.stream.transform(utf8.decoder)) {
        if (_cancelled) break;
        buffer += chunk;
        final events = buffer.split('\n\n');
        buffer = events.removeLast();
        for (final event in events) {
          _emitEvent(event, onEvent);
        }
      }
      if (!_cancelled && buffer.trim().isNotEmpty) {
        _emitEvent(buffer, onEvent);
      }
    } finally {
      if (_activeStreamClient == streamClient) {
        _activeStreamClient = null;
      }
      try {
        streamClient.close();
      } catch (_) {}
    }
  }

  /// Legacy/Agent stream from Next.js NEXUS Agent (/api/nexus-agent).
  Future<void> streamNexusMessage({
    required String message,
    required String sessionId,
    required List<Map<String, String>> history,
    required void Function(Map<String, dynamic> event) onEvent,
    String model = 'auto',
    Duration timeout = const Duration(seconds: 25),
    bool retryOnUnauthorized = true,
  }) async {
    await ApiConfig.init();
    final token = AuthService.instance.token;
    if (token == null || token.isEmpty) {
      throw Exception('Authentication required. Please sign in to stream NEXUS Agent responses.');
    }

    final uri = Uri.parse(ApiConfig.nexusAgentStreamUrl);
    final request = http.Request('POST', uri)
      ..headers['Content-Type'] = 'application/json'
      ..headers['Accept'] = 'text/event-stream'
      ..headers['Authorization'] = 'Bearer $token'
      ..headers['X-Request-Id'] = ApiService.instance.generateRequestId()
      ..body = jsonEncode({
        'message': message,
        'session_id': sessionId,
        'history': history,
        'model': model.isNotEmpty ? model : 'auto',
      });

    final response = await _client.send(request).timeout(timeout);
    if (response.statusCode == 401 && retryOnUnauthorized) {
      await response.stream.drain<void>();
      final refreshed = await AuthService.instance.refreshSession();
      if (refreshed) {
        return streamNexusMessage(
          message: message,
          sessionId: sessionId,
          history: history,
          onEvent: onEvent,
          model: model,
          timeout: timeout,
          retryOnUnauthorized: false,
        );
      }
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      final body = await response.stream.bytesToString();
      throw Exception('NEXUS Agent HTTP ${response.statusCode}: $body');
    }

    var buffer = '';
    await for (final chunk in response.stream.transform(utf8.decoder)) {
      if (_cancelled) break;
      buffer += chunk;
      final events = buffer.split('\n\n');
      buffer = events.removeLast();
      for (final event in events) {
        _emitEvent(event, onEvent);
      }
    }
    if (!_cancelled && buffer.trim().isNotEmpty) {
      _emitEvent(buffer, onEvent);
    }
  }

  void _emitEvent(
    String rawEvent,
    void Function(Map<String, dynamic> event) onEvent,
  ) {
    for (final line in rawEvent.split('\n')) {
      final trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      final jsonStr = trimmed.substring(5).trim();
      if (jsonStr.isEmpty) continue;
      try {
        final decoded = jsonDecode(jsonStr);
        if (decoded is Map<String, dynamic>) {
          onEvent(decoded);
        }
      } catch (_) {}
    }
  }

  Future<String> sendMessage({
    required String message,
    required String sessionId,
    String? conversationId,
    List<Map<String, String>> history = const [],
    List<Map<String, dynamic>> attachments = const [],
    String? selectedModel,
    bool forceOffline = false,
    bool useMemory = true,
    bool useRetrieval = true,
    String? retryOfMessageId,
    void Function(String status)? onStatus,
    void Function(List<Map<String, dynamic>> citations)? onCitations,
    void Function(String delta)? onDelta,
    void Function(String source)? onSourceResolved,
    void Function(String? userMsgId, String? assistantMsgId, String? title)? onDoneMeta,
    void Function(String sampleId)? onSampleIdResolved,
  }) async {
    if (forceOffline || selectedModel == 'NEXUS ML-Core') {
      return _runOnDeviceEngine(
        message: message,
        onStatus: onStatus,
        onDelta: onDelta,
        onSourceResolved: onSourceResolved,
        label: 'NEXUS ML-Core (On-Device)',
      );
    }

    final requestedModel = (selectedModel == null || selectedModel.isEmpty) ? 'auto' : selectedModel;
    final StringBuffer fullResponse = StringBuffer();
    String? capturedModel;
    String? streamError;

    Object? primaryError;

    // 1. Canonical persistent /api/chat stream when authenticated & conversationId available
    if (conversationId != null && conversationId.isNotEmpty) {
      try {
        final reqMessages = [
          ...history,
          {'role': 'user', 'content': message},
        ];
        await streamWorkspaceChat(
          conversationId: conversationId,
          model: requestedModel,
          messages: reqMessages,
          attachments: attachments,
          useMemory: useMemory,
          useRetrieval: useRetrieval,
          retryOfMessageId: retryOfMessageId,
          onEvent: (event) {
            final type = event['type'];
            if (type == 'status' && event['status'] is String) {
              onStatus?.call(event['status'] as String);
            } else if (type == 'citations' && event['citations'] is List) {
              onCitations?.call((event['citations'] as List).cast<Map<String, dynamic>>());
            } else if (type == 'delta' && event['content'] is String) {
              final delta = event['content'] as String;
              fullResponse.write(delta);
              onDelta?.call(delta);
            } else if (type == 'error' && event['error'] is String) {
              streamError = event['error'] as String;
            } else if (type == 'done') {
              if (event['model'] is String) capturedModel = event['model'] as String;
              onDoneMeta?.call(
                event['userMessageId'] as String?,
                event['assistantMessageId'] as String?,
                event['conversationTitle'] as String?,
              );
            }
          },
        );

        final text = fullResponse.toString().trim();
        if (text.isNotEmpty) {
          onSourceResolved?.call(capturedModel ?? requestedModel);
          return text;
        }
        if (streamError != null) {
          throw Exception(streamError);
        }
        if (_cancelled) return '';
      } catch (err) {
        if (_cancelled) return fullResponse.toString();
        if (streamError != null) rethrow;
        primaryError = err;
        final msg = err.toString();
        if (msg.contains('No AI providers configured') || msg.contains('Unknown model') || msg.contains('HTTP 4')) {
          rethrow;
        }
      }
    }

    // 2. Fallback: /api/nexus-agent stream
    try {
      await streamNexusMessage(
        message: message,
        sessionId: sessionId,
        history: history,
        model: requestedModel,
        onEvent: (event) {
          final type = event['type'];
          if (type == 'status' && event['status'] is String) {
            onStatus?.call(event['status'] as String);
          } else if (type == 'delta' && event['content'] is String) {
            final delta = event['content'] as String;
            fullResponse.write(delta);
            onDelta?.call(delta);
          } else if (type == 'error' && event['error'] is String) {
            streamError = event['error'] as String;
          } else if (type == 'done') {
            if (event['sample_id'] is String) onSampleIdResolved?.call(event['sample_id'] as String);
            if (event['model_used'] is String) capturedModel = event['model_used'] as String;
          }
        },
      );

      final result = fullResponse.toString().trim();
      if (result.isNotEmpty) {
        onSourceResolved?.call(capturedModel ?? requestedModel);
        return result;
      }
      if (streamError != null) throw Exception(streamError);
    } catch (err) {
      if (_cancelled) return fullResponse.toString();
      if (streamError != null) rethrow;
      primaryError ??= err;
    }

    // Never fabricate a fake offline AI response for an online model request.
    throw ApiException(
      primaryError != null
          ? primaryError.toString().replaceFirst('Exception: ', '')
          : 'Unable to reach AI service for "$requestedModel". Check network or switch explicitly to On-Device Reference (ML-Core).',
      statusCode: 503,
      code: 'UNAVAILABLE',
    );
  }

  Future<String> _runOnDeviceEngine({
    required String message,
    required void Function(String status)? onStatus,
    required void Function(String delta)? onDelta,
    required void Function(String source)? onSourceResolved,
    required String label,
  }) async {
    onSourceResolved?.call(label);
    onStatus?.call('Running on-device reference templates (offline)');
    final mlResult = LocalMlEngine.infer(message);
    onDelta?.call(mlResult.response);
    return mlResult.response;
  }

  /// Legacy training feedback fallback
  Future<bool> sendFeedback({
    required String sampleId,
    required int rating,
    String? feedback,
  }) async {
    try {
      await ApiConfig.init();
      await ApiService.instance.post(
        ApiConfig.feedbackUrl,
        body: {
          'sample_id': sampleId,
          'rating': rating,
          if (feedback != null) 'feedback': feedback,
        },
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  void dispose() {
    stopActiveGeneration();
    _client.close();
  }
}
