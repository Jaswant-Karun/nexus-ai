import 'package:flutter/material.dart';
import '../../models/agent.dart';
import '../../services/ai_service.dart';
import '../../theme/app_theme.dart';

class AgentProfileScreen extends StatefulWidget {
  final String agentType;
  final AgentSpec? initialSpec;

  const AgentProfileScreen({
    super.key,
    required this.agentType,
    this.initialSpec,
  });

  @override
  State<AgentProfileScreen> createState() => _AgentProfileScreenState();
}

class _AgentProfileScreenState extends State<AgentProfileScreen> {
  AgentSpec? _spec;
  AgentMetrics? _metrics;
  List<AgentExecutionRecord> _recentRuns = const [];
  bool _loading = true;
  bool _saving = false;
  bool _running = false;
  String? _error;
  String? _runError;
  AgentExecutionRecord? _latestRun;

  late TextEditingController _modelCtrl;
  late TextEditingController _tempCtrl;
  late TextEditingController _timeoutCtrl;
  late TextEditingController _retriesCtrl;
  late TextEditingController _taskCtrl;
  late TextEditingController _contextCtrl;
  bool _enabled = true;

  @override
  void initState() {
    super.initState();
    _spec = widget.initialSpec;
    _metrics = widget.initialSpec?.metrics;
    _enabled = widget.initialSpec?.enabled ?? true;
    _modelCtrl = TextEditingController(text: widget.initialSpec?.defaultModel ?? 'auto');
    _tempCtrl = TextEditingController(text: (widget.initialSpec?.temperature ?? 0.2).toString());
    _timeoutCtrl = TextEditingController(text: (widget.initialSpec?.timeoutSeconds ?? 45.0).toString());
    _retriesCtrl = TextEditingController(text: (widget.initialSpec?.maxRetries ?? 2).toString());
    _taskCtrl = TextEditingController(text: widget.initialSpec?.exampleTask ?? '');
    _contextCtrl = TextEditingController();
    _loadDetail();
  }

  @override
  void dispose() {
    _modelCtrl.dispose();
    _tempCtrl.dispose();
    _timeoutCtrl.dispose();
    _retriesCtrl.dispose();
    _taskCtrl.dispose();
    _contextCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadDetail() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final raw = await AiService.instance.getAgentDetail(widget.agentType);
      if (!mounted) return;
      final agentJson = raw['agent'] as Map<String, dynamic>?;
      final metricsJson = raw['metrics'] as Map<String, dynamic>?;
      final runsList = (raw['recent_executions'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentExecutionRecord.fromJson)
          .toList();

      setState(() {
        if (agentJson != null) {
          _spec = AgentSpec.fromJson(agentJson);
          _enabled = _spec!.enabled;
          _modelCtrl.text = _spec!.defaultModel;
          _tempCtrl.text = _spec!.temperature.toString();
          _timeoutCtrl.text = _spec!.timeoutSeconds.toString();
          _retriesCtrl.text = _spec!.maxRetries.toString();
          if (_taskCtrl.text.trim().isEmpty) {
            _taskCtrl.text = _spec!.exampleTask;
          }
        }
        if (metricsJson != null) {
          _metrics = AgentMetrics.fromJson(metricsJson);
        }
        _recentRuns = runsList;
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

  Future<void> _saveConfig({bool? enabledOverride}) async {
    setState(() => _saving = true);
    try {
      final patch = <String, dynamic>{
        'enabled': enabledOverride ?? _enabled,
        'default_model': _modelCtrl.text.trim().isEmpty ? 'auto' : _modelCtrl.text.trim(),
        'temperature': (double.tryParse(_tempCtrl.text.trim()) ?? 0.2).clamp(0.0, 2.0),
        'timeout_seconds': (double.tryParse(_timeoutCtrl.text.trim()) ?? 45.0).clamp(1.0, 300.0),
        'max_retries': (int.tryParse(_retriesCtrl.text.trim()) ?? 2).clamp(0, 5),
      };
      await AiService.instance.updateAgentConfig(widget.agentType, patch);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Agent policy saved.')),
      );
      await _loadDetail();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to save: $e')),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _runTest() async {
    final task = _taskCtrl.text.trim();
    if (task.isEmpty) {
      setState(() => _runError = 'Enter a task prompt to execute.');
      return;
    }
    setState(() {
      _running = true;
      _runError = null;
      _latestRun = null;
    });
    try {
      final res = await AiService.instance.runAgent(
        agentType: widget.agentType,
        task: task,
        context: _contextCtrl.text.trim(),
        model: _modelCtrl.text.trim().isEmpty ? 'auto' : _modelCtrl.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _latestRun = AgentExecutionRecord.fromJson(res);
        _running = false;
      });
      await _loadDetail();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _runError = e.toString();
        _running = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final spec = _spec;
    final metrics = _metrics ?? spec?.metrics;

    return Scaffold(
      appBar: AppBar(
        title: Text(spec != null ? '${spec.icon} ${spec.name}' : widget.agentType),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _loadDetail,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: _loading && spec == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null && spec == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton(onPressed: _loadDetail, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _loadDetail,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      if (_error != null)
                        Container(
                          margin: const EdgeInsets.only(bottom: 12),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Colors.red.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: Colors.red.withValues(alpha: 0.4)),
                          ),
                          child: Text(_error!, style: const TextStyle(fontSize: 12)),
                        ),
                      if (spec != null) ...[
                        _card(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Wrap(
                                      spacing: 8,
                                      runSpacing: 6,
                                      children: [
                                        _pill('v${spec.version}', AppTheme.primaryLight),
                                        _pill(spec.category, AppTheme.accentCyan),
                                        _pill(
                                          _enabled ? 'Enabled' : 'Disabled',
                                          _enabled ? AppTheme.accentEmerald : Colors.amber,
                                        ),
                                      ],
                                    ),
                                  ),
                                  Switch.adaptive(
                                    value: _enabled,
                                    onChanged: _saving
                                        ? null
                                        : (val) {
                                            setState(() => _enabled = val);
                                            _saveConfig(enabledOverride: val);
                                          },
                                  ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Text(
                                spec.responsibility,
                                style: const TextStyle(fontSize: 13, height: 1.4),
                              ),
                              const SizedBox(height: 12),
                              Row(
                                children: [
                                  Expanded(child: _metricBox('Runs', '${metrics?.totalRuns ?? 0}')),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: _metricBox(
                                      'Success',
                                      (metrics?.totalRuns ?? 0) > 0
                                          ? '${metrics!.successRate.toStringAsFixed(1)}%'
                                          : '—',
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: _metricBox(
                                      'Latency',
                                      '${(metrics?.avgDurationMs ?? 0).round()} ms',
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                        _card(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Tools & Permissions',
                                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                              ),
                              const SizedBox(height: 8),
                              for (final tool in spec.tools)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 6),
                                  child: Row(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Icon(Icons.build_outlined, size: 15, color: AppTheme.primaryLight),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          '${tool.name} — ${tool.description}',
                                          style: const TextStyle(fontSize: 12),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              const SizedBox(height: 6),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: spec.permissions
                                    .map((p) => _pill(p, Colors.blueGrey))
                                    .toList(),
                              ),
                            ],
                          ),
                        ),
                      ],
                      const SizedBox(height: 12),
                      _card(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Configuration Policy',
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _modelCtrl,
                              decoration: const InputDecoration(
                                labelText: 'Default Model (e.g. auto, gemini-2.5-flash)',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                Expanded(
                                  child: TextField(
                                    controller: _tempCtrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    decoration: const InputDecoration(
                                      labelText: 'Temperature',
                                      isDense: true,
                                      border: OutlineInputBorder(),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: TextField(
                                    controller: _timeoutCtrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    decoration: const InputDecoration(
                                      labelText: 'Timeout (s)',
                                      isDense: true,
                                      border: OutlineInputBorder(),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: TextField(
                                    controller: _retriesCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: const InputDecoration(
                                      labelText: 'Retries',
                                      isDense: true,
                                      border: OutlineInputBorder(),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Align(
                              alignment: Alignment.centerRight,
                              child: FilledButton.icon(
                                onPressed: _saving ? null : () => _saveConfig(),
                                icon: _saving
                                    ? const SizedBox(
                                        width: 14,
                                        height: 14,
                                        child: CircularProgressIndicator(strokeWidth: 2),
                                      )
                                    : const Icon(Icons.save_outlined, size: 16),
                                label: Text(_saving ? 'Saving...' : 'Save Policy'),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      _card(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Quick Execution',
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _taskCtrl,
                              maxLines: 3,
                              decoration: const InputDecoration(
                                labelText: 'Task / Prompt',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 8),
                            TextField(
                              controller: _contextCtrl,
                              maxLines: 2,
                              decoration: const InputDecoration(
                                labelText: 'Optional Context',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            SizedBox(
                              width: double.infinity,
                              child: FilledButton.icon(
                                onPressed: (!_enabled || _running) ? null : _runTest,
                                icon: _running
                                    ? const SizedBox(
                                        width: 14,
                                        height: 14,
                                        child: CircularProgressIndicator(strokeWidth: 2),
                                      )
                                    : const Icon(Icons.play_arrow_rounded),
                                label: Text(_running ? 'Running...' : 'Execute Agent'),
                              ),
                            ),
                            if (_runError != null) ...[
                              const SizedBox(height: 8),
                              Text(_runError!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                            ],
                            if (_latestRun != null) ...[
                              const SizedBox(height: 10),
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: Colors.black26,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '${_latestRun!.providerUsed}/${_latestRun!.modelUsed} • ${_latestRun!.durationMs.round()} ms • ${_latestRun!.tokensUsed} tok',
                                      style: const TextStyle(fontSize: 11, color: AppTheme.accentEmerald),
                                    ),
                                    const SizedBox(height: 6),
                                    SelectableText(
                                      _latestRun!.answer.isNotEmpty
                                          ? _latestRun!.answer
                                          : 'Completed (${_latestRun!.executionId})',
                                      style: const TextStyle(fontSize: 12.5, height: 1.4),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      _card(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Recent Executions (${_recentRuns.length})',
                              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 8),
                            if (_recentRuns.isEmpty)
                              const Text(
                                'No persisted executions recorded for this agent yet.',
                                style: TextStyle(fontSize: 12, color: Colors.grey),
                              )
                            else
                              for (final run in _recentRuns.take(10))
                                Container(
                                  margin: const EdgeInsets.only(bottom: 8),
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    color: Colors.black26,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                        children: [
                                          Expanded(
                                            child: Text(
                                              run.executionId,
                                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                          ),
                                          _pill(
                                            run.status,
                                            run.success ? AppTheme.accentEmerald : Colors.redAccent,
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        run.task,
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontSize: 12),
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        '${run.modelUsed} • ${run.durationMs.round()} ms • ${run.tokensUsed} tok',
                                        style: const TextStyle(fontSize: 11, color: Colors.grey),
                                      ),
                                    ],
                                  ),
                                ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
    );
  }

  Widget _card({required Widget child}) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Theme.of(context).dividerColor),
      ),
      child: child,
    );
  }

  Widget _pill(String label, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: color),
      ),
    );
  }

  Widget _metricBox(String label, String value) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 10),
      decoration: BoxDecoration(
        color: Colors.black26,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 10.5, color: Colors.grey)),
          const SizedBox(height: 2),
          Text(value, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}
