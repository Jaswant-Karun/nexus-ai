import 'package:flutter/material.dart';
import '../../services/knowledge_graph_service.dart';

class KnowledgeGraphScreen extends StatefulWidget {
  const KnowledgeGraphScreen({super.key});

  @override
  State<KnowledgeGraphScreen> createState() => _KnowledgeGraphScreenState();
}

class _KnowledgeGraphScreenState extends State<KnowledgeGraphScreen> {
  final _searchCtrl = TextEditingController();
  KgStats? _stats;
  List<KgEntity> _entities = [];
  final Map<String, List<KgNeighborLink>> _neighborCache = {};
  final Set<String> _loadingNeighbors = {};
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadGraph();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadGraph() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        KnowledgeGraphService.instance.getStats(),
        KnowledgeGraphService.instance.listEntities(query: _searchCtrl.text.trim()),
      ]);
      if (!mounted) return;
      setState(() {
        _stats = results[0] as KgStats;
        _entities = results[1] as List<KgEntity>;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _loadNeighborsFor(String entityId) async {
    if (_neighborCache.containsKey(entityId) || _loadingNeighbors.contains(entityId)) return;
    setState(() => _loadingNeighbors.add(entityId));
    try {
      final links = await KnowledgeGraphService.instance.getNeighbors(entityId, depth: 2);
      if (!mounted) return;
      setState(() {
        _neighborCache[entityId] = links;
        _loadingNeighbors.remove(entityId);
      });
    } catch (_) {
      if (mounted) setState(() => _loadingNeighbors.remove(entityId));
    }
  }

  Future<void> _showAddEntityDialog() async {
    final labelCtrl = TextEditingController();
    final catCtrl = TextEditingController(text: 'concept');
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Graph Entity'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: labelCtrl,
              decoration: const InputDecoration(labelText: 'Entity Label', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: catCtrl,
              decoration: const InputDecoration(labelText: 'Category', border: OutlineInputBorder()),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
        ],
      ),
    );
    if (confirmed == true && labelCtrl.text.trim().isNotEmpty) {
      await KnowledgeGraphService.instance.createEntity(
        label: labelCtrl.text.trim(),
        category: catCtrl.text.trim().isEmpty ? 'concept' : catCtrl.text.trim(),
      );
      _neighborCache.clear();
      await _loadGraph();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Knowledge Graph Explorer', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(onPressed: _loadGraph, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _showAddEntityDialog,
        icon: const Icon(Icons.add),
        label: const Text('Add Entity'),
      ),
      body: Column(
        children: [
          if (_stats != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
              child: Row(
                children: [
                  _kpiTile('Entities', '${_stats!.totalEntities}', Colors.indigoAccent),
                  const SizedBox(width: 8),
                  _kpiTile('Links', '${_stats!.totalRelationships}', Colors.cyan),
                  const SizedBox(width: 8),
                  _kpiTile('Types', '${_stats!.categoriesCount}', const Color(0xff10b981)),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _searchCtrl,
                    onSubmitted: (_) => _loadGraph(),
                    decoration: const InputDecoration(
                      hintText: 'Search graph entities...',
                      prefixIcon: Icon(Icons.search),
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(onPressed: _loadGraph, child: const Text('Search')),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.redAccent)),
                            const SizedBox(height: 8),
                            OutlinedButton(onPressed: _loadGraph, child: const Text('Retry')),
                          ],
                        ),
                      )
                    : _entities.isEmpty
                        ? const Center(child: Text('No knowledge entities persisted yet.'))
                        : ListView.builder(
                            padding: const EdgeInsets.fromLTRB(12, 4, 12, 84),
                            itemCount: _entities.length,
                            itemBuilder: (_, idx) {
                              final entity = _entities[idx];
                              final links = _neighborCache[entity.id];
                              final loadingLinks = _loadingNeighbors.contains(entity.id);
                              return Card(
                                margin: const EdgeInsets.only(bottom: 10),
                                child: ExpansionTile(
                                  title: Text(entity.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                                  subtitle: Text(
                                    '${entity.category} • src: ${entity.source} • ${(entity.confidence * 100).toStringAsFixed(0)}%',
                                    style: const TextStyle(fontSize: 11.5),
                                  ),
                                  onExpansionChanged: (open) {
                                    if (open) _loadNeighborsFor(entity.id);
                                  },
                                  children: [
                                    if (loadingLinks)
                                      const Padding(
                                        padding: EdgeInsets.all(12),
                                        child: LinearProgressIndicator(),
                                      )
                                    else if (links == null || links.isEmpty)
                                      const Padding(
                                        padding: EdgeInsets.all(12),
                                        child: Text('No connected relationships yet.', style: TextStyle(fontSize: 12)),
                                      )
                                    else
                                      Padding(
                                        padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: links.map((link) {
                                            final arrow = link.direction == 'outgoing' ? '→' : '←';
                                            return Padding(
                                              padding: const EdgeInsets.symmetric(vertical: 4),
                                              child: Row(
                                                children: [
                                                  Container(
                                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                    decoration: BoxDecoration(
                                                      color: Colors.indigo.withValues(alpha: 0.16),
                                                      borderRadius: BorderRadius.circular(6),
                                                    ),
                                                    child: Text('Hop ${link.hop}', style: const TextStyle(fontSize: 10)),
                                                  ),
                                                  const SizedBox(width: 8),
                                                  Expanded(
                                                    child: Text(
                                                      '$arrow ${link.predicate}: ${link.entity.label} (${link.entity.category})',
                                                      style: const TextStyle(fontSize: 12.5),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            );
                                          }).toList(),
                                        ),
                                      ),
                                  ],
                                ),
                              );
                            },
                          ),
          ),
        ],
      ),
    );
  }

  Widget _kpiTile(String label, String value, Color accent) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(12),
          color: accent.withValues(alpha: 0.1),
          border: Border.all(color: accent.withValues(alpha: 0.3)),
        ),
        child: Column(
          children: [
            Text(value, style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: accent)),
            Text(label, style: const TextStyle(fontSize: 11)),
          ],
        ),
      ),
    );
  }
}
