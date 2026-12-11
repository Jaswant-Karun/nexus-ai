import 'package:flutter/material.dart';
import '../../models/workflow.dart';
import '../../services/ai_service.dart';
import '../../services/workflow_service.dart';
import '../../theme/app_theme.dart';
import 'dag_execution_screen.dart';
import 'workflow_details.dart';
import 'workflow_execution.dart';
import 'workflow_history.dart';

class WorkflowListScreen extends StatefulWidget {
  const WorkflowListScreen({super.key});

  @override
  State<WorkflowListScreen> createState() => _WorkflowListScreenState();
}

class _WorkflowListScreenState extends State<WorkflowListScreen> {
  final TextEditingController _problemCtrl = TextEditingController();
  final TextEditingController _contextCtrl = TextEditingController();

  String _executionMode = 'auto';
  bool _submitting = false;
  String? _submitError;

  bool _loadingHistory = true;
  String? _historyError;
  List<SavedWorkflowModel> _savedWorkflows = const [];
  List<DagExecutionSummary> _dagRuns = const [];
  List<AwseExecutionSummary> _recentRuns = const [];

  static const _samples = <(String, String)>[
    (
      'Smart Irrigation',
      'Design a low-cost solar smart irrigation IoT architecture for small farmers under \$150 per acre.',
    ),
    (
      'Churn Prediction',
      'Build a SaaS customer churn triage pipeline combining RAG ticket history and escalation approvals.',
    ),
    (
      'Supply Chain',
      'Analyze multi-tier manufacturing delay risks and synthesize automated contingency playbooks.',
    ),
  ];

  @override
  void initState() {
    super.initState();
    _loadHistory();
  }

  @override
  void dispose() {
    _problemCtrl.dispose();
    _contextCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadHistory() async {
    setState(() {
      _loadingHistory = true;
      _historyError = null;
    });
    try {
      final results = await Future.wait([
        WorkflowService.instance.listWorkflows().catchError((_) => <SavedWorkflowModel>[]),
        WorkflowService.instance.listExecutions(limit: 8).catchError((_) => <DagExecutionSummary>[]),
        AiService.instance.listAwseExecutions(limit: 12),
      ]);
      if (!mounted) return;
      setState(() {
        _savedWorkflows = results[0] as List<SavedWorkflowModel>;
        _dagRuns = results[1] as List<DagExecutionSummary>;
        _recentRuns =
            (results[2] as List<Map<String, dynamic>>).map(AwseExecutionSummary.fromJson).toList();
        _loadingHistory = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _historyError = e.toString();
        _loadingHistory = false;
      });
    }
  }

  Future<void> _submitProblem({required bool execute}) async {
    final problem = _problemCtrl.text.trim();
    if (problem.length < 10) {
      setState(() => _submitError = 'Please enter at least 10 characters.');
      return;
    }
    setState(() {
      _submitting = true;
      _submitError = null;
    });
    try {
      final contextText = _contextCtrl.text.trim().isEmpty ? null : _contextCtrl.text.trim();
      final raw = execute
          ? await AiService.instance.executeOrchestration(
              problem,
              context: contextText,
              executionMode: _executionMode,
            )
          : await AiService.instance.createPlan(
              problem,
              context: contextText,
              executionMode: _executionMode,
            );
      final parsed = AwseOrchestrationResult.fromJson(raw);
      if (!mounted) return;
      setState(() => _submitting = false);
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => WorkflowExecutionScreen(
            executionId: parsed.executionId,
            initialResult: parsed,
          ),
        ),
      );
      _loadHistory();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _submitError = e.toString();
        _submitting = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Workflows & AWSE'),
        actions: [
          IconButton(
            tooltip: 'Run History',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const WorkflowHistoryScreen()),
              );
            },
            icon: const Icon(Icons.history_rounded),
          ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loadingHistory ? null : _loadHistory,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadHistory,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Saved DAG Workflows Section
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Saved DAG Workflows (${_savedWorkflows.length})',
                  style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                ),
                TextButton(
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(builder: (_) => const WorkflowHistoryScreen()),
                    );
                  },
                  child: const Text('All Runs'),
                ),
              ],
            ),
            const SizedBox(height: 6),
            if (_savedWorkflows.isEmpty && !_loadingHistory)
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: Theme.of(context).cardColor,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Theme.of(context).dividerColor),
                ),
                child: const Text(
                  'No saved server DAG workflows yet. Create or clone a template in the web DAG Editor to run it here.',
                  style: TextStyle(fontSize: 12, color: Colors.grey),
                ),
              )
            else
              for (final wf in _savedWorkflows)
                Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                    side: BorderSide(color: Theme.of(context).dividerColor),
                  ),
                  child: ListTile(
                    onTap: () {
                      Navigator.of(context)
                          .push(
                            MaterialPageRoute<void>(
                              builder: (_) => WorkflowDetailsScreen(
                                workflowId: wf.id,
                                initialWorkflow: wf,
                              ),
                            ),
                          )
                          .then((_) => _loadHistory());
                    },
                    title: Text(
                      wf.name,
                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      'v${wf.version} · ${wf.nodes.length} steps · ${wf.status}',
                      style: const TextStyle(fontSize: 11.5, color: Colors.grey),
                    ),
                    trailing: const Icon(Icons.play_circle_outline_rounded),
                  ),
                ),

            if (_dagRuns.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                'Recent DAG Runs (${_dagRuns.length})',
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 6),
              for (final run in _dagRuns.take(4))
                Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    dense: true,
                    onTap: () {
                      Navigator.of(context)
                          .push(
                            MaterialPageRoute<void>(
                              builder: (_) => DagExecutionScreen(executionId: run.id),
                            ),
                          )
                          .then((_) => _loadHistory());
                    },
                    title: Text(
                      run.workflowName ?? run.workflowId,
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(
                      '${run.status} · ${run.completedNodes}/${run.totalNodes} nodes · ${run.durationMs}ms',
                      style: const TextStyle(fontSize: 11.5),
                    ),
                    trailing: const Icon(Icons.chevron_right_rounded),
                  ),
                ),
            ],

            const SizedBox(height: 14),
            // AWSE Problem Submission Card
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: Theme.of(context).cardColor,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: Theme.of(context).dividerColor),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Synthesize Adaptive Workflow',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Describe your objective and constraints to generate a multi-agent DAG.',
                    style: TextStyle(fontSize: 12, color: Colors.grey),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: _samples
                        .map(
                          (s) => ActionChip(
                            label: Text(s.$1, style: const TextStyle(fontSize: 11)),
                            onPressed: () => setState(() => _problemCtrl.text = s.$2),
                          ),
                        )
                        .toList(),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _problemCtrl,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Problem / Objective (min 10 chars)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _contextCtrl,
                    maxLines: 1,
                    decoration: const InputDecoration(
                      labelText: 'Optional Context / Budget / Stack',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    initialValue: _executionMode,
                    decoration: const InputDecoration(
                      labelText: 'Execution Mode',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(value: 'auto', child: Text('Adaptive (Parallel + Sequential)')),
                      DropdownMenuItem(value: 'parallel', child: Text('Maximize Parallelism')),
                      DropdownMenuItem(value: 'sequential', child: Text('Strict Sequential')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _executionMode = v);
                    },
                  ),
                  if (_submitError != null) ...[
                    const SizedBox(height: 8),
                    Text(_submitError!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                  ],
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: _submitting ? null : () => _submitProblem(execute: false),
                          child: const Text('Plan DAG'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: _submitting ? null : () => _submitProblem(execute: true),
                          icon: _submitting
                              ? const SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Icon(Icons.play_arrow_rounded, size: 18),
                          label: Text(_submitting ? 'Running...' : 'Execute'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),

            const SizedBox(height: 18),
            Text(
              'Persisted AWSE Executions (${_recentRuns.length})',
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),

            if (_loadingHistory && _recentRuns.isEmpty)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_historyError != null)
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Theme.of(context).cardColor,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.redAccent.withValues(alpha: 0.4)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_historyError!, style: const TextStyle(fontSize: 12)),
                    const SizedBox(height: 8),
                    FilledButton(onPressed: _loadHistory, child: const Text('Retry')),
                  ],
                ),
              )
            else if (_recentRuns.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(
                  child: Text(
                    'No persisted AWSE runs yet. Submit a problem above to begin.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.grey, fontSize: 12.5),
                  ),
                ),
              )
            else
              for (final item in _recentRuns)
                Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                    side: BorderSide(color: Theme.of(context).dividerColor),
                  ),
                  child: ListTile(
                    onTap: () {
                      Navigator.of(context)
                          .push(
                            MaterialPageRoute<void>(
                              builder: (_) => WorkflowExecutionScreen(executionId: item.executionId),
                            ),
                          )
                          .then((_) => _loadHistory());
                    },
                    title: Text(
                      item.problem,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                    ),
                    subtitle: Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        '${item.domain} • ${item.completedNodes}/${item.totalNodes} nodes • ${item.confidence}% conf',
                        style: const TextStyle(fontSize: 11.5, color: Colors.grey),
                      ),
                    ),
                    trailing: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: (item.status == 'completed' ? AppTheme.accentEmerald : Colors.amber)
                            .withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        item.status,
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                          color: item.status == 'completed' ? AppTheme.accentEmerald : Colors.amber,
                        ),
                      ),
                    ),
                  ),
                ),
          ],
        ),
      ),
    );
  }
}
