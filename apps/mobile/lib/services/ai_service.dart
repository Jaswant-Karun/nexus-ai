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

  /// Fetch centralized model catalog (prefers canonical Web `/api/models`, falls back to AI service & Core API).
  Future<Map<String, dynamic>> getModelCatalog() async {
    await ApiConfig.init();
    try {
      final webData = await ApiService.instance.get(
        ApiConfig.modelsCatalogUrl,
        timeout: const Duration(seconds: 6),
      );
      if (webData is Map<String, dynamic> && webData['providers'] is List) {
        return webData;
      }
    } catch (_) {
      // Fallback to Python AI service or Core API below
    }

    try {
      final aiData = await ApiService.instance.get(
        ApiConfig.aiModelsCatalogUrl,
        timeout: const Duration(seconds: 6),
      );
      if (aiData is Map<String, dynamic> && aiData['providers'] is List) {
        return {
          'auto': true,
          'anyAvailable': (aiData['providers'] as List).any((p) => p is Map && p['available'] == true),
          'primaryProvider': (aiData['priority'] is List && (aiData['priority'] as List).isNotEmpty)
              ? (aiData['priority'] as List).first
              : 'gemini',
          'providers': aiData['providers'],
          'allModels': aiData['models'] ?? [],
        };
      }
    } catch (_) {}

    final coreProviders = await getAvailableModels();
    return {
      'auto': true,
      'anyAvailable': coreProviders.any((p) => p['available'] == true),
      'providers': coreProviders,
      'allModels': coreProviders
          .expand((p) => (p['models'] as List? ?? const []))
          .toList(),
    };
  }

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

  /// Execute an individual Python specialist agent via authenticated Web BFF with Gateway fallback.
  Future<Map<String, dynamic>> runAgent({
    required String agentType,
    required String task,
    String context = '',
    List<String> documents = const [],
    String model = 'auto',
    double? temperature,
    double? timeoutSeconds,
  }) async {
    final cleanTask = task.trim();
    if (cleanTask.isEmpty) {
      throw const AiServiceException('Task cannot be empty.');
    }

    final payload = <String, dynamic>{
      'agent_type': agentType,
      'task': cleanTask,
      'context': context.trim(),
      if (documents.isNotEmpty) 'documents': documents,
      'model': model.trim().isEmpty ? 'auto' : model.trim(),
      if (temperature != null) 'temperature': temperature,
      if (timeoutSeconds != null) 'timeout_seconds': timeoutSeconds,
    };

    ApiException? lastErr;
    for (final url in [ApiConfig.agentsRunUrl, ApiConfig.gatewayAgentsRunUrl]) {
      try {
        final data = await ApiService.instance.post(
          url,
          body: payload,
          timeout: const Duration(seconds: 60),
        );
        if (data is Map<String, dynamic>) {
          if (data['data'] is Map<String, dynamic> && data['answer'] == null) {
            return data['data'] as Map<String, dynamic>;
          }
          return data;
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode != null && err.statusCode != 502 && err.statusCode != 503 && err.statusCode != 404) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }

    throw AiServiceException(
      lastErr?.message ?? 'Agent service unavailable.',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  /// Fetch detail specification, metrics, and recent executions for a single registered agent.
  Future<Map<String, dynamic>> getAgentDetail(String agentType) async {
    await ApiConfig.init();
    final encoded = Uri.encodeComponent(agentType.trim().toLowerCase());
    ApiException? lastErr;
    for (final url in [
      ApiConfig.agentDetailUrl(encoded),
      ApiConfig.gatewayAgentDetailUrl(encoded),
    ]) {
      try {
        final data = await ApiService.instance.get(url, timeout: const Duration(seconds: 10));
        if (data is Map<String, dynamic>) {
          if (data['data'] is Map<String, dynamic> && data['agent'] == null) {
            return data['data'] as Map<String, dynamic>;
          }
          return data;
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode == 401 || err.statusCode == 403 || err.statusCode == 404) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }
    throw AiServiceException(
      lastErr?.message ?? 'Unable to load agent details.',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  /// Persist runtime configuration overrides (`enabled`, `default_model`, `temperature`, `timeout_seconds`, `max_retries`).
  Future<Map<String, dynamic>> updateAgentConfig(
    String agentType,
    Map<String, dynamic> patch,
  ) async {
    await ApiConfig.init();
    final encoded = Uri.encodeComponent(agentType.trim().toLowerCase());
    ApiException? lastErr;
    for (final url in [
      ApiConfig.agentDetailUrl(encoded),
      ApiConfig.gatewayAgentDetailUrl(encoded),
    ]) {
      try {
        final data = await ApiService.instance.patch(
          url,
          body: patch,
          timeout: const Duration(seconds: 10),
        );
        if (data is Map<String, dynamic>) {
          if (data['data'] is Map<String, dynamic> && data['agent'] == null) {
            return data['data'] as Map<String, dynamic>;
          }
          return data;
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode == 401 || err.statusCode == 403 || err.statusCode == 404) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }
    throw AiServiceException(
      lastErr?.message ?? 'Unable to update agent configuration.',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  /// Fetch persisted agent execution history and aggregated performance metrics.
  Future<Map<String, dynamic>> fetchAgentExecutions({
    String? agentType,
    String? status,
    int limit = 50,
  }) async {
    await ApiConfig.init();
    final qp = <String, String>{'limit': limit.toString()};
    if (agentType != null && agentType.trim().isNotEmpty) {
      qp['agent_type'] = agentType.trim().toLowerCase();
    }
    if (status != null && status.trim().isNotEmpty) {
      qp['status'] = status.trim().toLowerCase();
    }
    final query = Uri(queryParameters: qp).query;
    ApiException? lastErr;
    for (final base in [
      ApiConfig.agentsExecutionsUrl,
      ApiConfig.gatewayAgentsExecutionsUrl,
    ]) {
      try {
        final data = await ApiService.instance.get('$base?$query', timeout: const Duration(seconds: 10));
        if (data is Map<String, dynamic>) {
          if (data['data'] is Map<String, dynamic> && data['executions'] == null) {
            return data['data'] as Map<String, dynamic>;
          }
          return data;
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode == 401 || err.statusCode == 403) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }
    throw AiServiceException(
      lastErr?.message ?? 'Unable to fetch agent executions.',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  Future<Map<String, dynamic>> _postOrchestration(
    String url,
    String problem, {
    String? context,
    Map<String, String>? clarifications,
    String executionMode = 'auto',
    String? requestId,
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
          if (clarifications != null && clarifications.isNotEmpty) 'clarifications': clarifications,
          'execution_mode': executionMode,
          if (requestId != null && requestId.trim().isNotEmpty) 'request_id': requestId.trim(),
        },
        timeout: const Duration(seconds: 90),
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
  Future<Map<String, dynamic>> createPlan(
    String problem, {
    String? context,
    Map<String, String>? clarifications,
    String executionMode = 'auto',
  }) {
    return _postOrchestration(
      ApiConfig.orchestrationPlanUrl,
      problem,
      context: context,
      clarifications: clarifications,
      executionMode: executionMode,
    );
  }

  /// Execute the multi-agent council (`POST /api/orchestration/execute`).
  Future<Map<String, dynamic>> executeOrchestration(
    String problem, {
    String? context,
    Map<String, String>? clarifications,
    String executionMode = 'auto',
  }) {
    return _postOrchestration(
      ApiConfig.orchestrationExecuteUrl,
      problem,
      context: context,
      clarifications: clarifications,
      executionMode: executionMode,
    );
  }

  /// Generate a validated solution report (`POST /api/orchestration/report`).
  Future<Map<String, dynamic>> generateSolutionReport(
    String problem, {
    String? context,
    String? requestId,
  }) {
    return _postOrchestration(
      ApiConfig.orchestrationReportUrl,
      problem,
      context: context,
      requestId: requestId,
    );
  }

  /// Fetch persisted AWSE execution history (`GET /api/orchestration/executions`).
  Future<List<Map<String, dynamic>>> listAwseExecutions({int limit = 25}) async {
    await ApiConfig.init();
    ApiException? lastErr;
    for (final url in [
      '${ApiConfig.orchestrationExecutionsUrl}?limit=$limit',
      '${ApiConfig.gatewayOrchestrationExecutionsUrl}?limit=$limit',
    ]) {
      try {
        final data = await ApiService.instance.get(url, timeout: const Duration(seconds: 10));
        if (data is List) {
          return data.whereType<Map<String, dynamic>>().toList();
        }
        if (data is Map<String, dynamic> && data['data'] is List) {
          return (data['data'] as List).whereType<Map<String, dynamic>>().toList();
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode == 401 || err.statusCode == 403) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }
    throw AiServiceException(
      lastErr?.message ?? 'Unable to fetch AWSE execution history.',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  /// Fetch full persisted AWSE execution detail (`GET /api/orchestration/executions/:id`).
  Future<Map<String, dynamic>> getAwseExecutionDetail(String executionId) async {
    await ApiConfig.init();
    final encoded = Uri.encodeComponent(executionId.trim());
    ApiException? lastErr;
    for (final url in [
      ApiConfig.orchestrationExecutionDetailUrl(encoded),
      ApiConfig.gatewayOrchestrationExecutionDetailUrl(encoded),
    ]) {
      try {
        final data = await ApiService.instance.get(url, timeout: const Duration(seconds: 10));
        if (data is Map<String, dynamic>) {
          if (data['data'] is Map<String, dynamic> && data['execution'] == null) {
            return data['data'] as Map<String, dynamic>;
          }
          return data;
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode == 401 || err.statusCode == 403 || err.statusCode == 404) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }
    throw AiServiceException(
      lastErr?.message ?? 'Unable to load AWSE execution.',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  Future<Map<String, dynamic>> _controlAwseExecution(String executionId, String op) async {
    await ApiConfig.init();
    final encoded = Uri.encodeComponent(executionId.trim());
    final webUrl = op == 'cancel'
        ? ApiConfig.orchestrationExecutionCancelUrl(encoded)
        : ApiConfig.orchestrationExecutionRetryUrl(encoded);
    final gwUrl = op == 'cancel'
        ? ApiConfig.gatewayOrchestrationExecutionCancelUrl(encoded)
        : ApiConfig.gatewayOrchestrationExecutionRetryUrl(encoded);

    ApiException? lastErr;
    for (final url in [webUrl, gwUrl]) {
      try {
        final data = await ApiService.instance.post(
          url,
          body: const {},
          timeout: const Duration(seconds: 90),
        );
        if (data is Map<String, dynamic>) {
          if (data['data'] is Map<String, dynamic> && data['execution'] == null) {
            return data['data'] as Map<String, dynamic>;
          }
          return data;
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode == 401 || err.statusCode == 403 || err.statusCode == 404) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      }
    }
    throw AiServiceException(
      lastErr?.message ?? 'Unable to $op AWSE execution.',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  Future<Map<String, dynamic>> cancelAwseExecution(String executionId) =>
      _controlAwseExecution(executionId, 'cancel');

  Future<Map<String, dynamic>> retryAwseExecution(String executionId) =>
      _controlAwseExecution(executionId, 'retry');

  Future<Map<String, dynamic>> _getLocalIntelligenceEndpoint(String path) async {
    await ApiConfig.init();
    final webUrl = '${ApiConfig.webApiBaseUrl}/api/ai$path';
    final directUrl = '${ApiConfig.aiServiceBaseUrl}$path';
    ApiException? lastErr;
    for (final url in [webUrl, directUrl]) {
      try {
        final data = await ApiService.instance.get(
          url,
          timeout: const Duration(seconds: 8),
        );
        if (data is Map<String, dynamic>) {
          return data;
        }
      } on ApiException catch (err) {
        lastErr = err;
        if (err.statusCode == 401 || err.statusCode == 403) {
          throw AiServiceException(err.message, statusCode: err.statusCode);
        }
      } catch (_) {}
    }
    throw AiServiceException(
      lastErr?.message ?? 'Local intelligence endpoint unavailable ($path).',
      statusCode: lastErr?.statusCode ?? 503,
    );
  }

  Future<Map<String, dynamic>> getLocalModelsHealth() =>
      _getLocalIntelligenceEndpoint('/api/v1/models/health?live=false');

  Future<Map<String, dynamic>> getSpecializedModels() =>
      _getLocalIntelligenceEndpoint('/api/v1/models/specialized');

  Future<Map<String, dynamic>> getAgentsBusHealth() =>
      _getLocalIntelligenceEndpoint('/api/v1/agents/health');

  Future<Map<String, dynamic>> getAwseHealth() =>
      _getLocalIntelligenceEndpoint('/api/v1/awse/health');

  Future<Map<String, dynamic>> getKnowledgeEngineHealth() =>
      _getLocalIntelligenceEndpoint('/api/v1/knowledge/health');

  Future<Map<String, dynamic>> getMemoryEngineHealth() =>
      _getLocalIntelligenceEndpoint('/api/v1/memory/health');

  Future<Map<String, dynamic>> getApiDependencyStatus() =>
      _getLocalIntelligenceEndpoint('/api/v1/memory/dependencies');
}
