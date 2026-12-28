import 'package:flutter/material.dart';
import '../../config/api_config.dart';
import '../../config/environment.dart';

class ApiSettingsScreen extends StatefulWidget {
  const ApiSettingsScreen({super.key});

  @override
  State<ApiSettingsScreen> createState() => _ApiSettingsScreenState();
}

class _ApiSettingsScreenState extends State<ApiSettingsScreen> {
  final _hostController = TextEditingController();
  NexusEnvironment _selectedEnv = NexusEnvironment.development;
  bool _testing = false;
  String? _testMessage;
  bool? _testSuccess;
  int? _latencyMs;

  static const _blue = Color(0xff4f52ea);

  @override
  void initState() {
    super.initState();
    _initStateAsync();
  }

  Future<void> _initStateAsync() async {
    await ApiConfig.init();
    if (!mounted) return;
    setState(() {
      _selectedEnv = ApiConfig.currentEnvironment;
      _hostController.text = _initialInputFor(_selectedEnv);
    });
    await _runTest();
  }

  String _initialInputFor(NexusEnvironment env) {
    switch (env) {
      case NexusEnvironment.staging:
        return ApiConfig.stagingBaseUrl.isNotEmpty ? ApiConfig.stagingBaseUrl : ApiConfig.currentHost;
      case NexusEnvironment.production:
        return ApiConfig.productionBaseUrl.isNotEmpty ? ApiConfig.productionBaseUrl : ApiConfig.currentHost;
      case NexusEnvironment.development:
        return ApiConfig.devBaseUrl.isNotEmpty ? ApiConfig.devBaseUrl : ApiConfig.currentHost;
    }
  }

  @override
  void dispose() {
    _hostController.dispose();
    super.dispose();
  }

  Future<void> _runTest() async {
    setState(() {
      _testing = true;
      _testMessage = null;
    });

    final res = await ApiConfig.testConnection(_hostController.text);
    if (!mounted) return;

    setState(() {
      _testing = false;
      _testSuccess = res['success'] == true;
      _testMessage = res['message'] as String?;
      _latencyMs = res['latencyMs'] as int?;
    });
  }

  Future<void> _saveHost() async {
    final input = _hostController.text.trim();
    await ApiConfig.setEnvironment(_selectedEnv, customBaseUrl: input);
    if (input.isNotEmpty) {
      await ApiConfig.setHost(input);
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('Saved ${_selectedEnv.name} configuration (${ApiConfig.webApiBaseUrl})'),
        backgroundColor: _blue,
      ),
    );
    await _runTest();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bg = isDark ? const Color(0xff090d16) : const Color(0xfff8fafc);
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);
    final textPrimary = isDark ? Colors.white : const Color(0xff0f172a);
    final textMuted = isDark ? const Color(0xff8ea4c8) : const Color(0xff64748b);

    return Scaffold(
      backgroundColor: bg,
      appBar: AppBar(
        title: const Text('Backend & Environment Settings', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        backgroundColor: cardBg,
        elevation: 0.5,
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: cardBorder),
                ),
                child: Row(
                  children: [
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: (_testSuccess == true ? const Color(0xff10b981) : Colors.amber).withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        _testSuccess == true ? Icons.cloud_done_rounded : Icons.cloud_off_rounded,
                        color: _testSuccess == true ? const Color(0xff10b981) : Colors.amber,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _testSuccess == true ? 'Connected to NEXUS Backend' : 'Backend Service Unreachable',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: textPrimary),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            _testing
                                ? 'Probing health endpoints...'
                                : '${_testMessage ?? "Check server environment settings."}${_latencyMs != null ? " (${_latencyMs}ms)" : ""}',
                            style: TextStyle(fontSize: 11, color: textMuted),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: cardBorder),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Target Environment', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: textPrimary)),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: NexusEnvironment.values.map((env) {
                        final selected = env == _selectedEnv;
                        return ChoiceChip(
                          label: Text(env.name.toUpperCase(), style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                          selected: selected,
                          onSelected: (_) {
                            setState(() {
                              _selectedEnv = env;
                              _hostController.text = _initialInputFor(env);
                            });
                          },
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 16),
                    Text('Server Host or Base URL', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: textPrimary)),
                    const SizedBox(height: 4),
                    Text(
                      'On a physical phone over Wi-Fi, enter your PC Wi-Fi IP (e.g. 192.168.1.50 or http://192.168.1.50:3000) or an HTTPS tunnel URL. Emulator uses 10.0.2.2; USB adb reverse uses localhost.',
                      style: TextStyle(fontSize: 11.5, color: textMuted),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _hostController,
                      style: TextStyle(color: textPrimary, fontSize: 14),
                      decoration: InputDecoration(
                        prefixIcon: const Icon(Icons.dns_rounded, size: 18, color: _blue),
                        hintText: 'localhost or https://api.nexus.example.com',
                        filled: true,
                        fillColor: isDark ? const Color(0xff131c2e) : const Color(0xfff8fafc),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: cardBorder)),
                        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: cardBorder)),
                        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _blue, width: 1.5)),
                      ),
                    ),
                    const SizedBox(height: 14),
                    Text('Development Loopback Presets:', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: textMuted)),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        ActionChip(
                          avatar: const Icon(Icons.phone_android_rounded, size: 14),
                          label: const Text('Emulator (10.0.2.2)'),
                          onPressed: () {
                            setState(() {
                              _selectedEnv = NexusEnvironment.development;
                              _hostController.text = ApiConfig.defaultEmulatorIp;
                            });
                          },
                        ),
                        ActionChip(
                          avatar: const Icon(Icons.usb_rounded, size: 14),
                          label: const Text('USB / Localhost'),
                          onPressed: () {
                            setState(() {
                              _selectedEnv = NexusEnvironment.development;
                              _hostController.text = ApiConfig.defaultLocalhost;
                            });
                          },
                        ),
                      ],
                    ),
                    const SizedBox(height: 18),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            icon: _testing
                                ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: _blue))
                                : const Icon(Icons.refresh_rounded, size: 16),
                            label: const Text('Test Health'),
                            style: OutlinedButton.styleFrom(
                              side: const BorderSide(color: _blue),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                              padding: const EdgeInsets.symmetric(vertical: 12),
                            ),
                            onPressed: _testing ? null : _runTest,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: ElevatedButton.icon(
                            icon: const Icon(Icons.check_rounded, size: 16, color: Colors.white),
                            label: const Text('Save & Apply', style: TextStyle(color: Colors.white)),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: _blue,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                              padding: const EdgeInsets.symmetric(vertical: 12),
                            ),
                            onPressed: _saveHost,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: cardBorder),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Resolved Endpoints (${ApiConfig.currentEnvironment.name.toUpperCase()})',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: textPrimary)),
                    const SizedBox(height: 10),
                    _endpointRow('Web BFF:', ApiConfig.webApiBaseUrl, textMuted),
                    _endpointRow('API Gateway:', ApiConfig.gatewayBaseUrl, textMuted),
                    _endpointRow('Core Backend:', ApiConfig.backendBaseUrl, textMuted),
                    _endpointRow('AI Service:', ApiConfig.aiServiceBaseUrl, textMuted),
                    _endpointRow('Ollama Runtime:', ApiConfig.ollamaBaseUrl, textMuted),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _endpointRow(String label, String url, Color muted) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 110,
            child: Text(label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: muted)),
          ),
          Expanded(
            child: SelectableText(
              url,
              style: const TextStyle(fontSize: 11, fontFamily: 'monospace', color: _blue),
            ),
          ),
        ],
      ),
    );
  }
}
