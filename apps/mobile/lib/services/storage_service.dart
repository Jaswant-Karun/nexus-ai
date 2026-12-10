import 'dart:io';
import 'package:flutter/services.dart';
import '../config/api_config.dart';
import 'api_service.dart';

class PickedDeviceDocument {
  final String name;
  final String mimeType;
  final String path;
  final int sizeBytes;

  const PickedDeviceDocument({
    required this.name,
    required this.mimeType,
    required this.path,
    required this.sizeBytes,
  });

  Future<List<int>> readBytes() => File(path).readAsBytes();
}

class KnowledgeJobStatus {
  final String id;
  final String jobType;
  final String status;
  final int progress;
  final int attempts;
  final int maxAttempts;
  final String? errorMessage;

  const KnowledgeJobStatus({
    required this.id,
    required this.jobType,
    required this.status,
    required this.progress,
    this.attempts = 0,
    this.maxAttempts = 3,
    this.errorMessage,
  });

  factory KnowledgeJobStatus.fromJson(Map<String, dynamic> json) {
    return KnowledgeJobStatus(
      id: (json['id'] ?? '').toString(),
      jobType: (json['jobType'] ?? '').toString(),
      status: (json['status'] ?? 'PENDING').toString(),
      progress: (json['progress'] as num?)?.toInt() ?? 0,
      attempts: (json['attempts'] as num?)?.toInt() ?? 0,
      maxAttempts: (json['maxAttempts'] as num?)?.toInt() ?? 3,
      errorMessage: json['errorMessage']?.toString(),
    );
  }
}

class KnowledgeDocRecord {
  final String id;
  final String title;
  final String mimeType;
  final String status;
  final int chunkCount;
  final int sizeBytes;
  final bool ocrUsed;
  final String? virusScanStatus;
  final String? aiSummary;
  final String? errorMessage;
  final String createdAt;
  final List<KnowledgeJobStatus> jobs;

  const KnowledgeDocRecord({
    required this.id,
    required this.title,
    required this.mimeType,
    required this.status,
    required this.chunkCount,
    required this.sizeBytes,
    this.ocrUsed = false,
    this.virusScanStatus,
    this.aiSummary,
    this.errorMessage,
    required this.createdAt,
    this.jobs = const [],
  });

  factory KnowledgeDocRecord.fromJson(Map<String, dynamic> json) {
    return KnowledgeDocRecord(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? 'Untitled').toString(),
      mimeType: (json['mimeType'] ?? 'text/plain').toString(),
      status: (json['status'] ?? 'PENDING').toString(),
      chunkCount: (json['chunkCount'] as num?)?.toInt() ?? 0,
      sizeBytes: (json['sizeBytes'] as num?)?.toInt() ?? 0,
      ocrUsed: json['ocrUsed'] == true,
      virusScanStatus: json['virusScanStatus']?.toString(),
      aiSummary: json['aiSummary']?.toString(),
      errorMessage: json['errorMessage']?.toString(),
      createdAt: (json['createdAt'] ?? '').toString(),
      jobs: ((json['jobs'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(KnowledgeJobStatus.fromJson)
          .toList(),
    );
  }
}

class KnowledgeChunkHit {
  final String chunkId;
  final String documentId;
  final String title;
  final int chunkIndex;
  final String text;
  final double score;
  final double semanticScore;
  final double lexicalScore;
  final double? rerankScore;

  const KnowledgeChunkHit({
    required this.chunkId,
    required this.documentId,
    required this.title,
    required this.chunkIndex,
    required this.text,
    required this.score,
    this.semanticScore = 0.0,
    this.lexicalScore = 0.0,
    this.rerankScore,
  });

  factory KnowledgeChunkHit.fromJson(Map<String, dynamic> json) {
    return KnowledgeChunkHit(
      chunkId: (json['chunkId'] ?? json['chunk_id'] ?? '').toString(),
      documentId: (json['documentId'] ?? json['document_id'] ?? '').toString(),
      title: (json['title'] ?? json['source'] ?? 'Document').toString(),
      chunkIndex: (json['chunkIndex'] as num?)?.toInt() ?? 0,
      text: (json['text'] ?? '').toString(),
      score: (json['score'] as num?)?.toDouble() ?? 0.0,
      semanticScore: (json['semanticScore'] as num?)?.toDouble() ?? 0.0,
      lexicalScore: (json['lexicalScore'] as num?)?.toDouble() ?? 0.0,
      rerankScore: (json['rerankScore'] as num?)?.toDouble(),
    );
  }
}

class KnowledgeQaResult {
  final String query;
  final String answer;
  final bool grounded;
  final List<KnowledgeChunkHit> citations;
  final String modelUsed;
  final String providerUsed;
  final String retrievalMode;
  final bool reranked;

  const KnowledgeQaResult({
    required this.query,
    required this.answer,
    required this.grounded,
    this.citations = const [],
    this.modelUsed = '',
    this.providerUsed = '',
    this.retrievalMode = 'hybrid',
    this.reranked = false,
  });

  factory KnowledgeQaResult.fromJson(Map<String, dynamic> json) {
    return KnowledgeQaResult(
      query: (json['query'] ?? '').toString(),
      answer: (json['answer'] ?? '').toString(),
      grounded: json['grounded'] == true,
      citations: ((json['citations'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(KnowledgeChunkHit.fromJson)
          .toList(),
      modelUsed: (json['modelUsed'] ?? '').toString(),
      providerUsed: (json['providerUsed'] ?? '').toString(),
      retrievalMode: (json['retrievalMode'] ?? 'hybrid').toString(),
      reranked: json['reranked'] == true,
    );
  }
}

class StorageService {
  StorageService._();
  static final StorageService instance = StorageService._();
  static const MethodChannel _pickerChannel = MethodChannel('com.nexus.ai/document_picker');

  Future<PickedDeviceDocument?> pickDeviceDocument() async {
    try {
      final res = await _pickerChannel.invokeMapMethod<String, dynamic>('pickDocument');
      if (res == null || res['path'] == null) return null;
      return PickedDeviceDocument(
        name: (res['name'] ?? 'document.txt').toString(),
        mimeType: (res['mimeType'] ?? 'application/octet-stream').toString(),
        path: res['path'].toString(),
        sizeBytes: (res['sizeBytes'] as num?)?.toInt() ?? 0,
      );
    } on MissingPluginException {
      return null;
    }
  }

  Future<PickedDeviceDocument?> captureCameraDocument() async {
    try {
      final res = await _pickerChannel.invokeMapMethod<String, dynamic>('capturePhoto');
      if (res == null || res['path'] == null) return null;
      return PickedDeviceDocument(
        name: (res['name'] ?? 'scan.jpg').toString(),
        mimeType: (res['mimeType'] ?? 'image/jpeg').toString(),
        path: res['path'].toString(),
        sizeBytes: (res['sizeBytes'] as num?)?.toInt() ?? 0,
      );
    } on MissingPluginException {
      return null;
    }
  }

  Future<List<KnowledgeDocRecord>> listDocuments({String? query, String? status}) async {
    await ApiConfig.init();
    final qp = <String, String>{};
    if (query != null && query.trim().isNotEmpty) qp['q'] = query.trim();
    if (status != null && status.trim().isNotEmpty) qp['status'] = status.trim();
    final uri = Uri.parse(ApiConfig.knowledgeUrl).replace(queryParameters: qp.isEmpty ? null : qp);
    final raw = await ApiService.instance.get(uri.toString(), timeout: const Duration(seconds: 15));
    if (raw is Map<String, dynamic> && raw['data'] is List) {
      return (raw['data'] as List)
          .whereType<Map<String, dynamic>>()
          .map(KnowledgeDocRecord.fromJson)
          .toList();
    }
    return [];
  }

  Future<KnowledgeDocRecord> uploadDocumentBytes({
    required String filename,
    required List<int> bytes,
    String mimeType = 'application/octet-stream',
    void Function(double progress)? onProgress,
  }) async {
    await ApiConfig.init();
    final raw = await ApiService.instance.uploadMultipartWithProgress(
      ApiConfig.knowledgeUrl,
      filename: filename,
      bytes: bytes,
      mimeType: mimeType,
      onProgress: onProgress,
    );
    if (raw is Map<String, dynamic> && raw['data'] is Map<String, dynamic>) {
      return KnowledgeDocRecord.fromJson(raw['data'] as Map<String, dynamic>);
    }
    throw const ApiException('Unexpected server response after document upload.');
  }

  Future<KnowledgeDocRecord> ingestTextDocument({
    required String title,
    required String content,
    String mimeType = 'text/markdown',
    bool processNow = true,
  }) async {
    await ApiConfig.init();
    final raw = await ApiService.instance.post(
      ApiConfig.knowledgeUrl,
      body: {
        'title': title.trim(),
        'content': content,
        'mimeType': mimeType,
        'processNow': processNow,
      },
      timeout: const Duration(seconds: 45),
    );
    if (raw is Map<String, dynamic> && raw['data'] is Map<String, dynamic>) {
      return KnowledgeDocRecord.fromJson(raw['data'] as Map<String, dynamic>);
    }
    throw const ApiException('Unexpected server response during document ingestion.');
  }

  Future<void> retryDocument(String documentId) async {
    await ApiConfig.init();
    await ApiService.instance.post(
      ApiConfig.knowledgeRetryUrl(documentId),
      body: {},
      timeout: const Duration(seconds: 45),
    );
  }

  Future<void> deleteDocument(String documentId) async {
    await ApiConfig.init();
    await ApiService.instance.delete(
      ApiConfig.knowledgeDetailUrl(documentId),
      timeout: const Duration(seconds: 20),
    );
  }

  Future<List<KnowledgeChunkHit>> searchDocuments({
    required String query,
    String mode = 'hybrid',
    int topK = 8,
    bool rerank = true,
  }) async {
    await ApiConfig.init();
    final raw = await ApiService.instance.post(
      ApiConfig.knowledgeSearchUrl,
      body: {
        'query': query.trim(),
        'mode': mode,
        'topK': topK,
        'rerank': rerank,
      },
      timeout: const Duration(seconds: 25),
    );
    if (raw is Map<String, dynamic> && raw['hits'] is List) {
      return (raw['hits'] as List)
          .whereType<Map<String, dynamic>>()
          .map(KnowledgeChunkHit.fromJson)
          .toList();
    }
    return [];
  }

  Future<KnowledgeQaResult> askQuestion({
    required String query,
    String mode = 'hybrid',
    int topK = 5,
    bool rerank = true,
  }) async {
    await ApiConfig.init();
    final raw = await ApiService.instance.post(
      ApiConfig.knowledgeQaUrl,
      body: {
        'query': query.trim(),
        'mode': mode,
        'topK': topK,
        'rerank': rerank,
      },
      timeout: const Duration(seconds: 45),
    );
    if (raw is Map<String, dynamic> && raw['data'] is Map<String, dynamic>) {
      return KnowledgeQaResult.fromJson(raw['data'] as Map<String, dynamic>);
    }
    throw const ApiException('Failed to retrieve document-grounded answer.');
  }
}
