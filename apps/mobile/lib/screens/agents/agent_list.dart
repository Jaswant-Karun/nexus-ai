import 'package:flutter/material.dart';
import '../../models/agent.dart';
import '../../services/ai_service.dart';
import '../../theme/app_theme.dart';
import 'agent_activity.dart';
import 'agent_performance.dart';
import 'agent_profile.dart';

class AgentListScreen extends StatefulWidget {
  const AgentListScreen({super.key});

  @override
  State<AgentListScreen> createState() => _AgentListScreenState();
}

class _AgentListScreenState extends State<AgentListScreen> {
  List<AgentSpec> _agents = const [];
  bool _loading = true;
  String? _error;
  String _activeProvider = 'auto';
  String _activeModel = '';
  String _search = '';
  String _selectedCategory = 'All';

  @override
  void initState() {
    super.initState();
    _loadAgents();
  }

  Future<void> _loadAgents() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await AiService.instance.fetchAgents();
      if (!mounted) return;
      final list = (result['agents'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentSpec.fromJson)
          .toList();
      setState(() {
        _agents = list;
        _activeProvider = (result['active_provider'] ?? 'auto').toString();
        _activeModel = (result['active_model'] ?? '').toString();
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

  List<String> get _categories {
    final cats = <String>{'All'};
    for (final a in _agents) {
      if (a.category.isNotEmpty) cats.add(a.category);
    }
    return cats.toList();
  }

  List<AgentSpec> get _filteredAgents {
    final q = _search.trim().toLowerCase();
    return _agents.where((a) {
      if (_selectedCategory != 'All' && a.category != _selectedCategory) return false;
      if (q.isEmpty) return true;
      return a.name.toLowerCase().contains(q) ||
          a.type.toLowerCase().contains(q) ||
          a.responsibility.toLowerCase().contains(q);
    }).toList();
  }

  void _openRunner(AgentSpec agent) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => _AgentRunnerSheet(agent: agent, onCompleted: _loadAgents),
    );
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _filteredAgents;

    return Scaffold(
      appBar: AppBar(
        title: const Text('AI Agents'),
        actions: [
          IconButton(
            tooltip: 'Execution Logs',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const AgentActivityScreen()),
              );
            },
            icon: const Icon(Icons.history_rounded),
          ),
          IconButton(
            tooltip: 'Performance',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const AgentPerformanceScreen()),
              );
            },
            icon: const Icon(Icons.insights_rounded),
          ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _loadAgents,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  onChanged: (v) => setState(() => _search = v),
                  decoration: InputDecoration(
                    hintText: 'Search 13 specialized agents...',
                    prefixIcon: const Icon(Icons.search_rounded, size: 19),
                    isDense: true,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        '${_agents.length} Specialists • $_activeProvider${_activeModel.isNotEmpty ? ' ($_activeModel)' : ''}',
                        style: const TextStyle(fontSize: 11.5, color: Colors.grey),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              scrollDirection: Axis.horizontal,
              itemBuilder: (context, i) {
                final cat = _categories[i];
                return ChoiceChip(
                  label: Text(cat, style: const TextStyle(fontSize: 11.5)),
                  selected: _selectedCategory == cat,
                  onSelected: (_) => setState(() => _selectedCategory = cat),
                );
              },
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemCount: _categories.length,
            ),
          ),
          Expanded(
            child: _loading && _agents.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(_error!, textAlign: TextAlign.center),
                              const SizedBox(height: 12),
                              FilledButton(onPressed: _loadAgents, child: const Text('Retry')),
                            ],
                          ),
                        ),
                      )
                    : filtered.isEmpty
                        ? const Center(child: Text('No agents match your search filter.'))
                        : RefreshIndicator(
                            onRefresh: _loadAgents,
                            child: ListView.builder(
                              padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
                              itemCount: filtered.length,
                              itemBuilder: (context, index) {
                                final agent = filtered[index];
                                return Card(
                                  margin: const EdgeInsets.only(bottom: 10),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(16),
                                    side: BorderSide(color: Theme.of(context).dividerColor),
                                  ),
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(16),
                                    onTap: () {
                                      Navigator.of(context)
                                          .push(
                                            MaterialPageRoute<void>(
                                              builder: (_) => AgentProfileScreen(
                                                agentType: agent.type,
                                                initialSpec: agent,
                                              ),
                                            ),
                                          )
                                          .then((_) => _loadAgents());
                                    },
                                    child: Padding(
                                      padding: const EdgeInsets.all(14),
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            children: [
                                              Text(agent.icon, style: const TextStyle(fontSize: 22)),
                                              const SizedBox(width: 10),
                                              Expanded(
                                                child: Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  children: [
                                                    Text(
                                                      agent.name,
                                                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                                                      overflow: TextOverflow.ellipsis,
                                                    ),
                                                    Text(
                                                      'v${agent.version} • ${agent.category} • ${agent.defaultModel}',
                                                      style: const TextStyle(fontSize: 11, color: Colors.grey),
                                                      overflow: TextOverflow.ellipsis,
                                                    ),
                                                  ],
                                                ),
                                              ),
                                              Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                                decoration: BoxDecoration(
                                                  color: (agent.enabled ? AppTheme.accentEmerald : Colors.amber)
                                                      .withValues(alpha: 0.16),
                                                  borderRadius: BorderRadius.circular(999),
                                                ),
                                                child: Text(
                                                  agent.enabled ? 'Active' : 'Disabled',
                                                  style: TextStyle(
                                                    fontSize: 10.5,
                                                    fontWeight: FontWeight.w700,
                                                    color: agent.enabled ? AppTheme.accentEmerald : Colors.amber,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                          const SizedBox(height: 8),
                                          Text(
                                            agent.responsibility,
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(fontSize: 12.5, height: 1.35),
                                          ),
                                          const SizedBox(height: 10),
                                          Row(
                                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                            children: [
                                              Text(
                                                '${agent.metrics.totalRuns} runs • ${agent.tools.length} tools',
                                                style: const TextStyle(fontSize: 11.5, color: Colors.grey),
                                              ),
                                              FilledButton.tonalIcon(
                                                onPressed: agent.enabled ? () => _openRunner(agent) : null,
                                                icon: const Icon(Icons.play_arrow_rounded, size: 16),
                                                label: const Text('Run'),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}

class _AgentRunnerSheet extends StatefulWidget {
  final AgentSpec agent;
  final Future<void> Function() onCompleted;

  const _AgentRunnerSheet({required this.agent, required this.onCompleted});

  @override
  State<_AgentRunnerSheet> createState() => _AgentRunnerSheetState();
}

class _AgentRunnerSheetState extends State<_AgentRunnerSheet> {
  late TextEditingController _taskCtrl;
  late TextEditingController _contextCtrl;
  bool _running = false;
  String? _error;
  AgentExecutionRecord? _result;

  @override
  void initState() {
    super.initState();
    _taskCtrl = TextEditingController(text: widget.agent.exampleTask);
    _contextCtrl = TextEditingController();
  }

  @override
  void dispose() {
    _taskCtrl.dispose();
    _contextCtrl.dispose();
    super.dispose();
  }

  Future<void> _execute() async {
    final task = _taskCtrl.text.trim();
    if (task.isEmpty) {
      setState(() => _error = 'Please enter a task prompt.');
      return;
    }
    setState(() {
      _running = true;
      _error = null;
      _result = null;
    });
    try {
      final raw = await AiService.instance.runAgent(
        agentType: widget.agent.type,
        task: task,
        context: _contextCtrl.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _result = AgentExecutionRecord.fromJson(raw);
        _running = false;
      });
      await widget.onCompleted();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _running = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, 16 + bottomInset),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(widget.agent.icon, style: const TextStyle(fontSize: 22)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Run ${widget.agent.name}',
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _taskCtrl,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: 'Task / Prompt',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _contextCtrl,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Optional Context',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _running ? null : _execute,
                icon: _running
                    ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.play_arrow_rounded),
                label: Text(_running ? 'Executing...' : 'Execute Agent'),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
            ],
            if (_result != null) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.black26,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${_result!.providerUsed}/${_result!.modelUsed} • ${_result!.durationMs.round()} ms • ${_result!.tokensUsed} tokens',
                      style: const TextStyle(fontSize: 11, color: AppTheme.accentEmerald),
                    ),
                    const SizedBox(height: 6),
                    SelectableText(
                      _result!.answer.isNotEmpty ? _result!.answer : 'Completed (${_result!.executionId})',
                      style: const TextStyle(fontSize: 12.5, height: 1.4),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
