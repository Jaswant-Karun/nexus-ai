import 'package:flutter/material.dart';
import '../../models/workflow.dart';
import '../../services/ai_service.dart';
import '../../services/workflow_service.dart';
import '../../theme/app_theme.dart';
import 'dag_execution_screen.dart';
import 'workflow_execution.dart';

class WorkflowHistoryScreen extends StatefulWidget {
  const WorkflowHistoryScreen({super.key});

  @override
  State<WorkflowHistoryScreen> createState() => _WorkflowHistoryScreenState();
}

class _WorkflowHistoryScreenState extends State<WorkflowHistoryScreen> {
  List<DagExecutionSummary> _dagRuns = const [];
  List<AwseExecutionSummary> _awseItems = const [];
  bool _loading = true;
  String? _error;
  String _search = '';
  int _tabIndex = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        WorkflowService.instance.listExecutions(limit: 40).catchError((_) => <DagExecutionSummary>[]),
        AiService.instance.listAwseExecutions(limit: 40).catchError((_) => <Map<String, dynamic>>[]),
      ]);
      if (!mounted) return;
      setState(() {
        _dagRuns = results[0] as List<DagExecutionSummary>;
        _awseItems = (results[1] as List<Map<String, dynamic>>).map(AwseExecutionSummary.fromJson).toList();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.trim().toLowerCase();
    final filteredDag = q.isEmpty
        ? _dagRuns
        : _dagRuns
            .where((r) =>
                (r.workflowName ?? r.workflowId).toLowerCase().contains(q) ||
                r.status.toLowerCase().contains(q) ||
                r.id.toLowerCase().contains(q))
            .toList();

    final filteredAwse = q.isEmpty
        ? _awseItems
        : _awseItems
            .where((i) =>
                i.problem.toLowerCase().contains(q) ||
                i.domain.toLowerCase().contains(q) ||
                i.executionId.toLowerCase().contains(q))
            .toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Workflow Run History'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
            child: SegmentedButton<int>(
              segments: [
                ButtonSegment(value: 0, label: Text('DAG Runs (${filteredDag.length})')),
                ButtonSegment(value: 1, label: Text('AWSE Runs (${filteredAwse.length})')),
              ],
              selected: {_tabIndex},
              onSelectionChanged: (sel) => setState(() => _tabIndex = sel.first),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
            child: TextField(
              onChanged: (v) => setState(() => _search = v),
              decoration: InputDecoration(
                hintText: 'Filter execution history...',
                prefixIcon: const Icon(Icons.search_rounded, size: 19),
                isDense: true,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              ),
            ),
          ),
          Expanded(
            child: _loading && _dagRuns.isEmpty && _awseItems.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(_error!, textAlign: TextAlign.center),
                            const SizedBox(height: 12),
                            FilledButton(onPressed: _load, child: const Text('Retry')),
                          ],
                        ),
                      )
                    : _tabIndex == 0
                        ? (filteredDag.isEmpty
                            ? const Center(child: Text('No DAG workflow executions yet.'))
                            : RefreshIndicator(
                                onRefresh: _load,
                                child: ListView.separated(
                                  padding: const EdgeInsets.all(16),
                                  itemCount: filteredDag.length,
                                  separatorBuilder: (_, __) => const SizedBox(height: 10),
                                  itemBuilder: (_, idx) {
                                    final item = filteredDag[idx];
                                    return Card(
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(14),
                                        side: BorderSide(color: Theme.of(context).dividerColor),
                                      ),
                                      child: ListTile(
                                        onTap: () {
                                          Navigator.of(context).push(
                                            MaterialPageRoute<void>(
                                              builder: (_) => DagExecutionScreen(executionId: item.id),
                                            ),
                                          );
                                        },
                                        title: Text(
                                          item.workflowName ?? item.workflowId,
                                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                                        ),
                                        subtitle: Text(
                                          '${item.status} · v${item.workflowVersion} · ${item.completedNodes}/${item.totalNodes} nodes · ${item.durationMs}ms',
                                          style: const TextStyle(fontSize: 12),
                                        ),
                                        trailing: const Icon(Icons.chevron_right_rounded),
                                      ),
                                    );
                                  },
                                ),
                              ))
                        : (filteredAwse.isEmpty
                            ? const Center(child: Text('No AWSE workflow executions yet.'))
                            : RefreshIndicator(
                                onRefresh: _load,
                                child: ListView.separated(
                                  padding: const EdgeInsets.all(16),
                                  itemCount: filteredAwse.length,
                                  separatorBuilder: (_, __) => const SizedBox(height: 10),
                                  itemBuilder: (_, idx) {
                                    final item = filteredAwse[idx];
                                    return Card(
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(14),
                                        side: BorderSide(color: Theme.of(context).dividerColor),
                                      ),
                                      child: ListTile(
                                        onTap: () {
                                          Navigator.of(context).push(
                                            MaterialPageRoute<void>(
                                              builder: (_) => WorkflowExecutionScreen(
                                                executionId: item.executionId,
                                              ),
                                            ),
                                          );
                                        },
                                        title: Text(
                                          item.problem,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                                        ),
                                        subtitle: Text(
                                          '${item.domain} • ${item.status} • ${item.completedNodes}/${item.totalNodes} nodes',
                                          style: const TextStyle(fontSize: 12),
                                        ),
                                        trailing: Text(
                                          '${item.confidence}%',
                                          style: const TextStyle(
                                            color: AppTheme.accentEmerald,
                                            fontWeight: FontWeight.w800,
                                          ),
                                        ),
                                      ),
                                    );
                                  },
                                ),
                              )),
          ),
        ],
      ),
    );
  }
}
