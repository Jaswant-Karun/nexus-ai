import '../config/api_config.dart';
import 'api_service.dart';

class MobileSearchSource {
  final String id;
  final int citationIndex;
  final String sourceType;
  final String title;
  final String url;
  final String domain;
  final String snippet;
  final String? publishedAt;
  final String provider;
  final double relevanceScore;

  const MobileSearchSource({
    required this.id,
    required this.citationIndex,
    required this.sourceType,
    required this.title,
    required this.url,
    required this.domain,
    required this.snippet,
    this.publishedAt,
    required this.provider,
    required this.relevanceScore,
  });

  factory MobileSearchSource.fromJson(Map<String, dynamic> json) {
    return MobileSearchSource(
      id: (json['id'] ?? '').toString(),
      citationIndex: (json['citationIndex'] as num?)?.toInt() ?? 0,
      sourceType: (json['sourceType'] ?? 'external').toString(),
      title: (json['title'] ?? 'Untitled').toString(),
      url: (json['url'] ?? '').toString(),
      domain: (json['domain'] ?? 'workspace.local').toString(),
      snippet: (json['snippet'] ?? '').toString(),
      publishedAt: json['publishedAt']?.toString(),
      provider: (json['provider'] ?? 'workspace').toString(),
      relevanceScore: (json['relevanceScore'] as num?)?.toDouble() ?? 0.5,
    );
  }
}

class MobileEvidenceClaim {
  final int citationIndex;
  final String sourceTitle;
  final String sourceUrl;
  final String domain;
  final String quote;
  final List<String> matchedTerms;

  const MobileEvidenceClaim({
    required this.citationIndex,
    required this.sourceTitle,
    required this.sourceUrl,
    required this.domain,
    required this.quote,
    required this.matchedTerms,
  });

  factory MobileEvidenceClaim.fromJson(Map<String, dynamic> json) {
    return MobileEvidenceClaim(
      citationIndex: (json['citationIndex'] as num?)?.toInt() ?? 0,
      sourceTitle: (json['sourceTitle'] ?? '').toString(),
      sourceUrl: (json['sourceUrl'] ?? '').toString(),
      domain: (json['domain'] ?? '').toString(),
      quote: (json['quote'] ?? '').toString(),
      matchedTerms: (json['matchedTerms'] as List?)?.map((e) => e.toString()).toList() ?? const [],
    );
  }
}

class MobileGroundedFact {
  final String statement;
  final List<int> citationIndices;

  const MobileGroundedFact({required this.statement, required this.citationIndices});

  factory MobileGroundedFact.fromJson(Map<String, dynamic> json) {
    return MobileGroundedFact(
      statement: (json['statement'] ?? '').toString(),
      citationIndices: (json['citationIndices'] as List?)
              ?.map((e) => (e as num?)?.toInt() ?? 0)
              .where((n) => n > 0)
              .toList() ??
          const [],
    );
  }
}

class MobileSearchResponse {
  final String query;
  final String mode;
  final String providerStatus;
  final String? providerUsed;
  final String? warning;
  final int duplicatesRemoved;
  final int invalidUrlsRejected;
  final int latencyMs;
  final List<MobileSearchSource> results;
  final List<MobileEvidenceClaim> evidence;

  const MobileSearchResponse({
    required this.query,
    required this.mode,
    required this.providerStatus,
    this.providerUsed,
    this.warning,
    required this.duplicatesRemoved,
    required this.invalidUrlsRejected,
    required this.latencyMs,
    required this.results,
    required this.evidence,
  });

  factory MobileSearchResponse.fromJson(Map<String, dynamic> json) {
    return MobileSearchResponse(
      query: (json['query'] ?? '').toString(),
      mode: (json['mode'] ?? 'all').toString(),
      providerStatus: (json['providerStatus'] ?? 'workspace_only').toString(),
      providerUsed: json['providerUsed']?.toString(),
      warning: json['warning']?.toString(),
      duplicatesRemoved: (json['duplicatesRemoved'] as num?)?.toInt() ?? 0,
      invalidUrlsRejected: (json['invalidUrlsRejected'] as num?)?.toInt() ?? 0,
      latencyMs: (json['latencyMs'] as num?)?.toInt() ?? 0,
      results: (json['results'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MobileSearchSource.fromJson)
              .toList() ??
          const [],
      evidence: (json['evidence'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MobileEvidenceClaim.fromJson)
              .toList() ??
          const [],
    );
  }
}

class MobileResearchReport {
  final String topic;
  final String depth;
  final String summary;
  final List<MobileGroundedFact> retrievedFacts;
  final List<String> assumptions;
  final String modelSynthesis;
  final String analysisMode;
  final List<String> followUps;
  final List<MobileSearchSource> citations;
  final List<MobileEvidenceClaim> evidence;
  final String providerStatus;

  const MobileResearchReport({
    required this.topic,
    required this.depth,
    required this.summary,
    required this.retrievedFacts,
    required this.assumptions,
    required this.modelSynthesis,
    required this.analysisMode,
    required this.followUps,
    required this.citations,
    required this.evidence,
    required this.providerStatus,
  });

  factory MobileResearchReport.fromJson(Map<String, dynamic> json) {
    final analysis = (json['modelAnalysis'] as Map<String, dynamic>?) ?? {};
    return MobileResearchReport(
      topic: (json['topic'] ?? '').toString(),
      depth: (json['depth'] ?? 'standard').toString(),
      summary: (json['summary'] ?? '').toString(),
      retrievedFacts: (json['retrievedFacts'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MobileGroundedFact.fromJson)
              .toList() ??
          const [],
      assumptions: (json['assumptions'] as List?)?.map((e) => e.toString()).toList() ?? const [],
      modelSynthesis: (analysis['synthesis'] ?? '').toString(),
      analysisMode: (analysis['analysisMode'] ?? 'extractive_fallback').toString(),
      followUps: (analysis['followUps'] as List?)?.map((e) => e.toString()).toList() ?? const [],
      citations: (json['citations'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MobileSearchSource.fromJson)
              .toList() ??
          const [],
      evidence: (json['evidence'] as List?)
              ?.whereType<Map<String, dynamic>>()
              .map(MobileEvidenceClaim.fromJson)
              .toList() ??
          const [],
      providerStatus: (json['providerStatus'] ?? 'workspace_only').toString(),
    );
  }
}

class SearchResearchService {
  SearchResearchService._();
  static final SearchResearchService instance = SearchResearchService._();

  Future<MobileSearchResponse> search(
    String query, {
    String mode = 'all',
    String dateRange = 'all',
    List<String> allowedDomains = const [],
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.searchUrl,
      body: {
        'query': query,
        'mode': mode,
        'dateRange': dateRange,
        if (allowedDomains.isNotEmpty) 'allowedDomains': allowedDomains,
      },
    );
    return MobileSearchResponse.fromJson((res as Map<String, dynamic>)['data'] as Map<String, dynamic>);
  }

  Future<MobileResearchReport> research(
    String query, {
    String mode = 'all',
    String depth = 'standard',
    String dateRange = 'all',
  }) async {
    final res = await ApiService.instance.post(
      ApiConfig.researchUrl,
      body: {
        'query': query,
        'mode': mode,
        'depth': depth,
        'dateRange': dateRange,
      },
      timeout: const Duration(seconds: 60),
    );
    return MobileResearchReport.fromJson((res as Map<String, dynamic>)['data'] as Map<String, dynamic>);
  }
}
