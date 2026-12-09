import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/api_config.dart';
import 'auth_service.dart';

class AiServiceException implements Exception {
  final String message;
  final int? statusCode;

  const AiServiceException(this.message, {this.statusCode});

  @override
  String toString() => message;
}

class AiService {
  AiService._({http.Client? client}) : _client = client ?? http.Client();
  static final AiService instance = AiService._();

  final http.Client _client;

  Map<String, String> _headers() {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    final token = AuthService.instance.token;
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  /// Fetch configured model providers from FastAPI Core API (`GET /v1/models`).
  Future<List<Map<String, dynamic>>> getAvailableModels() async {
    try {
      final res = await _client
          .get(Uri.parse(ApiConfig.modelsListUrl), headers: _headers())
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (data is List) {
          return data.cast<Map<String, dynamic>>();
        }
      }
      throw AiServiceException(
        'Failed to load models (HTTP ${res.statusCode}).',
        statusCode: res.statusCode,
      );
    } on AiServiceException {
      rethrow;
    } catch (err) {
      throw AiServiceException('Cannot reach model service at ${ApiConfig.backendBaseUrl}: $err');
    }
  }

  /// Fetch real autonomous agents from FastAPI AI Service (`/api/v1/agents/list`)
  /// or Web BFF (`/api/agents`).
  Future<Map<String, dynamic>> fetchAgents() async {
    try {
      final res = await _client
          .get(Uri.parse(ApiConfig.agentsListUrl), headers: _headers())
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (data is Map<String, dynamic> && data['agents'] is List) {
          return {
            'source': 'ai-service',
            'active_provider': data['active_provider'] ?? 'auto',
            'active_model': data['active_model'] ?? '',
            'agents': (data['agents'] as List).cast<Map<String, dynamic>>(),
          };
        }
      }
    } catch (_) {
      // Try Web BFF fallback if AI service port isn't exposed directly
    }

    try {
      final webRes = await _client
          .get(Uri.parse(ApiConfig.webAgentsUrl), headers: _headers())
          .timeout(const Duration(seconds: 8));
      if (webRes.statusCode == 200) {
        final data = jsonDecode(webRes.body);
        if (data is Map<String, dynamic> && data['data'] is List) {
          return {
            'source': 'web-db',
            'active_provider': 'configured',
            'active_model': 'multi-model',
            'agents': (data['data'] as List).cast<Map<String, dynamic>>(),
          };
        }
      }
      throw AiServiceException(
        'Agent registry returned HTTP ${webRes.statusCode}.',
        statusCode: webRes.statusCode,
      );
    } on AiServiceException {
      rethrow;
    } catch (err) {
      throw AiServiceException(
        'Unable to reach NEXUS AI agent registry. Verify server host in API Settings ($err).',
      );
    }
  }

  /// Execute an individual Python agent (`POST /api/v1/agents/run`).
  Future<Map<String, dynamic>> runAgent({
    required String agentType,
    required String task,
    String context = '',
  }) async {
    final cleanTask = task.trim();
    if (cleanTask.length < 3) {
      throw const AiServiceException('Task must be at least 3 characters.');
    }

    try {
      final res = await _client
          .post(
            Uri.parse(ApiConfig.agentsRunUrl),
            headers: _headers(),
            body: jsonEncode({
              'agent_type': agentType,
              'task': cleanTask,
              'context': context.trim(),
            }),
          )
          .timeout(const Duration(seconds: 60));

      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data is Map<String, dynamic>) {
        return data;
      }
      final detail = data is Map ? (data['detail'] ?? data['error']) : null;
      throw AiServiceException(
        detail?.toString() ?? 'Agent execution failed (HTTP ${res.statusCode}).',
        statusCode: res.statusCode,
      );
    } on AiServiceException {
      rethrow;
    } catch (err) {
      throw AiServiceException('Agent service unavailable: $err');
    }
  }

  Future<Map<String, dynamic>> _postOrchestration(
    String url,
    String problem, {
    String? context,
  }) async {
    final clean = problem.trim();
    if (clean.length < 10) {
      throw const AiServiceException('Problem description must be at least 10 characters.');
    }

    try {
      final res = await _client
          .post(
            Uri.parse(url),
            headers: _headers(),
            body: jsonEncode({
              'problem': clean,
              if (context != null && context.trim().isNotEmpty) 'context': context.trim(),
            }),
          )
          .timeout(const Duration(seconds: 60));

      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data is Map<String, dynamic>) {
        return data;
      }
      final detail = data is Map ? (data['detail'] ?? data['error']) : null;
      throw AiServiceException(
        detail?.toString() ?? 'Orchestration failed (HTTP ${res.statusCode}).',
        statusCode: res.statusCode,
      );
    } on AiServiceException {
      rethrow;
    } catch (err) {
      throw AiServiceException('Orchestration service unavailable: $err');
    }
  }

  /// Request multi-agent orchestration plan (`POST /v1/orchestration/plan`).
  Future<Map<String, dynamic>> createPlan(String problem, {String? context}) {
    return _postOrchestration(ApiConfig.orchestrationPlanUrl, problem, context: context);
  }

  /// Execute the multi-agent council (`POST /v1/orchestration/execute`).
  Future<Map<String, dynamic>> executeOrchestration(String problem, {String? context}) {
    return _postOrchestration(ApiConfig.orchestrationExecuteUrl, problem, context: context);
  }

  /// Generate a validated solution report (`POST /v1/orchestration/report`).
  Future<Map<String, dynamic>> generateSolutionReport(String problem, {String? context}) {
    return _postOrchestration(ApiConfig.orchestrationReportUrl, problem, context: context);
  }
}
