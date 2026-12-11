class AwseProblemUnderstanding {
  final String objective;
  final List<String> constraints;
  final List<String> expectedOutcomes;
  final String domain;
  final String complexity;
  final List<String> missingInformation;
  final bool clarificationNeeded;
  final List<String> clarificationQuestions;

  const AwseProblemUnderstanding({
    required this.objective,
    this.constraints = const [],
    this.expectedOutcomes = const [],
    required this.domain,
    required this.complexity,
    this.missingInformation = const [],
    this.clarificationNeeded = false,
    this.clarificationQuestions = const [],
  });

  factory AwseProblemUnderstanding.fromJson(Map<String, dynamic> json) {
    return AwseProblemUnderstanding(
      objective: (json['objective'] ?? '').toString(),
      constraints: ((json['constraints'] as List?) ?? const []).map((e) => e.toString()).toList(),
      expectedOutcomes: ((json['expected_outcomes'] as List?) ?? const []).map((e) => e.toString()).toList(),
      domain: (json['domain'] ?? 'general').toString(),
      complexity: (json['complexity'] ?? 'medium').toString(),
      missingInformation: ((json['missing_information'] as List?) ?? const []).map((e) => e.toString()).toList(),
      clarificationNeeded: json['clarification_needed'] == true,
      clarificationQuestions: ((json['clarification_questions'] as List?) ?? const []).map((e) => e.toString()).toList(),
    );
  }
}

class AwseSelectedAgent {
  final String agentType;
  final String name;
  final String reason;
  final List<String> tools;
  final String model;
  final int parallelGroup;

  const AwseSelectedAgent({
    required this.agentType,
    required this.name,
    required this.reason,
    this.tools = const [],
    this.model = 'auto',
    this.parallelGroup = 0,
  });

  factory AwseSelectedAgent.fromJson(Map<String, dynamic> json) {
    return AwseSelectedAgent(
      agentType: (json['agent_type'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      reason: (json['reason'] ?? '').toString(),
      tools: ((json['tools'] as List?) ?? const []).map((e) => e.toString()).toList(),
      model: (json['model'] ?? 'auto').toString(),
      parallelGroup: (json['parallel_group'] as num?)?.toInt() ?? 0,
    );
  }
}

class AwseWorkflowNode {
  final String id;
  final String name;
  final String kind;
  final String agentType;
  final String task;
  final String status;
  final List<String> dependsOn;
  final List<String> tools;
  final String model;
  final String executionMode;
  final int stage;
  final int attempts;
  final double durationMs;
  final int tokensUsed;
  final String output;
  final String? error;

  const AwseWorkflowNode({
    required this.id,
    required this.name,
    required this.kind,
    required this.agentType,
    required this.task,
    required this.status,
    this.dependsOn = const [],
    this.tools = const [],
    this.model = 'auto',
    this.executionMode = 'sequential',
    this.stage = 0,
    this.attempts = 0,
    this.durationMs = 0.0,
    this.tokensUsed = 0,
    this.output = '',
    this.error,
  });

  factory AwseWorkflowNode.fromJson(Map<String, dynamic> json) {
    return AwseWorkflowNode(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      kind: (json['kind'] ?? 'agent').toString(),
      agentType: (json['agent_type'] ?? '').toString(),
      task: (json['task'] ?? '').toString(),
      status: (json['status'] ?? 'planned').toString(),
      dependsOn: ((json['depends_on'] as List?) ?? const []).map((e) => e.toString()).toList(),
      tools: ((json['tools'] as List?) ?? const []).map((e) => e.toString()).toList(),
      model: (json['model'] ?? 'auto').toString(),
      executionMode: (json['execution_mode'] ?? 'sequential').toString(),
      stage: (json['stage'] as num?)?.toInt() ?? 0,
      attempts: (json['attempts'] as num?)?.toInt() ?? 0,
      durationMs: (json['duration_ms'] as num?)?.toDouble() ?? 0.0,
      tokensUsed: (json['tokens_used'] as num?)?.toInt() ?? 0,
      output: (json['output'] ?? '').toString(),
      error: json['error']?.toString(),
    );
  }
}

class AwseEvidenceItem {
  final String title;
  final String source;
  final String relevance;

  const AwseEvidenceItem({
    required this.title,
    required this.source,
    required this.relevance,
  });

  factory AwseEvidenceItem.fromJson(Map<String, dynamic> json) {
    return AwseEvidenceItem(
      title: (json['title'] ?? '').toString(),
      source: (json['source'] ?? '').toString(),
      relevance: (json['relevance'] ?? '').toString(),
    );
  }
}

class AwseCostAssessment {
  final String estimate;
  final String dataSource;
  final List<String> assumptions;
  final String uncertainty;

  const AwseCostAssessment({
    required this.estimate,
    required this.dataSource,
    this.assumptions = const [],
    required this.uncertainty,
  });

  factory AwseCostAssessment.fromJson(Map<String, dynamic> json) {
    return AwseCostAssessment(
      estimate: (json['estimate'] ?? '').toString(),
      dataSource: (json['data_source'] ?? '').toString(),
      assumptions: ((json['assumptions'] as List?) ?? const []).map((e) => e.toString()).toList(),
      uncertainty: (json['uncertainty'] ?? '').toString(),
    );
  }
}

class AwseCriticSummary {
  final String verdict;
  final double overallScore;
  final String evaluationMethod;
  final Map<String, int> scores;
  final List<String> unsupportedClaims;
  final List<String> contradictions;
  final List<String> missingRequirements;
  final List<String> weakEvidence;
  final List<String> flaggedAssumptions;
  final List<String> incompleteOutputs;
  final List<String> suggestions;
  final bool passed;

  const AwseCriticSummary({
    this.verdict = 'needs_revision',
    this.overallScore = 0.0,
    this.evaluationMethod = '',
    this.scores = const {},
    this.unsupportedClaims = const [],
    this.contradictions = const [],
    this.missingRequirements = const [],
    this.weakEvidence = const [],
    this.flaggedAssumptions = const [],
    this.incompleteOutputs = const [],
    this.suggestions = const [],
    this.passed = false,
  });

  factory AwseCriticSummary.fromJson(Map<String, dynamic> json) {
    final rawScores = json['scores'];
    final parsedScores = <String, int>{};
    if (rawScores is Map) {
      rawScores.forEach((k, v) {
        if (v is num) parsedScores[k.toString()] = v.toInt();
      });
    }
    return AwseCriticSummary(
      verdict: (json['verdict'] ?? 'needs_revision').toString(),
      overallScore: (json['overall_score'] as num?)?.toDouble() ?? 0.0,
      evaluationMethod: (json['evaluation_method'] ?? '').toString(),
      scores: parsedScores,
      unsupportedClaims: ((json['unsupported_claims'] as List?) ?? const []).map((e) => e.toString()).toList(),
      contradictions: ((json['contradictions'] as List?) ?? const []).map((e) => e.toString()).toList(),
      missingRequirements: ((json['missing_requirements'] as List?) ?? const []).map((e) => e.toString()).toList(),
      weakEvidence: ((json['weak_evidence'] as List?) ?? const []).map((e) => e.toString()).toList(),
      flaggedAssumptions: ((json['flagged_assumptions'] as List?) ?? const []).map((e) => e.toString()).toList(),
      incompleteOutputs: ((json['incomplete_outputs'] as List?) ?? const []).map((e) => e.toString()).toList(),
      suggestions: ((json['suggestions'] as List?) ?? const []).map((e) => e.toString()).toList(),
      passed: json['passed'] == true,
    );
  }
}

class AwseValidationCheck {
  final String name;
  final String status;
  final String details;

  const AwseValidationCheck({
    required this.name,
    required this.status,
    required this.details,
  });

  factory AwseValidationCheck.fromJson(Map<String, dynamic> json) {
    return AwseValidationCheck(
      name: (json['name'] ?? json['check'] ?? '').toString(),
      status: (json['status'] ?? 'pending').toString(),
      details: (json['details'] ?? json['detail'] ?? '').toString(),
    );
  }
}

class AwseValidationSummary {
  final bool valid;
  final String verdict;
  final int score;
  final bool passed;
  final String evaluationMethod;
  final List<AwseValidationCheck> checks;
  final List<String> schemaErrors;
  final List<String> missingSections;
  final List<String> citationIssues;
  final List<String> numericalIssues;
  final List<String> missingOrFailedAgents;
  final String feedback;

  const AwseValidationSummary({
    this.valid = true,
    this.verdict = 'pending',
    this.score = 0,
    this.passed = false,
    this.evaluationMethod = '',
    this.checks = const [],
    this.schemaErrors = const [],
    this.missingSections = const [],
    this.citationIssues = const [],
    this.numericalIssues = const [],
    this.missingOrFailedAgents = const [],
    this.feedback = '',
  });

  factory AwseValidationSummary.fromJson(Map<String, dynamic> json) {
    return AwseValidationSummary(
      valid: json['valid'] != false,
      verdict: (json['verdict'] ?? 'pending').toString(),
      score: (json['score'] as num?)?.toInt() ?? 0,
      passed: json['passed'] == true,
      evaluationMethod: (json['evaluation_method'] ?? '').toString(),
      checks: ((json['checks'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AwseValidationCheck.fromJson)
          .toList(),
      schemaErrors: ((json['schema_errors'] as List?) ?? const []).map((e) => e.toString()).toList(),
      missingSections: ((json['missing_sections'] as List?) ?? const []).map((e) => e.toString()).toList(),
      citationIssues: ((json['citation_issues'] as List?) ?? const []).map((e) => e.toString()).toList(),
      numericalIssues: ((json['numerical_issues'] as List?) ?? const []).map((e) => e.toString()).toList(),
      missingOrFailedAgents: ((json['missing_or_failed_agents'] as List?) ?? const []).map((e) => e.toString()).toList(),
      feedback: (json['feedback'] ?? '').toString(),
    );
  }
}

class AwseRecommendationAlternative {
  final String name;
  final double? score;
  final List<String> pros;
  final List<String> cons;
  final List<String> risks;

  const AwseRecommendationAlternative({
    required this.name,
    this.score,
    this.pros = const [],
    this.cons = const [],
    this.risks = const [],
  });

  factory AwseRecommendationAlternative.fromJson(Map<String, dynamic> json) {
    return AwseRecommendationAlternative(
      name: (json['name'] ?? '').toString(),
      score: (json['score'] as num?)?.toDouble(),
      pros: ((json['pros'] as List?) ?? const []).map((e) => e.toString()).toList(),
      cons: ((json['cons'] as List?) ?? const []).map((e) => e.toString()).toList(),
      risks: ((json['risks'] as List?) ?? const []).map((e) => e.toString()).toList(),
    );
  }
}

class AwseRecommendationSummary {
  final String recommendedOption;
  final String rationale;
  final String evaluationMethod;
  final List<AwseRecommendationAlternative> alternatives;
  final List<String> tradeOffs;
  final String uncertaintyLevel;
  final List<String> uncertaintyReasons;

  const AwseRecommendationSummary({
    this.recommendedOption = '',
    this.rationale = '',
    this.evaluationMethod = '',
    this.alternatives = const [],
    this.tradeOffs = const [],
    this.uncertaintyLevel = '',
    this.uncertaintyReasons = const [],
  });

  factory AwseRecommendationSummary.fromJson(Map<String, dynamic> json) {
    final rawUnc = json['uncertainty'] as Map<String, dynamic>? ?? const {};
    return AwseRecommendationSummary(
      recommendedOption: (json['recommended_option'] ?? '').toString(),
      rationale: (json['rationale'] ?? '').toString(),
      evaluationMethod: (json['evaluation_method'] ?? '').toString(),
      alternatives: ((json['alternatives'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AwseRecommendationAlternative.fromJson)
          .toList(),
      tradeOffs: ((json['trade_offs'] as List?) ?? const []).map((e) => e.toString()).toList(),
      uncertaintyLevel: (rawUnc['level'] ?? '').toString(),
      uncertaintyReasons: ((rawUnc['reasons'] as List?) ?? const []).map((e) => e.toString()).toList(),
    );
  }
}

class AwseQualityControl {
  final AwseCriticSummary? critic;
  final AwseValidationSummary? validation;
  final AwseRecommendationSummary? recommendation;
  final List<String> warnings;
  final int revisionAttempts;
  final int maxRevisionAttempts;
  final bool loopPrevented;

  const AwseQualityControl({
    this.critic,
    this.validation,
    this.recommendation,
    this.warnings = const [],
    this.revisionAttempts = 0,
    this.maxRevisionAttempts = 1,
    this.loopPrevented = false,
  });

  factory AwseQualityControl.fromJson(Map<String, dynamic> json) {
    final rawCritic = json['critic'];
    final rawVal = json['validation'];
    final rawRec = json['recommendation'];
    return AwseQualityControl(
      critic: rawCritic is Map<String, dynamic> ? AwseCriticSummary.fromJson(rawCritic) : null,
      validation: rawVal is Map<String, dynamic> ? AwseValidationSummary.fromJson(rawVal) : null,
      recommendation: rawRec is Map<String, dynamic> ? AwseRecommendationSummary.fromJson(rawRec) : null,
      warnings: ((json['warnings'] as List?) ?? const []).map((e) => e.toString()).toList(),
      revisionAttempts: (json['revision_attempts'] as num?)?.toInt() ?? 0,
      maxRevisionAttempts: (json['max_revision_attempts'] as num?)?.toInt() ?? 1,
      loopPrevented: json['loop_prevented'] == true,
    );
  }
}

class AwseSolutionReport {
  final String requestId;
  final String executionId;
  final String title;
  final String summary;
  final String recommendation;
  final List<String> implementationSteps;
  final String costEstimate;
  final AwseCostAssessment? costAssessment;
  final List<String> risks;
  final List<String> tradeOffs;
  final String validationStatus;

  const AwseSolutionReport({
    required this.requestId,
    required this.executionId,
    required this.title,
    required this.summary,
    required this.recommendation,
    this.implementationSteps = const [],
    required this.costEstimate,
    this.costAssessment,
    this.risks = const [],
    this.tradeOffs = const [],
    this.validationStatus = 'pending',
  });

  factory AwseSolutionReport.fromJson(Map<String, dynamic> json) {
    final rawCost = json['cost_assessment'];
    return AwseSolutionReport(
      requestId: (json['request_id'] ?? '').toString(),
      executionId: (json['execution_id'] ?? '').toString(),
      title: (json['title'] ?? 'AWSE Solution Report').toString(),
      summary: (json['summary'] ?? '').toString(),
      recommendation: (json['recommendation'] ?? '').toString(),
      implementationSteps: ((json['implementation_steps'] as List?) ?? const []).map((e) => e.toString()).toList(),
      costEstimate: (json['cost_estimate'] ?? '').toString(),
      costAssessment: rawCost is Map<String, dynamic> ? AwseCostAssessment.fromJson(rawCost) : null,
      risks: ((json['risks'] as List?) ?? const []).map((e) => e.toString()).toList(),
      tradeOffs: ((json['trade_offs'] as List?) ?? const []).map((e) => e.toString()).toList(),
      validationStatus: (json['validation_status'] ?? 'pending').toString(),
    );
  }
}

class AwseExecutionSummary {
  final String executionId;
  final String workflowId;
  final String requestId;
  final String problem;
  final String domain;
  final String complexity;
  final String status;
  final String validationStatus;
  final int confidence;
  final int totalNodes;
  final int completedNodes;
  final int failedNodes;
  final String startTime;
  final bool hasReport;

  const AwseExecutionSummary({
    required this.executionId,
    required this.workflowId,
    required this.requestId,
    required this.problem,
    required this.domain,
    required this.complexity,
    required this.status,
    required this.validationStatus,
    required this.confidence,
    required this.totalNodes,
    required this.completedNodes,
    required this.failedNodes,
    required this.startTime,
    required this.hasReport,
  });

  factory AwseExecutionSummary.fromJson(Map<String, dynamic> json) {
    return AwseExecutionSummary(
      executionId: (json['execution_id'] ?? '').toString(),
      workflowId: (json['workflow_id'] ?? '').toString(),
      requestId: (json['request_id'] ?? '').toString(),
      problem: (json['problem'] ?? '').toString(),
      domain: (json['domain'] ?? 'general').toString(),
      complexity: (json['complexity'] ?? 'medium').toString(),
      status: (json['status'] ?? 'planned').toString(),
      validationStatus: (json['validation_status'] ?? 'pending').toString(),
      confidence: (json['confidence'] as num?)?.toInt() ?? 0,
      totalNodes: (json['total_nodes'] as num?)?.toInt() ?? 0,
      completedNodes: (json['completed_nodes'] as num?)?.toInt() ?? 0,
      failedNodes: (json['failed_nodes'] as num?)?.toInt() ?? 0,
      startTime: (json['start_time'] ?? '').toString(),
      hasReport: json['has_report'] == true,
    );
  }
}

class AwseOrchestrationResult {
  final String requestId;
  final String workflowId;
  final String executionId;
  final String problem;
  final String intent;
  final String domain;
  final String complexity;
  final String executionStatus;
  final String validationStatus;
  final int confidence;
  final List<String> confidenceBasis;
  final String workflowSummary;
  final List<String> selectedTools;
  final bool ragRequired;
  final bool memoryRequired;
  final bool externalSearchRequired;
  final AwseProblemUnderstanding? understanding;
  final List<AwseSelectedAgent> selectedAgents;
  final List<AwseWorkflowNode> workflow;
  final List<AwseEvidenceItem> evidence;
  final List<List<String>> parallelStages;
  final List<String> errors;
  final String finalOutput;
  final AwseQualityControl? qualityControl;
  final AwseSolutionReport? report;

  const AwseOrchestrationResult({
    required this.requestId,
    required this.workflowId,
    required this.executionId,
    required this.problem,
    required this.intent,
    required this.domain,
    required this.complexity,
    required this.executionStatus,
    required this.validationStatus,
    required this.confidence,
    this.confidenceBasis = const [],
    this.workflowSummary = '',
    this.selectedTools = const [],
    this.ragRequired = false,
    this.memoryRequired = false,
    this.externalSearchRequired = false,
    this.understanding,
    this.selectedAgents = const [],
    this.workflow = const [],
    this.evidence = const [],
    this.parallelStages = const [],
    this.errors = const [],
    this.finalOutput = '',
    this.qualityControl,
    this.report,
  });

  factory AwseOrchestrationResult.fromJson(Map<String, dynamic> json) {
    final exec = json['execution'] as Map<String, dynamic>? ?? const {};
    final explain = json['explainability'] as Map<String, dynamic>? ?? const {};
    final confObj = explain['confidence_basis'] as Map<String, dynamic>? ?? const {};
    final rawUnderstanding = json['understanding'];
    final rawQc = json['quality_control'];
    final rawReport = json['report'];

    return AwseOrchestrationResult(
      requestId: (json['request_id'] ?? '').toString(),
      workflowId: (exec['workflow_id'] ?? '').toString(),
      executionId: (exec['execution_id'] ?? '').toString(),
      problem: (json['problem'] ?? '').toString(),
      intent: (json['intent'] ?? '').toString(),
      domain: (json['domain'] ?? 'general').toString(),
      complexity: (json['complexity'] ?? 'medium').toString(),
      executionStatus: (exec['status'] ?? 'planned').toString(),
      validationStatus: (json['validation_status'] ?? 'pending').toString(),
      confidence: (json['confidence'] as num?)?.toInt() ?? 0,
      confidenceBasis: ((confObj['basis'] as List?) ?? const []).map((e) => e.toString()).toList(),
      workflowSummary: (explain['workflow_summary'] ?? '').toString(),
      selectedTools: ((json['selected_tools'] as List?) ?? const []).map((e) => e.toString()).toList(),
      ragRequired: json['rag_required'] == true,
      memoryRequired: json['memory_required'] == true,
      externalSearchRequired: json['external_search_required'] == true,
      understanding: rawUnderstanding is Map<String, dynamic>
          ? AwseProblemUnderstanding.fromJson(rawUnderstanding)
          : null,
      selectedAgents: ((json['selected_agents'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AwseSelectedAgent.fromJson)
          .toList(),
      workflow: ((json['workflow'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AwseWorkflowNode.fromJson)
          .toList(),
      evidence: ((json['evidence'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AwseEvidenceItem.fromJson)
          .toList(),
      parallelStages: ((explain['parallel_stages'] as List?) ?? const [])
          .whereType<List>()
          .map((row) => row.map((e) => e.toString()).toList())
          .toList(),
      errors: ((exec['errors'] as List?) ?? const []).map((e) => e.toString()).toList(),
      finalOutput: (exec['final_output'] ?? '').toString(),
      qualityControl: rawQc is Map<String, dynamic> ? AwseQualityControl.fromJson(rawQc) : null,
      report: rawReport is Map<String, dynamic> ? AwseSolutionReport.fromJson(rawReport) : null,
    );
  }
}

// ── Server-Side DAG Workflow Automation Models ───────────────────────────────

class DagNodeDef {
  final String id;
  final String kind;
  final String label;
  final Map<String, dynamic> config;

  const DagNodeDef({
    required this.id,
    required this.kind,
    required this.label,
    this.config = const {},
  });

  factory DagNodeDef.fromJson(Map<String, dynamic> json) => DagNodeDef(
        id: (json['id'] ?? '').toString(),
        kind: (json['kind'] ?? 'action').toString(),
        label: (json['label'] ?? json['id'] ?? '').toString(),
        config: (json['config'] is Map<String, dynamic>)
            ? json['config'] as Map<String, dynamic>
            : const {},
      );
}

class DagEdgeDef {
  final String id;
  final String source;
  final String target;
  final String? label;
  final String? condition;

  const DagEdgeDef({
    required this.id,
    required this.source,
    required this.target,
    this.label,
    this.condition,
  });

  factory DagEdgeDef.fromJson(Map<String, dynamic> json) => DagEdgeDef(
        id: (json['id'] ?? '').toString(),
        source: (json['source'] ?? '').toString(),
        target: (json['target'] ?? '').toString(),
        label: json['label']?.toString(),
        condition: json['condition']?.toString(),
      );
}

class DagVersionItem {
  final String id;
  final int version;
  final String name;
  final String? changelog;
  final int nodeCount;
  final String createdAt;

  const DagVersionItem({
    required this.id,
    required this.version,
    required this.name,
    this.changelog,
    required this.nodeCount,
    required this.createdAt,
  });

  factory DagVersionItem.fromJson(Map<String, dynamic> json) => DagVersionItem(
        id: (json['id'] ?? '').toString(),
        version: (json['version'] as num?)?.toInt() ?? 1,
        name: (json['name'] ?? '').toString(),
        changelog: json['changelog']?.toString(),
        nodeCount: ((json['nodes'] as List?) ?? const []).length,
        createdAt: (json['createdAt'] ?? '').toString(),
      );
}

class DagScheduleItem {
  final String id;
  final String workflowId;
  final String name;
  final String cronExpr;
  final bool enabled;
  final String nextRunAt;
  final String? lastStatus;
  final int runCount;

  const DagScheduleItem({
    required this.id,
    required this.workflowId,
    required this.name,
    required this.cronExpr,
    required this.enabled,
    required this.nextRunAt,
    this.lastStatus,
    required this.runCount,
  });

  factory DagScheduleItem.fromJson(Map<String, dynamic> json) => DagScheduleItem(
        id: (json['id'] ?? '').toString(),
        workflowId: (json['workflowId'] ?? '').toString(),
        name: (json['name'] ?? '').toString(),
        cronExpr: (json['cronExpr'] ?? '').toString(),
        enabled: json['enabled'] == true,
        nextRunAt: (json['nextRunAt'] ?? '').toString(),
        lastStatus: json['lastStatus']?.toString(),
        runCount: (json['runCount'] as num?)?.toInt() ?? 0,
      );
}

class DagNodeRun {
  final String id;
  final String nodeId;
  final String nodeKind;
  final String label;
  final int wave;
  final String status;
  final int attempts;
  final dynamic output;
  final String? error;
  final int tokensUsed;
  final double costUsd;
  final int durationMs;

  const DagNodeRun({
    required this.id,
    required this.nodeId,
    required this.nodeKind,
    required this.label,
    required this.wave,
    required this.status,
    required this.attempts,
    this.output,
    this.error,
    required this.tokensUsed,
    required this.costUsd,
    required this.durationMs,
  });

  factory DagNodeRun.fromJson(Map<String, dynamic> json) => DagNodeRun(
        id: (json['id'] ?? '').toString(),
        nodeId: (json['nodeId'] ?? '').toString(),
        nodeKind: (json['nodeKind'] ?? '').toString(),
        label: (json['label'] ?? json['nodeId'] ?? '').toString(),
        wave: (json['wave'] as num?)?.toInt() ?? 0,
        status: (json['status'] ?? 'PENDING').toString(),
        attempts: (json['attempts'] as num?)?.toInt() ?? 0,
        output: json['output'],
        error: json['error']?.toString(),
        tokensUsed: (json['tokensUsed'] as num?)?.toInt() ?? 0,
        costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0.0,
        durationMs: (json['durationMs'] as num?)?.toInt() ?? 0,
      );
}

class DagLogEntry {
  final String id;
  final String? nodeId;
  final String level;
  final String event;
  final String message;
  final String createdAt;

  const DagLogEntry({
    required this.id,
    this.nodeId,
    required this.level,
    required this.event,
    required this.message,
    required this.createdAt,
  });

  factory DagLogEntry.fromJson(Map<String, dynamic> json) => DagLogEntry(
        id: (json['id'] ?? '').toString(),
        nodeId: json['nodeId']?.toString(),
        level: (json['level'] ?? 'info').toString(),
        event: (json['event'] ?? '').toString(),
        message: (json['message'] ?? '').toString(),
        createdAt: (json['createdAt'] ?? '').toString(),
      );
}

class DagExecutionSummary {
  final String id;
  final String workflowId;
  final String? workflowName;
  final int workflowVersion;
  final String triggerType;
  final String status;
  final String? error;
  final String? pausedNodeId;
  final int totalNodes;
  final int completedNodes;
  final int failedNodes;
  final int skippedNodes;
  final int tokensUsed;
  final double costUsd;
  final int durationMs;
  final String startedAt;
  final String? completedAt;

  const DagExecutionSummary({
    required this.id,
    required this.workflowId,
    this.workflowName,
    required this.workflowVersion,
    required this.triggerType,
    required this.status,
    this.error,
    this.pausedNodeId,
    required this.totalNodes,
    required this.completedNodes,
    required this.failedNodes,
    required this.skippedNodes,
    required this.tokensUsed,
    required this.costUsd,
    required this.durationMs,
    required this.startedAt,
    this.completedAt,
  });

  factory DagExecutionSummary.fromJson(Map<String, dynamic> json) {
    final wf = json['workflow'] as Map<String, dynamic>?;
    return DagExecutionSummary(
      id: (json['id'] ?? '').toString(),
      workflowId: (json['workflowId'] ?? '').toString(),
      workflowName: wf?['name']?.toString(),
      workflowVersion: (json['workflowVersion'] as num?)?.toInt() ?? 1,
      triggerType: (json['triggerType'] ?? 'MANUAL').toString(),
      status: (json['status'] ?? 'PENDING').toString(),
      error: json['error']?.toString(),
      pausedNodeId: json['pausedNodeId']?.toString(),
      totalNodes: (json['totalNodes'] as num?)?.toInt() ?? 0,
      completedNodes: (json['completedNodes'] as num?)?.toInt() ?? 0,
      failedNodes: (json['failedNodes'] as num?)?.toInt() ?? 0,
      skippedNodes: (json['skippedNodes'] as num?)?.toInt() ?? 0,
      tokensUsed: (json['tokensUsed'] as num?)?.toInt() ?? 0,
      costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0.0,
      durationMs: (json['durationMs'] as num?)?.toInt() ?? 0,
      startedAt: (json['startedAt'] ?? '').toString(),
      completedAt: json['completedAt']?.toString(),
    );
  }
}

class DagExecutionDetail extends DagExecutionSummary {
  final List<DagNodeDef> workflowNodes;
  final List<DagEdgeDef> workflowEdges;
  final Map<String, dynamic>? output;
  final List<DagNodeRun> nodeExecutions;
  final List<DagLogEntry> logs;

  const DagExecutionDetail({
    required super.id,
    required super.workflowId,
    super.workflowName,
    required super.workflowVersion,
    required super.triggerType,
    required super.status,
    super.error,
    super.pausedNodeId,
    required super.totalNodes,
    required super.completedNodes,
    required super.failedNodes,
    required super.skippedNodes,
    required super.tokensUsed,
    required super.costUsd,
    required super.durationMs,
    required super.startedAt,
    super.completedAt,
    this.workflowNodes = const [],
    this.workflowEdges = const [],
    this.output,
    this.nodeExecutions = const [],
    this.logs = const [],
  });

  factory DagExecutionDetail.fromJson(Map<String, dynamic> json) {
    final base = DagExecutionSummary.fromJson(json);
    final wf = json['workflow'] as Map<String, dynamic>? ?? const {};
    return DagExecutionDetail(
      id: base.id,
      workflowId: base.workflowId,
      workflowName: base.workflowName,
      workflowVersion: base.workflowVersion,
      triggerType: base.triggerType,
      status: base.status,
      error: base.error,
      pausedNodeId: base.pausedNodeId,
      totalNodes: base.totalNodes,
      completedNodes: base.completedNodes,
      failedNodes: base.failedNodes,
      skippedNodes: base.skippedNodes,
      tokensUsed: base.tokensUsed,
      costUsd: base.costUsd,
      durationMs: base.durationMs,
      startedAt: base.startedAt,
      completedAt: base.completedAt,
      workflowNodes: ((wf['nodes'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DagNodeDef.fromJson)
          .toList(),
      workflowEdges: ((wf['edges'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DagEdgeDef.fromJson)
          .toList(),
      output: json['output'] is Map<String, dynamic>
          ? json['output'] as Map<String, dynamic>
          : null,
      nodeExecutions: ((json['nodeExecutions'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DagNodeRun.fromJson)
          .toList(),
      logs: ((json['logs'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DagLogEntry.fromJson)
          .toList(),
    );
  }
}

class SavedWorkflowModel {
  final String id;
  final String name;
  final String description;
  final String status;
  final int version;
  final List<DagNodeDef> nodes;
  final List<DagEdgeDef> edges;
  final Map<String, dynamic>? inputSchema;
  final List<DagVersionItem> versions;
  final List<DagScheduleItem> schedules;
  final List<DagExecutionSummary> executions;

  const SavedWorkflowModel({
    required this.id,
    required this.name,
    required this.description,
    required this.status,
    required this.version,
    this.nodes = const [],
    this.edges = const [],
    this.inputSchema,
    this.versions = const [],
    this.schedules = const [],
    this.executions = const [],
  });

  factory SavedWorkflowModel.fromJson(Map<String, dynamic> json) => SavedWorkflowModel(
        id: (json['id'] ?? '').toString(),
        name: (json['name'] ?? '').toString(),
        description: (json['description'] ?? '').toString(),
        status: (json['status'] ?? 'ACTIVE').toString(),
        version: (json['version'] as num?)?.toInt() ?? 1,
        nodes: ((json['nodes'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(DagNodeDef.fromJson)
            .toList(),
        edges: ((json['edges'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(DagEdgeDef.fromJson)
            .toList(),
        inputSchema: json['inputSchema'] is Map<String, dynamic>
            ? json['inputSchema'] as Map<String, dynamic>
            : null,
        versions: ((json['versions'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(DagVersionItem.fromJson)
            .toList(),
        schedules: ((json['schedules'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(DagScheduleItem.fromJson)
            .toList(),
        executions: ((json['executions'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(DagExecutionSummary.fromJson)
            .toList(),
      );
}
