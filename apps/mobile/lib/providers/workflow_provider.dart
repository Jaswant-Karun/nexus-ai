import 'package:flutter/foundation.dart';
import '../models/workflow.dart';
import '../services/ai_service.dart';

class WorkflowProvider extends ChangeNotifier {
  WorkflowProvider();

  AwseOrchestrationResult? activeResult;
  List<AwseExecutionSummary> history = const [];
  bool loading = false;
  bool running = false;
  String? error;

  Future<void> refreshHistory({int limit = 25}) async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final rows = await AiService.instance.listAwseExecutions(limit: limit);
      history = rows.map(AwseExecutionSummary.fromJson).toList();
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<AwseOrchestrationResult?> planProblem(
    String problem, {
    String? context,
    Map<String, String>? clarifications,
    String executionMode = 'auto',
  }) async {
    running = true;
    error = null;
    notifyListeners();
    try {
      final raw = await AiService.instance.createPlan(
        problem,
        context: context,
        clarifications: clarifications,
        executionMode: executionMode,
      );
      activeResult = AwseOrchestrationResult.fromJson(raw);
      return activeResult;
    } catch (e) {
      error = e.toString();
      return null;
    } finally {
      running = false;
      notifyListeners();
    }
  }

  Future<AwseOrchestrationResult?> executeProblem(
    String problem, {
    String? context,
    Map<String, String>? clarifications,
    String executionMode = 'auto',
  }) async {
    running = true;
    error = null;
    notifyListeners();
    try {
      final raw = await AiService.instance.executeOrchestration(
        problem,
        context: context,
        clarifications: clarifications,
        executionMode: executionMode,
      );
      activeResult = AwseOrchestrationResult.fromJson(raw);
      return activeResult;
    } catch (e) {
      error = e.toString();
      return null;
    } finally {
      running = false;
      notifyListeners();
    }
  }
}
