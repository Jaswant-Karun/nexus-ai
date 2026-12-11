import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import '../../models/workflow.dart';
import '../../services/workflow_service.dart';
import '../../theme/app_theme.dart';

class DagExecutionScreen extends StatefulWidget {
  final String executionId;
  final DagExecutionDetail? initialDetail;

  const DagExecutionScreen({
    super.key,
    required this.executionId,
    this.initialDetail,
  });

  @override
  State<DagExecutionScreen> createState() => _DagExecutionScreenState();
}

class _DagExecutionScreenState extends State<DagExecutionScreen> {
  DagExecutionDetail? _detail;
  bool _loading = true;
  bool _busy = false;
  String? _error;
  Timer? _poller;
  final TextEditingController _noteCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _detail = widget.initialDetail;
    _loading = widget.initialDetail == null;
    _load();
  }

  @override
  void dispose() {
    _poller?.cancel();
    _noteCtrl.dispose();
    super.dispose();
  }

  void _syncPoller(DagExecutionDetail? d) {
    _poller?.cancel();
    if (d != null && (d.status == 'PENDING' || d.status == 'RUNNING')) {
      _poller = Timer.periodic(const Duration(seconds: 2), (_) => _load(silent: true));
    }
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final fetched = await WorkflowService.instance.getExecution(widget.executionId);
      if (!mounted) return;
      setState(() {
        _detail = fetched;
        _loading = false;
      });
      _syncPoller(fetched);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _runAction(Future<DagExecutionDetail> Function() action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final updated = await action();
      if (!mounted) return;
      setState(() {
        _detail = updated;
        _busy = false;
      });
      _syncPoller(updated);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _busy = false;
      });
    }
  }

  Color _statusColor(String status) {
    switch (status.toUpperCase()) {
      case 'COMPLETED':
        return AppTheme.accentEmerald;
      case 'RUNNING':
        return AppTheme.accentCyan;
      case 'PAUSED_APPROVAL':
      case 'WAITING_APPROVAL':
        return Colors.amber;
      case 'FAILED':
        return Colors.redAccent;
      case 'SKIPPED':
      case 'CANCELLED':
        return Colors.grey;
      default:
        return AppTheme.primaryLight;
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _detail;
    return Scaffold(
      appBar: AppBar(
        title: Text(d?.workflowName ?? 'DAG Execution'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : () => _load(),
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: _loading && d == null
          ? const Center(child: CircularProgressIndicator())
          : d == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error ?? 'Execution unavailable.', textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton(onPressed: _load, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: () => _load(),
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      if (_error != null) ...[
                        Container(
                          padding: const EdgeInsets.all(12),
                          margin: const EdgeInsets.only(bottom: 12),
                          decoration: BoxDecoration(
                            color: Colors.redAccent.withValues(alpha: 0.12),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: Colors.redAccent.withValues(alpha: 0.4)),
                          ),
                          child: Text(_error!, style: const TextStyle(fontSize: 12, color: Colors.redAccent)),
                        ),
                      ],
                      // Summary card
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
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    'v${d.workflowVersion} · ${d.triggerType}',
                                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  decoration: BoxDecoration(
                                    color: _statusColor(d.status).withValues(alpha: 0.15),
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  child: Text(
                                    d.status,
                                    style: TextStyle(
                                      color: _statusColor(d.status),
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 12,
                              runSpacing: 6,
                              children: [
                                Text('${d.completedNodes}/${d.totalNodes} completed', style: const TextStyle(fontSize: 12)),
                                Text('${d.durationMs}ms', style: const TextStyle(fontSize: 12)),
                                Text('${d.tokensUsed} tokens', style: const TextStyle(fontSize: 12)),
                                Text('\$${d.costUsd.toStringAsFixed(4)}', style: const TextStyle(fontSize: 12)),
                              ],
                            ),
                            if (d.error != null) ...[
                              const SizedBox(height: 8),
                              Text(d.error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                            ],
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                if (d.status == 'PENDING' || d.status == 'RUNNING')
                                  OutlinedButton.icon(
                                    onPressed: _busy
                                        ? null
                                        : () => _runAction(() => WorkflowService.instance.cancelExecution(d.id)),
                                    icon: const Icon(Icons.stop_rounded, size: 16),
                                    label: const Text('Cancel'),
                                  ),
                                if (d.status == 'FAILED' || d.status == 'CANCELLED')
                                  FilledButton.icon(
                                    onPressed: _busy
                                        ? null
                                        : () => _runAction(() => WorkflowService.instance.retryExecution(d.id)),
                                    icon: const Icon(Icons.refresh_rounded, size: 16),
                                    label: const Text('Retry'),
                                  ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      if (d.status == 'PAUSED_APPROVAL') ...[
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: Colors.amber.withValues(alpha: 0.12),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: Colors.amber.withValues(alpha: 0.45)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Approval Required (${d.pausedNodeId ?? 'Approval Gate'})',
                                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
                              ),
                              const SizedBox(height: 8),
                              TextField(
                                controller: _noteCtrl,
                                decoration: const InputDecoration(
                                  hintText: 'Optional reviewer note...',
                                  isDense: true,
                                  border: OutlineInputBorder(),
                                ),
                              ),
                              const SizedBox(height: 10),
                              Row(
                                children: [
                                  Expanded(
                                    child: FilledButton(
                                      onPressed: _busy
                                          ? null
                                          : () => _runAction(
                                                () => WorkflowService.instance.approveExecution(
                                                  d.id,
                                                  decision: 'approve',
                                                  note: _noteCtrl.text.trim(),
                                                ),
                                              ),
                                      child: const Text('Approve'),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: OutlinedButton(
                                      onPressed: _busy
                                          ? null
                                          : () => _runAction(
                                                () => WorkflowService.instance.approveExecution(
                                                  d.id,
                                                  decision: 'reject',
                                                  note: _noteCtrl.text.trim(),
                                                ),
                                              ),
                                      child: const Text('Reject'),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                      const SizedBox(height: 16),
                      const Text(
                        'Vertical Execution Timeline',
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 8),
                      for (final node in d.nodeExecutions)
                        Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                            side: BorderSide(color: Theme.of(context).dividerColor),
                          ),
                          child: ExpansionTile(
                            title: Text(
                              node.label,
                              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                            ),
                            subtitle: Text(
                              '${node.nodeKind.toUpperCase()} · Wave ${node.wave + 1} · ${node.status} · ${node.durationMs}ms',
                              style: TextStyle(fontSize: 11.5, color: _statusColor(node.status)),
                            ),
                            childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                            children: [
                              if (node.error != null)
                                Text(node.error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                              if (node.output != null)
                                Container(
                                  width: double.infinity,
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    color: Colors.black26,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: SelectableText(
                                    const JsonEncoder.withIndent('  ').convert(node.output),
                                    style: const TextStyle(fontFamily: 'monospace', fontSize: 11),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      if (d.logs.isNotEmpty) ...[
                        const SizedBox(height: 12),
                        const Text(
                          'Execution Logs',
                          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 8),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Colors.black26,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: Theme.of(context).dividerColor),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: d.logs
                                .map(
                                  (l) => Padding(
                                    padding: const EdgeInsets.only(bottom: 4),
                                    child: Text(
                                      '[${l.event}] ${l.message}',
                                      style: const TextStyle(fontFamily: 'monospace', fontSize: 11),
                                    ),
                                  ),
                                )
                                .toList(),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
    );
  }
}

