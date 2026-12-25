import 'dart:async';
import 'dart:io' show Platform;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'local_ml_engine.dart';

enum HybridExecutionTier {
  onDeviceNpu,
  onDeviceCpuFallback,
  hybridPrivacyShield,
  cloudOrchestrator,
}

class SnapdragonCapabilities {
  final String platform;
  final String socManufacturer;
  final String socModel;
  final String hardware;
  final List<String> supportedAbis;
  final bool isQualcommSoc;
  final bool isArm64;
  final int totalRamMb;
  final int availableRamMb;
  final bool hasQnnHtpLib;
  final bool hasQnnCpuLib;
  final bool hasOnnxRuntimeQnnLib;
  final bool hasGenieLib;
  final bool hasProvisionedModels;
  final bool npuAvailable;
  final String activeBackend;
  final List<String> missingPrerequisites;

  const SnapdragonCapabilities({
    required this.platform,
    required this.socManufacturer,
    required this.socModel,
    required this.hardware,
    required this.supportedAbis,
    required this.isQualcommSoc,
    required this.isArm64,
    required this.totalRamMb,
    required this.availableRamMb,
    required this.hasQnnHtpLib,
    required this.hasQnnCpuLib,
    required this.hasOnnxRuntimeQnnLib,
    required this.hasGenieLib,
    required this.hasProvisionedModels,
    required this.npuAvailable,
    required this.activeBackend,
    required this.missingPrerequisites,
  });

  factory SnapdragonCapabilities.fromMap(Map<String, dynamic> map) {
    return SnapdragonCapabilities(
      platform: (map['platform'] ?? 'unknown').toString(),
      socManufacturer: (map['socManufacturer'] ?? '').toString(),
      socModel: (map['socModel'] ?? '').toString(),
      hardware: (map['hardware'] ?? '').toString(),
      supportedAbis: ((map['supportedAbis'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList(growable: false),
      isQualcommSoc: map['isQualcommSoc'] == true,
      isArm64: map['isArm64'] == true,
      totalRamMb: (map['totalRamMb'] as num?)?.toInt() ?? 0,
      availableRamMb: (map['availableRamMb'] as num?)?.toInt() ?? 0,
      hasQnnHtpLib: map['hasQnnHtpLib'] == true,
      hasQnnCpuLib: map['hasQnnCpuLib'] == true,
      hasOnnxRuntimeQnnLib: map['hasOnnxRuntimeQnnLib'] == true,
      hasGenieLib: map['hasGenieLib'] == true,
      hasProvisionedModels: map['hasProvisionedModels'] == true,
      npuAvailable: map['npuAvailable'] == true,
      activeBackend: (map['activeBackend'] ?? 'cpu_deterministic_fallback').toString(),
      missingPrerequisites: ((map['missingPrerequisites'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList(growable: false),
    );
  }

  factory SnapdragonCapabilities.fallbackHost({String? platformOverride, int totalRamMb = 0}) {
    final plat = platformOverride ??
        (kIsWeb ? 'web' : Platform.operatingSystem);
    return SnapdragonCapabilities(
      platform: plat,
      socManufacturer: '',
      socModel: '',
      hardware: plat,
      supportedAbis: const [],
      isQualcommSoc: false,
      isArm64: false,
      totalRamMb: totalRamMb,
      availableRamMb: 0,
      hasQnnHtpLib: false,
      hasQnnCpuLib: false,
      hasOnnxRuntimeQnnLib: false,
      hasGenieLib: false,
      hasProvisionedModels: false,
      npuAvailable: false,
      activeBackend: 'cpu_deterministic_fallback',
      missingPrerequisites: const [
        'Qualcomm Snapdragon SoC not detected on active host',
        'QNN HTP / ONNX QNN EP / Genie native libraries not bundled',
        'Compiled Qualcomm AI Hub model artifacts not provisioned',
      ],
    );
  }

  Map<String, dynamic> toTelemetryJson() => {
        'isSnapdragon': isQualcommSoc,
        'npuAvailable': npuAvailable,
        'totalRamMb': totalRamMb,
      };
}

class SnapdragonModelProfile {
  final String id;
  final String name;
  final String role;
  final String runtime;
  final String quantization;
  final int estimatedRamMb;
  final int minDeviceRamMb;

  const SnapdragonModelProfile({
    required this.id,
    required this.name,
    required this.role,
    required this.runtime,
    required this.quantization,
    required this.estimatedRamMb,
    required this.minDeviceRamMb,
  });

  bool fitsDevice(SnapdragonCapabilities caps) {
    if (caps.totalRamMb <= 0) return true;
    return caps.totalRamMb >= minDeviceRamMb;
  }
}

class PrivacyRedactionResult {
  final String originalText;
  final String redactedText;
  final List<String> signals;
  final int redactionCount;

  const PrivacyRedactionResult({
    required this.originalText,
    required this.redactedText,
    required this.signals,
    required this.redactionCount,
  });
}

class HybridRouteDecision {
  final HybridExecutionTier tier;
  final String reason;
  final bool edgeEligible;
  final PrivacyRedactionResult privacy;
  final String targetRuntime;
  final String recommendedModel;

  const HybridRouteDecision({
    required this.tier,
    required this.reason,
    required this.edgeEligible,
    required this.privacy,
    required this.targetRuntime,
    required this.recommendedModel,
  });

  String get tierLabel {
    switch (tier) {
      case HybridExecutionTier.onDeviceNpu:
        return 'On-Device Snapdragon NPU';
      case HybridExecutionTier.onDeviceCpuFallback:
        return 'On-Device CPU Fallback';
      case HybridExecutionTier.hybridPrivacyShield:
        return 'Hybrid (PII Scrubbed On-Device -> Cloud)';
      case HybridExecutionTier.cloudOrchestrator:
        return 'NEXUS Cloud Orchestrator';
    }
  }
}

class MeasuredCpuBenchmarkReport {
  final int iterations;
  final double mlEngineAvgMs;
  final double redactionAvgMs;
  final double chunkingAvgMs;
  final String backendLabel;
  final bool npuMeasured;

  const MeasuredCpuBenchmarkReport({
    required this.iterations,
    required this.mlEngineAvgMs,
    required this.redactionAvgMs,
    required this.chunkingAvgMs,
    required this.backendLabel,
    required this.npuMeasured,
  });
}

class SnapdragonAiService {
  SnapdragonAiService._();
  static final SnapdragonAiService instance = SnapdragonAiService._();

  static const MethodChannel _channel = MethodChannel('com.nexus.ai/snapdragon_ai');

  static const List<SnapdragonModelProfile> recommendedCatalog = [
    SnapdragonModelProfile(
      id: 'all-minilm-l6-v2-int8',
      name: 'all-MiniLM-L6-v2',
      role: 'On-device semantic pre-filter & chunk embeddings',
      runtime: 'ONNX Runtime QNN EP / LiteRT QNN',
      quantization: 'INT8 Static',
      estimatedRamMb: 42,
      minDeviceRamMb: 3072,
    ),
    SnapdragonModelProfile(
      id: 'llama-3.2-1b-w4a16',
      name: 'Llama-3.2-1B-Instruct',
      role: 'Fast edge chat, summarization & intent classification',
      runtime: 'Qualcomm Genie / QNN HTP',
      quantization: 'W4A16 + selective W8A16',
      estimatedRamMb: 850,
      minDeviceRamMb: 4096,
    ),
    SnapdragonModelProfile(
      id: 'gemma-2-2b-w4a16',
      name: 'Gemma-2-2B-IT',
      role: 'On-device Q&A and offline document drafting',
      runtime: 'Qualcomm Genie / LiteRT QNN',
      quantization: 'W4A16',
      estimatedRamMb: 1500,
      minDeviceRamMb: 6144,
    ),
    SnapdragonModelProfile(
      id: 'llama-3.2-3b-w4a16',
      name: 'Llama-3.2-3B-Instruct',
      role: 'Higher-accuracy mobile assistant on Snapdragon 8 Gen 3 / 8 Elite',
      runtime: 'Qualcomm Genie / QNN HTP',
      quantization: 'W4A16 + selective W8A16',
      estimatedRamMb: 1950,
      minDeviceRamMb: 8192,
    ),
    SnapdragonModelProfile(
      id: 'phi-3.5-mini-w4a16',
      name: 'Phi-3.5-mini-Instruct (3.8B)',
      role: 'Structured reasoning & code triage (high-RAM flagship)',
      runtime: 'Qualcomm Genie / ONNX QNN EP',
      quantization: 'W4A16',
      estimatedRamMb: 2350,
      minDeviceRamMb: 12288,
    ),
  ];

  SnapdragonCapabilities? _cachedCapabilities;

  Future<SnapdragonCapabilities> probeCapabilities({bool forceRefresh = false}) async {
    if (!forceRefresh && _cachedCapabilities != null) return _cachedCapabilities!;

    if (kIsWeb || !Platform.isAndroid) {
      _cachedCapabilities = SnapdragonCapabilities.fallbackHost();
      return _cachedCapabilities!;
    }

    try {
      final raw = await _channel.invokeMapMethod<String, dynamic>('probeCapabilities');
      if (raw != null) {
        _cachedCapabilities = SnapdragonCapabilities.fromMap(raw);
        return _cachedCapabilities!;
      }
    } catch (_) {
      // Fallback safely when running in tests or environments without Android plugin host
    }

    _cachedCapabilities = SnapdragonCapabilities.fallbackHost();
    return _cachedCapabilities!;
  }

  Future<Map<String, dynamic>> tryRunNativeInference({
    required String prompt,
    String modelId = 'llama-3.2-1b-w4a16',
  }) async {
    final caps = await probeCapabilities();
    if (!caps.npuAvailable) {
      return {
        'executed': false,
        'errorCode': 'RUNTIME_NOT_PROVISIONED',
        'activeBackend': caps.activeBackend,
        'missingPrerequisites': caps.missingPrerequisites,
      };
    }

    try {
      final res = await _channel.invokeMapMethod<String, dynamic>('runNativeInference', {
        'prompt': prompt,
        'modelId': modelId,
      });
      return res ?? {'executed': false, 'errorCode': 'EMPTY_NATIVE_RESPONSE'};
    } catch (e) {
      return {'executed': false, 'errorCode': 'NATIVE_CHANNEL_ERROR', 'detail': e.toString()};
    }
  }

  static PrivacyRedactionResult redactSensitiveText(String input) {
    final rules = <MapEntry<String, RegExp>>[
      MapEntry('bearer_token', RegExp(r'Bearer\s+[A-Za-z0-9\-._~+/]+=*', caseSensitive: false)),
      MapEntry('nexus_api_token', RegExp(r'\bnx_(?:live|test|rt)_[A-Za-z0-9_-]{8,}\b')),
      MapEntry('api_key', RegExp(r'\b(?:sk-|AIza)[A-Za-z0-9_-]{12,}\b')),
      MapEntry('email', RegExp(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b')),
      MapEntry(
        'phone',
        RegExp(r'(?<!\w)(?:\+?\d{1,3}[\s-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b'),
      ),
    ];

    var out = input;
    final signals = <String>{};
    var count = 0;

    for (final entry in rules) {
      out = out.replaceAllMapped(entry.value, (_) {
        signals.add(entry.key);
        count++;
        return '[REDACTED_${entry.key.toUpperCase()}]';
      });
    }

    return PrivacyRedactionResult(
      originalText: input,
      redactedText: out,
      signals: signals.toList(growable: false),
      redactionCount: count,
    );
  }

  static List<String> chunkDocumentLocally(
    String text, {
    int chunkSize = 700,
    int overlap = 100,
  }) {
    final normalized = text.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (normalized.isEmpty) return const [];
    if (normalized.length <= chunkSize) return [normalized];

    final step = (chunkSize - overlap).clamp(100, chunkSize);
    final chunks = <String>[];
    for (var start = 0; start < normalized.length; start += step) {
      final end = (start + chunkSize < normalized.length) ? start + chunkSize : normalized.length;
      chunks.add(normalized.substring(start, end).trim());
      if (end >= normalized.length) break;
    }
    return chunks;
  }

  static HybridRouteDecision evaluateHybridRoute({
    required String prompt,
    required SnapdragonCapabilities capabilities,
    bool preferEdge = false,
    bool privacyShield = true,
    bool offline = false,
  }) {
    final trimmed = prompt.trim();
    final privacy = redactSensitiveText(trimmed);

    final needsCloudComplexity = trimmed.length > 3000 ||
        RegExp(
          r'\b(multi[- ]?agent|workflow|awse|deep research|knowledge graph|analyze.*pdf|rag|latest news)\b',
          caseSensitive: false,
        ).hasMatch(trimmed);

    final edgeEligible = !needsCloudComplexity && trimmed.isNotEmpty;
    final modelProfile = capabilities.totalRamMb >= 8192
        ? recommendedCatalog[3] // Llama-3.2-3B
        : recommendedCatalog[1]; // Llama-3.2-1B

    final runtimeDesc = capabilities.npuAvailable
        ? 'Qualcomm Genie / QNN HTP (${capabilities.activeBackend})'
        : 'CPU Fallback (${capabilities.activeBackend})';

    if (offline || (preferEdge && edgeEligible)) {
      return HybridRouteDecision(
        tier: capabilities.npuAvailable
            ? HybridExecutionTier.onDeviceNpu
            : HybridExecutionTier.onDeviceCpuFallback,
        reason: capabilities.npuAvailable
            ? 'Lightweight prompt stays 100% on-device via verified Snapdragon Hexagon NPU.'
            : 'Edge/offline mode active; NPU runtime not provisioned, running verified CPU fallback.',
        edgeEligible: edgeEligible,
        privacy: privacy,
        targetRuntime: runtimeDesc,
        recommendedModel: capabilities.npuAvailable ? modelProfile.name : 'NEXUS ML-Core (CPU)',
      );
    }

    if (edgeEligible && capabilities.npuAvailable && !privacyShield) {
      return HybridRouteDecision(
        tier: HybridExecutionTier.onDeviceNpu,
        reason: 'Fits W4A16 on-device SLM budget with zero cloud network call.',
        edgeEligible: true,
        privacy: privacy,
        targetRuntime: runtimeDesc,
        recommendedModel: modelProfile.name,
      );
    }

    if (privacy.redactionCount > 0 || privacyShield) {
      return HybridRouteDecision(
        tier: HybridExecutionTier.hybridPrivacyShield,
        reason: privacy.redactionCount > 0
            ? 'Scrubbed ${privacy.redactionCount} sensitive item(s) on-device before cloud synthesis.'
            : 'Privacy Shield active: PII scrubbing and pre-filtering run locally before cloud escalation.',
        edgeEligible: edgeEligible,
        privacy: privacy,
        targetRuntime: 'Local Pre-Process + NEXUS Cloud Router',
        recommendedModel: 'Privacy-Shielded Hybrid -> Nexus Auto',
      );
    }

    return HybridRouteDecision(
      tier: HybridExecutionTier.cloudOrchestrator,
      reason: needsCloudComplexity
          ? 'Complex multi-agent / long-context / RAG request routed to NEXUS Cloud orchestrator.'
          : 'On-device NPU not provisioned; routing cleanly to NEXUS Cloud router.',
      edgeEligible: edgeEligible,
      privacy: privacy,
      targetRuntime: 'NEXUS Cloud Multi-Provider Router',
      recommendedModel: 'Nexus Auto (Cloud)',
    );
  }

  static MeasuredCpuBenchmarkReport runMeasuredCpuBenchmark({int iterations = 25}) {
    const samplePrompt =
        'Compare Gemini and Llama architectures. Contact dev@nexus.example with key sk-testsecret1234567890.';
    final longText = List.generate(
      18,
      (i) => 'Section $i: NEXUS AI coordinates specialist agents with PostgreSQL and Qdrant.',
    ).join(' ');

    final mlSw = Stopwatch()..start();
    for (var i = 0; i < iterations; i++) {
      LocalMlEngine.infer('Compare he and she');
    }
    mlSw.stop();

    final piiSw = Stopwatch()..start();
    for (var i = 0; i < iterations; i++) {
      redactSensitiveText(samplePrompt);
    }
    piiSw.stop();

    final chunkSw = Stopwatch()..start();
    for (var i = 0; i < iterations; i++) {
      chunkDocumentLocally(longText);
    }
    chunkSw.stop();

    return MeasuredCpuBenchmarkReport(
      iterations: iterations,
      mlEngineAvgMs: (mlSw.elapsedMicroseconds / 1000.0) / iterations,
      redactionAvgMs: (piiSw.elapsedMicroseconds / 1000.0) / iterations,
      chunkingAvgMs: (chunkSw.elapsedMicroseconds / 1000.0) / iterations,
      backendLabel: kIsWeb ? 'Web JS/WASM Host CPU' : 'Host CPU (${Platform.operatingSystem})',
      npuMeasured: false,
    );
  }
}
