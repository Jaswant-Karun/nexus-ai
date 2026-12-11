import 'package:flutter/material.dart';
import '../../models/project.dart';
import '../../services/project_service.dart';
import '../../services/report_service.dart';
import '../reports/report_details.dart';
import 'edit_project.dart';
import 'project_members.dart';

class ProjectDetailsScreen extends StatefulWidget {
  final String? projectId;

  const ProjectDetailsScreen({super.key, this.projectId});

  @override
  State<ProjectDetailsScreen> createState() => _ProjectDetailsScreenState();
}

class _ProjectDetailsScreenState extends State<ProjectDetailsScreen> {
  ProjectDetailModel? _project;
  bool _loading = true;
  bool _busy = false;
  String? _error;
  int _tab = 0; // 0=Tasks, 1=Assets & Workflows, 2=Reports & Memory, 3=Activity
  final TextEditingController _taskCtrl = TextEditingController();
  final TextEditingController _memCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _taskCtrl.dispose();
    _memCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      String? targetId = widget.projectId;
      if (targetId == null || targetId.isEmpty) {
        final list = await ProjectService.instance.listProjects();
        targetId = list.isNotEmpty ? list.first.id : null;
      }
      if (targetId == null) {
        if (!mounted) return;
        setState(() {
          _project = null;
          _loading = false;
        });
        return;
      }
      final detail = await ProjectService.instance.getProject(targetId);
      if (!mounted) return;
      setState(() {
        _project = detail;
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

  Future<void> _addTask() async {
    final p = _project;
    final title = _taskCtrl.text.trim();
    if (p == null || title.isEmpty) return;
    setState(() => _busy = true);
    try {
      await ProjectService.instance.createTask(p.id, title: title);
      _taskCtrl.clear();
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cycleTask(ProjectTaskModel t) async {
    final p = _project;
    if (p == null) return;
    const order = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
    final next = order[(order.indexOf(t.status) + 1) % order.length];
    await ProjectService.instance.updateTaskStatus(p.id, t.id, next);
    await _load();
  }

  Future<void> _generateReport() async {
    final p = _project;
    if (p == null) return;
    setState(() => _busy = true);
    try {
      final rep = await ReportService.instance.createReport(
        title: '${p.name} Status Report',
        type: 'Project Audit',
        projectId: p.id,
        prompt: 'Synthesize progress, tasks, workflows, and risks for ${p.name}.',
      );
      if (!mounted) return;
      setState(() => _busy = false);
      await Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => ReportDetailsScreen(reportId: rep.id)),
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _busy = false;
      });
    }
  }

  Future<void> _deleteProject() async {
    final p = _project;
    if (p == null) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Project'),
        content: Text('Permanently delete "${p.name}" and its tasks?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Delete')),
        ],
      ),
    );
    if (ok != true) return;
    await ProjectService.instance.deleteProject(p.id);
    if (!mounted) return;
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final p = _project;
    final canEdit = p != null && (p.myRole == 'OWNER' || p.myRole == 'EDITOR');

    return Scaffold(
      appBar: AppBar(
        title: Text(p?.name ?? 'Project Workspace'),
        actions: [
          if (p != null)
            IconButton(
              tooltip: 'Team Members',
              onPressed: () {
                Navigator.of(context)
                    .push(MaterialPageRoute<void>(builder: (_) => ProjectMembersScreen(project: p)))
                    .then((_) => _load());
              },
              icon: const Icon(Icons.group_outlined),
            ),
          if (p != null && canEdit)
            IconButton(
              tooltip: 'Edit Project',
              onPressed: () {
                Navigator.of(context)
                    .push<bool>(MaterialPageRoute(builder: (_) => EditProjectScreen(project: p)))
                    .then((updated) {
                  if (updated == true) _load();
                });
              },
              icon: const Icon(Icons.edit_outlined),
            ),
          if (p != null && p.myRole == 'OWNER')
            IconButton(
              tooltip: 'Delete Project',
              onPressed: _deleteProject,
              icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
            ),
        ],
      ),
      body: _loading && p == null
          ? const Center(child: CircularProgressIndicator())
          : p == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error ?? 'No project workspace found.', textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton(onPressed: _load, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      if (_error != null) ...[
                        Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                        const SizedBox(height: 8),
                      ],
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(18),
                          gradient: const LinearGradient(
                            colors: [Color(0xff2457c5), Color(0xff4389ed)],
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              p.name,
                              style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800),
                            ),
                            if (p.description.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Text(p.description, style: const TextStyle(color: Color(0xffdfe8ff), fontSize: 12.5)),
                            ],
                            const SizedBox(height: 12),
                            LinearProgressIndicator(
                              value: p.progress.clamp(0, 100) / 100.0,
                              minHeight: 7,
                              borderRadius: BorderRadius.circular(8),
                              backgroundColor: Colors.white24,
                              color: const Color(0xff10b981),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              '${p.status} · ${p.progress}% · Role: ${p.myRole}',
                              style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w600),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: SegmentedButton<int>(
                          segments: const [
                            ButtonSegment(value: 0, label: Text('Tasks')),
                            ButtonSegment(value: 1, label: Text('Assets')),
                            ButtonSegment(value: 2, label: Text('Reports & Mem')),
                            ButtonSegment(value: 3, label: Text('Activity')),
                          ],
                          selected: {_tab},
                          onSelectionChanged: (s) => setState(() => _tab = s.first),
                        ),
                      ),
                      const SizedBox(height: 14),
                      if (_tab == 0) ...[
                        if (canEdit)
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _taskCtrl,
                                  decoration: const InputDecoration(
                                    hintText: 'Add new task...',
                                    isDense: true,
                                    border: OutlineInputBorder(),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              FilledButton(
                                onPressed: _busy ? null : _addTask,
                                child: const Text('Add'),
                              ),
                            ],
                          ),
                        const SizedBox(height: 10),
                        if (p.tasks.isEmpty)
                          const Text('No tasks yet.', style: TextStyle(color: Colors.grey))
                        else
                          for (final t in p.tasks)
                            Card(
                              margin: const EdgeInsets.only(bottom: 8),
                              child: ListTile(
                                onTap: canEdit ? () => _cycleTask(t) : null,
                                leading: Icon(
                                  t.status == 'DONE' ? Icons.check_circle : Icons.radio_button_unchecked,
                                  color: t.status == 'DONE' ? const Color(0xff10b981) : null,
                                ),
                                title: Text(t.title, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                                subtitle: Text('${t.status} · ${t.priority}', style: const TextStyle(fontSize: 11.5)),
                                trailing: canEdit
                                    ? IconButton(
                                        icon: const Icon(Icons.delete_outline, size: 18),
                                        onPressed: () async {
                                          await ProjectService.instance.deleteTask(p.id, t.id);
                                          await _load();
                                        },
                                      )
                                    : null,
                              ),
                            ),
                      ] else if (_tab == 1) ...[
                        Text('Conversations (${p.conversations.length})', style: const TextStyle(fontWeight: FontWeight.w700)),
                        for (final c in p.conversations)
                          ListTile(dense: true, title: Text((c['title'] ?? '').toString())),
                        const SizedBox(height: 8),
                        Text('Documents (${p.documents.length})', style: const TextStyle(fontWeight: FontWeight.w700)),
                        for (final d in p.documents)
                          ListTile(dense: true, title: Text((d['title'] ?? '').toString())),
                        const SizedBox(height: 8),
                        Text('Workflows (${p.workflows.length})', style: const TextStyle(fontWeight: FontWeight.w700)),
                        for (final w in p.workflows)
                          ListTile(dense: true, title: Text((w['name'] ?? '').toString())),
                      ] else if (_tab == 2) ...[
                        if (canEdit)
                          FilledButton.icon(
                            onPressed: _busy ? null : _generateReport,
                            icon: const Icon(Icons.auto_awesome_rounded),
                            label: Text(_busy ? 'Generating...' : 'Generate Project Report'),
                          ),
                        const SizedBox(height: 10),
                        Text('Reports (${p.reports.length})', style: const TextStyle(fontWeight: FontWeight.w700)),
                        for (final r in p.reports)
                          Card(
                            margin: const EdgeInsets.only(bottom: 8),
                            child: ListTile(
                              title: Text((r['title'] ?? '').toString(), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                              subtitle: Text('v${r['version'] ?? 1} · ${r['status'] ?? ''}', style: const TextStyle(fontSize: 11.5)),
                              trailing: const Icon(Icons.chevron_right_rounded),
                              onTap: () {
                                Navigator.of(context).push(
                                  MaterialPageRoute<void>(
                                    builder: (_) => ReportDetailsScreen(reportId: (r['id'] ?? '').toString()),
                                  ),
                                );
                              },
                            ),
                          ),
                        const SizedBox(height: 12),
                        Text('Project Memory (${p.memories.length})', style: const TextStyle(fontWeight: FontWeight.w700)),
                        if (canEdit) ...[
                          const SizedBox(height: 6),
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _memCtrl,
                                  decoration: const InputDecoration(
                                    hintText: 'Add project memory note...',
                                    isDense: true,
                                    border: OutlineInputBorder(),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              OutlinedButton(
                                onPressed: () async {
                                  final txt = _memCtrl.text.trim();
                                  if (txt.isEmpty) return;
                                  await ProjectService.instance.addProjectMemory(p.id, 'mobile_note', txt);
                                  _memCtrl.clear();
                                  await _load();
                                },
                                child: const Text('Save'),
                              ),
                            ],
                          ),
                        ],
                        for (final m in p.memories)
                          ListTile(
                            dense: true,
                            title: Text((m['key'] ?? 'memory').toString(), style: const TextStyle(fontWeight: FontWeight.w600)),
                            subtitle: Text((m['content'] ?? '').toString()),
                          ),
                      ] else ...[
                        for (final a in p.activities)
                          Card(
                            margin: const EdgeInsets.only(bottom: 8),
                            child: ListTile(
                              title: Text(a.summary, style: const TextStyle(fontSize: 12.5)),
                              subtitle: Text('${a.actorName} · ${a.action}', style: const TextStyle(fontSize: 11)),
                            ),
                          ),
                      ],
                    ],
                  ),
                ),
    );
  }
}
