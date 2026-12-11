import 'package:flutter/material.dart';
import '../../models/project.dart';
import '../../services/project_service.dart';

class ProjectMembersScreen extends StatefulWidget {
  final ProjectDetailModel project;

  const ProjectMembersScreen({super.key, required this.project});

  @override
  State<ProjectMembersScreen> createState() => _ProjectMembersScreenState();
}

class _ProjectMembersScreenState extends State<ProjectMembersScreen> {
  final _emailCtrl = TextEditingController();
  String _role = 'EDITOR';
  late ProjectDetailModel _project;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _project = widget.project;
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    super.dispose();
  }

  Future<void> _reload() async {
    final fresh = await ProjectService.instance.getProject(_project.id);
    if (!mounted) return;
    setState(() => _project = fresh);
  }

  Future<void> _add() async {
    final email = _emailCtrl.text.trim();
    if (email.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ProjectService.instance.addMember(_project.id, email, _role);
      _emailCtrl.clear();
      await _reload();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isOwner = _project.myRole == 'OWNER';
    return Scaffold(
      appBar: AppBar(title: Text('Members · ${_project.name}')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_error != null) ...[
            Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
            const SizedBox(height: 10),
          ],
          if (isOwner) ...[
            TextField(
              controller: _emailCtrl,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(
                labelText: 'Organization User Email',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: _role,
                    decoration: const InputDecoration(labelText: 'Role', isDense: true, border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 'EDITOR', child: Text('EDITOR')),
                      DropdownMenuItem(value: 'VIEWER', child: Text('VIEWER')),
                      DropdownMenuItem(value: 'OWNER', child: Text('OWNER')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _role = v);
                    },
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(onPressed: _busy ? null : _add, child: const Text('Assign')),
              ],
            ),
            const SizedBox(height: 16),
          ],
          for (final m in _project.members)
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                leading: const Icon(Icons.person_outline_rounded),
                title: Text(m.name, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                subtitle: Text('${m.email} · ${m.role}', style: const TextStyle(fontSize: 12)),
                trailing: isOwner && m.userId != _project.ownerId
                    ? IconButton(
                        icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
                        onPressed: () async {
                          await ProjectService.instance.removeMember(_project.id, m.userId);
                          await _reload();
                        },
                      )
                    : null,
              ),
            ),
        ],
      ),
    );
  }
}
