import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../models/report.dart';
import '../../services/report_service.dart';

class ReportShareScreen extends StatefulWidget {
  final ReportDetailModel report;

  const ReportShareScreen({super.key, required this.report});

  @override
  State<ReportShareScreen> createState() => _ReportShareScreenState();
}

class _ReportShareScreenState extends State<ReportShareScreen> {
  final _emailCtrl = TextEditingController();
  String _accessLevel = 'VIEW';
  late List<ReportShareModel> _shares;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _shares = List.of(widget.report.shares);
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    super.dispose();
  }

  Future<void> _reload() async {
    final fresh = await ReportService.instance.getReport(widget.report.id);
    if (!mounted) return;
    setState(() => _shares = fresh.shares);
  }

  Future<void> _shareUser() async {
    final email = _emailCtrl.text.trim();
    if (email.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ReportService.instance.createShare(
        widget.report.id,
        email: email,
        accessLevel: _accessLevel,
      );
      _emailCtrl.clear();
      await _reload();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _generateLink() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ReportService.instance.createShare(widget.report.id, isPublicLink: true);
      await _reload();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Share & Access Control')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_error != null) ...[
            Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
            const SizedBox(height: 8),
          ],
          TextField(
            controller: _emailCtrl,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(
              labelText: 'User Email',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<String>(
                  initialValue: _accessLevel,
                  decoration: const InputDecoration(labelText: 'Access Level', isDense: true, border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'VIEW', child: Text('VIEW ONLY')),
                    DropdownMenuItem(value: 'EDIT', child: Text('CAN EDIT')),
                  ],
                  onChanged: (v) {
                    if (v != null) setState(() => _accessLevel = v);
                  },
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(onPressed: _busy ? null : _shareUser, child: const Text('Share')),
            ],
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _busy ? null : _generateLink,
            icon: const Icon(Icons.link_rounded),
            label: const Text('Generate Expiring Read-Only Link'),
          ),
          const SizedBox(height: 18),
          const Text('Active Shares', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          for (final s in _shares)
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                title: Text(
                  s.isPublicLink ? '/reports/shared/${s.shareToken}' : (s.sharedWithEmail ?? 'Shared user'),
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                ),
                subtitle: Text('Access: ${s.accessLevel}', style: const TextStyle(fontSize: 11.5)),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (s.shareToken != null)
                      IconButton(
                        icon: const Icon(Icons.copy, size: 18),
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: '/reports/shared/${s.shareToken}'));
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Share path copied')),
                          );
                        },
                      ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, color: Colors.redAccent),
                      onPressed: () async {
                        await ReportService.instance.revokeShare(widget.report.id, s.id);
                        await _reload();
                      },
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
