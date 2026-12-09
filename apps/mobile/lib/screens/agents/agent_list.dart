import 'package:flutter/material.dart';
import '../../services/ai_service.dart';

class AgentListScreen extends StatefulWidget {
  const AgentListScreen({super.key});

  @override
  State<AgentListScreen> createState() => _AgentListScreenState();
}

class _AgentListScreenState extends State<AgentListScreen> {
  static const _blue = Color(0xff4f52ea);

  bool _loading = true;
  String? _error;
  String _selectedCategory = 'All';
  String _activeModel = '';
  String _activeProvider = '';
  List<Map<String, dynamic>> _agents = [];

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
      final raw = (result['agents'] as List).cast<Map<String, dynamic>>();
      final normalized = raw.map(_normalizeAgent).toList();
      if (!mounted) return;
      setState(() {
        _agents = normalized;
        _activeModel = result['active_model']?.toString() ?? '';
        _activeProvider = result['active_provider']?.toString() ?? '';
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  Map<String, dynamic> _normalizeAgent(Map<String, dynamic> raw) {
    final type = (raw['type'] ?? raw['id'] ?? 'general').toString();
    final name = (raw['name'] ?? type).toString();
    final desc = (raw['description'] ?? 'Autonomous NEXUS AI specialist agent.').toString();
    final example = (raw['example_task'] ?? 'Analyze: low-cost smart irrigation system for small farmers').toString();
    final category = _categoryFor(type);
    final meta = _visualFor(type);

    return {
      'type': type,
      'name': name,
      'description': desc,
      'example_task': example,
      'category': category,
      'status': (raw['status'] ?? 'ACTIVE').toString(),
      'icon': meta.$1,
      'color': meta.$2,
    };
  }

  String _categoryFor(String type) {
    switch (type) {
      case 'planner':
      case 'reasoning':
      case 'memory':
        return 'Core';
      case 'code':
        return 'Engineering';
      case 'research':
      case 'knowledge':
      case 'search':
        return 'Research';
      case 'analytics':
      case 'recommendation':
        return 'Data';
      case 'critic':
      case 'validator':
        return 'Validation';
      case 'report':
      case 'summarizer':
        return 'Reports';
      default:
        return 'Core';
    }
  }

  (IconData, Color) _visualFor(String type) {
    switch (type) {
      case 'analytics':
        return (Icons.insights_rounded, const Color(0xffeab308));
      case 'code':
        return (Icons.code_rounded, const Color(0xff10b981));
      case 'critic':
        return (Icons.rate_review_rounded, const Color(0xffef4444));
      case 'knowledge':
        return (Icons.menu_book_rounded, const Color(0xff6366f1));
      case 'memory':
        return (Icons.psychology_rounded, const Color(0xff8b5cf6));
      case 'planner':
        return (Icons.account_tree_rounded, const Color(0xff4f52ea));
      case 'reasoning':
        return (Icons.hub_rounded, const Color(0xff06b6d4));
      case 'recommendation':
        return (Icons.star_rounded, const Color(0xfff59e0b));
      case 'report':
        return (Icons.description_rounded, const Color(0xff3b82f6));
      case 'research':
        return (Icons.travel_explore_rounded, const Color(0xff14b8a6));
      case 'search':
        return (Icons.search_rounded, const Color(0xff0284c7));
      case 'summarizer':
        return (Icons.summarize_rounded, const Color(0xffa855f7));
      case 'validator':
        return (Icons.verified_user_rounded, const Color(0xff10b981));
      default:
        return (Icons.smart_toy_rounded, _blue);
    }
  }

  void _openAgentSheet(Map<String, dynamic> agent) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => _AgentRunnerSheet(
        agent: agent,
        initialMode: 'agent',
      ),
    );
  }

  void _openOrchestrationSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => const _AgentRunnerSheet(
        agent: {
          'type': 'orchestration',
          'name': 'Adaptive Multi-Agent Council',
          'description': 'Decomposes your problem, executes specialist agents, validates trade-offs, and builds a solution report.',
          'example_task': 'I want to develop a low-cost smart irrigation system for small farmers.',
        },
        initialMode: 'orchestration',
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);

    final categories = ['All', 'Core', 'Engineering', 'Research', 'Data', 'Validation', 'Reports'];
    final filteredAgents = _selectedCategory == 'All'
        ? _agents
        : _agents.where((a) => a['category'] == _selectedCategory).toList();

    return Scaffold(
      appBar: AppBar(
        title: Text(
          _agents.isEmpty ? 'Autonomous AI Agents' : '${_agents.length} AI Agents',
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh agents',
            onPressed: _loading ? null : _loadAgents,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            // Adaptive Council CTA banner
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: [
                      _blue.withValues(alpha: 0.18),
                      const Color(0xff06b6d4).withValues(alpha: 0.12),
                    ],
                  ),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: _blue.withValues(alpha: 0.35)),
                ),
                child: Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 12,
                  runSpacing: 10,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          'Adaptive Multi-Agent Council',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                            color: textPrimary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          _activeModel.isNotEmpty
                              ? 'Active: $_activeProvider ($_activeModel)'
                              : 'Run plan, council debate & solution report',
                          style: TextStyle(fontSize: 11.5, color: textMuted),
                        ),
                      ],
                    ),
                    FilledButton.icon(
                      onPressed: _openOrchestrationSheet,
                      icon: const Icon(Icons.play_arrow_rounded, size: 18),
                      label: const Text('Run Council'),
                    ),
                  ],
                ),
              ),
            ),

            // Category Filter Bar
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: categories.map((cat) {
                    final isSel = cat == _selectedCategory;
                    return Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: FilterChip(
                        label: Text(cat),
                        selected: isSel,
                        onSelected: (_) => setState(() => _selectedCategory = cat),
                        selectedColor: _blue,
                        labelStyle: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                          color: isSel ? Colors.white : textMuted,
                        ),
                        backgroundColor: cardBg,
                        side: BorderSide(color: isSel ? _blue : cardBorder),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    );
                  }).toList(),
                ),
              ),
            ),

            // Body States: Loading / Error / Empty / List
            Expanded(
              child: _loading
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            CircularProgressIndicator(),
                            SizedBox(height: 12),
                            Text('Loading live AI agents...'),
                          ],
                        ),
                      ),
                    )
                  : _error != null
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.cloud_off_rounded, size: 40, color: Colors.amber),
                                const SizedBox(height: 12),
                                Text(
                                  'Could not load live agents',
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.bold,
                                    color: textPrimary,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  _error!,
                                  textAlign: TextAlign.center,
                                  style: TextStyle(fontSize: 12, color: textMuted),
                                ),
                                const SizedBox(height: 16),
                                FilledButton.icon(
                                  onPressed: _loadAgents,
                                  icon: const Icon(Icons.refresh_rounded),
                                  label: const Text('Retry'),
                                ),
                              ],
                            ),
                          ),
                        )
                      : filteredAgents.isEmpty
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      'No agents found in "$_selectedCategory".',
                                      style: TextStyle(fontSize: 13, color: textMuted),
                                    ),
                                    const SizedBox(height: 12),
                                    OutlinedButton(
                                      onPressed: () => setState(() => _selectedCategory = 'All'),
                                      child: const Text('Show All'),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          : RefreshIndicator(
                              onRefresh: _loadAgents,
                              child: ListView.builder(
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                                itemCount: filteredAgents.length,
                                itemBuilder: (context, index) {
                                  final a = filteredAgents[index];
                                  final Color color = a['color'] as Color;
                                  return Container(
                                    margin: const EdgeInsets.only(bottom: 12),
                                    padding: const EdgeInsets.all(16),
                                    decoration: BoxDecoration(
                                      color: cardBg,
                                      borderRadius: BorderRadius.circular(18),
                                      border: Border.all(color: cardBorder, width: 1.2),
                                    ),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Container(
                                              padding: const EdgeInsets.all(10),
                                              decoration: BoxDecoration(
                                                color: color.withValues(alpha: 0.15),
                                                borderRadius: BorderRadius.circular(12),
                                              ),
                                              child: Icon(a['icon'] as IconData, color: color, size: 22),
                                            ),
                                            const SizedBox(width: 12),
                                            Expanded(
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    a['name'] as String,
                                                    style: TextStyle(
                                                      fontSize: 14.5,
                                                      fontWeight: FontWeight.w800,
                                                      color: textPrimary,
                                                    ),
                                                  ),
                                                  const SizedBox(height: 2),
                                                  Text(
                                                    '${a['category']} • ${a['type']}',
                                                    style: TextStyle(
                                                      fontSize: 11,
                                                      color: color,
                                                      fontWeight: FontWeight.bold,
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                            const SizedBox(width: 8),
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                              decoration: BoxDecoration(
                                                color: const Color(0xff10b981).withValues(alpha: 0.12),
                                                borderRadius: BorderRadius.circular(10),
                                              ),
                                              child: Text(
                                                a['status'] as String,
                                                style: const TextStyle(
                                                  color: Color(0xff10b981),
                                                  fontSize: 10,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 10),
                                        Text(
                                          a['description'] as String,
                                          style: TextStyle(fontSize: 12.5, color: textMuted, height: 1.4),
                                        ),
                                        const SizedBox(height: 12),
                                        Wrap(
                                          alignment: WrapAlignment.spaceBetween,
                                          crossAxisAlignment: WrapCrossAlignment.center,
                                          spacing: 8,
                                          runSpacing: 8,
                                          children: [
                                            ConstrainedBox(
                                              constraints: const BoxConstraints(maxWidth: 200),
                                              child: Text(
                                                'Ready for live dispatch',
                                                style: TextStyle(
                                                  fontSize: 11,
                                                  color: textMuted,
                                                  fontWeight: FontWeight.w500,
                                                ),
                                              ),
                                            ),
                                            FilledButton.tonal(
                                              onPressed: () => _openAgentSheet(a),
                                              child: const Text(
                                                'Engage Agent',
                                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  );
                                },
                              ),
                            ),
            ),
          ],
        ),
      ),
    );
  }
}

class _AgentRunnerSheet extends StatefulWidget {
  final Map<String, dynamic> agent;
  final String initialMode;

  const _AgentRunnerSheet({
    required this.agent,
    required this.initialMode,
  });

  @override
  State<_AgentRunnerSheet> createState() => _AgentRunnerSheetState();
}

class _AgentRunnerSheetState extends State<_AgentRunnerSheet> {
  late final TextEditingController _controller;
  bool _running = false;
  String? _error;
  Map<String, dynamic>? _agentResult;
  Map<String, dynamic>? _orchestrationResult;
  Map<String, dynamic>? _reportResult;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(
      text: widget.agent['example_task']?.toString() ?? '',
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _execute() async {
    final input = _controller.text.trim();
    if (input.isEmpty) {
      setState(() => _error = 'Please enter a problem or task.');
      return;
    }

    setState(() {
      _running = true;
      _error = null;
      _agentResult = null;
      _orchestrationResult = null;
      _reportResult = null;
    });

    try {
      if (widget.initialMode == 'orchestration') {
        final exec = await AiService.instance.executeOrchestration(input);
        final rep = await AiService.instance.generateSolutionReport(input);
        if (!mounted) return;
        setState(() {
          _orchestrationResult = exec;
          _reportResult = rep;
          _running = false;
        });
      } else {
        final res = await AiService.instance.runAgent(
          agentType: widget.agent['type'].toString(),
          task: input,
        );
        if (!mounted) return;
        setState(() {
          _agentResult = res;
          _running = false;
        });
      }
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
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
                Expanded(
                  child: Text(
                    widget.agent['name']?.toString() ?? 'Run Agent',
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            Text(
              widget.agent['description']?.toString() ?? '',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _controller,
              minLines: 3,
              maxLines: 6,
              decoration: const InputDecoration(
                labelText: 'Task or Problem Statement',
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
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.send_rounded),
                label: Text(
                  _running
                      ? 'Executing...'
                      : widget.initialMode == 'orchestration'
                          ? 'Run Council & Report'
                          : 'Execute Agent',
                ),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.red.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                    const SizedBox(height: 8),
                    OutlinedButton(
                      onPressed: _running ? null : _execute,
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            ],
            if (_agentResult != null) ...[
              const SizedBox(height: 14),
              Text(
                'Model: ${_agentResult!['model_used'] ?? 'auto'} • Tokens: ${_agentResult!['tokens_used'] ?? 0}',
                style: Theme.of(context).textTheme.labelSmall,
              ),
              const SizedBox(height: 6),
              SelectableText(
                _agentResult!['answer']?.toString() ?? 'No output returned.',
                style: const TextStyle(fontSize: 13, height: 1.45),
              ),
            ],
            if (_orchestrationResult != null) ...[
              const SizedBox(height: 14),
              Text(
                'Domain: ${_orchestrationResult!['domain']} • Confidence: ${_orchestrationResult!['confidence']}% • Validation: ${_orchestrationResult!['validation_status']}',
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
              ),
              const SizedBox(height: 8),
              if (_orchestrationResult!['decision_factors'] is List)
                Text(
                  'Decision Factors: ${(_orchestrationResult!['decision_factors'] as List).join(', ')}',
                  style: const TextStyle(fontSize: 12),
                ),
              const SizedBox(height: 8),
              if (_orchestrationResult!['agents'] is List)
                ...((_orchestrationResult!['agents'] as List).cast<Map<String, dynamic>>()).map(
                  (a) => Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Text(
                      '• ${a['name']}: ${a['output']}',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                ),
            ],
            if (_reportResult != null) ...[
              const Divider(height: 20),
              Text(
                _reportResult!['title']?.toString() ?? 'Solution Report',
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
              ),
              const SizedBox(height: 4),
              Text(_reportResult!['recommendation']?.toString() ?? '', style: const TextStyle(fontSize: 12.5)),
              const SizedBox(height: 6),
              Text(
                'Cost: ${_reportResult!['cost_estimate'] ?? ''}',
                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
