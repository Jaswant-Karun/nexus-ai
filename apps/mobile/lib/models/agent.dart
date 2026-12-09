class AgentToolSpec {
  final String name;
  final String description;
  final String requiredPermission;
  final bool readOnly;

  const AgentToolSpec({
    required this.name,
    required this.description,
    this.requiredPermission = 'agent:execute',
    this.readOnly = true,
  });

  factory AgentToolSpec.fromJson(Map<String, dynamic> json) {
    return AgentToolSpec(
      name: (json['name'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      requiredPermission: (json['required_permission'] ?? 'agent:execute').toString(),
      readOnly: json['read_only'] != false,
    );
  }
}

class AgentMetrics {
  final String agentType;
  final int totalRuns;
  final int successRuns;
  final int failedRuns;
  final int totalTokens;
  final double totalCostUsd;
  final double avgDurationMs;
  final double successRate;
  final String? lastRunAt;

  const AgentMetrics({
    required this.agentType,
    this.totalRuns = 0,
    this.successRuns = 0,
    this.failedRuns = 0,
    this.totalTokens = 0,
    this.totalCostUsd = 0.0,
    this.avgDurationMs = 0.0,
    this.successRate = 0.0,
    this.lastRunAt,
  });

  factory AgentMetrics.fromJson(Map<String, dynamic> json) {
    return AgentMetrics(
      agentType: (json['agent_type'] ?? '').toString(),
      totalRuns: (json['total_runs'] as num?)?.toInt() ?? 0,
      successRuns: (json['success_runs'] as num?)?.toInt() ?? 0,
      failedRuns: (json['failed_runs'] as num?)?.toInt() ?? 0,
      totalTokens: (json['total_tokens'] as num?)?.toInt() ?? 0,
      totalCostUsd: (json['total_cost_usd'] as num?)?.toDouble() ?? 0.0,
      avgDurationMs: (json['avg_duration_ms'] as num?)?.toDouble() ?? 0.0,
      successRate: (json['success_rate'] as num?)?.toDouble() ?? 0.0,
      lastRunAt: json['last_run_at']?.toString(),
    );
  }
}

class AgentSpec {
  final String type;
  final String folder;
  final String name;
  final String version;
  final String category;
  final String responsibility;
  final String description;
  final String icon;
  final bool enabled;
  final double temperature;
  final String defaultModel;
  final String preferredTaskType;
  final double timeoutSeconds;
  final int maxRetries;
  final List<String> permissions;
  final List<AgentToolSpec> tools;
  final List<String> useIn;
  final String exampleTask;
  final AgentMetrics metrics;

  const AgentSpec({
    required this.type,
    required this.folder,
    required this.name,
    required this.version,
    required this.category,
    required this.responsibility,
    required this.description,
    required this.icon,
    required this.enabled,
    required this.temperature,
    required this.defaultModel,
    required this.preferredTaskType,
    required this.timeoutSeconds,
    required this.maxRetries,
    required this.permissions,
    required this.tools,
    required this.useIn,
    required this.exampleTask,
    required this.metrics,
  });

  factory AgentSpec.fromJson(Map<String, dynamic> json) {
    final modelReq = json['model_requirements'] as Map<String, dynamic>? ?? const {};
    final policy = json['policy'] as Map<String, dynamic>? ?? const {};
    final metricsJson = json['metrics'] as Map<String, dynamic>? ?? const {};
    final type = (json['type'] ?? json['id'] ?? '').toString();

    return AgentSpec(
      type: type,
      folder: (json['folder'] ?? '$type-agent').toString(),
      name: (json['name'] ?? type).toString(),
      version: (json['version'] ?? '2.0.0').toString(),
      category: (json['category'] ?? 'General').toString(),
      responsibility: (json['responsibility'] ?? json['description'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      icon: (json['icon'] ?? '🤖').toString(),
      enabled: json['enabled'] != false,
      temperature: (json['temperature'] as num?)?.toDouble() ?? 0.2,
      defaultModel: (modelReq['default_model'] ?? 'auto').toString(),
      preferredTaskType: (modelReq['preferred_task_type'] ?? 'general').toString(),
      timeoutSeconds: (policy['timeout_seconds'] as num?)?.toDouble() ?? 45.0,
      maxRetries: (policy['max_retries'] as num?)?.toInt() ?? 2,
      permissions: ((json['permissions'] as List?) ?? const []).map((e) => e.toString()).toList(),
      tools: ((json['tools'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentToolSpec.fromJson)
          .toList(),
      useIn: ((json['use_in'] as List?) ?? const []).map((e) => e.toString()).toList(),
      exampleTask: (json['example_task'] ?? '').toString(),
      metrics: AgentMetrics.fromJson(
        metricsJson.isNotEmpty ? metricsJson : {'agent_type': type},
      ),
    );
  }
}

class AgentLogEntry {
  final String timestamp;
  final String level;
  final String event;
  final String message;
  final String agentType;

  const AgentLogEntry({
    required this.timestamp,
    required this.level,
    required this.event,
    required this.message,
    required this.agentType,
  });

  factory AgentLogEntry.fromJson(Map<String, dynamic> json) {
    return AgentLogEntry(
      timestamp: (json['timestamp'] ?? '').toString(),
      level: (json['level'] ?? 'INFO').toString(),
      event: (json['event'] ?? '').toString(),
      message: (json['message'] ?? '').toString(),
      agentType: (json['agent_type'] ?? '').toString(),
    );
  }
}

class AgentExecutionRecord {
  final String executionId;
  final String agent;
  final String agentType;
  final String version;
  final String task;
  final String status;
  final bool success;
  final String answer;
  final String modelUsed;
  final String providerUsed;
  final int tokensUsed;
  final double costUsd;
  final double durationMs;
  final int retries;
  final String? error;
  final List<AgentLogEntry> logs;
  final String timestamp;

  const AgentExecutionRecord({
    required this.executionId,
    required this.agent,
    required this.agentType,
    required this.version,
    required this.task,
    required this.status,
    required this.success,
    required this.answer,
    required this.modelUsed,
    required this.providerUsed,
    required this.tokensUsed,
    required this.costUsd,
    required this.durationMs,
    required this.retries,
    this.error,
    this.logs = const [],
    required this.timestamp,
  });

  factory AgentExecutionRecord.fromJson(Map<String, dynamic> json) {
    return AgentExecutionRecord(
      executionId: (json['execution_id'] ?? '').toString(),
      agent: (json['agent'] ?? '').toString(),
      agentType: (json['agent_type'] ?? '').toString(),
      version: (json['version'] ?? '2.0.0').toString(),
      task: (json['task'] ?? '').toString(),
      status: (json['status'] ?? 'unknown').toString(),
      success: json['success'] == true,
      answer: (json['answer'] ?? '').toString(),
      modelUsed: (json['model_used'] ?? 'auto').toString(),
      providerUsed: (json['provider_used'] ?? '').toString(),
      tokensUsed: (json['tokens_used'] as num?)?.toInt() ?? 0,
      costUsd: (json['cost_usd'] as num?)?.toDouble() ?? 0.0,
      durationMs: (json['duration_ms'] as num?)?.toDouble() ?? 0.0,
      retries: (json['retries'] as num?)?.toInt() ?? 0,
      error: json['error']?.toString(),
      logs: ((json['logs'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentLogEntry.fromJson)
          .toList(),
      timestamp: (json['timestamp'] ?? '').toString(),
    );
  }
}
