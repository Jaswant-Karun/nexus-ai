import 'dart:convert';
import '../config/api_config.dart';
import 'api_service.dart';

class WorkflowExecutionResult {
  final bool success;
  final String workflow;
  final String output;
  final String engine;
  final int durationMs;
  final String executedAt;

  const WorkflowExecutionResult({
    required this.success,
    required this.workflow,
    required this.output,
    required this.engine,
    required this.durationMs,
    required this.executedAt,
  });

  factory WorkflowExecutionResult.fromJson(Map<String, dynamic> json) {
    return WorkflowExecutionResult(
      success: json['success'] == true,
      workflow: (json['workflow'] ?? 'NEXUS Autonomous Pipeline').toString(),
      output: json['output'] is String
          ? json['output'].toString()
          : jsonEncode(json['output'] ?? json),
      engine: (json['engine'] ?? 'n8n/nexus').toString(),
      durationMs: (json['executionDurationMs'] as int?) ?? 0,
      executedAt: (json['executedAt'] ?? DateTime.now().toIso8601String()).toString(),
    );
  }
}

class WorkflowService {
  WorkflowService._();
  static final WorkflowService instance = WorkflowService._();

  /// Check whether the authenticated n8n workflow proxy is online.
  Future<bool> checkN8nOnline() async {
    try {
      final data = await ApiService.instance.get(
        ApiConfig.n8nWorkflowsUrl,
        timeout: const Duration(seconds: 4),
      );
      return data is Map<String, dynamic> && data['status'] == 'ONLINE';
    } catch (_) {
      return false;
    }
  }

  /// Trigger a workflow through the authenticated Next.js n8n proxy or orchestration endpoint.
  Future<WorkflowExecutionResult> triggerWorkflow({
    required String workflowId,
    required String workflowName,
    String? goal,
    bool useN8n = true,
  }) async {
    final startTime = DateTime.now();

    if (useN8n) {
      final data = await ApiService.instance.post(
        ApiConfig.n8nWorkflowsUrl,
        body: {
          'type': workflowId.contains('multi') || workflowId == 'wf-multi-agent'
              ? 'multi-agent'
              : 'single',
          'goal': goal ?? 'Execute $workflowName with automated validation',
          'prompt': goal ?? 'Execute $workflowName with automated validation',
        },
        timeout: const Duration(seconds: 35),
      );
      if (data is Map<String, dynamic>) {
        return WorkflowExecutionResult.fromJson(data);
      }
      throw const ApiException('Invalid response from n8n workflow service.');
    }

    final data = await ApiService.instance.post(
      ApiConfig.backendOrchestrationUrl,
      body: {
        'problem': goal ?? 'Orchestrate pipeline: $workflowName',
      },
      timeout: const Duration(seconds: 45),
    );
    final duration = DateTime.now().difference(startTime).inMilliseconds;
    if (data is Map<String, dynamic>) {
      final payload = (data['data'] is Map<String, dynamic>) ? data['data'] as Map<String, dynamic> : data;
      final exec = payload['execution'];
      final summary = exec is Map ? exec['final_output'] : null;
      return WorkflowExecutionResult(
        success: true,
        workflow: workflowName,
        output: summary?.toString() ?? jsonEncode(payload),
        engine: 'core-orchestrator',
        durationMs: duration,
        executedAt: DateTime.now().toIso8601String(),
      );
    }

    throw const ApiException('Invalid response from orchestration engine.');
  }
}
