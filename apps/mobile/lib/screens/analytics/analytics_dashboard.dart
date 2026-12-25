import 'package:flutter/material.dart';
import '../../services/analytics_service.dart';

class AnalyticsDashboardScreen extends StatefulWidget {
  const AnalyticsDashboardScreen({super.key});

  @override
  State<AnalyticsDashboardScreen> createState() => _AnalyticsDashboardScreenState();
}

class _AnalyticsDashboardScreenState extends State<AnalyticsDashboardScreen> {
  String _range = '30d';
  String _chartMode = 'ai';
  bool _loading = true;
  String? _error;
  PlatformAnalyticsData? _data;

  static const _ranges = [
    ('24h', '24H'),
    ('7d', '7D'),
    ('30d', '30D'),
    ('90d', '90D'),
    ('all', 'All'),
  ];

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
      final result = await AnalyticsService.instance.fetchAnalytics(range: _range);
      if (!mounted) return;
      setState(() {
        _data = result;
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

  String _fmtCompact(num value) {
    final n = value.toDouble();
    if (n >= 1000000) return '${(n / 1000000).toStringAsFixed(1)}M';
    if (n >= 1000) return '${(n / 1000).toStringAsFixed(1)}K';
    return value.toInt().toString();
  }

  String _fmtUsd(num value) {
    final d = value.toDouble();
    if (d == 0) return '\$0.00';
    if (d < 0.01) return '\$${d.toStringAsFixed(4)}';
    return '\$${d.toStringAsFixed(2)}';
  }

  String _fmtLatency(double? ms) {
    if (ms == null) return 'N/A';
    if (ms >= 1000) return '${(ms / 1000).toStringAsFixed(2)}s';
    return '${ms.round()}ms';
  }

  String _fmtRate(RateMetric m) {
    if (m.availability == 'unavailable' || m.value == null) return 'N/A';
    return '${m.value!.toStringAsFixed(1)}%';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Platform Analytics', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
          children: [
            // Date Range Filter Chips
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: _ranges.map((item) {
                  final selected = _range == item.$1;
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(item.$2, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                      selected: selected,
                      onSelected: (_) {
                        setState(() => _range = item.$1);
                        _load();
                      },
                    ),
                  );
                }).toList(),
              ),
            ),
            const SizedBox(height: 14),

            if (_loading && _data == null)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_error != null && _data == null)
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xffef4444).withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: const Color(0xffef4444).withValues(alpha: 0.4)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Could not load analytics', style: TextStyle(fontWeight: FontWeight.bold, color: textPrimary)),
                    const SizedBox(height: 6),
                    Text(_error!, style: TextStyle(fontSize: 12, color: textMuted)),
                    const SizedBox(height: 12),
                    FilledButton(onPressed: _load, child: const Text('Retry')),
                  ],
                ),
              )
            else if (_data != null) ...[
              // Compact 2-Column Mobile KPI Grid covering all 15 metrics
              LayoutBuilder(
                builder: (context, constraints) {
                  final itemWidth = (constraints.maxWidth - 10) / 2;
                  final d = _data!;
                  final cards = [
                    _KpiSpec(
                      title: 'Users / Active',
                      value: '${d.activeUsers.current.toInt()} / ${d.totalUsers.current.toInt()}',
                      sub: 'Window active seats',
                      delta: d.activeUsers.deltaPct,
                      accent: const Color(0xff4f52ea),
                    ),
                    _KpiSpec(
                      title: 'Projects & Reports',
                      value: '${d.projects.current.toInt()} · ${d.totalReports}',
                      sub: '${d.completedTasks}/${d.totalTasks} tasks done',
                      delta: d.projects.deltaPct,
                      accent: const Color(0xff10b981),
                    ),
                    _KpiSpec(
                      title: 'Conversations',
                      value: '${d.conversations.current.toInt()}',
                      sub: '${d.totalMessages.current.toInt()} messages stored',
                      delta: d.conversations.deltaPct,
                      accent: const Color(0xff06b6d4),
                    ),
                    _KpiSpec(
                      title: 'AI Requests',
                      value: _fmtCompact(d.aiRequests.current),
                      sub: '${d.aiSuccessCount} ok · ${d.aiFailureCount} fail',
                      delta: d.aiRequests.deltaPct,
                      accent: const Color(0xff8b5cf6),
                    ),
                    _KpiSpec(
                      title: 'Tokens & Est. Cost',
                      value: _fmtCompact(d.totalTokens.current),
                      sub: '${_fmtUsd(d.estimatedCostUsd.current)} est.',
                      delta: d.estimatedCostUsd.deltaPct,
                      accent: const Color(0xfff59e0b),
                    ),
                    _KpiSpec(
                      title: 'Latency & Error',
                      value: d.avgLatencyMs.value == null ? 'Unavailable' : _fmtLatency(d.avgLatencyMs.value),
                      sub: 'Err: ${_fmtRate(d.aiErrorRatePct)}',
                      accent: d.avgLatencyMs.value == null ? const Color(0xfff59e0b) : const Color(0xff38bdf8),
                      unavailable: d.avgLatencyMs.value == null,
                    ),
                    _KpiSpec(
                      title: 'Workflows Ok / Fail',
                      value: '${d.workflowCompleted} / ${d.workflowFailed}',
                      sub: 'Pass rate: ${_fmtRate(d.workflowSuccessRatePct)}',
                      delta: d.workflowExecutions.deltaPct,
                      accent: const Color(0xff14b8a6),
                    ),
                    _KpiSpec(
                      title: 'Agent Executions',
                      value: '${d.agentExecutions.current.toInt()}',
                      sub: '${d.deployedAgents} fleet · ${_fmtLatency(d.agentAvgDurationMs.value)} avg',
                      delta: d.agentExecutions.deltaPct,
                      accent: const Color(0xffec4899),
                    ),
                    _KpiSpec(
                      title: 'RAG & Search',
                      value: '${d.ragQueries.current.toInt()}',
                      sub: '${d.indexedDocs}/${d.knowledgeDocs} docs · ${d.totalChunks} chunks',
                      delta: d.ragQueries.deltaPct,
                      accent: const Color(0xff0ea5e9),
                    ),
                    _KpiSpec(
                      title: 'Doc Jobs',
                      value: '${d.docJobsTotal.current.toInt()}',
                      sub: '${d.docJobsCompleted} ok · ${d.docJobsFailed} fail (${d.docJobsPending} q)',
                      delta: d.docJobsTotal.deltaPct,
                      accent: const Color(0xff6366f1),
                    ),
                  ];

                  return Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    children: cards
                        .map(
                          (c) => SizedBox(
                            width: itemWidth,
                            child: _CompactKpiCard(
                              spec: c,
                              cardBg: cardBg,
                              cardBorder: cardBorder,
                              textPrimary: textPrimary,
                              textMuted: textMuted,
                            ),
                          ),
                        )
                        .toList(),
                  );
                },
              ),

              const SizedBox(height: 16),

              // Stacked Chart Card (No wide table or overflowing legend)
              _MobileStackedChart(
                series: _data!.timeSeries,
                mode: _chartMode,
                onModeChanged: (m) => setState(() => _chartMode = m),
                cardBg: cardBg,
                cardBorder: cardBorder,
                textPrimary: textPrimary,
                textMuted: textMuted,
              ),

              const SizedBox(height: 16),

              // Expandable Drill-down Sections
              _DrillDownTile(
                title: 'Providers & Models (${_data!.byModel.length})',
                subtitle: '${_data!.byProvider.length} active provider(s)',
                cardBg: cardBg,
                cardBorder: cardBorder,
                textPrimary: textPrimary,
                textMuted: textMuted,
                children: _data!.byModel.isEmpty
                    ? [Text('No model calls recorded in this window.', style: TextStyle(fontSize: 12, color: textMuted))]
                    : _data!.byModel.map((m) {
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(m.model, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: textPrimary), overflow: TextOverflow.ellipsis),
                                    Text('${m.provider.toUpperCase()} · ${m.requests} req · ${_fmtCompact(m.totalTokens)} tok',
                                        style: TextStyle(fontSize: 11, color: textMuted)),
                                  ],
                                ),
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(_fmtUsd(m.costUsd), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xff10b981))),
                                  Text('${_fmtLatency(m.avgLatencyMs)} · ${m.errorRatePct == null ? 'Err N/A' : '${m.errorRatePct!.toStringAsFixed(1)}%'}',
                                      style: TextStyle(fontSize: 10, color: textMuted)),
                                ],
                              ),
                            ],
                          ),
                        );
                      }).toList(),
              ),
              const SizedBox(height: 10),

              _DrillDownTile(
                title: 'Agent Statistics (${_data!.byAgent.length})',
                subtitle: 'Err rate: ${_fmtRate(_data!.agentErrorRatePct)}',
                cardBg: cardBg,
                cardBorder: cardBorder,
                textPrimary: textPrimary,
                textMuted: textMuted,
                children: _data!.byAgent.isEmpty
                    ? [Text('No agent executions recorded in this window.', style: TextStyle(fontSize: 12, color: textMuted))]
                    : _data!.byAgent.map((a) {
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(a.agentName, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: textPrimary), overflow: TextOverflow.ellipsis),
                                    Text('${a.runs} runs (${a.successRuns} ok / ${a.failedRuns} fail)', style: TextStyle(fontSize: 11, color: textMuted)),
                                  ],
                                ),
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(a.successRatePct == null ? 'N/A' : '${a.successRatePct!.toStringAsFixed(1)}%',
                                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: textPrimary)),
                                  Text(_fmtLatency(a.avgDurationMs), style: TextStyle(fontSize: 10, color: textMuted)),
                                ],
                              ),
                            ],
                          ),
                        );
                      }).toList(),
              ),
              const SizedBox(height: 10),

              _DrillDownTile(
                title: 'RAG & Storage Health',
                subtitle: '${_data!.storageFiles} files · ${_data!.storageSizeGB} GB',
                cardBg: cardBg,
                cardBorder: cardBorder,
                textPrimary: textPrimary,
                textMuted: textMuted,
                children: [
                  Text(
                    'RAG breakdown: ${_data!.ragSearchQueries} search, ${_data!.ragQaRequests} Q&A, ${_data!.ragChatRetrievals} chat retrieval.\n'
                    'Zero-hit rate: ${_fmtRate(_data!.ragZeroHitRatePct)} · Latency: ${_fmtLatency(_data!.ragAvgLatencyMs.value)}\n'
                    'Doc job failure rate: ${_fmtRate(_data!.docJobFailureRatePct)}',
                    style: TextStyle(fontSize: 12, color: textMuted, height: 1.5),
                  ),
                ],
              ),
              const SizedBox(height: 10),

              _DrillDownTile(
                title: 'Pricing Assumptions (${_data!.pricingModels.length} models)',
                subtitle: 'How estimated costs are calculated',
                cardBg: cardBg,
                cardBorder: cardBorder,
                textPrimary: textPrimary,
                textMuted: textMuted,
                children: [
                  Text(_data!.pricingMethodology, style: TextStyle(fontSize: 11, color: textMuted, height: 1.4)),
                  const SizedBox(height: 8),
                  ..._data!.pricingModels.take(8).map((p) => Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(p.name, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: textPrimary), overflow: TextOverflow.ellipsis),
                            ),
                            Text('\$${p.costPer1kInUsd} / \$${p.costPer1kOutUsd} per 1K', style: TextStyle(fontSize: 10, color: textMuted)),
                          ],
                        ),
                      )),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _KpiSpec {
  final String title;
  final String value;
  final String sub;
  final Color accent;
  final double? delta;
  final bool unavailable;

  const _KpiSpec({
    required this.title,
    required this.value,
    required this.sub,
    required this.accent,
    this.delta,
    this.unavailable = false,
  });
}

class _CompactKpiCard extends StatelessWidget {
  const _CompactKpiCard({
    required this.spec,
    required this.cardBg,
    required this.cardBorder,
    required this.textPrimary,
    required this.textMuted,
  });

  final _KpiSpec spec;
  final Color cardBg;
  final Color cardBorder;
  final Color textPrimary;
  final Color textMuted;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(spec.title, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: textMuted), maxLines: 1, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: Text(
                  spec.value,
                  style: TextStyle(
                    fontSize: spec.unavailable ? 15 : 19,
                    fontWeight: FontWeight.w900,
                    color: spec.unavailable ? const Color(0xfff59e0b) : spec.accent,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (spec.delta != null)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                  decoration: BoxDecoration(
                    color: (spec.delta! >= 0 ? const Color(0xff10b981) : const Color(0xffef4444)).withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    '${spec.delta! >= 0 ? '+' : ''}${spec.delta!.toStringAsFixed(0)}%',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: spec.delta! >= 0 ? const Color(0xff10b981) : const Color(0xffef4444),
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 4),
          Text(spec.sub, style: TextStyle(fontSize: 10, color: textMuted), maxLines: 2, overflow: TextOverflow.ellipsis),
        ],
      ),
    );
  }
}

class _MobileStackedChart extends StatelessWidget {
  const _MobileStackedChart({
    required this.series,
    required this.mode,
    required this.onModeChanged,
    required this.cardBg,
    required this.cardBorder,
    required this.textPrimary,
    required this.textMuted,
  });

  final List<TimeSeriesPoint> series;
  final String mode;
  final ValueChanged<String> onModeChanged;
  final Color cardBg;
  final Color cardBorder;
  final Color textPrimary;
  final Color textMuted;

  @override
  Widget build(BuildContext context) {
    final step = series.length > 14 ? (series.length / 14).ceil() : 1;
    final bars = <TimeSeriesPoint>[];
    for (var i = 0; i < series.length; i += step) {
      bars.add(series[i]);
    }
    var maxVal = 1;
    for (final b in bars) {
      final v = mode == 'ai'
          ? b.aiRequests
          : mode == 'wf'
              ? b.workflowSuccess + b.workflowFailed
              : b.agentRuns + b.ragQueries;
      if (v > maxVal) maxVal = v;
    }

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: cardBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('Activity Trend', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary)),
              ),
              SegmentedButton<String>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment(value: 'ai', label: Text('AI', style: TextStyle(fontSize: 11))),
                  ButtonSegment(value: 'wf', label: Text('WF', style: TextStyle(fontSize: 11))),
                  ButtonSegment(value: 'rag', label: Text('RAG', style: TextStyle(fontSize: 11))),
                ],
                selected: {mode},
                onSelectionChanged: (sel) => onModeChanged(sel.first),
              ),
            ],
          ),
          const SizedBox(height: 12),
          SizedBox(
            height: 92,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: bars.map((b) {
                final primary = mode == 'ai'
                    ? (b.aiRequests - b.aiErrors).clamp(0, b.aiRequests)
                    : mode == 'wf'
                        ? b.workflowSuccess
                        : b.agentRuns;
                final secondary = mode == 'ai'
                    ? b.aiErrors
                    : mode == 'wf'
                        ? b.workflowFailed
                        : b.ragQueries;
                final total = primary + secondary;
                final h = total > 0 ? (total / maxVal) * 86 : 4.0;
                return Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 2),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        Container(
                          height: h.clamp(4.0, 86.0),
                          decoration: BoxDecoration(
                            color: total == 0
                                ? cardBorder
                                : mode == 'ai'
                                    ? const Color(0xff4f52ea)
                                    : mode == 'wf'
                                        ? const Color(0xff10b981)
                                        : const Color(0xff06b6d4),
                            borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          if (bars.isNotEmpty) ...[
            const SizedBox(height: 6),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(bars.first.label, style: TextStyle(fontSize: 10, color: textMuted)),
                Text(bars[bars.length ~/ 2].label, style: TextStyle(fontSize: 10, color: textMuted)),
                Text(bars.last.label, style: TextStyle(fontSize: 10, color: textMuted)),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _DrillDownTile extends StatelessWidget {
  const _DrillDownTile({
    required this.title,
    required this.subtitle,
    required this.cardBg,
    required this.cardBorder,
    required this.textPrimary,
    required this.textMuted,
    required this.children,
  });

  final String title;
  final String subtitle;
  final Color cardBg;
  final Color cardBorder;
  final Color textPrimary;
  final Color textMuted;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: cardBorder),
      ),
      child: ExpansionTile(
        tilePadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
        childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
        title: Text(title, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: textPrimary)),
        subtitle: Text(subtitle, style: TextStyle(fontSize: 11, color: textMuted)),
        children: children,
      ),
    );
  }
}
