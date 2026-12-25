import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../models/report.dart';
import '../../services/file_transfer_service.dart';
import '../../services/report_service.dart';

class ReportDownloadScreen extends StatefulWidget {
  final ReportDetailModel report;

  const ReportDownloadScreen({super.key, required this.report});

  @override
  State<ReportDownloadScreen> createState() => _ReportDownloadScreenState();
}

class _ReportDownloadScreenState extends State<ReportDownloadScreen> {
  String _selectedFormat = 'pdf';
  bool _loading = false;
  bool _saving = false;
  Uint8List? _bytes;
  String? _preview;
  String? _savedPathMessage;
  String? _error;

  String _filenameFor(String format) {
    final safeTitle = widget.report.title
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '_')
        .replaceAll(RegExp(r'^_|_$'), '');
    final base = safeTitle.isEmpty ? 'nexus_report' : safeTitle;
    return '$base.$format';
  }

  Future<void> _fetchExport(String format) async {
    setState(() {
      _selectedFormat = format;
      _loading = true;
      _error = null;
      _savedPathMessage = null;
    });
    try {
      final bytes = await ReportService.instance.downloadExportBytes(widget.report.id, format: format);
      final previewText = format == 'pdf'
          ? 'PDF ready (${bytes.length} bytes, header="${ascii.decode(bytes.take(8).toList(), allowInvalid: true)}"). Use Save or Share below.'
          : utf8.decode(bytes, allowMalformed: true);
      if (!mounted) return;
      setState(() {
        _bytes = bytes;
        _preview = previewText;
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

  Future<void> _saveOrShare({required bool share}) async {
    final bytes = _bytes;
    if (bytes == null || _saving) return;
    setState(() => _saving = true);
    final res = await FileTransferService.instance.saveExportFile(
      filename: _filenameFor(_selectedFormat),
      bytes: bytes,
      openShareSheet: share,
    );
    if (!mounted) return;
    setState(() {
      _saving = false;
      _savedPathMessage = res.message;
    });
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(res.message)),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Export Report')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(widget.report.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              FilledButton.icon(
                onPressed: _loading ? null : () => _fetchExport('pdf'),
                icon: const Icon(Icons.picture_as_pdf_rounded, size: 18),
                label: const Text('Generate PDF'),
              ),
              OutlinedButton.icon(
                onPressed: _loading ? null : () => _fetchExport('md'),
                icon: const Icon(Icons.description_outlined, size: 18),
                label: const Text('Markdown'),
              ),
              OutlinedButton.icon(
                onPressed: _loading ? null : () => _fetchExport('json'),
                icon: const Icon(Icons.data_object_rounded, size: 18),
                label: const Text('JSON'),
              ),
            ],
          ),
          const SizedBox(height: 16),
          if (_loading) const Center(child: CircularProgressIndicator()),
          if (_error != null) Text(_error!, style: const TextStyle(color: Colors.redAccent)),
          if (_preview != null) ...[
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 8,
              runSpacing: 6,
              children: [
                Text('Format: ${_selectedFormat.toUpperCase()} (${_bytes?.length ?? 0} bytes)'),
                Wrap(
                  spacing: 8,
                  children: [
                    FilledButton.tonalIcon(
                      onPressed: _saving ? null : () => _saveOrShare(share: false),
                      icon: const Icon(Icons.download_rounded, size: 16),
                      label: const Text('Save File'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _saving ? null : () => _saveOrShare(share: true),
                      icon: const Icon(Icons.share_rounded, size: 16),
                      label: const Text('Share'),
                    ),
                    if (_selectedFormat != 'pdf')
                      TextButton.icon(
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: _preview!));
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Copied export to clipboard')),
                          );
                        },
                        icon: const Icon(Icons.copy, size: 16),
                        label: const Text('Copy'),
                      ),
                  ],
                ),
              ],
            ),
            if (_savedPathMessage != null) ...[
              const SizedBox(height: 8),
              Text(
                _savedPathMessage!,
                style: const TextStyle(fontSize: 12, color: Color(0xff10b981)),
              ),
            ],
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.black26,
                borderRadius: BorderRadius.circular(12),
              ),
              child: SelectableText(
                _preview!,
                style: const TextStyle(fontFamily: 'monospace', fontSize: 11.5),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
