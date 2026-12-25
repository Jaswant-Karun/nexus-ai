import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../theme/app_theme.dart';

class PreferencesService {
  PreferencesService._();
  static final PreferencesService instance = PreferencesService._();

  static const _keyOnboardingDone = 'nexus_onboarding_completed';
  static const _keyThemeMode = 'nexus_theme_mode';
  static const _keyDefaultModel = 'nexus_default_model';
  static const _keyUseMemory = 'nexus_pref_use_memory';
  static const _keyUseRetrieval = 'nexus_pref_use_retrieval';
  static const _keyNotifications = 'nexus_pref_notifications';
  static const _keyHardwareAccel = 'nexus_pref_hardware_accel';
  static const _keyArchetypeIndex = 'nexus_profile_archetype_idx';
  static const _keyCopilotName = 'nexus_profile_copilot_name';
  static const _keyCopilotTone = 'nexus_profile_copilot_tone';
  static const _keyProfileTitle = 'nexus_profile_title';
  static const _keyProfileBio = 'nexus_profile_bio';

  Future<bool> isOnboardingCompleted() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getBool(_keyOnboardingDone) ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<void> setOnboardingCompleted(bool completed) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_keyOnboardingDone, completed);
    } catch (_) {}
  }

  Future<void> loadThemeMode() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_keyThemeMode);
      if (saved == 'light') {
        themeNotifier.value = ThemeMode.light;
      } else if (saved == 'system') {
        themeNotifier.value = ThemeMode.system;
      } else {
        themeNotifier.value = ThemeMode.dark;
      }
    } catch (_) {}
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    themeNotifier.value = mode;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_keyThemeMode, mode.name);
    } catch (_) {}
  }

  Future<String> getDefaultModel() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getString(_keyDefaultModel) ?? 'auto';
    } catch (_) {
      return 'auto';
    }
  }

  Future<void> setDefaultModel(String modelId) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_keyDefaultModel, modelId);
    } catch (_) {}
  }

  Future<bool> getBoolPref(String key, {bool fallback = true}) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getBool(key) ?? fallback;
    } catch (_) {
      return fallback;
    }
  }

  Future<void> setBoolPref(String key, bool value) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(key, value);
    } catch (_) {}
  }

  Future<bool> getNotificationsEnabled() => getBoolPref(_keyNotifications, fallback: true);
  Future<void> setNotificationsEnabled(bool v) => setBoolPref(_keyNotifications, v);

  Future<bool> getHardwareAccelEnabled() => getBoolPref(_keyHardwareAccel, fallback: true);
  Future<void> setHardwareAccelEnabled(bool v) => setBoolPref(_keyHardwareAccel, v);

  Future<bool> getUseMemory() => getBoolPref(_keyUseMemory, fallback: true);
  Future<void> setUseMemory(bool v) => setBoolPref(_keyUseMemory, v);

  Future<bool> getUseRetrieval() => getBoolPref(_keyUseRetrieval, fallback: true);
  Future<void> setUseRetrieval(bool v) => setBoolPref(_keyUseRetrieval, v);

  Future<Map<String, dynamic>> getPersonaPrefs() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      return {
        'archetypeIndex': prefs.getInt(_keyArchetypeIndex) ?? 0,
        'copilotName': prefs.getString(_keyCopilotName) ?? 'NEXUS Companion',
        'copilotTone': prefs.getString(_keyCopilotTone) ?? 'Technical & Concise',
        'title': prefs.getString(_keyProfileTitle) ?? '',
        'bio': prefs.getString(_keyProfileBio) ?? '',
      };
    } catch (_) {
      return {
        'archetypeIndex': 0,
        'copilotName': 'NEXUS Companion',
        'copilotTone': 'Technical & Concise',
        'title': '',
        'bio': '',
      };
    }
  }

  Future<void> savePersonaPrefs({
    required int archetypeIndex,
    required String copilotName,
    required String copilotTone,
    required String title,
    required String bio,
  }) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setInt(_keyArchetypeIndex, archetypeIndex);
      await prefs.setString(_keyCopilotName, copilotName.trim());
      await prefs.setString(_keyCopilotTone, copilotTone);
      await prefs.setString(_keyProfileTitle, title.trim());
      await prefs.setString(_keyProfileBio, bio.trim());
    } catch (_) {}
  }
}
