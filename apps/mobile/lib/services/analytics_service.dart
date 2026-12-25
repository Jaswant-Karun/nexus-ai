import '../config/api_config.dart';
import 'api_service.dart';

class ComparisonMetric {
  final num current;
  final num? previous;
  final double? deltaPct;
  final String availability;
  final String? note;

  const ComparisonMetric({
    required this.current,
    this.previous,
    this.deltaPct,
    this.availability = 'available',
    this.note,
  });

  factory ComparisonMetric.fromJson(Map<String, dynamic>? json) {
    if (json == null) {
      return const ComparisonMetric(current: 0, availability: 'unavailable');
    }
    return ComparisonMetric(
      current: (json['current'] as num?) ?? 0,
      previous: json['previous'] as num?,
      deltaPct: (json['deltaPct'] as num?)?.toDouble(),
      availability: (json['availability'] ?? 'available').toString(),
      note: json['note']?.toString(),
    );
  }
}

class RateMetric {
  final double? value;
  final double? previous;
  final double? deltaPct;
  final String availability;
  final int sampleCount;
  final String? note;

  const RateMetric({
    this.value,
    this.previous,
    this.deltaPct,
    required this.availability,
    this.sampleCount = 0,
    this.note,
  });

  factory RateMetric.fromJson(Map<String, dynamic>? json) {
    if (json == null) {
      return const RateMetric(availability: 'unavailable');
    }
    return RateMetric(
      value: (json['value'] as num?)?.toDouble(),
      previous: (json['previous'] as num?)?.toDouble(),
      deltaPct: (json['deltaPct'] as num?)?.toDouble(),
      availability: (json['availability'] ?? 'unavailable').toString(),
      sampleCount: (json['sampleCount'] as num?)?.toInt() ?? 0,
      note: json['note']?.toString(),
    );
  }
}

class TimeSeriesPoint {
  final String bucket;
  final String label;
  final int aiRequests;
  final int aiErrors;
  final int tokens;
  final double costUsd;
  final int workflowSuccess;
  final int workflowFailed;
  final int agentRuns;
  final int ragQueries;

  const TimeSeriesPoint({
    required this.bucket,
    required this.label,
    required this.aiRequests,
    required this.aiErrors,
    required this.tokens,
    required this.costUsd,
    required this.workflowSuccess,
    required this.workflowFailed,
    required this.agentRuns,
    required this.ragQueries,
  });

  factory TimeSeriesPoint.fromJson(Map<String, dynamic> json) {
    return TimeSeriesPoint(
      bucket: (json['bucket'] ?? '').toString(),
      label: (json['label'] ?? '').toString(),
      aiRequests: (json['aiRequests'] as num?)?.toInt() ?? 0,
      aiErrors: (json['aiErrors'] as num?)?.toInt() ?? 0,
      tokens: (json['tokens'] as num?)?.toInt() ?? 0,
      costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0.0,
      workflowSuccess: (json['workflowSuccess'] as num?)?.toInt() ?? 0,
      workflowFailed: (json['workflowFailed'] as num?)?.toInt() ?? 0,
      agentRuns: (json['agentRuns'] as num?)?.toInt() ?? 0,
      ragQueries: (json['ragQueries'] as num?)?.toInt() ?? 0,
    );
  }
}

class ProviderUsageRow {
  final String provider;
  final int requests;
  final int totalTokens;
  final double costUsd;
  final double? errorRatePct;
  final double? avgLatencyMs;

  const ProviderUsageRow({
    required this.provider,
    required this.requests,
    required this.totalTokens,
    required this.costUsd,
    this.errorRatePct,
    this.avgLatencyMs,
  });

  factory ProviderUsageRow.fromJson(Map<String, dynamic> json) {
    return ProviderUsageRow(
      provider: (json['provider'] ?? 'unknown').toString(),
      requests: (json['requests'] as num?)?.toInt() ?? 0,
      totalTokens: (json['totalTokens'] as num?)?.toInt() ?? 0,
      costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0.0,
      errorRatePct: (json['errorRatePct'] as num?)?.toDouble(),
      avgLatencyMs: (json['avgLatencyMs'] as num?)?.toDouble(),
    );
  }
}

class ModelUsageRow {
  final String provider;
  final String model;
  final int requests;
  final int promptTokens;
  final int completionTokens;
  final int totalTokens;
  final double costUsd;
  final double? avgLatencyMs;
  final double? errorRatePct;

  const ModelUsageRow({
    required this.provider,
    required this.model,
    required this.requests,
    required this.promptTokens,
    required this.completionTokens,
    required this.totalTokens,
    required this.costUsd,
    this.avgLatencyMs,
    this.errorRatePct,
  });

  factory ModelUsageRow.fromJson(Map<String, dynamic> json) {
    return ModelUsageRow(
      provider: (json['provider'] ?? 'unknown').toString(),
      model: (json['model'] ?? 'unknown').toString(),
      requests: (json['requests'] as num?)?.toInt() ?? 0,
      promptTokens: (json['promptTokens'] as num?)?.toInt() ?? 0,
      completionTokens: (json['completionTokens'] as num?)?.toInt() ?? 0,
      totalTokens: (json['totalTokens'] as num?)?.toInt() ?? 0,
      costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0.0,
      avgLatencyMs: (json['avgLatencyMs'] as num?)?.toDouble(),
      errorRatePct: (json['errorRatePct'] as num?)?.toDouble(),
    );
  }
}

class AgentStatRow {
  final String agentType;
  final String agentName;
  final int runs;
  final int successRuns;
  final int failedRuns;
  final double? successRatePct;
  final double? avgDurationMs;
  final int totalTokens;
  final double costUsd;

  const AgentStatRow({
    required this.agentType,
    required this.agentName,
    required this.runs,
    required this.successRuns,
    required this.failedRuns,
    this.successRatePct,
    this.avgDurationMs,
    required this.totalTokens,
    required this.costUsd,
  });

  factory AgentStatRow.fromJson(Map<String, dynamic> json) {
    return AgentStatRow(
      agentType: (json['agentType'] ?? '').toString(),
      agentName: (json['agentName'] ?? '').toString(),
      runs: (json['runs'] as num?)?.toInt() ?? 0,
      successRuns: (json['successRuns'] as num?)?.toInt() ?? 0,
      failedRuns: (json['failedRuns'] as num?)?.toInt() ?? 0,
      successRatePct: (json['successRatePct'] as num?)?.toDouble(),
      avgDurationMs: (json['avgDurationMs'] as num?)?.toDouble(),
      totalTokens: (json['totalTokens'] as num?)?.toInt() ?? 0,
      costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0.0,
    );
  }
}

class PricingAssumptionRow {
  final String modelId;
  final String name;
  final String provider;
  final double costPer1kInUsd;
  final double costPer1kOutUsd;
  final String billingNote;

  const PricingAssumptionRow({
    required this.modelId,
    required this.name,
    required this.provider,
    required this.costPer1kInUsd,
    required this.costPer1kOutUsd,
    required this.billingNote,
  });

  factory PricingAssumptionRow.fromJson(Map<String, dynamic> json) {
    return PricingAssumptionRow(
      modelId: (json['modelId'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      provider: (json['provider'] ?? '').toString(),
      costPer1kInUsd: (json['costPer1kInUsd'] as num?)?.toDouble() ?? 0.0,
      costPer1kOutUsd: (json['costPer1kOutUsd'] as num?)?.toDouble() ?? 0.0,
      billingNote: (json['billingNote'] ?? '').toString(),
    );
  }
}

class ActivityFeedItem {
  final String id;
  final String kind;
  final String title;
  final String subtitle;
  final String status;
  final String timestamp;

  const ActivityFeedItem({
    required this.id,
    required this.kind,
    required this.title,
    required this.subtitle,
    required this.status,
    required this.timestamp,
  });

  factory ActivityFeedItem.fromJson(Map<String, dynamic> json) {
    return ActivityFeedItem(
      id: (json['id'] ?? '').toString(),
      kind: (json['kind'] ?? 'ai').toString(),
      title: (json['title'] ?? '').toString(),
      subtitle: (json['subtitle'] ?? '').toString(),
      status: (json['status'] ?? '').toString(),
      timestamp: (json['timestamp'] ?? '').toString(),
    );
  }
}

class PlatformAnalyticsData {
  final String rangePreset;
  final ComparisonMetric totalUsers;
  final ComparisonMetric activeUsers;
  final ComparisonMetric projects;
  final int totalTasks;
  final int completedTasks;
  final int totalReports;
  final ComparisonMetric conversations;
  final ComparisonMetric totalMessages;
  final ComparisonMetric aiRequests;
  final int aiSuccessCount;
  final int aiFailureCount;
  final RateMetric aiErrorRatePct;
  final int promptTokens;
  final int completionTokens;
  final ComparisonMetric totalTokens;
  final ComparisonMetric estimatedCostUsd;
  final RateMetric avgLatencyMs;
  final double? p95LatencyMs;
  final List<ProviderUsageRow> byProvider;
  final List<ModelUsageRow> byModel;
  final ComparisonMetric workflowExecutions;
  final int workflowCompleted;
  final int workflowFailed;
  final int workflowRunning;
  final RateMetric workflowSuccessRatePct;
  final RateMetric workflowAvgDurationMs;
  final int deployedAgents;
  final int activeAgents;
  final ComparisonMetric agentExecutions;
  final RateMetric agentErrorRatePct;
  final RateMetric agentAvgDurationMs;
  final List<AgentStatRow> byAgent;
  final ComparisonMetric ragQueries;
  final int ragSearchQueries;
  final int ragQaRequests;
  final int ragChatRetrievals;
  final RateMetric ragZeroHitRatePct;
  final RateMetric ragAvgLatencyMs;
  final int indexedDocs;
  final int knowledgeDocs;
  final int totalChunks;
  final ComparisonMetric docJobsTotal;
  final int docJobsCompleted;
  final int docJobsFailed;
  final int docJobsPending;
  final RateMetric docJobFailureRatePct;
  final int storageFiles;
  final double storageSizeGB;
  final String pricingMethodology;
  final List<PricingAssumptionRow> pricingModels;
  final List<TimeSeriesPoint> timeSeries;
  final List<ActivityFeedItem> recentActivity;

  const PlatformAnalyticsData({
    required this.rangePreset,
    required this.totalUsers,
    required this.activeUsers,
    required this.projects,
    required this.totalTasks,
    required this.completedTasks,
    required this.totalReports,
    required this.conversations,
    required this.totalMessages,
    required this.aiRequests,
    required this.aiSuccessCount,
    required this.aiFailureCount,
    required this.aiErrorRatePct,
    required this.promptTokens,
    required this.completionTokens,
    required this.totalTokens,
    required this.estimatedCostUsd,
    required this.avgLatencyMs,
    this.p95LatencyMs,
    required this.byProvider,
    required this.byModel,
    required this.workflowExecutions,
    required this.workflowCompleted,
    required this.workflowFailed,
    required this.workflowRunning,
    required this.workflowSuccessRatePct,
    required this.workflowAvgDurationMs,
    required this.deployedAgents,
    required this.activeAgents,
    required this.agentExecutions,
    required this.agentErrorRatePct,
    required this.agentAvgDurationMs,
    required this.byAgent,
    required this.ragQueries,
    required this.ragSearchQueries,
    required this.ragQaRequests,
    required this.ragChatRetrievals,
    required this.ragZeroHitRatePct,
    required this.ragAvgLatencyMs,
    required this.indexedDocs,
    required this.knowledgeDocs,
    required this.totalChunks,
    required this.docJobsTotal,
    required this.docJobsCompleted,
    required this.docJobsFailed,
    required this.docJobsPending,
    required this.docJobFailureRatePct,
    required this.storageFiles,
    required this.storageSizeGB,
    required this.pricingMethodology,
    required this.pricingModels,
    required this.timeSeries,
    required this.recentActivity,
  });

  factory PlatformAnalyticsData.fromJson(Map<String, dynamic> json) {
    final range = json['range'] as Map<String, dynamic>? ?? {};
    final users = json['users'] as Map<String, dynamic>? ?? {};
    final projectsMap = json['projects'] as Map<String, dynamic>? ?? {};
    final convs = json['conversations'] as Map<String, dynamic>? ?? {};
    final ai = json['ai'] as Map<String, dynamic>? ?? {};
    final wf = json['workflows'] as Map<String, dynamic>? ?? {};
    final agents = json['agents'] as Map<String, dynamic>? ?? {};
    final rag = json['rag'] as Map<String, dynamic>? ?? {};
    final jobs = json['documentJobs'] as Map<String, dynamic>? ?? {};
    final pricing = json['pricingAssumptions'] as Map<String, dynamic>? ?? {};

    return PlatformAnalyticsData(
      rangePreset: (range['preset'] ?? '30d').toString(),
      totalUsers: ComparisonMetric.fromJson(users['totalUsers'] as Map<String, dynamic>?),
      activeUsers: ComparisonMetric.fromJson(users['activeUsers'] as Map<String, dynamic>?),
      projects: ComparisonMetric.fromJson(projectsMap['totalProjects'] as Map<String, dynamic>?),
      totalTasks: (projectsMap['totalTasks'] as num?)?.toInt() ?? 0,
      completedTasks: (projectsMap['completedTasks'] as num?)?.toInt() ?? 0,
      totalReports: (projectsMap['totalReports'] as num?)?.toInt() ?? 0,
      conversations: ComparisonMetric.fromJson(convs['totalConversations'] as Map<String, dynamic>?),
      totalMessages: ComparisonMetric.fromJson(convs['totalMessages'] as Map<String, dynamic>?),
      aiRequests: ComparisonMetric.fromJson(ai['requests'] as Map<String, dynamic>?),
      aiSuccessCount: (ai['successCount'] as num?)?.toInt() ?? 0,
      aiFailureCount: (ai['failureCount'] as num?)?.toInt() ?? 0,
      aiErrorRatePct: RateMetric.fromJson(ai['errorRatePct'] as Map<String, dynamic>?),
      promptTokens: (ai['promptTokens'] as num?)?.toInt() ?? 0,
      completionTokens: (ai['completionTokens'] as num?)?.toInt() ?? 0,
      totalTokens: ComparisonMetric.fromJson(ai['totalTokens'] as Map<String, dynamic>?),
      estimatedCostUsd: ComparisonMetric.fromJson(ai['estimatedCostUsd'] as Map<String, dynamic>?),
      avgLatencyMs: RateMetric.fromJson(ai['avgLatencyMs'] as Map<String, dynamic>?),
      p95LatencyMs: (ai['p95LatencyMs'] as num?)?.toDouble(),
      byProvider: ((ai['byProvider'] as List?) ?? [])
          .whereType<Map<String, dynamic>>()
          .map(ProviderUsageRow.fromJson)
          .toList(),
      byModel: ((ai['byModel'] as List?) ?? [])
          .whereType<Map<String, dynamic>>()
          .map(ModelUsageRow.fromJson)
          .toList(),
      workflowExecutions: ComparisonMetric.fromJson(wf['executions'] as Map<String, dynamic>?),
      workflowCompleted: (wf['completed'] as num?)?.toInt() ?? 0,
      workflowFailed: (wf['failed'] as num?)?.toInt() ?? 0,
      workflowRunning: (wf['running'] as num?)?.toInt() ?? 0,
      workflowSuccessRatePct: RateMetric.fromJson(wf['successRatePct'] as Map<String, dynamic>?),
      workflowAvgDurationMs: RateMetric.fromJson(wf['avgDurationMs'] as Map<String, dynamic>?),
      deployedAgents: (agents['deployedAgents'] as num?)?.toInt() ?? 0,
      activeAgents: (agents['activeAgents'] as num?)?.toInt() ?? 0,
      agentExecutions: ComparisonMetric.fromJson(agents['executions'] as Map<String, dynamic>?),
      agentErrorRatePct: RateMetric.fromJson(agents['errorRatePct'] as Map<String, dynamic>?),
      agentAvgDurationMs: RateMetric.fromJson(agents['avgDurationMs'] as Map<String, dynamic>?),
      byAgent: ((agents['byAgent'] as List?) ?? [])
          .whereType<Map<String, dynamic>>()
          .map(AgentStatRow.fromJson)
          .toList(),
      ragQueries: ComparisonMetric.fromJson(rag['queries'] as Map<String, dynamic>?),
      ragSearchQueries: (rag['searchQueries'] as num?)?.toInt() ?? 0,
      ragQaRequests: (rag['qaRequests'] as num?)?.toInt() ?? 0,
      ragChatRetrievals: (rag['chatRetrievals'] as num?)?.toInt() ?? 0,
      ragZeroHitRatePct: RateMetric.fromJson(rag['zeroHitRatePct'] as Map<String, dynamic>?),
      ragAvgLatencyMs: RateMetric.fromJson(rag['avgLatencyMs'] as Map<String, dynamic>?),
      indexedDocs: (rag['indexedDocs'] as num?)?.toInt() ?? 0,
      knowledgeDocs: (rag['knowledgeDocs'] as num?)?.toInt() ?? 0,
      totalChunks: (rag['totalChunks'] as num?)?.toInt() ?? 0,
      docJobsTotal: ComparisonMetric.fromJson(jobs['totalJobs'] as Map<String, dynamic>?),
      docJobsCompleted: (jobs['completed'] as num?)?.toInt() ?? 0,
      docJobsFailed: (jobs['failed'] as num?)?.toInt() ?? 0,
      docJobsPending: (jobs['pending'] as num?)?.toInt() ?? 0,
      docJobFailureRatePct: RateMetric.fromJson(jobs['failureRatePct'] as Map<String, dynamic>?),
      storageFiles: (jobs['storageFiles'] as num?)?.toInt() ?? 0,
      storageSizeGB: (jobs['storageSizeGB'] as num?)?.toDouble() ?? 0.0,
      pricingMethodology: (pricing['methodology'] ?? '').toString(),
      pricingModels: ((pricing['models'] as List?) ?? [])
          .whereType<Map<String, dynamic>>()
          .map(PricingAssumptionRow.fromJson)
          .toList(),
      timeSeries: ((json['timeSeries'] as List?) ?? [])
          .whereType<Map<String, dynamic>>()
          .map(TimeSeriesPoint.fromJson)
          .toList(),
      recentActivity: ((json['recentActivity'] as List?) ?? [])
          .whereType<Map<String, dynamic>>()
          .map(ActivityFeedItem.fromJson)
          .toList(),
    );
  }
}

class AnalyticsService {
  AnalyticsService._();
  static final AnalyticsService instance = AnalyticsService._();

  Future<PlatformAnalyticsData> fetchAnalytics({String range = '30d'}) async {
    final res = await ApiService.instance.get(ApiConfig.analyticsUrl(range: range));
    if (res is Map<String, dynamic> && res['success'] == true && res['data'] is Map<String, dynamic>) {
      return PlatformAnalyticsData.fromJson(res['data'] as Map<String, dynamic>);
    }
    throw const ApiException('Invalid analytics payload received from server');
  }

  Future<PlatformAnalyticsData> fetchDashboardOverview({String range = '30d'}) async {
    final res = await ApiService.instance.get(ApiConfig.dashboardStatsUrl(range: range));
    if (res is Map<String, dynamic> && res['success'] == true && res['data'] is Map<String, dynamic>) {
      final data = res['data'] as Map<String, dynamic>;
      final analyticsJson = data['analytics'];
      if (analyticsJson is Map<String, dynamic>) {
        return PlatformAnalyticsData.fromJson(analyticsJson);
      }
    }
    throw const ApiException('Invalid dashboard stats payload received from server');
  }
}
