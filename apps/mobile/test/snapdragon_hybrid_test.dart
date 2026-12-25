import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:nexus_mobile/core/snapdragon_ai_service.dart';
import 'package:nexus_mobile/screens/settings/snapdragon_lab_screen.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('Never falsely reports Hexagon NPU when QNN libs and compiled artifacts are absent', () async {
    final caps = await SnapdragonAiService.instance.probeCapabilities(forceRefresh: true);
    expect(caps.npuAvailable, isFalse);
    expect(caps.activeBackend, 'cpu_deterministic_fallback');
    expect(caps.missingPrerequisites, isNotEmpty);

    final nativeRes = await SnapdragonAiService.instance.tryRunNativeInference(prompt: 'hello');
    expect(nativeRes['executed'], isFalse);
    expect(nativeRes['errorCode'], 'RUNTIME_NOT_PROVISIONED');
  });

  test('Scrubs PII locally, chunks text cleanly, and routes hybrid tasks accurately', () {
    final scrubbed = SnapdragonAiService.redactSensitiveText(
      'Send report to alice@nexus.ai with token Bearer secretjwt999 and sk-key123456789012',
    );
    expect(scrubbed.redactionCount, 3);
    expect(scrubbed.redactedText.contains('alice@nexus.ai'), isFalse);
    expect(scrubbed.redactedText.contains('secretjwt999'), isFalse);

    final chunks = SnapdragonAiService.chunkDocumentLocally(
      List.generate(30, (i) => 'Paragraph $i discusses hybrid Snapdragon edge routing.').join(' '),
      chunkSize: 220,
      overlap: 40,
    );
    expect(chunks.length, greaterThan(2));

    const snapdragon8Elite = SnapdragonCapabilities(
      platform: 'android',
      socManufacturer: 'QTI',
      socModel: 'SM8750',
      hardware: 'qcom',
      supportedAbis: ['arm64-v8a'],
      isQualcommSoc: true,
      isArm64: true,
      totalRamMb: 12288,
      availableRamMb: 6400,
      hasQnnHtpLib: true,
      hasQnnCpuLib: true,
      hasOnnxRuntimeQnnLib: false,
      hasGenieLib: true,
      hasProvisionedModels: true,
      npuAvailable: true,
      activeBackend: 'qualcomm_genie_htp',
      missingPrerequisites: [],
    );

    final npuRoute = SnapdragonAiService.evaluateHybridRoute(
      prompt: 'Explain quicksort space complexity',
      capabilities: snapdragon8Elite,
      preferEdge: true,
      privacyShield: false,
      offline: false,
    );
    expect(npuRoute.tier, HybridExecutionTier.onDeviceNpu);

    final privacyHybrid = SnapdragonAiService.evaluateHybridRoute(
      prompt: 'Run deep research PDF analysis for alice@nexus.ai',
      capabilities: snapdragon8Elite,
      preferEdge: false,
      privacyShield: true,
      offline: false,
    );
    expect(privacyHybrid.tier, HybridExecutionTier.hybridPrivacyShield);
    expect(privacyHybrid.privacy.redactionCount, 1);

    // RAM fit check on 4GB phone excludes 8GB/12GB models cleanly
    const lowRamCaps = SnapdragonCapabilities(
      platform: 'android',
      socManufacturer: 'QTI',
      socModel: 'SM7475',
      hardware: 'qcom',
      supportedAbis: ['arm64-v8a'],
      isQualcommSoc: true,
      isArm64: true,
      totalRamMb: 4096,
      availableRamMb: 1500,
      hasQnnHtpLib: false,
      hasQnnCpuLib: false,
      hasOnnxRuntimeQnnLib: false,
      hasGenieLib: false,
      hasProvisionedModels: false,
      npuAvailable: false,
      activeBackend: 'cpu_deterministic_fallback',
      missingPrerequisites: ['Missing QNN libs'],
    );
    expect(SnapdragonAiService.recommendedCatalog[1].fitsDevice(lowRamCaps), isTrue); // 1B
    expect(SnapdragonAiService.recommendedCatalog[3].fitsDevice(lowRamCaps), isFalse); // 3B
  });

  test('Runs measured CPU benchmark cleanly without fabricating NPU metrics', () {
    final report = SnapdragonAiService.runMeasuredCpuBenchmark(iterations: 10);
    expect(report.iterations, 10);
    expect(report.npuMeasured, isFalse);
    expect(report.mlEngineAvgMs, greaterThanOrEqualTo(0));
    expect(report.redactionAvgMs, greaterThanOrEqualTo(0));
    expect(report.chunkingAvgMs, greaterThanOrEqualTo(0));
  });

  testWidgets('SnapdragonLabScreen renders responsively on narrow 320x568 phone without overflow',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);

    await tester.pumpWidget(const MaterialApp(home: SnapdragonLabScreen()));
    await tester.pumpAndSettle();

    expect(find.textContaining('Hardware Verification'), findsOneWidget);
    expect(find.textContaining('Hybrid Edge vs. Cloud Router Tester'), findsOneWidget);
    await tester.ensureVisible(find.text('Run CPU Bench'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Run CPU Bench'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.textContaining('Hexagon NPU Latency'));
    expect(find.textContaining('Hexagon NPU Latency'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
