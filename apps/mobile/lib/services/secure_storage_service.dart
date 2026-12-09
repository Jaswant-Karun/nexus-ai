import 'dart:io' show Platform;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Encrypted device credential storage backed by Android Keystore AES/GCM
/// via platform MethodChannel, with SharedPreferences fallback for web/desktop.
class SecureStorageService {
  SecureStorageService._();
  static final SecureStorageService instance = SecureStorageService._();

  static const MethodChannel _channel = MethodChannel('com.nexus.ai/secure_storage');
  static const String _fallbackPrefix = 'nexus_sec_';

  bool get _useAndroidKeystore => !kIsWeb && Platform.isAndroid;

  Future<void> write(String key, String value) async {
    if (_useAndroidKeystore) {
      try {
        await _channel.invokeMethod<bool>('write', {'key': key, 'value': value});
        return;
      } on MissingPluginException {
        // Fallback during widget tests where platform channel isn't mounted
      }
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('$_fallbackPrefix$key', value);
  }

  Future<String?> read(String key) async {
    if (_useAndroidKeystore) {
      try {
        return await _channel.invokeMethod<String>('read', {'key': key});
      } on MissingPluginException {
        // Fallback during widget tests
      }
    }
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('$_fallbackPrefix$key');
  }

  Future<void> delete(String key) async {
    if (_useAndroidKeystore) {
      try {
        await _channel.invokeMethod<bool>('delete', {'key': key});
        return;
      } on MissingPluginException {
        // Fallback during widget tests
      }
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('$_fallbackPrefix$key');
  }

  Future<void> clear() async {
    if (_useAndroidKeystore) {
      try {
        await _channel.invokeMethod<bool>('clear');
        return;
      } on MissingPluginException {
        // Fallback during widget tests
      }
    }
    final prefs = await SharedPreferences.getInstance();
    for (final key in prefs.getKeys().where((k) => k.startsWith(_fallbackPrefix))) {
      await prefs.remove(key);
    }
  }
}
