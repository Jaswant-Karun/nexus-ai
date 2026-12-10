import 'package:flutter/material.dart';
import '../../services/memory_service.dart';
import '../../theme/app_theme.dart';

class MemoryScreen extends StatefulWidget {
  const MemoryScreen({super.key});

  @override
  State<MemoryScreen> createState() => _MemoryScreenState();
}

class _MemoryScreenState extends State<MemoryScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;
  final _searchCtrl = TextEditingController();
  final _newContentCtrl = TextEditingController();

  List<MobileMemoryItem> _memories = [];
  List<MobileProjectSummary> _projects = [];
  MobileMemoryPolicy? _policy;
  String _selectedScope = 'all';
  String _selectedProjectId = '';
  bool _loading = true;
  String? _error;
  bool _saving = false;

  static const _scopes = ['all', 'long_term', 'project', 'conversation', 'working', 'agent'];

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    _loadAll();
  }

  @override
  void dispose() {
    _tabController.dispose();
    _searchCtrl.dispose();
    _newContentCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        MemoryService.instance.listMemories(
          scope: _selectedScope,
          projectId: _selectedProjectId.isEmpty ? null : _selectedProjectId,
        ),
        MemoryService.instance.listProjects(),
      ]);
      if (!mounted) return;
      final memData = results[0] as ({List<MobileMemoryItem> items, MobileMemoryPolicy? policy});
      final projData = results[1] as List<MobileProjectSummary>;
      setState(() {
        _memories = memData.items;
        _policy = memData.policy;
        _projects = projData;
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

  Future<void> _runSemanticSearch() async {
    final q = _searchCtrl.text.trim();
    if (q.length < 2) {
      await _loadAll();
      return;
    }
    setState(() => _loading = true);
    try {
      final hits = await MemoryService.instance.searchMemories(
        q,
        projectId: _selectedProjectId.isEmpty ? null : _selectedProjectId,
      );
      if (!mounted) return;
      setState(() {
        _memories = hits;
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

  Future<void> _showCreateDialog() async {
    String createScope = _selectedProjectId.isNotEmpty ? 'project' : 'long_term';
    String createProjectId = _selectedProjectId;
    _newContentCtrl.clear();

    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => Padding(
          padding: EdgeInsets.only(
            left: 16,
            right: 16,
            top: 16,
            bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Store Persistent Memory', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
              const SizedBox(height: 12),
              TextField(
                controller: _newContentCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Memory content',
                  hintText: 'Preference, project constraint, or fact...',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: createScope,
                decoration: const InputDecoration(labelText: 'Scope', border: OutlineInputBorder(), isDense: true),
                items: const [
                  DropdownMenuItem(value: 'long_term', child: Text('Long-Term')),
                  DropdownMenuItem(value: 'project', child: Text('Project')),
                  DropdownMenuItem(value: 'working', child: Text('Working (TTL)')),
                  DropdownMenuItem(value: 'conversation', child: Text('Conversation')),
                  DropdownMenuItem(value: 'agent', child: Text('Agent Context')),
                ],
                onChanged: (v) {
                  if (v != null) setSheetState(() => createScope = v);
                },
              ),
              if (_projects.isNotEmpty) ...[
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: createProjectId,
                  decoration: const InputDecoration(labelText: 'Project (Optional)', border: OutlineInputBorder(), isDense: true),
                  items: [
                    const DropdownMenuItem(value: '', child: Text('Personal Workspace')),
                    ..._projects.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))),
                  ],
                  onChanged: (v) => setSheetState(() => createProjectId = v ?? ''),
                ),
              ],
              const SizedBox(height: 14),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Save Memory'),
              ),
            ],
          ),
        ),
      ),
    );

    if (created == true && _newContentCtrl.text.trim().isNotEmpty) {
      setState(() => _saving = true);
      try {
        await MemoryService.instance.createMemory(
          content: _newContentCtrl.text.trim(),
          scope: createScope,
          projectId: createProjectId.isEmpty ? null : createProjectId,
        );
        await _loadAll();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Error: $e')));
        }
      } finally {
        if (mounted) setState(() => _saving = false);
      }
    }
  }

  Future<void> _updatePolicy({
    bool? memoryEnabled,
    bool? autoApproveLongTerm,
    bool? semanticSearchEnabled,
  }) async {
    setState(() => _saving = true);
    try {
      final updated = await MemoryService.instance.updatePolicy(
        memoryEnabled: memoryEnabled,
        autoApproveLongTerm: autoApproveLongTerm,
        semanticSearchEnabled: semanticSearchEnabled,
      );
      if (mounted) setState(() => _policy = updated);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Policy update failed: $e')));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('AI Memory & Policies', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(onPressed: _loadAll, icon: const Icon(Icons.refresh_rounded)),
        ],
        bottom: TabBar(
          controller: _tabController,
          labelColor: AppTheme.primaryLight,
          indicatorColor: AppTheme.primaryLight,
          tabs: const [
            Tab(icon: Icon(Icons.memory_rounded), text: 'Memories'),
            Tab(icon: Icon(Icons.tune_rounded), text: 'Settings & TTL'),
          ],
        ),
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _saving ? null : _showCreateDialog,
        icon: const Icon(Icons.add),
        label: const Text('Add Memory'),
      ),
      body: TabBarView(
        controller: _tabController,
        children: [
          _buildMemoriesTab(),
          _buildPolicyTab(),
        ],
      ),
    );
  }

  Widget _buildMemoriesTab() {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 6),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchCtrl,
                  onSubmitted: (_) => _runSemanticSearch(),
                  decoration: const InputDecoration(
                    hintText: 'Semantic recall...',
                    prefixIcon: Icon(Icons.search),
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: _runSemanticSearch,
                child: const Text('Find'),
              ),
            ],
          ),
        ),
        if (_projects.isNotEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            child: DropdownButtonFormField<String>(
              initialValue: _selectedProjectId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Project Workspace Filter',
                border: OutlineInputBorder(),
                isDense: true,
              ),
              items: [
                const DropdownMenuItem(value: '', child: Text('All Personal & Accessible Projects')),
                ..._projects.map((p) => DropdownMenuItem(value: p.id, child: Text('${p.name} (${p.role})'))),
              ],
              onChanged: (val) {
                setState(() => _selectedProjectId = val ?? '');
                _loadAll();
              },
            ),
          ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(
            children: _scopes.map((s) {
              final selected = s == _selectedScope;
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(s.replaceAll('_', '-')),
                  selected: selected,
                  onSelected: (_) {
                    setState(() => _selectedScope = s);
                    _loadAll();
                  },
                ),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.redAccent)),
                            const SizedBox(height: 10),
                            OutlinedButton(onPressed: _loadAll, child: const Text('Retry')),
                          ],
                        ),
                      ),
                    )
                  : _memories.isEmpty
                      ? const Center(
                          child: Padding(
                            padding: EdgeInsets.all(24),
                            child: Text('No persistent memories stored for this scope yet.', textAlign: TextAlign.center),
                          ),
                        )
                      : ListView.builder(
                          padding: const EdgeInsets.fromLTRB(12, 4, 12, 84),
                          itemCount: _memories.length,
                          itemBuilder: (_, idx) {
                            final m = _memories[idx];
                            return Card(
                              margin: const EdgeInsets.only(bottom: 10),
                              child: Padding(
                                padding: const EdgeInsets.all(12),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 4,
                                      children: [
                                        Chip(
                                          label: Text(m.scope.toUpperCase(), style: const TextStyle(fontSize: 10)),
                                          visualDensity: VisualDensity.compact,
                                        ),
                                        Chip(
                                          label: Text('Imp ${m.importance}/10', style: const TextStyle(fontSize: 10)),
                                          visualDensity: VisualDensity.compact,
                                        ),
                                        if (!m.approved)
                                          const Chip(
                                            label: Text('PENDING APPROVAL', style: TextStyle(fontSize: 10, color: Colors.amber)),
                                            visualDensity: VisualDensity.compact,
                                          ),
                                        if (m.projectName != null)
                                          Chip(
                                            label: Text(m.projectName!, style: const TextStyle(fontSize: 10)),
                                            visualDensity: VisualDensity.compact,
                                          ),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Text(m.content, style: const TextStyle(fontSize: 13.5, height: 1.4)),
                                    const SizedBox(height: 8),
                                    Wrap(
                                      spacing: 8,
                                      children: [
                                        if (!m.approved)
                                          OutlinedButton.icon(
                                            icon: const Icon(Icons.check, size: 15),
                                            label: const Text('Approve'),
                                            onPressed: () async {
                                              await MemoryService.instance.updateMemory(m.id, approved: true);
                                              _loadAll();
                                            },
                                          ),
                                        OutlinedButton.icon(
                                          icon: Icon(m.enabled ? Icons.pause_circle_outline : Icons.play_circle_outline, size: 15),
                                          label: Text(m.enabled ? 'Disable' : 'Enable'),
                                          onPressed: () async {
                                            await MemoryService.instance.updateMemory(m.id, enabled: !m.enabled);
                                            _loadAll();
                                          },
                                        ),
                                        TextButton.icon(
                                          icon: const Icon(Icons.delete_outline, size: 16, color: Colors.redAccent),
                                          label: const Text('Delete', style: TextStyle(color: Colors.redAccent)),
                                          onPressed: () async {
                                            await MemoryService.instance.deleteMemory(m.id);
                                            _loadAll();
                                          },
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
        ),
      ],
    );
  }

  Widget _buildPolicyTab() {
    if (_policy == null) {
      return _loading
          ? const Center(child: CircularProgressIndicator())
          : Center(child: OutlinedButton(onPressed: _loadAll, child: const Text('Load Settings')));
    }
    final p = _policy!;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        SwitchListTile(
          title: const Text('Enable Persistent Memory'),
          subtitle: const Text('Disable to prevent recording or recalling memories across chat and agents.'),
          value: p.memoryEnabled,
          onChanged: _saving ? null : (v) => _updatePolicy(memoryEnabled: v),
        ),
        SwitchListTile(
          title: const Text('Auto-Approve Long-Term Facts'),
          subtitle: const Text('Require explicit manual approval when disabled.'),
          value: p.autoApproveLongTerm,
          onChanged: _saving ? null : (v) => _updatePolicy(autoApproveLongTerm: v),
        ),
        SwitchListTile(
          title: const Text('Qdrant Semantic Vector Recall'),
          subtitle: const Text('Blend semantic embeddings with PostgreSQL memory filtering.'),
          value: p.semanticSearchEnabled,
          onChanged: _saving ? null : (v) => _updatePolicy(semanticSearchEnabled: v),
        ),
        const Divider(height: 28),
        ListTile(
          leading: const Icon(Icons.timer_outlined),
          title: const Text('Working Memory TTL'),
          trailing: Text('${p.workingTtlHours} hours', style: const TextStyle(fontWeight: FontWeight.bold)),
        ),
        ListTile(
          leading: const Icon(Icons.history_toggle_off),
          title: const Text('Session & Conversation TTL'),
          trailing: Text('${p.shortTermTtlHours} hours', style: const TextStyle(fontWeight: FontWeight.bold)),
        ),
        ListTile(
          leading: const Icon(Icons.shield_outlined),
          title: const Text('Long-Term Retention'),
          trailing: Text('${p.longTermRetentionDays} days', style: const TextStyle(fontWeight: FontWeight.bold)),
        ),
      ],
    );
  }
}
