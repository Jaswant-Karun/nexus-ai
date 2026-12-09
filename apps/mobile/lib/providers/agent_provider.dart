import 'package:flutter/foundation.dart';
import '../models/agent.dart';
import '../services/ai_service.dart';

class AgentProvider extends ChangeNotifier {
  AgentProvider();

  List<AgentSpec> agents = const [];
  List<AgentExecutionRecord> executions = const [];
  String activeProvider = 'auto';
  String activeModel = 'auto';
  int totalExecutions = 0;
  double fleetSuccessRate = 0.0;
  bool loading = false;
  String? error;

  Future<void> refreshRegistry() async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final raw = await AiService.instance.fetchAgents();
      activeProvider = (raw['active_provider'] ?? 'auto').toString();
      activeModel = (raw['active_model'] ?? 'auto').toString();
      final list = (raw['agents'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentSpec.fromJson)
          .toList();
      agents = list;
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> refreshExecutions({String? agentType, String? status, int limit = 50}) async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final raw = await AiService.instance.fetchAgentExecutions(
        agentType: agentType,
        status: status,
        limit: limit,
      );
      executions = (raw['executions'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentExecutionRecord.fromJson)
          .toList();
      final metrics = raw['metrics'] as Map<String, dynamic>? ?? const {};
      totalExecutions = (metrics['total_executions'] as num?)?.toInt() ?? executions.length;
      fleetSuccessRate = (metrics['success_rate'] as num?)?.toDouble() ?? 0.0;
    } catch (e) {
      error = e.toString();
    } finally {
      loading = false;
      notifyListeners();
    }
  }
}
