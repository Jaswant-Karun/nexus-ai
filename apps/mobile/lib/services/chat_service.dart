import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import '../core/local_ml_engine.dart';
import 'api_service.dart';
import 'auth_service.dart';

class ChatService {
  ChatService({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;

  /// Stream message from Next.js NEXUS Agent (/api/nexus-agent) with authenticated session propagation.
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
      buffer += chunk;
      final events = buffer.split('\n\n');
      buffer = events.removeLast();
      for (final event in events) {
        _emitEvent(event, onEvent);
      }
    }
    if (buffer.trim().isNotEmpty) {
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
      } catch (_) {
        // Skip malformed frame
      }
    }
  }

  /// Send message with live thinking steps, token deltas, and zero API keys.
  /// Seamlessly routes between local Ollama server and on-device ML engine.
  Future<String> sendMessage({
    required String message,
    required String sessionId,
    List<Map<String, String>> history = const [],
    String? selectedModel,
    bool forceOffline = false,
    void Function(List<String> steps)? onThinking,
    void Function(String delta)? onDelta,
    void Function(String source)? onSourceResolved,
    void Function(String sampleId)? onSampleIdResolved,
  }) async {
    // 1. If user selected On-Device ML or requested offline mode, run ML engine immediately
    if (forceOffline || selectedModel == 'NEXUS ML-Core') {
      return _runOnDeviceEngine(
        message: message,
        onThinking: onThinking,
        onDelta: onDelta,
        onSourceResolved: onSourceResolved,
        label: 'NEXUS ML-Core (On-Device • 100% Offline)',
      );
    }

    final StringBuffer fullResponse = StringBuffer();
    String? capturedModel;
    String? streamError;
    final requestedModel = (selectedModel == null || selectedModel.isEmpty) ? 'auto' : selectedModel;

    // 2. Primary: Next.js NEXUS Agent multi-model SSE stream
    try {
      await streamNexusMessage(
        message: message,
        sessionId: sessionId,
        history: history,
        model: requestedModel,
        timeout: const Duration(seconds: 20),
        onEvent: (event) {
          final type = event['type'];
          if (type == 'thinking' && event['steps'] is List) {
            final steps = (event['steps'] as List).map((s) => s.toString()).toList();
            if (steps.isNotEmpty) {
              onThinking?.call(steps);
            }
          } else if (type == 'delta' && event['content'] is String) {
            final delta = event['content'] as String;
            fullResponse.write(delta);
            onDelta?.call(delta);
          } else if (type == 'error' && event['error'] is String) {
            streamError = event['error'] as String;
          } else if (type == 'done') {
            if (event['sample_id'] is String) {
              onSampleIdResolved?.call(event['sample_id'] as String);
            }
            if (event['model_used'] is String) {
              capturedModel = event['model_used'] as String;
            }
            if (fullResponse.isEmpty && event['reflection'] is String) {
              final refl = event['reflection'] as String;
              fullResponse.write(refl);
              onDelta?.call(refl);
            }
          }
        },
      );

      final result = fullResponse.toString().trim();
      if (result.isNotEmpty) {
        onSourceResolved?.call(capturedModel ?? 'NEXUS Multi-Model ($requestedModel)');
        return result;
      }
      if (streamError != null) {
        throw Exception(streamError);
      }
    } catch (err) {
      if (streamError != null) {
        rethrow;
      }
      // Server unreachable; fall through to local Ollama (for auto/llama) or On-Device ML
    }

    // 3. Fast Ollama check (1.8s timeout max) only when Auto or local Llama is requested
    final allowLocalOllama = requestedModel == 'auto' ||
        requestedModel.toLowerCase().contains('llama') ||
        requestedModel.toLowerCase().contains('ollama');
    if (allowLocalOllama) {
      try {
      final ollamaUri = Uri.parse(ApiConfig.ollamaChatUrl);
      final res = await _client.post(
        ollamaUri,
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'model': 'llama3.2',
          'messages': [
            {
              'role': 'system',
              'content': 'You are NEXUS AI, an offline intelligence assistant. Provide a well-structured markdown response.'
            },
            {'role': 'user', 'content': message},
          ],
          'stream': false,
        }),
      ).timeout(const Duration(milliseconds: 1800));

      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        final content = data['message']?['content']?.toString();
        if (content != null && content.trim().isNotEmpty) {
          final text = content.trim();
          onDelta?.call(text);
          onSourceResolved?.call('Ollama Llama 3.2');
          return text;
        }
      }
    } catch (_) {
      // Fall through to on-device ML engine
    }
    }

    // 4. Robust On-Device Machine Learning Engine (Zero Latency • 100% Offline • Zero Network Required)
    return _runOnDeviceEngine(
      message: message,
      onThinking: onThinking,
      onDelta: onDelta,
      onSourceResolved: onSourceResolved,
      label: 'On-Device ML-Core (Autonomous Offline)',
    );
  }

  Future<String> _runOnDeviceEngine({
    required String message,
    required void Function(List<String> steps)? onThinking,
    required void Function(String delta)? onDelta,
    required void Function(String source)? onSourceResolved,
    required String label,
  }) async {
    onSourceResolved?.call(label);
    final mlResult = LocalMlEngine.infer(message);

    // Emit real reasoning steps
    onThinking?.call(mlResult.reasoningSteps);

    // Simulate smooth neural token delivery
    final words = mlResult.response.split(' ');
    for (var i = 0; i < words.length; i += 3) {
      final chunkEnd = (i + 3 < words.length) ? i + 3 : words.length;
      final chunk = words.sublist(i, chunkEnd).join(' ') + (chunkEnd < words.length ? ' ' : '');
      onDelta?.call(chunk);
      await Future.delayed(const Duration(milliseconds: 12));
    }

    return mlResult.response;
  }

  /// Sends user feedback (thumbs up/down) to the server for model training and dataset collection
  Future<bool> sendFeedback({
    required String sampleId,
    required int rating, // 1 for thumbs up, -1 for thumbs down
    String? feedback,
  }) async {
    try {
      final uri = Uri.parse(ApiConfig.feedbackUrl);
      final res = await _client.post(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'bypass-tunnel-reminder': 'true',
        },
        body: jsonEncode({
          'sample_id': sampleId,
          'rating': rating,
          if (feedback != null) 'feedback': feedback,
        }),
      ).timeout(const Duration(seconds: 4));
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  void dispose() => _client.close();
}
