import 'package:flutter/material.dart';
import '../../core/snapdragon_ai_service.dart';
import '../../services/connectivity_service.dart';

class SnapdragonLabScreen extends StatefulWidget {
  const SnapdragonLabScreen({super.key});

  @override
  State<SnapdragonLabScreen> createState() => _SnapdragonLabScreenState();
}

class _SnapdragonLabScreenState extends State<SnapdragonLabScreen> {
  final _promptCtrl = TextEditingController(
    text: 'Summarize API logs for admin@nexus.example with key sk-demo9876543210abcd',
  );

  SnapdragonCapabilities? _caps;
  HybridRouteDecision? _routeDecision;
  MeasuredCpuBenchmarkReport? _bench;
  int? _cloudPingMs;
  bool _cloudOnline = false;
  bool _preferEdge = false;
  bool _privacyShield = true;
  bool _loading = true;

  static const _accent = Color(0xffc026d3);
  static const _blue = Color(0xff4f52ea);

  @override
  void initState() {
    super.initState();
    _probe();
  }

  @override
  void dispose() {
    _promptCtrl.dispose();
    super.dispose();
  }

  Future<void> _probe() async {
    setState(() => _loading = true);
    final caps = await SnapdragonAiService.instance.probeCapabilities(forceRefresh: true);
    final online = await ConnectivityService.instance.probe();
    if (!mounted) return;
    setState(() {
      _caps = caps;
      _cloudOnline = online;
      _cloudPingMs = ConnectivityService.instance.latencyMs;
      _loading = false;
    });
    _evaluatePrompt();
  }

  void _evaluatePrompt() {
    final caps = _caps ?? SnapdragonCapabilities.fallbackHost();
    setState(() {
      _routeDecision = SnapdragonAiService.evaluateHybridRoute(
        prompt: _promptCtrl.text,
        capabilities: caps,
        preferEdge: _preferEdge,
        privacyShield: _privacyShield,
        offline: !_cloudOnline,
      );
    });
  }

  void _runBenchmark() {
    final report = SnapdragonAiService.runMeasuredCpuBenchmark(iterations: 25);
    setState(() => _bench = report);
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bg = isDark ? const Color(0xff090d16) : const Color(0xfff8fafc);
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final border = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff94a3b8) : const Color(0xff64748b);
    final caps = _caps ?? SnapdragonCapabilities.fallbackHost();

    return Scaffold(
      backgroundColor: bg,
      appBar: AppBar(
        title: const Text(
          'Snapdragon AI Lab & Hybrid Engine',
          style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800),
        ),
        backgroundColor: cardBg,
        elevation: 0.5,
        actions: [
          IconButton(
            tooltip: 'Re-probe hardware',
            onPressed: _probe,
            icon: const Icon(Icons.refresh_rounded, size: 20),
          ),
        ],
      ),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 680),
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                      _buildCard(
                        cardBg: cardBg,
                        border: border,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Icon(
                                  caps.npuAvailable
                                      ? Icons.memory_rounded
                                      : Icons.developer_board_rounded,
                                  color: caps.npuAvailable ? const Color(0xff10b981) : _accent,
                                  size: 20,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    caps.npuAvailable
                                        ? 'Qualcomm Hexagon NPU Verified'
                                        : 'Hardware Verification: CPU Fallback Active',
                                    style: TextStyle(
                                      fontSize: 14,
                                      fontWeight: FontWeight.w800,
                                      color: textPrimary,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            _kvRow('Platform / ABI', '${caps.platform} (${caps.supportedAbis.isEmpty ? "host" : caps.supportedAbis.join(", ")})', textPrimary, textMuted),
                            _kvRow('SoC Model', caps.socModel.isEmpty ? caps.hardware : '${caps.socManufacturer} ${caps.socModel}', textPrimary, textMuted),
                            _kvRow('RAM Budget', caps.totalRamMb > 0 ? '${caps.totalRamMb} MB total (${caps.availableRamMb} MB free)' : 'Reported via Android host only', textPrimary, textMuted),
                            _kvRow('Active Backend', caps.activeBackend, textPrimary, textMuted),
                            if (caps.missingPrerequisites.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              Text(
                                'Unmet Hexagon NPU Prerequisites:',
                                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: _accent),
                              ),
                              const SizedBox(height: 4),
                              ...caps.missingPrerequisites.map(
                                (item) => Padding(
                                  padding: const EdgeInsets.only(bottom: 2),
                                  child: Text('• $item', style: TextStyle(fontSize: 11, color: textMuted)),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      _buildCard(
                        cardBg: cardBg,
                        border: border,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Hybrid Edge vs. Cloud Router Tester',
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary),
                            ),
                            const SizedBox(height: 8),
                            TextField(
                              controller: _promptCtrl,
                              maxLines: 3,
                              style: TextStyle(fontSize: 12.5, color: textPrimary),
                              decoration: InputDecoration(
                                labelText: 'Test Prompt',
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                              ),
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              children: [
                                FilterChip(
                                  label: const Text('Privacy Shield (Local PII Scrub)', style: TextStyle(fontSize: 11)),
                                  selected: _privacyShield,
                                  onSelected: (v) {
                                    setState(() => _privacyShield = v);
                                    _evaluatePrompt();
                                  },
                                ),
                                FilterChip(
                                  label: const Text('Prefer On-Device Edge', style: TextStyle(fontSize: 11)),
                                  selected: _preferEdge,
                                  onSelected: (v) {
                                    setState(() => _preferEdge = v);
                                    _evaluatePrompt();
                                  },
                                ),
                                FilledButton.icon(
                                  onPressed: _evaluatePrompt,
                                  style: FilledButton.styleFrom(backgroundColor: _blue),
                                  icon: const Icon(Icons.alt_route_rounded, size: 16),
                                  label: const Text('Evaluate Route', style: TextStyle(fontSize: 11.5)),
                                ),
                              ],
                            ),
                            if (_routeDecision != null) ...[
                              const SizedBox(height: 10),
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: _blue.withValues(alpha: 0.08),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: _blue.withValues(alpha: 0.3)),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Decision: ${_routeDecision!.tierLabel}',
                                      style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: textPrimary),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(_routeDecision!.reason, style: TextStyle(fontSize: 11.5, color: textMuted)),
                                    const SizedBox(height: 6),
                                    Text(
                                      'Runtime: ${_routeDecision!.targetRuntime}',
                                      style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: textPrimary),
                                    ),
                                    if (_routeDecision!.privacy.redactionCount > 0) ...[
                                      const SizedBox(height: 6),
                                      Text(
                                        'On-Device Scrubbed (${_routeDecision!.privacy.redactionCount}): ${_routeDecision!.privacy.redactedText}',
                                        style: const TextStyle(fontSize: 11, color: Color(0xff10b981)),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      _buildCard(
                        cardBg: cardBg,
                        border: border,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Text(
                                  'Measured Local Benchmark (Honest Baseline)',
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary),
                                ),
                                FilledButton.icon(
                                  onPressed: _runBenchmark,
                                  style: FilledButton.styleFrom(backgroundColor: _accent),
                                  icon: const Icon(Icons.speed_rounded, size: 16),
                                  label: const Text('Run CPU Bench', style: TextStyle(fontSize: 11)),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            if (_bench == null)
                              Text(
                                'Tap "Run CPU Bench" to measure real local inference/redaction/chunking latency on this device. NPU acceleration requires physical Snapdragon hardware + QNN/Genie assets.',
                                style: TextStyle(fontSize: 11.5, color: textMuted),
                              )
                            else ...[
                              _kvRow('Measured Runtime', _bench!.backendLabel, textPrimary, textMuted),
                              _kvRow('Deterministic Engine Avg', '${_bench!.mlEngineAvgMs.toStringAsFixed(3)} ms (${_bench!.iterations} runs)', textPrimary, textMuted),
                              _kvRow('On-Device PII Scrub Avg', '${_bench!.redactionAvgMs.toStringAsFixed(3)} ms', textPrimary, textMuted),
                              _kvRow('Local Doc Chunking Avg', '${_bench!.chunkingAvgMs.toStringAsFixed(3)} ms', textPrimary, textMuted),
                              _kvRow('Cloud Health Ping', _cloudOnline ? '${_cloudPingMs ?? 0} ms' : 'Offline (Unreachable)', textPrimary, textMuted),
                              _kvRow('Hexagon NPU Latency', 'Not measured (hardware/QNN libs unprovisioned)', textPrimary, textMuted),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      _buildCard(
                        cardBg: cardBg,
                        border: border,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Qualcomm AI Hub Target Models & RAM Fit',
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: textPrimary),
                            ),
                            const SizedBox(height: 8),
                            ...SnapdragonAiService.recommendedCatalog.map((m) {
                              final fits = m.fitsDevice(caps);
                              return Container(
                                margin: const EdgeInsets.only(bottom: 8),
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: border),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Wrap(
                                      spacing: 8,
                                      runSpacing: 4,
                                      crossAxisAlignment: WrapCrossAlignment.center,
                                      children: [
                                        Text(
                                          m.name,
                                          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: textPrimary),
                                        ),
                                        Text(
                                          '${m.quantization} · ~${m.estimatedRamMb} MB',
                                          style: TextStyle(
                                            fontSize: 10.5,
                                            fontWeight: FontWeight.w700,
                                            color: fits ? const Color(0xff10b981) : Colors.amber,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 3),
                                    Text('${m.role} (${m.runtime})', style: TextStyle(fontSize: 11, color: textMuted)),
                                  ],
                                ),
                              );
                            }),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                ),
              ),
      ),
    );
  }

  Widget _buildCard({required Color cardBg, required Color border, required Widget child}) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: border),
      ),
      child: child,
    );
  }

  Widget _kvRow(String label, String value, Color textPrimary, Color textMuted) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 118,
            child: Text(label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: textMuted)),
          ),
          Expanded(
            child: Text(value, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: textPrimary)),
          ),
        ],
      ),
    );
  }
}
