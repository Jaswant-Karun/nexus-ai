import 'dart:convert';
import 'package:flutter/material.dart';
import '../../models/workflow.dart';
import '../../services/workflow_service.dart';
import 'dag_execution_screen.dart';

class WorkflowDetailsScreen extends StatefulWidget {
  final String workflowId;
  final SavedWorkflowModel? initialWorkflow;

  const WorkflowDetailsScreen({
    super.key,
    required this.workflowId,
    this.initialWorkflow,
  });

  @override
  State<WorkflowDetailsScreen> createState() => _WorkflowDetailsScreenState();
}

class _WorkflowDetailsScreenState extends State<WorkflowDetailsScreen> {
  SavedWorkflowModel? _workflow;
  bool _loading = true;
  bool _running = false;
  String? _error;
  final TextEditingController _inputCtrl = TextEditingController(
    text: '{\n  "topic": "Analyze operational workflow telemetry"\n}',
  );

  @override
  void initState() {
    super.initState();
    _workflow = widget.initialWorkflow;
    _loading = widget.initialWorkflow == null;
    _load();
  }

  @override
  void dispose() {
    _inputCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final wf = await WorkflowService.instance.getWorkflow(widget.workflowId);
      if (!mounted) return;
      setState(() {
        _workflow = wf;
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

  Future<void> _runWorkflow() async {
    final wf = _workflow;
    if (wf == null) return;
    setState(() {
      _running = true;
      _error = null;
    });
    try {
      final parsed = _inputCtrl.text.trim().isNotEmpty
          ? (jsonDecode(_inputCtrl.text) as Map<String, dynamic>)
          : const <String, dynamic>{};
      final exec = await WorkflowService.instance.executeWorkflow(wf.id, input: parsed);
      if (!mounted) return;
      setState(() => _running = false);
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => DagExecutionScreen(executionId: exec.id, initialDetail: exec),
        ),
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _running = false;
      });
    }
  }

  Future<void> _restore(int version) async {
    final wf = _workflow;
    if (wf == null) return;
    try {
      await WorkflowService.instance.restoreVersion(wf.id, version);
      _load();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final wf = _workflow;
    return Scaffold(
      appBar: AppBar(
        title: Text(wf?.name ?? 'Workflow Detail'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: _loading && wf == null
          ? const Center(child: CircularProgressIndicator())
          : wf == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error ?? 'Workflow not found', textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton(onPressed: _load, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (_error != null) ...[
                      Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                      const SizedBox(height: 10),
                    ],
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
                          Text(
                            '${wf.name} (v${wf.version} · ${wf.status})',
                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                          ),
                          const SizedBox(height: 4),
                          Text(wf.description, style: const TextStyle(fontSize: 12.5, color: Colors.grey)),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _inputCtrl,
                            maxLines: 4,
                            style: const TextStyle(fontFamily: 'monospace', fontSize: 12),
                            decoration: const InputDecoration(
                              labelText: 'Execution Input JSON',
                              border: OutlineInputBorder(),
                            ),
                          ),
                          const SizedBox(height: 10),
                          SizedBox(
                            width: double.infinity,
                            child: FilledButton.icon(
                              onPressed: _running ? null : _runWorkflow,
                              icon: const Icon(Icons.play_arrow_rounded),
                              label: Text(_running ? 'Executing...' : 'Run Workflow on Server'),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    Text(
                      'Vertical Step Pipeline (${wf.nodes.length} steps)',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 8),
                    for (var i = 0; i < wf.nodes.length; i++)
                      Card(
                        margin: const EdgeInsets.only(bottom: 8),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: BorderSide(color: Theme.of(context).dividerColor),
                        ),
                        child: ListTile(
                          leading: CircleAvatar(
                            radius: 14,
                            child: Text('${i + 1}', style: const TextStyle(fontSize: 12)),
                          ),
                          title: Text(wf.nodes[i].label, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                          subtitle: Text(
                            wf.nodes[i].kind.toUpperCase(),
                            style: const TextStyle(fontSize: 11.5),
                          ),
                        ),
                      ),
                    if (wf.versions.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      const Text(
                        'Versions',
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 8),
                      for (final v in wf.versions)
                        Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: ListTile(
                            title: Text('v${v.version} · ${v.nodeCount} steps', style: const TextStyle(fontSize: 13)),
                            subtitle: Text(v.changelog ?? 'Saved revision', style: const TextStyle(fontSize: 11.5)),
                            trailing: v.version == wf.version
                                ? const Chip(label: Text('Current', style: TextStyle(fontSize: 10)))
                                : TextButton(
                                    onPressed: () => _restore(v.version),
                                    child: const Text('Restore'),
                                  ),
                          ),
                        ),
                    ],
                  ],
                ),
    );
  }
}
