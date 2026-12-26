import 'package:flutter/material.dart';
import '../../services/ai_service.dart';
import '../../widgets/nexus_state_views.dart';

class LocalIntelligenceScreen extends StatefulWidget {
  const LocalIntelligenceScreen({super.key});

  @override
  State<LocalIntelligenceScreen> createState() => _LocalIntelligenceScreenState();
}

class _LocalIntelligenceScreenState extends State<LocalIntelligenceScreen> {
  bool _loading = true;
  String? _error;

  Map<String, dynamic>? _modelsHealth;
  Map<String, dynamic>? _specialized;
  Map<String, dynamic>? _agentsHealth;
  Map<String, dynamic>? _awseHealth;
  Map<String, dynamic>? _knowledgeHealth;
  Map<String, dynamic>? _memoryHealth;
  Map<String, dynamic>? _dependencies;

  final TextEditingController _taskController = TextEditingController();
  bool _runningAwse = false;
  Map<String, dynamic>? _awseResult;
  String? _awseError;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    _taskController.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final results = await Future.wait<Map<String, dynamic>?>([
        AiService.instance.getLocalModelsHealth().catchError((_) => <String, dynamic>{}),
        AiService.instance.getSpecializedModels().catchError((_) => <String, dynamic>{}),
        AiService.instance.getAgentsBusHealth().catchError((_) => <String, dynamic>{}),
        AiService.instance.getAwseHealth().catchError((_) => <String, dynamic>{}),
        AiService.instance.getKnowledgeEngineHealth().catchError((_) => <String, dynamic>{}),
        AiService.instance.getMemoryEngineHealth().catchError((_) => <String, dynamic>{}),
        AiService.instance.getApiDependencyStatus().catchError((_) => <String, dynamic>{}),
      ]);

      if (!mounted) return;
      final anyData = results.any((r) => r != null && r.isNotEmpty);
      setState(() {
        _modelsHealth = results[0];
        _specialized = results[1];
        _agentsHealth = results[2];
        _awseHealth = results[3];
        _knowledgeHealth = results[4];
        _memoryHealth = results[5];
        _dependencies = results[6];
        _error = anyData ? null : 'Local AI service is unreachable. Verify backend connectivity.';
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

  Future<void> _runAwsePlan() async {
    final text = _taskController.text.trim();
    if (text.length < 10 || _runningAwse) {
      setState(() {
        _awseError = 'Enter at least 10 characters for AWSE synthesis.';
      });
      return;
    }
    setState(() {
      _runningAwse = true;
      _awseError = null;
    });
    try {
      final res = await AiService.instance.createPlan(text);
      if (!mounted) return;
      setState(() {
        _awseResult = res;
        _runningAwse = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _awseError = e.toString();
        _runningAwse = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? const Color(0xff0e1626) : Colors.white;
    final cardBorder = isDark ? const Color(0xff1e293b) : const Color(0xffe2e8f0);

    return DefaultTabController(
      length: 4,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Local Intelligence Center'),
          actions: [
            IconButton(
              icon: const Icon(Icons.refresh_rounded),
              onPressed: _loading ? null : _loadAll,
              tooltip: 'Refresh',
            ),
          ],
          bottom: const TabBar(
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            tabs: [
              Tab(text: 'Overview'),
              Tab(text: 'AWSE Task'),
              Tab(text: 'Agents & Models'),
              Tab(text: 'Dependencies'),
            ],
          ),
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? NexusErrorState(message: _error!, onRetry: _loadAll)
                : TabBarView(
                    children: [
                      _buildOverviewTab(cardBg, cardBorder),
                      _buildAwseTab(cardBg, cardBorder),
                      _buildModelsAgentsTab(cardBg, cardBorder),
                      _buildDependenciesTab(cardBg, cardBorder),
                    ],
                  ),
      ),
    );
  }

  Widget _buildOverviewTab(Color cardBg, Color cardBorder) {
    final localEngine = _modelsHealth?['local_engine'] as Map<String, dynamic>?;
    final llmLoaded = localEngine?['model_loaded'] == true;
    final llmStatus = llmLoaded
        ? 'Loaded (${localEngine?['active_model'] ?? 'GGUF'})'
        : (localEngine?['error_code'] ?? _modelsHealth?['error_code'] ?? 'MODEL_NOT_INSTALLED').toString();

    final specializedList = (_specialized?['models'] as List?) ?? const [];
    final registeredAgents = _agentsHealth?['registered_count'] ?? 0;
    final enabledAgents = _agentsHealth?['enabled_count'] ?? 0;
    final indexedDocs = _knowledgeHealth?['indexed_documents'] ?? 0;
    final embeddingOk = _knowledgeHealth?['embedding_available'] == true;
    final memories = _memoryHealth?['total_memories'] ?? 0;
    final entities = _memoryHealth?['total_entities'] ?? 0;
    final externalRequired = _dependencies?['external_ai_required'] == true ||
        (_dependencies?['external_ai_apis'] != null && _dependencies?['external_ai_apis'] != 'removed');

    return RefreshIndicator(
      onRefresh: _loadAll,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _statusCard(
            cardBg,
            cardBorder,
            title: 'External AI Independence',
            value: externalRequired ? 'External Key Required' : '0 External AI Keys Required',
            subtitle: 'Self-contained local architecture (PostgreSQL, Redis, Qdrant, CPU models)',
            ok: !externalRequired,
          ),
          const SizedBox(height: 12),
          _statusCard(
            cardBg,
            cardBorder,
            title: 'Local LLM Engine (GGUF)',
            value: llmStatus,
            subtitle: llmLoaded ? 'CPU inference active' : 'Local GGUF weights not installed',
            ok: llmLoaded,
          ),
          const SizedBox(height: 12),
          _statusCard(
            cardBg,
            cardBorder,
            title: '7 Specialized Task Models',
            value: '${specializedList.length} Trained Models',
            subtitle: 'ONNX status: ${_specialized?['onnx_conversion_status'] ?? 'ready'}',
            ok: specializedList.isNotEmpty,
          ),
          const SizedBox(height: 12),
          _statusCard(
            cardBg,
            cardBorder,
            title: '13-Agent Bus & AWSE',
            value: '$enabledAgents / $registeredAgents Agents Enabled',
            subtitle: 'AWSE status: ${_awseHealth?['status'] ?? 'unknown'}',
            ok: _agentsHealth != null && _agentsHealth!.isNotEmpty,
          ),
          const SizedBox(height: 12),
          _statusCard(
            cardBg,
            cardBorder,
            title: 'Local RAG & Memory',
            value: '$indexedDocs Docs · $memories Memories · $entities Entities',
            subtitle: embeddingOk ? 'Dense embeddings active' : 'Lexical fallback active',
            ok: _knowledgeHealth != null || _memoryHealth != null,
          ),
        ],
      ),
    );
  }

  Widget _buildAwseTab(Color cardBg, Color cardBorder) {
    final workflow = (_awseResult?['workflow'] as List?) ?? const [];
    final understanding = _awseResult?['understanding'] as Map<String, dynamic>?;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: cardBg,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: cardBorder),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'AWSE Dynamic Task Synthesis',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _taskController,
                maxLines: 3,
                decoration: const InputDecoration(
                  hintText: 'Describe a complex problem to analyze & synthesize a workflow DAG...',
                  border: OutlineInputBorder(),
                ),
              ),
              if (_awseError != null) ...[
                const SizedBox(height: 8),
                Text(_awseError!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
              ],
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  onPressed: _runningAwse ? null : _runAwsePlan,
                  icon: _runningAwse
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.auto_fix_high_rounded, size: 18),
                  label: Text(_runningAwse ? 'Synthesizing...' : 'Synthesize Workflow Plan'),
                ),
              ),
            ],
          ),
        ),
        if (understanding != null) ...[
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: cardBg,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: cardBorder),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Domain: ${understanding['domain'] ?? 'general'} · Complexity: ${understanding['complexity'] ?? 'medium'}',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                ),
                const SizedBox(height: 6),
                Text(
                  (understanding['objective'] ?? '').toString(),
                  style: const TextStyle(fontSize: 12),
                ),
              ],
            ),
          ),
        ],
        if (workflow.isNotEmpty) ...[
          const SizedBox(height: 14),
          const Text('Synthesized Workflow Steps', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
          const SizedBox(height: 8),
          ...workflow.map((raw) {
            final node = raw is Map<String, dynamic> ? raw : <String, dynamic>{};
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: cardBorder),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          (node['name'] ?? node['id'] ?? 'Step').toString(),
                          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: Colors.blue.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          (node['status'] ?? 'pending').toString(),
                          style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                  if (node['task'] != null) ...[
                    const SizedBox(height: 4),
                    Text(node['task'].toString(), style: const TextStyle(fontSize: 12)),
                  ],
                ],
              ),
            );
          }),
        ],
      ],
    );
  }

  Widget _buildModelsAgentsTab(Color cardBg, Color cardBorder) {
    final models = (_specialized?['models'] as List?) ?? const [];
    final agents = (_agentsHealth?['agents'] as List?) ?? const [];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text('Specialized Models (${models.length})', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
        const SizedBox(height: 8),
        ...models.map((raw) {
          final m = raw is Map<String, dynamic> ? raw : <String, dynamic>{};
          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: cardBg,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: cardBorder),
            ),
            child: Row(
              children: [
                const Icon(Icons.memory_rounded, size: 18),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text((m['name'] ?? m['id'] ?? 'Model').toString(), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                      Text((m['task'] ?? m['algorithm'] ?? '').toString(), style: const TextStyle(fontSize: 11)),
                    ],
                  ),
                ),
                Text(
                  m['loaded'] == true
                      ? 'Loaded'
                      : ((m['installed'] == true || m['available'] == true) ? 'Ready' : 'Registered'),
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                ),
              ],
            ),
          );
        }),
        const SizedBox(height: 14),
        Text('Registered Agents (${agents.length})', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
        const SizedBox(height: 8),
        ...agents.map((raw) {
          final a = raw is Map<String, dynamic> ? raw : <String, dynamic>{};
          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: cardBg,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: cardBorder),
            ),
            child: Row(
              children: [
                const Icon(Icons.smart_toy_outlined, size: 18),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text((a['name'] ?? a['id'] ?? a['agent_type'] ?? 'Agent').toString(),
                          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                      if (a['description'] != null || a['role'] != null)
                        Text((a['description'] ?? a['role']).toString(), style: const TextStyle(fontSize: 11)),
                    ],
                  ),
                ),
                Text(a['enabled'] != false ? 'Enabled' : 'Disabled', style: const TextStyle(fontSize: 11)),
              ],
            ),
          );
        }),
      ],
    );
  }

  Widget _buildDependenciesTab(Color cardBg, Color cardBorder) {
    final rawDeps = (_dependencies?['dependencies'] as List?) ?? const [];
    final List<Map<String, dynamic>> deps = rawDeps.whereType<Map<String, dynamic>>().toList();
    if (deps.isEmpty && _dependencies != null) {
      if (_dependencies!['external_ai_apis'] != null) {
        deps.add({
          'feature': 'External AI APIs',
          'category': 'External AI Inference',
          'status': _dependencies!['external_ai_apis'].toString(),
          'local_replacement': '7 CPU-trained task models + Local GGUF interface',
        });
      }
      final localCaps = _dependencies!['local_capabilities'];
      if (localCaps is Map) {
        localCaps.forEach((k, v) {
          deps.add({
            'feature': k.toString().replaceAll('_', ' '),
            'category': 'Local Core Capability',
            'status': v is bool ? (v ? 'local_ready' : 'unavailable') : 'local_ready ($v)',
            'local_replacement': 'Self-contained local service',
          });
        });
      }
      final optExt = _dependencies!['optional_external_integrations'];
      if (optExt is Map) {
        optExt.forEach((k, v) {
          deps.add({
            'feature': k.toString().replaceAll('_', ' '),
            'category': 'Optional Integration',
            'status': v is bool ? (v ? 'configured' : 'not_configured') : v.toString(),
            'local_replacement': 'Optional delivery channel',
          });
        });
      }
    }
    return ListView(
      padding: const EdgeInsets.all(16),
      children: deps.isEmpty
          ? const [Center(child: Padding(padding: EdgeInsets.all(24), child: Text('No dependency items returned.')))]
          : deps.map((raw) {
              final d = raw is Map<String, dynamic> ? raw : <String, dynamic>{};
              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: cardBorder),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text((d['feature'] ?? '').toString(),
                              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                        ),
                        Text((d['status'] ?? '').toString(),
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${d['category'] ?? ''} · ${(d['local_replacement'] ?? d['notes'] ?? '').toString()}',
                      style: const TextStyle(fontSize: 11),
                    ),
                  ],
                ),
              );
            }).toList(),
    );
  }

  Widget _statusCard(
    Color cardBg,
    Color cardBorder, {
    required String title,
    required String value,
    required String subtitle,
    required bool ok,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: cardBorder),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            ok ? Icons.check_circle_rounded : Icons.warning_amber_rounded,
            color: ok ? Colors.green : Colors.amber,
            size: 20,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500)),
                const SizedBox(height: 2),
                Text(value, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
                const SizedBox(height: 2),
                Text(subtitle, style: const TextStyle(fontSize: 11)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
