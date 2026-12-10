import 'package:flutter/material.dart';
import '../../models/workflow.dart';
import '../../services/ai_service.dart';
import '../../theme/app_theme.dart';

class WorkflowExecutionScreen extends StatefulWidget {
  final String? executionId;
  final AwseOrchestrationResult? initialResult;

  const WorkflowExecutionScreen({
    super.key,
    this.executionId,
    this.initialResult,
  });

  @override
  State<WorkflowExecutionScreen> createState() => _WorkflowExecutionScreenState();
}

class _WorkflowExecutionScreenState extends State<WorkflowExecutionScreen> {
  AwseOrchestrationResult? _result;
  bool _loading = false;
  bool _busyAction = false;
  String? _error;
  final Map<String, TextEditingController> _clarifyCtrls = {};

  @override
  void initState() {
    super.initState();
    _result = widget.initialResult;
    if (widget.executionId != null && _result == null) {
      _loadDetail(widget.executionId!);
    }
  }

  @override
  void dispose() {
    for (final c in _clarifyCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadDetail(String id) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final raw = await AiService.instance.getAwseExecutionDetail(id);
      if (!mounted) return;
      setState(() {
        _result = AwseOrchestrationResult.fromJson(raw);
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

  Future<void> _executeNow() async {
    final res = _result;
    if (res == null || _busyAction) return;
    setState(() {
      _busyAction = true;
      _error = null;
    });
    try {
      final clarifications = <String, String>{};
      _clarifyCtrls.forEach((q, ctrl) {
        if (ctrl.text.trim().isNotEmpty) {
          clarifications[q] = ctrl.text.trim();
        }
      });
      final raw = await AiService.instance.executeOrchestration(
        res.problem,
        clarifications: clarifications.isEmpty ? null : clarifications,
      );
      if (!mounted) return;
      setState(() {
        _result = AwseOrchestrationResult.fromJson(raw);
        _busyAction = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _busyAction = false;
      });
    }
  }

  Future<void> _cancelExecution() async {
    final res = _result;
    if (res == null || _busyAction) return;
    setState(() => _busyAction = true);
    try {
      final raw = await AiService.instance.cancelAwseExecution(res.executionId);
      if (!mounted) return;
      setState(() {
        _result = AwseOrchestrationResult.fromJson(raw);
        _busyAction = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _busyAction = false;
      });
    }
  }

  Future<void> _retryFailed() async {
    final res = _result;
    if (res == null || _busyAction) return;
    setState(() {
      _busyAction = true;
      _error = null;
    });
    try {
      final raw = await AiService.instance.retryAwseExecution(res.executionId);
      if (!mounted) return;
      setState(() {
        _result = AwseOrchestrationResult.fromJson(raw);
        _busyAction = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _busyAction = false;
      });
    }
  }

  Color _statusColor(String status) {
    switch (status.toLowerCase()) {
      case 'completed':
      case 'passed':
      case 'pass':
      case 'approved':
        return AppTheme.accentEmerald;
      case 'running':
      case 'retrying':
        return AppTheme.accentCyan;
      case 'failed':
      case 'fail':
      case 'rejected':
        return Colors.redAccent;
      case 'cancelled':
      case 'skipped':
      case 'needs_revision':
      case 'warn':
        return Colors.amber;
      default:
        return AppTheme.primaryLight;
    }
  }

  @override
  Widget build(BuildContext context) {
    final res = _result;
    final stages = res?.parallelStages.isNotEmpty == true
        ? res!.parallelStages
        : (res?.workflow.map((n) => [n.id]).toList() ?? <List<String>>[]);
    final nodeMap = {for (final n in (res?.workflow ?? <AwseWorkflowNode>[])) n.id: n};

    return Scaffold(
      appBar: AppBar(
        title: const Text('AWSE Workflow Timeline'),
        actions: [
          if (res != null)
            IconButton(
              tooltip: 'Refresh execution',
              onPressed: _loading ? null : () => _loadDetail(res.executionId),
              icon: const Icon(Icons.refresh_rounded),
            ),
        ],
      ),
      body: _loading && res == null
          ? const Center(child: CircularProgressIndicator())
          : res == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error ?? 'No workflow execution selected.', textAlign: TextAlign.center),
                        if (widget.executionId != null) ...[
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: () => _loadDetail(widget.executionId!),
                            child: const Text('Retry'),
                          ),
                        ],
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: () => _loadDetail(res.executionId),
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

                      // Problem Interpretation Card
                      _card(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              children: [
                                _pill(res.domain.replaceAll('_', ' '), AppTheme.primaryLight),
                                _pill('Complexity: ${res.complexity}', AppTheme.accentCyan),
                                _pill('${res.executionStatus} • ${res.confidence}%', _statusColor(res.executionStatus)),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Text(
                              res.understanding?.objective.isNotEmpty == true
                                  ? res.understanding!.objective
                                  : res.intent,
                              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, height: 1.35),
                            ),
                            if (res.understanding != null && res.understanding!.constraints.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              const Text('Constraints:', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: Colors.grey)),
                              const SizedBox(height: 4),
                              for (final c in res.understanding!.constraints)
                                Text('• $c', style: const TextStyle(fontSize: 12)),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),

                      // Clarifications Card if flagged
                      if (res.understanding?.clarificationNeeded == true &&
                          res.understanding!.clarificationQuestions.isNotEmpty) ...[
                        _card(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Optional Clarifications (Missing Details)',
                                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Colors.amber),
                              ),
                              const SizedBox(height: 8),
                              for (final q in res.understanding!.clarificationQuestions) ...[
                                Text(q, style: const TextStyle(fontSize: 12)),
                                const SizedBox(height: 4),
                                TextField(
                                  controller: _clarifyCtrls.putIfAbsent(q, () => TextEditingController()),
                                  decoration: const InputDecoration(
                                    hintText: 'Add clarification...',
                                    isDense: true,
                                    border: OutlineInputBorder(),
                                  ),
                                ),
                                const SizedBox(height: 8),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                      ],

                      // Execution Action Row
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          FilledButton.icon(
                            onPressed: _busyAction ? null : _executeNow,
                            icon: _busyAction
                                ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                                : const Icon(Icons.play_arrow_rounded),
                            label: Text(
                              res.executionStatus == 'planned' ? 'Execute Workflow' : 'Re-run Workflow',
                            ),
                          ),
                          if (res.executionStatus == 'running')
                            OutlinedButton.icon(
                              onPressed: _busyAction ? null : _cancelExecution,
                              icon: const Icon(Icons.stop_circle_outlined, color: Colors.amber),
                              label: const Text('Cancel'),
                            ),
                          if (res.workflow.any((n) => n.status == 'failed' || n.status == 'skipped'))
                            OutlinedButton.icon(
                              onPressed: _busyAction ? null : _retryFailed,
                              icon: const Icon(Icons.refresh_rounded, color: AppTheme.accentCyan),
                              label: const Text('Recover Failed'),
                            ),
                        ],
                      ),
                      const SizedBox(height: 14),

                      // Retrieval & Selected Agents
                      _card(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Selected Capabilities & Tools', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                _pill('RAG: ${res.ragRequired ? 'Yes' : 'No'}', AppTheme.accentCyan),
                                _pill('Memory: ${res.memoryRequired ? 'Yes' : 'No'}', AppTheme.primaryLight),
                                _pill('Search: ${res.externalSearchRequired ? 'Yes' : 'No'}', Colors.teal),
                                _pill('Validation: ${res.validationStatus}', _statusColor(res.validationStatus)),
                              ],
                            ),
                            if (res.selectedTools.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: res.selectedTools.map((t) => _pill(t, Colors.blueGrey)).toList(),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),

                      // Vertical Workflow Timeline with Expandable Agent Details (Zero Horizontal Scroll)
                      Text(
                        'Workflow Timeline (${stages.length} stages • ${res.workflow.length} nodes)',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 8),

                      for (var stageIdx = 0; stageIdx < stages.length; stageIdx++) ...[
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // Vertical Timeline Indicator
                              Column(
                                children: [
                                  Container(
                                    width: 26,
                                    height: 26,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: AppTheme.primary.withValues(alpha: 0.2),
                                      shape: BoxShape.circle,
                                      border: Border.all(color: AppTheme.primaryLight),
                                    ),
                                    child: Text('${stageIdx + 1}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                                  ),
                                  if (stageIdx < stages.length - 1)
                                    Container(width: 2, height: 42, color: Theme.of(context).dividerColor),
                                ],
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      stages[stageIdx].length > 1
                                          ? 'Parallel Stage (${stages[stageIdx].length} concurrent agents)'
                                          : 'Sequential Stage',
                                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: AppTheme.accentCyan),
                                    ),
                                    const SizedBox(height: 6),
                                    for (final nid in stages[stageIdx])
                                      if (nodeMap[nid] != null) _expandableNodeTile(nodeMap[nid]!),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],

                      // Confidence Basis Card
                      if (res.confidenceBasis.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        _card(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Confidence Basis (${res.confidence}%)', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                              const SizedBox(height: 6),
                              for (final b in res.confidenceBasis)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 3),
                                  child: Text('• $b', style: const TextStyle(fontSize: 12)),
                                ),
                            ],
                          ),
                        ),
                      ],

                      // Quality Control Pipeline: Validation, Critic & Alternatives Comparison
                      if (res.qualityControl != null) ...[
                        const SizedBox(height: 12),
                        _qualityControlSection(res.qualityControl!),
                      ],

                      // Final Solution Report & Transparent Cost Assessment
                      if (res.report != null) ...[
                        const SizedBox(height: 12),
                        _card(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Final Solution Report', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppTheme.accentEmerald)),
                              const SizedBox(height: 4),
                              Text(res.report!.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                              const SizedBox(height: 8),
                              SelectableText(res.report!.recommendation, style: const TextStyle(fontSize: 12.5, height: 1.4)),
                              const SizedBox(height: 10),
                              const Text('Implementation Steps', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                              const SizedBox(height: 4),
                              for (var i = 0; i < res.report!.implementationSteps.length; i++)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 4),
                                  child: Text('${i + 1}. ${res.report!.implementationSteps[i]}', style: const TextStyle(fontSize: 12)),
                                ),
                              const SizedBox(height: 10),
                              const Text('Cost Assessment', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                              const SizedBox(height: 4),
                              Text(
                                res.report!.costAssessment?.estimate ?? res.report!.costEstimate,
                                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                              ),
                              if (res.report!.costAssessment != null) ...[
                                const SizedBox(height: 4),
                                Text('Source: ${res.report!.costAssessment!.dataSource}', style: const TextStyle(fontSize: 11.5, color: Colors.grey)),
                                Text('Uncertainty: ${res.report!.costAssessment!.uncertainty}', style: const TextStyle(fontSize: 11.5, color: Colors.amber)),
                              ],
                              if (res.report!.risks.isNotEmpty) ...[
                                const SizedBox(height: 10),
                                const Text('Risks', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                                const SizedBox(height: 4),
                                for (final r in res.report!.risks)
                                  Text('• $r', style: const TextStyle(fontSize: 12)),
                              ],
                              if (res.report!.tradeOffs.isNotEmpty) ...[
                                const SizedBox(height: 10),
                                const Text('Trade-offs', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                                const SizedBox(height: 4),
                                for (final t in res.report!.tradeOffs)
                                  Text('• $t', style: const TextStyle(fontSize: 12)),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
    );
  }

  Widget _qualityControlSection(AwseQualityControl qc) {
    return _card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              const Text('Quality Control & Decision Matrix', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
              if (qc.revisionAttempts > 0)
                _pill('Revisions: ${qc.revisionAttempts}/${qc.maxRevisionAttempts}', AppTheme.accentCyan),
              if (qc.loopPrevented)
                _pill('Revision Cap Reached', Colors.amber),
            ],
          ),
          if (qc.warnings.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.amber.withValues(alpha: 0.10),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: Colors.amber.withValues(alpha: 0.35)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Warnings (${qc.warnings.length})', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Colors.amber)),
                  const SizedBox(height: 4),
                  for (final w in qc.warnings)
                    Text('• $w', style: const TextStyle(fontSize: 11.5, height: 1.35)),
                ],
              ),
            ),
          ],
          if (qc.validation != null) ...[
            const SizedBox(height: 8),
            Card(
              margin: EdgeInsets.zero,
              child: ExpansionTile(
                initiallyExpanded: !qc.validation!.passed,
                tilePadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                title: Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Validator (${qc.validation!.score}/100)',
                        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                    ),
                    _pill(qc.validation!.verdict, _statusColor(qc.validation!.verdict)),
                  ],
                ),
                children: [
                  if (qc.validation!.evaluationMethod.isNotEmpty)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Text(
                        qc.validation!.evaluationMethod,
                        style: const TextStyle(fontSize: 11, color: Colors.grey),
                      ),
                    ),
                  for (final chk in qc.validation!.checks) ...[
                    const SizedBox(height: 6),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        _pill(chk.status, _statusColor(chk.status)),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            '${chk.name}: ${chk.details}',
                            style: const TextStyle(fontSize: 11.5),
                          ),
                        ),
                      ],
                    ),
                  ],
                  for (final err in [
                    ...qc.validation!.schemaErrors,
                    ...qc.validation!.missingSections,
                    ...qc.validation!.citationIssues,
                    ...qc.validation!.numericalIssues,
                    ...qc.validation!.missingOrFailedAgents,
                  ])
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text('• $err', style: const TextStyle(fontSize: 11.5, color: Colors.redAccent)),
                      ),
                    ),
                ],
              ),
            ),
          ],
          if (qc.critic != null) ...[
            const SizedBox(height: 8),
            Card(
              margin: EdgeInsets.zero,
              child: ExpansionTile(
                initiallyExpanded: !qc.critic!.passed,
                tilePadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                title: Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Critic (${qc.critic!.overallScore.toStringAsFixed(1)}/10)',
                        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                    ),
                    _pill(qc.critic!.verdict, _statusColor(qc.critic!.verdict)),
                  ],
                ),
                children: [
                  if (qc.critic!.scores.isNotEmpty)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: qc.critic!.scores.entries
                            .map((e) => _pill('${e.key}: ${e.value}/10', AppTheme.primaryLight))
                            .toList(),
                      ),
                    ),
                  for (final item in [
                    ...qc.critic!.contradictions,
                    ...qc.critic!.unsupportedClaims,
                    ...qc.critic!.missingRequirements,
                    ...qc.critic!.weakEvidence,
                    ...qc.critic!.incompleteOutputs,
                  ])
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text('• $item', style: const TextStyle(fontSize: 11.5, color: Colors.amber)),
                      ),
                    ),
                ],
              ),
            ),
          ],
          if (qc.recommendation != null) ...[
            const SizedBox(height: 8),
            Card(
              margin: EdgeInsets.zero,
              child: ExpansionTile(
                initiallyExpanded: qc.recommendation!.alternatives.isNotEmpty,
                tilePadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                title: Row(
                  children: [
                    const Expanded(
                      child: Text(
                        'Alternatives & Trade-offs',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                    ),
                    if (qc.recommendation!.uncertaintyLevel.isNotEmpty)
                      _pill('Uncertainty: ${qc.recommendation!.uncertaintyLevel}', AppTheme.accentCyan),
                  ],
                ),
                children: [
                  if (qc.recommendation!.recommendedOption.isNotEmpty)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Text(
                        'Recommended: ${qc.recommendation!.recommendedOption}',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppTheme.accentEmerald),
                      ),
                    ),
                  for (final alt in qc.recommendation!.alternatives) ...[
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: Colors.black26,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Theme.of(context).dividerColor),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(alt.name, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                              ),
                              if (alt.score != null)
                                Text('${(alt.score! * 100).round()}/100', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: AppTheme.accentCyan)),
                            ],
                          ),
                          if (alt.pros.isNotEmpty)
                            Text('+ ${alt.pros.join('; ')}', style: const TextStyle(fontSize: 11, color: AppTheme.accentEmerald)),
                          if (alt.cons.isNotEmpty)
                            Text('- ${alt.cons.join('; ')}', style: const TextStyle(fontSize: 11, color: Colors.amber)),
                          if (alt.risks.isNotEmpty)
                            Text('Risk: ${alt.risks.join('; ')}', style: const TextStyle(fontSize: 11, color: Colors.redAccent)),
                        ],
                      ),
                    ),
                  ],
                  if (qc.recommendation!.tradeOffs.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    for (final t in qc.recommendation!.tradeOffs)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Text('• $t', style: const TextStyle(fontSize: 11.5)),
                      ),
                  ],
                  if (qc.recommendation!.uncertaintyReasons.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    for (final u in qc.recommendation!.uncertaintyReasons)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Text('• Uncertainty: $u', style: const TextStyle(fontSize: 11.5, color: Colors.amber)),
                      ),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _expandableNodeTile(AwseWorkflowNode node) {
    final color = _statusColor(node.status);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: Theme.of(context).dividerColor),
      ),
      child: ExpansionTile(
        tilePadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
        childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
        title: Row(
          children: [
            Expanded(
              child: Text(
                node.name,
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                overflow: TextOverflow.ellipsis,
              ),
            ),
            const SizedBox(width: 6),
            _pill(node.status, color),
          ],
        ),
        subtitle: Text(
          '${node.id} • ${node.model} • ${node.durationMs.round()} ms',
          style: const TextStyle(fontSize: 11, color: Colors.grey),
        ),
        children: [
          if (node.dependsOn.isNotEmpty)
            Align(
              alignment: Alignment.centerLeft,
              child: Text(
                'Depends on: ${node.dependsOn.join(', ')}',
                style: const TextStyle(fontSize: 11, color: Colors.grey),
              ),
            ),
          if (node.tools.isNotEmpty) ...[
            const SizedBox(height: 6),
            Align(
              alignment: Alignment.centerLeft,
              child: Wrap(
                spacing: 6,
                runSpacing: 4,
                children: node.tools.map((t) => _pill(t, Colors.blueGrey)).toList(),
              ),
            ),
          ],
          if (node.error != null && node.error!.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text('Error: ${node.error}', style: const TextStyle(fontSize: 12, color: Colors.redAccent)),
          ],
          if (node.output.isNotEmpty) ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: Colors.black26, borderRadius: BorderRadius.circular(10)),
              child: SelectableText(node.output, style: const TextStyle(fontSize: 12, height: 1.4)),
            ),
          ],
        ],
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
        style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: color),
      ),
    );
  }
}
