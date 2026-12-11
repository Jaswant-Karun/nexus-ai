import 'package:flutter/material.dart';
import '../../models/report.dart';
import '../../services/report_service.dart';
import 'report_details.dart';

class ReportListScreen extends StatefulWidget {
  final String? projectId;

  const ReportListScreen({super.key, this.projectId});

  @override
  State<ReportListScreen> createState() => _ReportListScreenState();
}

class _ReportListScreenState extends State<ReportListScreen> {
  List<ReportSummaryModel> _reports = const [];
  bool _loading = true;
  bool _creating = false;
  String? _error;
  String _search = '';
  String _status = 'ALL';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await ReportService.instance.listReports(
        query: _search,
        status: _status == 'ALL' ? null : _status,
        projectId: widget.projectId,
        archived: _status == 'ARCHIVED',
      );
      if (!mounted) return;
      setState(() {
        _reports = list;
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

  Future<void> _createReportDialog() async {
    final titleCtrl = TextEditingController();
    final promptCtrl = TextEditingController(
      text: 'Summarize project progress, workflow telemetry, and recommendations.',
    );
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Generate Intelligence Report'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: titleCtrl,
              decoration: const InputDecoration(labelText: 'Title', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: promptCtrl,
              maxLines: 3,
              decoration: const InputDecoration(labelText: 'Instructions', border: OutlineInputBorder()),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Generate')),
        ],
      ),
    );
    if (confirmed == true && titleCtrl.text.trim().isNotEmpty && mounted) {
      setState(() => _creating = true);
      try {
        final created = await ReportService.instance.createReport(
          title: titleCtrl.text.trim(),
          projectId: widget.projectId,
          prompt: promptCtrl.text.trim(),
        );
        if (!mounted) return;
        setState(() => _creating = false);
        await Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => ReportDetailsScreen(reportId: created.id)),
        );
        _load();
      } catch (e) {
        if (!mounted) return;
        setState(() {
          _error = e.toString();
          _creating = false;
        });
      }
    }
    titleCtrl.dispose();
    promptCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Intelligence Reports'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _creating ? null : _createReportDialog,
        icon: const Icon(Icons.auto_awesome_rounded),
        label: Text(_creating ? 'Generating...' : 'New Report'),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 6),
            child: TextField(
              onChanged: (v) {
                _search = v;
                _load();
              },
              decoration: InputDecoration(
                hintText: 'Search reports...',
                prefixIcon: const Icon(Icons.search_rounded, size: 19),
                isDense: true,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              ),
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Row(
              children: ['ALL', 'PUBLISHED', 'DRAFT', 'VERIFIED', 'ARCHIVED'].map((st) {
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(st, style: const TextStyle(fontSize: 11.5)),
                    selected: _status == st,
                    onSelected: (_) {
                      setState(() => _status = st);
                      _load();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _loading && _reports.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(_error!, textAlign: TextAlign.center),
                            const SizedBox(height: 12),
                            FilledButton(onPressed: _load, child: const Text('Retry')),
                          ],
                        ),
                      )
                    : _reports.isEmpty
                        ? const Center(
                            child: Text('No persisted reports yet.', style: TextStyle(color: Colors.grey)),
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.builder(
                              padding: const EdgeInsets.fromLTRB(16, 8, 16, 90),
                              itemCount: _reports.length,
                              itemBuilder: (_, idx) {
                                final r = _reports[idx];
                                return Card(
                                  margin: const EdgeInsets.only(bottom: 10),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                    side: BorderSide(color: Theme.of(context).dividerColor),
                                  ),
                                  child: ListTile(
                                    onTap: () {
                                      Navigator.of(context)
                                          .push(
                                            MaterialPageRoute<void>(
                                              builder: (_) => ReportDetailsScreen(reportId: r.id),
                                            ),
                                          )
                                          .then((_) => _load());
                                    },
                                    title: Text(
                                      r.title,
                                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                                    ),
                                    subtitle: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        if (r.summary.isNotEmpty)
                                          Text(
                                            r.summary,
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(fontSize: 12),
                                          ),
                                        const SizedBox(height: 4),
                                        Text(
                                          '${r.status} · v${r.version} · ${r.type}',
                                          style: const TextStyle(fontSize: 11, color: Colors.grey),
                                        ),
                                      ],
                                    ),
                                    trailing: const Icon(Icons.chevron_right_rounded),
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}
