import 'package:flutter/material.dart';
import '../../models/agent.dart';
import '../../services/ai_service.dart';
import '../../theme/app_theme.dart';

class AgentActivityScreen extends StatefulWidget {
  final String? initialAgentType;

  const AgentActivityScreen({super.key, this.initialAgentType});

  @override
  State<AgentActivityScreen> createState() => _AgentActivityScreenState();
}

class _AgentActivityScreenState extends State<AgentActivityScreen> {
  List<AgentExecutionRecord> _executions = const [];
  bool _loading = true;
  String? _error;
  String _statusFilter = 'all';

  @override
  void initState() {
    super.initState();
    _loadExecutions();
  }

  Future<void> _loadExecutions() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final raw = await AiService.instance.fetchAgentExecutions(
        agentType: widget.initialAgentType,
        status: _statusFilter == 'all' ? null : _statusFilter,
        limit: 60,
      );
      if (!mounted) return;
      final list = (raw['executions'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentExecutionRecord.fromJson)
          .toList();
      setState(() {
        _executions = list;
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

  Color _statusColor(String status) {
    switch (status.toLowerCase()) {
      case 'completed':
        return AppTheme.accentEmerald;
      case 'timeout':
      case 'disabled':
        return Colors.amber;
      case 'failed':
      case 'forbidden':
        return Colors.redAccent;
      default:
        return AppTheme.primaryLight;
    }
  }

  @override
  Widget build(BuildContext context) {
    final statuses = const ['all', 'completed', 'failed', 'timeout', 'forbidden'];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Agent Execution History'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _loadExecutions,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          SizedBox(
            height: 48,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              scrollDirection: Axis.horizontal,
              itemBuilder: (context, idx) {
                final st = statuses[idx];
                final selected = _statusFilter == st;
                return ChoiceChip(
                  label: Text(st.toUpperCase(), style: const TextStyle(fontSize: 11)),
                  selected: selected,
                  onSelected: (_) {
                    setState(() => _statusFilter = st);
                    _loadExecutions();
                  },
                );
              },
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemCount: statuses.length,
            ),
          ),
          Expanded(
            child: _loading && _executions.isEmpty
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
                              FilledButton(onPressed: _loadExecutions, child: const Text('Retry')),
                            ],
                          ),
                        ),
                      )
                    : _executions.isEmpty
                        ? const Center(
                            child: Padding(
                              padding: EdgeInsets.all(24),
                              child: Text(
                                'No agent executions match the current filter.',
                                textAlign: TextAlign.center,
                                style: TextStyle(color: Colors.grey),
                              ),
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: _loadExecutions,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: _executions.length,
                              itemBuilder: (context, index) {
                                final ex = _executions[index];
                                final color = _statusColor(ex.status);
                                return Card(
                                  margin: const EdgeInsets.only(bottom: 10),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                    side: BorderSide(color: Theme.of(context).dividerColor),
                                  ),
                                  child: ExpansionTile(
                                    tilePadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                                    childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                                    title: Row(
                                      children: [
                                        Expanded(
                                          child: Text(
                                            '${ex.agentType} • ${ex.executionId}',
                                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: color.withValues(alpha: 0.16),
                                            borderRadius: BorderRadius.circular(999),
                                          ),
                                          child: Text(
                                            ex.status,
                                            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: color),
                                          ),
                                        ),
                                      ],
                                    ),
                                    subtitle: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        const SizedBox(height: 4),
                                        Text(
                                          ex.task,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(fontSize: 12),
                                        ),
                                        const SizedBox(height: 4),
                                        Text(
                                          '${ex.providerUsed}/${ex.modelUsed} • ${ex.durationMs.round()} ms • ${ex.tokensUsed} tok',
                                          style: const TextStyle(fontSize: 11, color: Colors.grey),
                                        ),
                                      ],
                                    ),
                                    children: [
                                      if (ex.error != null && ex.error!.isNotEmpty)
                                        Padding(
                                          padding: const EdgeInsets.only(bottom: 8),
                                          child: Text(
                                            'Error: ${ex.error}',
                                            style: const TextStyle(color: Colors.redAccent, fontSize: 12),
                                          ),
                                        ),
                                      for (final log in ex.logs)
                                        Padding(
                                          padding: const EdgeInsets.only(bottom: 4),
                                          child: Row(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                '[${log.level}] ',
                                                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                                              ),
                                              Expanded(
                                                child: Text(
                                                  '${log.event}: ${log.message}',
                                                  style: const TextStyle(fontSize: 11.5),
                                                ),
                                              ),
                                            ],
                                          ),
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
    );
  }
}
