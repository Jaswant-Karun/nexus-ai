import 'package:flutter/material.dart';
import '../../models/report.dart';
import '../../services/report_service.dart';
import 'report_download.dart';
import 'report_share.dart';

class ReportDetailsScreen extends StatefulWidget {
  final String reportId;

  const ReportDetailsScreen({super.key, required this.reportId});

  @override
  State<ReportDetailsScreen> createState() => _ReportDetailsScreenState();
}

class _ReportDetailsScreenState extends State<ReportDetailsScreen> {
  ReportDetailModel? _report;
  bool _loading = true;
  bool _editing = false;
  bool _busy = false;
  String? _error;

  final _titleCtrl = TextEditingController();
  final _summaryCtrl = TextEditingController();
  final _markdownCtrl = TextEditingController();
  String _status = 'PUBLISHED';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _summaryCtrl.dispose();
    _markdownCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rep = await ReportService.instance.getReport(widget.reportId);
      if (!mounted) return;
      setState(() {
        _report = rep;
        _titleCtrl.text = rep.title;
        _summaryCtrl.text = rep.summary;
        _markdownCtrl.text = rep.contentMarkdown;
        _status = rep.status;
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

  Future<void> _saveEdit() async {
    final rep = _report;
    if (rep == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ReportService.instance.updateReport(
        rep.id,
        title: _titleCtrl.text.trim(),
        status: _status,
        summary: _summaryCtrl.text.trim(),
        contentMarkdown: _markdownCtrl.text,
        changelog: 'Edited on mobile client',
      );
      if (!mounted) return;
      setState(() {
        _editing = false;
        _busy = false;
      });
      await _load();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _busy = false;
      });
    }
  }

  Future<void> _restore(int version) async {
    final rep = _report;
    if (rep == null) return;
    setState(() => _busy = true);
    try {
      await ReportService.instance.restoreVersion(rep.id, version);
      await _load();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete() async {
    final rep = _report;
    if (rep == null) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Report'),
        content: Text('Delete "${rep.title}" permanently?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Delete')),
        ],
      ),
    );
    if (ok != true) return;
    await ReportService.instance.deleteReport(rep.id);
    if (!mounted) return;
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final rep = _report;
    final canEdit = rep != null && (rep.myAccessLevel == 'OWNER' || rep.myAccessLevel == 'EDIT');
    final isOwner = rep?.myAccessLevel == 'OWNER';

    return Scaffold(
      appBar: AppBar(
        title: Text(rep?.title ?? 'Report Reader'),
        actions: [
          if (rep != null)
            IconButton(
              tooltip: 'Export PDF/MD/JSON',
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => ReportDownloadScreen(report: rep)),
                );
              },
              icon: const Icon(Icons.download_rounded),
            ),
          if (rep != null && isOwner)
            IconButton(
              tooltip: 'Share & Access',
              onPressed: () {
                Navigator.of(context)
                    .push(MaterialPageRoute<void>(builder: (_) => ReportShareScreen(report: rep)))
                    .then((_) => _load());
              },
              icon: const Icon(Icons.share_rounded),
            ),
          if (rep != null && canEdit)
            IconButton(
              tooltip: _editing ? 'Cancel Edit' : 'Edit Report',
              onPressed: () => setState(() => _editing = !_editing),
              icon: Icon(_editing ? Icons.close_rounded : Icons.edit_outlined),
            ),
          if (rep != null && isOwner)
            IconButton(
              tooltip: 'Delete Report',
              onPressed: _delete,
              icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
            ),
        ],
      ),
      body: _loading && rep == null
          ? const Center(child: CircularProgressIndicator())
          : rep == null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error ?? 'Report unavailable', textAlign: TextAlign.center),
                      const SizedBox(height: 12),
                      FilledButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      if (_error != null) ...[
                        Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 12)),
                        const SizedBox(height: 10),
                      ],
                      if (_editing && canEdit) ...[
                        TextField(
                          controller: _titleCtrl,
                          decoration: const InputDecoration(labelText: 'Title', border: OutlineInputBorder()),
                        ),
                        const SizedBox(height: 10),
                        DropdownButtonFormField<String>(
                          initialValue: _status,
                          decoration: const InputDecoration(labelText: 'Status', border: OutlineInputBorder()),
                          items: const [
                            DropdownMenuItem(value: 'DRAFT', child: Text('DRAFT')),
                            DropdownMenuItem(value: 'PUBLISHED', child: Text('PUBLISHED')),
                            DropdownMenuItem(value: 'VERIFIED', child: Text('VERIFIED')),
                            DropdownMenuItem(value: 'ARCHIVED', child: Text('ARCHIVED')),
                          ],
                          onChanged: (v) {
                            if (v != null) setState(() => _status = v);
                          },
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _summaryCtrl,
                          maxLines: 3,
                          decoration: const InputDecoration(labelText: 'Summary', border: OutlineInputBorder()),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _markdownCtrl,
                          maxLines: 8,
                          style: const TextStyle(fontFamily: 'monospace', fontSize: 12),
                          decoration: const InputDecoration(labelText: 'Markdown Content', border: OutlineInputBorder()),
                        ),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: _busy ? null : _saveEdit,
                          child: Text(_busy ? 'Saving...' : 'Save v${rep.version + 1}'),
                        ),
                      ] else ...[
                        Text(
                          '${rep.type} · v${rep.version} · ${rep.status} · ${rep.author}',
                          style: const TextStyle(fontSize: 12, color: Colors.grey),
                        ),
                        const SizedBox(height: 10),
                        if (rep.summary.isNotEmpty)
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: Theme.of(context).cardColor,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: Theme.of(context).dividerColor),
                            ),
                            child: SelectableText(
                              rep.summary,
                              style: const TextStyle(fontSize: 13.5, height: 1.45),
                            ),
                          ),
                        const SizedBox(height: 12),
                        for (final sec in rep.sections)
                          Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            child: ExpansionTile(
                              initiallyExpanded: true,
                              title: Text(sec.heading, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                              childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                              children: [
                                if (sec.content.isNotEmpty)
                                  Align(
                                    alignment: Alignment.centerLeft,
                                    child: SelectableText(
                                      sec.content,
                                      style: const TextStyle(fontSize: 13, height: 1.45),
                                    ),
                                  ),
                                if (sec.metrics.isNotEmpty) ...[
                                  const SizedBox(height: 10),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: sec.metrics
                                        .map((m) => Chip(label: Text('${m.label}: ${m.value}', style: const TextStyle(fontSize: 11.5))))
                                        .toList(),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        if (rep.sections.isEmpty && rep.contentMarkdown.isNotEmpty)
                          SelectableText(rep.contentMarkdown, style: const TextStyle(fontSize: 13, height: 1.45)),
                        if (rep.versions.isNotEmpty) ...[
                          const SizedBox(height: 16),
                          const Text('Version History', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                          const SizedBox(height: 6),
                          for (final v in rep.versions)
                            Card(
                              child: ListTile(
                                dense: true,
                                title: Text('v${v.version} · ${v.title}'),
                                subtitle: Text(v.changelog ?? 'Saved revision', style: const TextStyle(fontSize: 11.5)),
                                trailing: v.version == rep.version
                                    ? const Chip(label: Text('Current', style: TextStyle(fontSize: 10)))
                                    : canEdit
                                        ? TextButton(onPressed: () => _restore(v.version), child: const Text('Restore'))
                                        : null,
                              ),
                            ),
                        ],
                      ],
                    ],
                  ),
                ),
    );
  }
}
