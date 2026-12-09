import 'package:flutter/material.dart';
import '../../models/agent.dart';
import '../../services/ai_service.dart';
import '../../theme/app_theme.dart';
import 'agent_profile.dart';

class AgentPerformanceScreen extends StatefulWidget {
  const AgentPerformanceScreen({super.key});

  @override
  State<AgentPerformanceScreen> createState() => _AgentPerformanceScreenState();
}

class _AgentPerformanceScreenState extends State<AgentPerformanceScreen> {
  List<AgentSpec> _agents = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadMetrics();
  }

  Future<void> _loadMetrics() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final raw = await AiService.instance.fetchAgents();
      if (!mounted) return;
      final list = (raw['agents'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AgentSpec.fromJson)
          .toList()
        ..sort((a, b) => b.metrics.totalRuns.compareTo(a.metrics.totalRuns));
      setState(() {
        _agents = list;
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
    final totalRuns = _agents.fold<int>(0, (sum, a) => sum + a.metrics.totalRuns);
    final totalSuccess = _agents.fold<int>(0, (sum, a) => sum + a.metrics.successRuns);
    final totalTokens = _agents.fold<int>(0, (sum, a) => sum + a.metrics.totalTokens);
    final totalCost = _agents.fold<double>(0.0, (sum, a) => sum + a.metrics.totalCostUsd);
    final successRate = totalRuns > 0 ? (totalSuccess / totalRuns) * 100 : 0.0;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Agent Performance'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _loadMetrics,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: _loading && _agents.isEmpty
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
                        FilledButton(onPressed: _loadMetrics, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _loadMetrics,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      GridView.count(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        crossAxisCount: MediaQuery.of(context).size.width > 560 ? 4 : 2,
                        mainAxisSpacing: 10,
                        crossAxisSpacing: 10,
                        childAspectRatio: 1.7,
                        children: [
                          _summaryCard('Total Runs', '$totalRuns', AppTheme.primaryLight),
                          _summaryCard(
                            'Success Rate',
                            totalRuns > 0 ? '${successRate.toStringAsFixed(1)}%' : '—',
                            AppTheme.accentEmerald,
                          ),
                          _summaryCard('Total Tokens', '$totalTokens', AppTheme.accentCyan),
                          _summaryCard('Est. Cost', '\$${totalCost.toStringAsFixed(4)}', Colors.amber),
                        ],
                      ),
                      const SizedBox(height: 16),
                      const Text(
                        'Worker Breakdown',
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 10),
                      for (final agent in _agents)
                        Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                            side: BorderSide(color: Theme.of(context).dividerColor),
                          ),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(14),
                            onTap: () {
                              Navigator.of(context).push(
                                MaterialPageRoute<void>(
                                  builder: (_) => AgentProfileScreen(
                                    agentType: agent.type,
                                    initialSpec: agent,
                                  ),
                                ),
                              );
                            },
                            child: Padding(
                              padding: const EdgeInsets.all(14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Text(agent.icon, style: const TextStyle(fontSize: 18)),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          agent.name,
                                          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                      Text(
                                        '${agent.metrics.totalRuns} runs',
                                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 8),
                                  LinearProgressIndicator(
                                    value: totalRuns > 0 ? agent.metrics.totalRuns / totalRuns : 0.0,
                                    minHeight: 5,
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  const SizedBox(height: 8),
                                  Wrap(
                                    spacing: 14,
                                    runSpacing: 4,
                                    children: [
                                      Text(
                                        'Success: ${agent.metrics.totalRuns > 0 ? '${agent.metrics.successRate.toStringAsFixed(1)}%' : '—'}',
                                        style: const TextStyle(fontSize: 11.5, color: AppTheme.accentEmerald),
                                      ),
                                      Text(
                                        'Avg: ${agent.metrics.avgDurationMs.round()} ms',
                                        style: const TextStyle(fontSize: 11.5, color: Colors.grey),
                                      ),
                                      Text(
                                        'Tokens: ${agent.metrics.totalTokens}',
                                        style: const TextStyle(fontSize: 11.5, color: Colors.grey),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
    );
  }

  Widget _summaryCard(String label, String value, Color accent) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Theme.of(context).dividerColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(label, style: const TextStyle(fontSize: 11, color: Colors.grey)),
          const SizedBox(height: 4),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              value,
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: accent),
            ),
          ),
        ],
      ),
    );
  }
}
