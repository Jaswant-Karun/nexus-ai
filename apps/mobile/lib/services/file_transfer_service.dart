import 'dart:convert';
import 'dart:io' show Directory, File, Platform;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';

class SavedFileResult {
  final bool saved;
  final String? location;
  final String message;

  const SavedFileResult({
    required this.saved,
    this.location,
    required this.message,
  });
}

class FileTransferService {
  FileTransferService._();
  static final FileTransferService instance = FileTransferService._();

  static const MethodChannel _channel = MethodChannel('com.nexus.ai/file_transfer');

  String mimeTypeForExtension(String ext) {
    switch (ext.toLowerCase()) {
      case 'pdf':
        return 'application/pdf';
      case 'json':
        return 'application/json';
      case 'md':
      case 'markdown':
        return 'text/markdown';
      case 'csv':
        return 'text/csv';
      default:
        return 'text/plain';
    }
  }

  /// Saves bytes to Android Downloads / desktop Downloads folder or opens platform share sheet.
  Future<SavedFileResult> saveExportFile({
    required String filename,
    required List<int> bytes,
    String? mimeType,
    bool openShareSheet = false,
  }) async {
    final ext = filename.contains('.') ? filename.split('.').last : 'txt';
    final resolvedMime = mimeType ?? mimeTypeForExtension(ext);

    if (kIsWeb) {
      return SavedFileResult(
        saved: false,
        message: 'Generated ${bytes.length} bytes ($filename). Use clipboard copy on Web preview.',
      );
    }

    if (Platform.isAndroid) {
      try {
        final res = await _channel.invokeMapMethod<String, dynamic>('saveFile', {
          'filename': filename,
          'mimeType': resolvedMime,
          'bytes': Uint8List.fromList(bytes),
          'share': openShareSheet,
        });
        if (res != null && res['saved'] == true) {
          final loc = res['location']?.toString();
          return SavedFileResult(
            saved: true,
            location: loc,
            message: openShareSheet
                ? 'Saved & opened share chooser for $filename'
                : 'Saved to Downloads${loc != null ? ' ($loc)' : ''}',
          );
        }
      } on MissingPluginException {
        // Fallback to local temp directory below
      } catch (e) {
        return SavedFileResult(saved: false, message: 'Failed to save on Android: $e');
      }
    }

    try {
      final home = Platform.environment['USERPROFILE'] ?? Platform.environment['HOME'];
      final downloadsDir = home != null ? Directory('$home${Platform.pathSeparator}Downloads') : null;
      final targetDir = (downloadsDir != null && await downloadsDir.exists())
          ? downloadsDir
          : Directory.systemTemp;
      final safeName = filename.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
      final file = File('${targetDir.path}${Platform.pathSeparator}$safeName');
      await file.writeAsBytes(bytes, flush: true);
      return SavedFileResult(
        saved: true,
        location: file.path,
        message: 'Saved to ${file.path}',
      );
    } catch (e) {
      return SavedFileResult(saved: false, message: 'Unable to write file: $e');
    }
  }

  Future<SavedFileResult> saveTextExport({
    required String filename,
    required String content,
    bool openShareSheet = false,
  }) {
    return saveExportFile(
      filename: filename,
      bytes: utf8.encode(content),
      openShareSheet: openShareSheet,
    );
  }
}
