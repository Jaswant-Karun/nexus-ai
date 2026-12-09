import '../config/api_config.dart';
import 'api_service.dart';

class AiServiceException implements Exception {
  final String message;
  final int? statusCode;

  const AiServiceException(this.message, {this.statusCode});

  @override
  String toString() => message;
}

class AiService {
  AiService._();
  static final AiService instance = AiService._();

  /// Fetch configured model providers from Core API (`GET /v1/models`).
  Future<List<Map<String, dynamic>>> getAvailableModels() async {
    try {
      final data = await ApiService.instance.get(
        ApiConfig.modelsListUrl,
        timeout: const Duration(seconds: 8),
      );
      if (data is List) {
        return data.cast<Map<String, dynamic>>();
      }
      if (data is Map<String, dynamic> && data['data'] is List) {
        return (data['data'] as List).cast<Map<String, dynamic>>();
      }
      return [];
    } on ApiException catch (err) {
      throw AiServiceException(err.message, statusCode: err.statusCode);
    } catch (err) {
      throw AiServiceException('Cannot reach model service: $err');
    }
  }

  /// Fetch real autonomous agents from canonical Web BFF (`/api/agents/catalog`)
  /// or FastAPI Gateway (`/api/v1/agents`) or organization database (`/api/agents`).
  Future<Map<String, dynamic>> fetchAgents() async {
    await ApiConfig.init();
    final candidates = <String>[
      ApiConfig.agentsListUrl,
      ApiConfig.gatewayAgentsListUrl,
      ApiConfig.webAgentsUrl,
    ];

    ApiException? lastApiErr;
    for (final url in candidates) {
      try {
        final data = await ApiService.instance.get(url, timeout: const Duration(seconds: 8));
        if (data is Map<String, dynamic>) {
          if (data['agents'] is List) {
            return {
              'source': url.contains(':8080') ? 'gateway' : 'ai-service',
              'active_provider': data['active_provider'] ?? 'auto',
              'active_model': data['active_model'] ?? '',
              'agents': (data['agents'] as List).cast<Map<String, dynamic>>(),
            };
          }
          if (data['data'] is List) {
            final meta = data['meta'] as Map<String, dynamic>?;
            return {
              'source': url.contains('/v1/agents') ? 'gateway' : 'web-db',
              'active_provider': meta?['active_provider'] ?? 'configured',
              'active_model': meta?['active_model'] ?? 'multi-model',
              'agents': (data['data'] as List).cast<Map<String, dynamic>>(),
            };
          }
        }
      } on ApiException catch (err) {
        lastApiErr = err;
        if (err.statusCode == 401 || err.statusCode == 403) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }

    throw AiServiceException(
      lastApiErr?.message ?? 'Unable to reach NEXUS AI agent registry. Check Backend Settings.',
      statusCode: lastApiErr?.statusCode ?? 503,
    );
  }

  /// Execute an individual Python agent via authenticated proxy (`POST /api/ai/api/v1/agents/run`).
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
      final data = await ApiService.instance.post(
        ApiConfig.agentsRunUrl,
        body: {
          'agent_type': agentType,
          'task': cleanTask,
          'context': context.trim(),
        },
        timeout: const Duration(seconds: 60),
      );
      if (data is Map<String, dynamic>) {
        if (data['data'] is Map<String, dynamic> && data['answer'] == null) {
          return data['data'] as Map<String, dynamic>;
        }
        return data;
      }
      throw const AiServiceException('Invalid agent execution response.');
    } on ApiException catch (err) {
      throw AiServiceException(err.message, statusCode: err.statusCode);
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
      final data = await ApiService.instance.post(
        url,
        body: {
          'problem': clean,
          if (context != null && context.trim().isNotEmpty) 'context': context.trim(),
        },
        timeout: const Duration(seconds: 60),
      );
      if (data is Map<String, dynamic>) {
        if (data['data'] is Map<String, dynamic> && data['execution'] == null) {
          return data['data'] as Map<String, dynamic>;
        }
        return data;
      }
      throw const AiServiceException('Invalid orchestration response.');
    } on ApiException catch (err) {
      throw AiServiceException(err.message, statusCode: err.statusCode);
    } catch (err) {
      throw AiServiceException('Orchestration service unavailable: $err');
    }
  }

  /// Request multi-agent orchestration plan (`POST /api/orchestration/plan`).
  Future<Map<String, dynamic>> createPlan(String problem, {String? context}) {
    return _postOrchestration(ApiConfig.orchestrationPlanUrl, problem, context: context);
  }

  /// Execute the multi-agent council (`POST /api/orchestration/execute`).
  Future<Map<String, dynamic>> executeOrchestration(String problem, {String? context}) {
    return _postOrchestration(ApiConfig.orchestrationExecuteUrl, problem, context: context);
  }

  /// Generate a validated solution report (`POST /api/orchestration/report`).
  Future<Map<String, dynamic>> generateSolutionReport(String problem, {String? context}) {
    return _postOrchestration(ApiConfig.orchestrationReportUrl, problem, context: context);
  }
}
