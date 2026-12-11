import '../config/api_config.dart';
import '../models/workflow.dart';
import 'api_service.dart';

class WorkflowExecutionResult {
  final bool success;
  final String output;
  final String? error;
  final String executionMode;
  final int elapsedMs;

  const WorkflowExecutionResult({
    required this.success,
    required this.output,
    this.error,
    required this.executionMode,
    required this.elapsedMs,
  });
}

class WorkflowService {
  WorkflowService._();
  static final WorkflowService instance = WorkflowService._();

  Map<String, dynamic> _unwrapMap(dynamic res) {
    if (res is Map<String, dynamic>) {
      if (res['data'] is Map<String, dynamic>) {
        return res['data'] as Map<String, dynamic>;
      }
      return res;
    }
    return const <String, dynamic>{};
  }

  List<Map<String, dynamic>> _unwrapList(dynamic res) {
    if (res is Map<String, dynamic> && res['data'] is List) {
      return (res['data'] as List).whereType<Map<String, dynamic>>().toList();
    }
    if (res is List) {
      return res.whereType<Map<String, dynamic>>().toList();
    }
    return const [];
  }

  Future<List<SavedWorkflowModel>> listWorkflows() async {
    final res = await ApiService.instance.get(ApiConfig.workflowsUrl);
    return _unwrapList(res).map(SavedWorkflowModel.fromJson).toList();
  }

  Future<SavedWorkflowModel> getWorkflow(String id) async {
    final res = await ApiService.instance.get(ApiConfig.workflowDetailUrl(id));
    return SavedWorkflowModel.fromJson(_unwrapMap(res));
  }

  Future<SavedWorkflowModel> restoreVersion(String id, int version) async {
    final res = await ApiService.instance.post(
      ApiConfig.workflowVersionRestoreUrl(id, version),
      body: const {},
    );
    return SavedWorkflowModel.fromJson(_unwrapMap(res));
  }

  Future<DagExecutionDetail> executeWorkflow(
    String id, {
    Map<String, dynamic> input = const {},
    bool wait = false,
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.workflowExecuteUrl(id),
      body: {'input': input, 'triggerType': 'MANUAL', 'wait': wait},
      timeout: const Duration(seconds: 60),
    );
    return DagExecutionDetail.fromJson(_unwrapMap(res));
  }

  Future<List<DagExecutionSummary>> listExecutions({
    String? workflowId,
    String? status,
    int limit = 30,
  }) async {
    final params = <String, String>{'limit': '$limit'};
    if (workflowId != null && workflowId.isNotEmpty) params['workflowId'] = workflowId;
    if (status != null && status.isNotEmpty) params['status'] = status;
    final uri = Uri.parse(ApiConfig.workflowExecutionsUrl).replace(queryParameters: params);
    final res = await ApiService.instance.get(uri.toString());
    return _unwrapList(res).map(DagExecutionSummary.fromJson).toList();
  }

  Future<DagExecutionDetail> getExecution(String execId) async {
    final res = await ApiService.instance.get(ApiConfig.workflowExecutionDetailUrl(execId));
    return DagExecutionDetail.fromJson(_unwrapMap(res));
  }

  Future<DagExecutionDetail> cancelExecution(String execId) async {
    final res = await ApiService.instance.post(
      ApiConfig.workflowExecutionCancelUrl(execId),
      body: const {},
    );
    return DagExecutionDetail.fromJson(_unwrapMap(res));
  }

  Future<DagExecutionDetail> retryExecution(String execId) async {
    final res = await ApiService.instance.post(
      ApiConfig.workflowExecutionRetryUrl(execId),
      body: const {'wait': true},
      timeout: const Duration(seconds: 60),
    );
    return DagExecutionDetail.fromJson(_unwrapMap(res));
  }

  Future<DagExecutionDetail> approveExecution(
    String execId, {
    required String decision,
    String? note,
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.workflowExecutionApproveUrl(execId),
      body: {'decision': decision, if (note != null && note.isNotEmpty) 'note': note, 'wait': true},
      timeout: const Duration(seconds: 60),
    );
    return DagExecutionDetail.fromJson(_unwrapMap(res));
  }

  Future<List<DagScheduleItem>> listSchedules() async {
    final res = await ApiService.instance.get(ApiConfig.workflowSchedulesUrl);
    return _unwrapList(res).map(DagScheduleItem.fromJson).toList();
  }

  /// Backward-compatible legacy AWSE / n8n trigger helper.
  Future<WorkflowExecutionResult> triggerWorkflow({
    required String workflowType,
    required String goal,
    String? agentRole,
    String? problemStatement,
  }) async {
    final sw = Stopwatch()..start();
    try {
      final response = await ApiService.instance.post(
        ApiConfig.orchestrationExecuteUrl,
        body: {
          'problem': problemStatement ?? goal,
          'context': 'Triggered from mobile workflow ($workflowType / ${agentRole ?? 'auto'})',
          'execution_mode': 'auto',
        },
        timeout: const Duration(seconds: 45),
      );
      sw.stop();
      final map = _unwrapMap(response);
      final execMap = map['execution'] as Map<String, dynamic>? ?? const {};
      final finalOut = execMap['final_output']?.toString() ?? '';
      return WorkflowExecutionResult(
        success: true,
        output: finalOut.isNotEmpty ? finalOut : 'Workflow executed cleanly.',
        executionMode: 'awse',
        elapsedMs: sw.elapsedMilliseconds,
      );
    } catch (e) {
      sw.stop();
      return WorkflowExecutionResult(
        success: false,
        output: '',
        error: e.toString(),
        executionMode: 'awse',
        elapsedMs: sw.elapsedMilliseconds,
      );
    }
  }
}
